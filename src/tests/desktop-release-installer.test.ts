import { describe, expect, it } from 'vitest';
import { findInstaller } from '../../desktop/src/release-installer';

const PREFIX = 'https://github.com/MiERP/H-PDF-Full/releases/download/';
const HASH = 'a'.repeat(64);
const setup = (extra: Record<string, unknown> = {}) => ({
  name: 'H-PDF-Full-1.0.6-Windows-x64-Setup.exe',
  browser_download_url: `${PREFIX}1.0.6/H-PDF-Full-1.0.6-Windows-x64-Setup.exe`,
  size: 144_000_000,
  ...extra,
});
const portable = {
  name: 'H-PDF-Full-1.0.6-Windows-x64-Portable.exe',
  browser_download_url: `${PREFIX}1.0.6/H-PDF-Full-1.0.6-Windows-x64-Portable.exe`,
};

describe('findInstaller', () => {
  it("takes the hash from GitHub's own digest", () => {
    expect(
      findInstaller({ assets: [portable, setup({ digest: `sha256:${HASH}` })] }, PREFIX)
    ).toEqual({
      name: 'H-PDF-Full-1.0.6-Windows-x64-Setup.exe',
      url: `${PREFIX}1.0.6/H-PDF-Full-1.0.6-Windows-x64-Setup.exe`,
      size: 144_000_000,
      sha256: HASH,
    });
  });

  it('accepts an uppercase hex digest from GitHub', () => {
    const found = findInstaller(
      { assets: [setup({ digest: `sha256:${HASH.toUpperCase()}` })] },
      PREFIX
    );
    expect(found?.sha256).toBe(HASH);
  });

  it('never trusts a hash written in the release notes', () => {
    // The notes are free text: whoever can edit them could point the check at
    // a different file. Without the asset digest there is nothing to verify.
    const releaseWithNotes = {
      assets: [setup()],
      body: `- \`H-PDF-Full-1.0.6-Windows-x64-Setup.exe\`: \`${HASH}\``,
    };
    expect(findInstaller(releaseWithNotes, PREFIX)).toBe(null);
  });

  it('gives up on a digest that is not a SHA-256', () => {
    expect(
      findInstaller({ assets: [setup({ digest: 'sha512:abc' })] }, PREFIX)
    ).toBe(null);
    expect(
      findInstaller({ assets: [setup({ digest: `sha256:${'a'.repeat(32)}` })] }, PREFIX)
    ).toBe(null);
    expect(findInstaller({ assets: [setup({ digest: 'deadbeef' })] }, PREFIX)).toBe(
      null
    );
  });

  it('gives a 32-bit app the x86 installer, never the x64 one', () => {
    const x86 = setup({
      name: 'H-PDF-Full-1.0.6-Windows-x86-Setup.exe',
      browser_download_url: `${PREFIX}1.0.6/H-PDF-Full-1.0.6-Windows-x86-Setup.exe`,
      digest: `sha256:${'d'.repeat(64)}`,
    });
    const x64 = setup({ digest: `sha256:${HASH}` });
    expect(findInstaller({ assets: [x64, x86] }, PREFIX, 'ia32')?.name).toBe(
      'H-PDF-Full-1.0.6-Windows-x86-Setup.exe'
    );
    expect(findInstaller({ assets: [x64] }, PREFIX, 'ia32')).toBe(null);
    expect(findInstaller({ assets: [x64, x86] }, PREFIX, 'x64')?.name).toBe(
      'H-PDF-Full-1.0.6-Windows-x64-Setup.exe'
    );
    expect(findInstaller({ assets: [x64] }, PREFIX, 'arm64')).toBe(null);
  });

  it('only takes installers from our releases', () => {
    const elsewhere = setup({
      browser_download_url: 'https://example.com/H-PDF-Full-1.0.6-Windows-x64-Setup.exe',
      digest: `sha256:${HASH}`,
    });
    expect(findInstaller({ assets: [elsewhere] }, PREFIX)).toBe(null);
    expect(
      findInstaller({ assets: [{ ...portable, digest: `sha256:${HASH}` }] }, PREFIX)
    ).toBe(null);
  });

  it('ignores a notes hash that disagrees with the GitHub digest', () => {
    // Both sources present with different values: only GitHub's digest counts,
    // so rewriting the notes cannot redirect the update check.
    const conflicting = {
      assets: [setup({ digest: `sha256:${HASH}` })],
      body: `- \`H-PDF-Full-1.0.6-Windows-x64-Setup.exe\`: \`${'b'.repeat(64)}\``,
    };
    expect(findInstaller(conflicting, PREFIX)?.sha256).toBe(HASH);
  });

  it('fails closed on a malformed release payload', () => {
    // The GitHub response is untrusted JSON: every field is validated before
    // the app downloads and verifies anything with it.
    expect(findInstaller({}, PREFIX)).toBe(null);
    expect(findInstaller({ assets: 'not-an-array' }, PREFIX)).toBe(null);
    expect(
      findInstaller(
        {
          assets: [
            { name: 42, browser_download_url: `${PREFIX}x`, digest: `sha256:${HASH}` },
          ],
        },
        PREFIX
      )
    ).toBe(null);
    const noUrl = {
      assets: [setup({ browser_download_url: undefined, digest: `sha256:${HASH}` })],
    };
    expect(findInstaller(noUrl, PREFIX)).toBe(null);
    const numericUrl = {
      assets: [setup({ browser_download_url: 1234, digest: `sha256:${HASH}` })],
    };
    expect(findInstaller(numericUrl, PREFIX)).toBe(null);
  });

  it('rejects a digest with anything beyond 64 hex digits', () => {
    expect(
      findInstaller({ assets: [setup({ digest: `sha256:${HASH}ff` })] }, PREFIX)
    ).toBe(null);
    expect(findInstaller({ assets: [setup({ digest: 'sha256:' })] }, PREFIX)).toBe(
      null
    );
    // The prefix is compared exactly as GitHub writes it; a deviation fails
    // closed rather than being guessed at.
    expect(
      findInstaller({ assets: [setup({ digest: `SHA256:${HASH}` })] }, PREFIX)
    ).toBe(null);
  });

  it('uses size 0 when the asset has no usable size', () => {
    // main.ts falls back to installer.size for download progress; a missing or
    // non-numeric size must not leak NaN into the progress calculation.
    expect(
      findInstaller(
        { assets: [setup({ size: '144000000', digest: `sha256:${HASH}` })] },
        PREFIX
      )?.size
    ).toBe(0);
    expect(
      findInstaller(
        { assets: [setup({ size: null, digest: `sha256:${HASH}` })] },
        PREFIX
      )?.size
    ).toBe(0);
  });
});
