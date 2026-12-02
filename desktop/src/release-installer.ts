/**
 * Picks the Windows installer out of a GitHub release, for "Update and
 * restart". Kept free of Electron imports so it can be unit-tested.
 */
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export interface ReleaseInstaller {
  name: string;
  url: string;
  size: number;
  /** Lowercase hex. */
  sha256: string;
}

interface ReleaseAsset {
  name?: unknown;
  browser_download_url?: unknown;
  size?: unknown;
  /** "sha256:<hex>", computed by GitHub for the uploaded file. */
  digest?: unknown;
}

/** The installer's name for each Windows build: x64, and x86 for ia32. */
const INSTALLER_NAME: Record<string, RegExp> = {
  x64: /^H-PDF-Lite-[\w.-]+-Windows-x64-Setup\.exe$/,
  ia32: /^H-PDF-Lite-[\w.-]+-Windows-x86-Setup\.exe$/,
};
const HEX_64 = /^[0-9a-f]{64}$/;

/**
 * The release's Setup.exe and its SHA-256, taken only from the asset's own
 * `digest` (GitHub computes it from the uploaded bytes). Release notes are
 * deliberately not used: they are free text, so a rewritten note could point
 * the check at a different file than the one GitHub actually serves.
 *
 * `arch` is the running app's (process.arch): a 32-bit app takes the x86
 * installer, never the x64 one, which would not run there. Null when there is
 * no installer for it from our releases or GitHub gives no digest to check
 * it with: the app then sends the user to the download page instead.
 */
export function findInstaller(
  release: { assets?: unknown },
  downloadPrefix: string,
  arch = 'x64'
): ReleaseInstaller | null {
  const pattern = INSTALLER_NAME[arch];
  if (!pattern) return null;
  const assets = Array.isArray(release.assets)
    ? (release.assets as ReleaseAsset[])
    : [];
  const asset = assets.find(
    (a) => typeof a.name === 'string' && pattern.test(a.name)
  );
  if (!asset) return null;
  const name = asset.name as string;
  const url = asset.browser_download_url;
  if (typeof url !== 'string' || !url.startsWith(downloadPrefix)) return null;

  const digest = asset.digest;
  if (typeof digest !== 'string' || !digest.startsWith('sha256:')) return null;
  const sha256 = digest.slice('sha256:'.length).toLowerCase();
  if (!HEX_64.test(sha256)) return null;

  return {
    name,
    url,
    size: typeof asset.size === 'number' ? asset.size : 0,
    sha256,
  };
}

/**
 * True when the bytes we downloaded hash to the digest GitHub published for
 * the asset. A mismatch means the download was rewritten (proxy, mirror,
 * local tampering) and must not be launched.
 */
export function installerDigestMatches(
  expected: string,
  actual: string
): boolean {
  // findInstaller only returns a validated lowercase 64-hex digest; checking
  // it again keeps an empty or malformed expectation from matching anything.
  return /^[0-9a-f]{64}$/.test(expected) && expected === actual;
}

/**
 * Writes `source` to `dest` while hashing the bytes as they pass, and returns
 * the lowercase hex SHA-256. On any failure the partial file is removed, so a
 * truncated or rewritten download is never left behind to be launched.
 */
export async function writeFileWithSha256(
  source: AsyncIterable<Uint8Array>,
  dest: string,
  onProgress?: (received: number) => void
): Promise<string> {
  const hash = createHash('sha256');
  let received = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk);
      received += chunk.length;
      onProgress?.(received);
      callback(null, chunk);
    },
  });
  try {
    // `pipeline` destroys both streams on failure and surfaces disk errors
    // (ENOSPC, a locked file) instead of escaping as an unhandled rejection.
    await pipeline(Readable.from(source), meter, createWriteStream(dest));
  } catch (error) {
    await rm(dest, { force: true }).catch(() => {});
    throw error;
  }
  return hash.digest('hex');
}
