// @ts-check
/**
 * Reads the signing certificates out of an APK's signing block (APK Signature
 * Scheme v2 and v3), for the certificate SHA-256 the download page shows.
 * Only the DER bytes are returned: the script hashes them, and the
 * certificate's subject (a name and a place) is never read or published.
 *
 * Plain JavaScript with JSDoc types, like release-manifest.js, so that
 * scripts/android-preview.mjs (Node, no TypeScript loader) and the tests can
 * import it. Nothing here does I/O.
 *
 * Format: https://source.android.com/docs/security/features/apksigning/v2
 */

const EOCD_SIGNATURE = 0x06054b50;
const EOCD_MIN = 22;
const MAGIC = 'APK Sig Block 42';

/** Block IDs, by scheme. v3.1 carries a rotated key; it is not supported here. */
export const SCHEME_IDS = /** @type {const} */ ({ v2: 0x7109871a, v3: 0xf05368c0 });

class ApkFormatError extends Error {}

/**
 * @param {Uint8Array} bytes
 * @param {number} offset
 * @param {number} end
 * @returns {{ value: Uint8Array, next: number }} a uint32-length-prefixed field
 */
function prefixed(bytes, offset, end) {
  if (offset + 4 > end) throw new ApkFormatError('truncated length prefix');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = view.getUint32(offset, true);
  const start = offset + 4;
  if (start + length > end) throw new ApkFormatError('length prefix runs past its container');
  return { value: bytes.subarray(start, start + length), next: start + length };
}

/**
 * @param {Uint8Array} bytes
 * @returns {Uint8Array[]} the fields of a uint32-length-prefixed sequence
 */
function sequence(bytes) {
  /** @type {Uint8Array[]} */
  const items = [];
  let offset = 0;
  while (offset < bytes.length) {
    const { value, next } = prefixed(bytes, offset, bytes.length);
    items.push(value);
    offset = next;
  }
  return items;
}

/**
 * @param {DataView} view
 * @param {number} offset
 * @returns {number} a little-endian uint64 that must fit in a double
 */
function uint64(view, offset) {
  const value = view.getBigUint64(offset, true);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new ApkFormatError('size too large');
  return Number(value);
}

/**
 * The ID-value pairs of the APK Signing Block, which sits just before the
 * ZIP central directory.
 *
 * @param {Uint8Array} apk
 * @returns {Map<number, Uint8Array>}
 */
export function signingBlockPairs(apk) {
  const view = new DataView(apk.buffer, apk.byteOffset, apk.byteLength);
  if (apk.length < EOCD_MIN) throw new ApkFormatError('too short to be a ZIP file');

  // The end-of-central-directory record, followed by a comment of up to 64 KiB.
  let eocd = -1;
  for (let i = apk.length - EOCD_MIN; i >= Math.max(0, apk.length - EOCD_MIN - 0xffff); i--) {
    if (view.getUint32(i, true) === EOCD_SIGNATURE && i + EOCD_MIN + view.getUint16(i + 20, true) === apk.length) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) throw new ApkFormatError('no ZIP end-of-central-directory record');
  const centralDirectory = view.getUint32(eocd + 16, true);

  if (centralDirectory < 32 || centralDirectory > eocd) throw new ApkFormatError('central directory offset out of range');
  const magic = new TextDecoder('latin1').decode(apk.subarray(centralDirectory - 16, centralDirectory));
  if (magic !== MAGIC) throw new ApkFormatError('no APK Signing Block (signed with v1 only, or not signed)');

  const size = uint64(view, centralDirectory - 24);
  const start = centralDirectory - size - 8;
  if (start < 0 || uint64(view, start) !== size) throw new ApkFormatError('APK Signing Block sizes disagree');

  /** @type {Map<number, Uint8Array>} */
  const pairs = new Map();
  let offset = start + 8;
  const end = centralDirectory - 24;
  while (offset < end) {
    if (offset + 12 > end) throw new ApkFormatError('truncated ID-value pair');
    const length = uint64(view, offset);
    if (length < 4 || offset + 8 + length > end) throw new ApkFormatError('ID-value pair runs past the block');
    const id = view.getUint32(offset + 8, true);
    pairs.set(id, apk.subarray(offset + 12, offset + 8 + length));
    offset += 8 + length;
  }
  return pairs;
}

/**
 * The first certificate (DER) of each signer in a v2 or v3 block. In both
 * schemes a signer starts with its signed data, whose second field is the
 * certificate list.
 *
 * @param {Uint8Array} block
 * @returns {Uint8Array[]}
 */
function signerCertificates(block) {
  const { value: signers } = prefixed(block, 0, block.length);
  return sequence(signers).map((signer) => {
    const { value: signedData } = prefixed(signer, 0, signer.length);
    const digests = prefixed(signedData, 0, signedData.length);
    const { value: certificates } = prefixed(signedData, digests.next, signedData.length);
    const [first] = sequence(certificates);
    if (!first) throw new ApkFormatError('a signer without a certificate');
    return first;
  });
}

/**
 * The signing certificates of an APK, by scheme. Throws if the APK has no v2
 * or v3 signature, or if its structure is malformed.
 *
 * @param {Uint8Array} apk
 * @returns {{ v2: Uint8Array[], v3: Uint8Array[] }}
 */
export function apkSigningCertificates(apk) {
  const pairs = signingBlockPairs(apk);
  const v2 = pairs.get(SCHEME_IDS.v2);
  const v3 = pairs.get(SCHEME_IDS.v3);
  if (!v2 && !v3) throw new ApkFormatError('no APK Signature Scheme v2 or v3 block');
  return { v2: v2 ? signerCertificates(v2) : [], v3: v3 ? signerCertificates(v3) : [] };
}
