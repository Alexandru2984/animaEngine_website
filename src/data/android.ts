/**
 * animaEngine for Android: a separate app, with the desktop's engine and
 * scenes, in its own repository. Sources, in that repository, as of
 * 0.1.0-alpha.1: README.md, docs/android/site-download.md (the download
 * section's words), docs/android/privacy-policy.md, docs/android/release.md
 * and docs/android/floating.md.
 *
 * Which APK the site offers is in src/data/android-preview.json, written by
 * scripts/android-preview.mjs (README, "The Android preview").
 */

/** "anime", not "anima", in this repository's name. */
export const ANDROID_REPOSITORY = 'Alexandru2984/animeEngine_android';
const REPO = `https://github.com/${ANDROID_REPOSITORY}`;

export const androidApp = {
  name: 'animaEngine for Android',
  packageName: 'eu.animaengine.android',
  /** minSdk 26. */
  minAndroid: '8.0',
  links: {
    repo: REPO,
    releases: `${REPO}/releases`,
    issues: `${REPO}/issues`,
    newIssue: `${REPO}/issues/new`,
  },
  /**
   * How Google Play will sign the app, which decides how people move from the
   * website's APK to Google Play's (site-download.md, sentence A or B):
   * - 'own-key' (A): the owner gives Google Play the key that signs the
   *   website's APK, so either one installs over the other and scenes stay;
   * - 'google-key' (B): Google makes its own key, so moving over takes a
   *   backup, an uninstall and a restore.
   */
  playSigning: 'own-key' as 'own-key' | 'google-key',
  /** The Android privacy policy's date (privacy-policy.md). */
  privacyEffective: '2026-12-13',
} as const;
