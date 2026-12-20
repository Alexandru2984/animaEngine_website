import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import raw from '../src/data/android-preview.json';
import { apkSigningCertificates, SCHEME_IDS } from '../src/lib/apk-signing.js';
import { parseAndroidPreview, type AndroidPreview } from '../src/lib/android-preview';
import { buildDownloads, recommend } from '../src/lib/downloads';
import type { Detection } from '../src/lib/os-detect';

// ---------- The APK Signing Block ----------

const u32 = (n: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, true);
  return b;
};
const u64 = (n: number) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n), true);
  return b;
};
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const prefixed = (...parts: Uint8Array[]) => {
  const body = concat(...parts);
  return concat(u32(body.length), body);
};
const bytes = (text: string) => new TextEncoder().encode(text);

/** A v2/v3 block: one signer, whose signed data holds digests, then certificates. */
function schemeBlock(certs: Uint8Array[], v3 = false) {
  const signedData = concat(
    prefixed(prefixed(bytes('digest'))),
    prefixed(...certs.map((c) => prefixed(c))),
    ...(v3 ? [u32(26), u32(0x7fffffff)] : []),
    prefixed(),
  );
  const signer = concat(prefixed(signedData), prefixed(bytes('signatures')), prefixed(bytes('public key')));
  return prefixed(prefixed(signer));
}

/** ZIP entries, the signing block, a central directory and its end record. */
function fakeApk(pairs: Array<[number, Uint8Array]>, comment = '') {
  const entries = bytes('PK\x03\x04 local file entries');
  const body = concat(...pairs.map(([id, value]) => concat(u64(value.length + 4), u32(id), value)));
  const size = body.length + 24;
  const block = concat(u64(size), body, u64(size), bytes('APK Sig Block 42'));
  const centralDirectory = bytes('PK\x01\x02 central directory');
  const eocd = new Uint8Array(22);
  const view = new DataView(eocd.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint32(12, centralDirectory.length, true);
  view.setUint32(16, entries.length + block.length, true);
  view.setUint16(20, comment.length, true);
  return concat(entries, block, centralDirectory, eocd, bytes(comment));
}

describe('APK signing certificates', () => {
  const cert = bytes('0\x82 the DER of a certificate');
  const other = bytes('0\x82 a second certificate in the chain');

  it('reads the first certificate of each scheme’s signer', () => {
    const apk = fakeApk([
      [SCHEME_IDS.v2, schemeBlock([cert, other])],
      [0x42726577, bytes('padding')],
      [SCHEME_IDS.v3, schemeBlock([cert], true)],
    ]);
    const found = apkSigningCertificates(apk);
    expect(found.v2).toEqual([cert]);
    expect(found.v3).toEqual([cert]);
  });

  it('finds the end record behind a ZIP comment', () => {
    const apk = fakeApk([[SCHEME_IDS.v2, schemeBlock([cert])]], 'a comment');
    expect(apkSigningCertificates(apk).v2).toEqual([cert]);
  });

  it('refuses an APK without a v2 or v3 signature', () => {
    expect(() => apkSigningCertificates(fakeApk([[0x42726577, bytes('padding')]]))).toThrow(/v2 or v3/);
    expect(() => apkSigningCertificates(bytes('not a zip file at all, just text'))).toThrow();
  });

  it('refuses a block whose lengths run past it', () => {
    const apk = fakeApk([[SCHEME_IDS.v2, concat(u32(9999), bytes('short'))]]);
    expect(() => apkSigningCertificates(apk)).toThrow();
  });

  it('hashes to what apksigner prints: the SHA-256 of the DER bytes', () => {
    const apk = fakeApk([[SCHEME_IDS.v3, schemeBlock([cert], true)]]);
    const [der] = apkSigningCertificates(apk).v3;
    expect(createHash('sha256').update(der!).digest('hex')).toBe(createHash('sha256').update(cert).digest('hex'));
  });
});

// ---------- The data entry ----------

const REPO = 'https://github.com/Alexandru2984/animeEngine_android';
const sample: AndroidPreview = {
  tag: 'android-v0.1.0-alpha.1',
  version: '0.1.0-alpha.1',
  publishedAt: '2026-12-20T12:00:00Z',
  prerelease: true,
  releaseUrl: `${REPO}/releases/tag/android-v0.1.0-alpha.1`,
  fileName: 'animaengine-0.1.0-alpha.1-arm64-v8a.apk',
  url: `${REPO}/releases/download/android-v0.1.0-alpha.1/animaengine-0.1.0-alpha.1-arm64-v8a.apk`,
  checksumUrl: `${REPO}/releases/download/android-v0.1.0-alpha.1/animaengine-0.1.0-alpha.1-arm64-v8a.apk.sha256`,
  size: 13_000_000,
  sha256: 'a'.repeat(64),
  certificateSha256: 'b'.repeat(64),
};
const entry = (preview: unknown) => ({ repository: 'Alexandru2984/animeEngine_android', preview });

describe('Android preview entry', () => {
  it('accepts a release of the Android repository, or none', () => {
    expect(parseAndroidPreview(entry(sample))).toEqual(sample);
    expect(parseAndroidPreview(entry(null))).toBeNull();
  });

  it('accepts the committed entry', () => {
    expect(() => parseAndroidPreview(raw)).not.toThrow();
  });

  it('refuses links outside the Android repository’s release', () => {
    const desktop = sample.url.replace('animeEngine_android', 'animaEngine');
    expect(() => parseAndroidPreview(entry({ ...sample, url: desktop }))).toThrow();
    expect(() => parseAndroidPreview(entry({ ...sample, url: sample.url.replace('alpha.1/', 'alpha.2/') }))).toThrow();
    expect(() => parseAndroidPreview(entry({ ...sample, checksumUrl: `${sample.url}.txt` }))).toThrow();
    expect(() => parseAndroidPreview({ ...entry(sample), repository: 'Alexandru2984/animaEngine' })).toThrow();
  });

  it('refuses a version that is not the tag’s, a desktop tag, or a file the text does not describe', () => {
    expect(() => parseAndroidPreview(entry({ ...sample, version: '0.1.0' }))).toThrow();
    expect(() => parseAndroidPreview(entry({ ...sample, tag: 'v0.1.0-alpha.1' }))).toThrow();
    const universal = 'animaengine-0.1.0-alpha.1.apk';
    expect(() =>
      parseAndroidPreview(
        entry({ ...sample, fileName: universal, url: `${REPO}/releases/download/${sample.tag}/${universal}`, checksumUrl: `${REPO}/releases/download/${sample.tag}/${universal}.sha256` }),
      ),
    ).toThrow();
  });

  it('refuses malformed digests', () => {
    expect(() => parseAndroidPreview(entry({ ...sample, sha256: 'A'.repeat(64) }))).toThrow();
    expect(() => parseAndroidPreview(entry({ ...sample, certificateSha256: 'b'.repeat(40) }))).toThrow();
  });
});

// ---------- The suggestion ----------

describe('Android suggestion', () => {
  const detect = (os: Detection['os'], arch: Detection['arch'] = 'unknown'): Detection => ({
    os,
    arch,
    linuxFamily: 'unknown',
    source: 'user-agent',
  });
  const apk = {
    os: 'android' as const,
    arch: 'aarch64' as const,
    format: 'apk' as const,
    id: 'android-apk-aarch64',
    label: 'Android package (.apk)',
    summary: '',
    fileName: sample.fileName,
    url: sample.url,
    size: sample.size,
    sha256: sample.sha256,
  };
  const downloads = { ...buildDownloads(null), android: [apk] };

  it('offers the APK to a phone', () => {
    expect(recommend(downloads, detect('android'))).toMatchObject({ kind: 'download', primary: { id: apk.id }, archMismatch: null });
  });

  it('does not hold a computer’s processor against a phone’s APK', () => {
    // A visitor on an x86_64 computer who picks Android, by hand, is choosing for a phone.
    expect(recommend(downloads, detect('android', 'x86_64'))).toMatchObject({ kind: 'download', archMismatch: null });
  });
});
