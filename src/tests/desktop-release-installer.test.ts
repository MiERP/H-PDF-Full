import { describe, expect, it } from 'vitest';
import { findInstaller } from '../../desktop/src/release-installer';

const PREFIX = 'https://github.com/MiERP/H-PDF-Full/releases/download/';
const HASH = 'a'.repeat(64);
const setup = (extra: Record<string, unknown> = {}) => ({
  name: 'H-PDF-Lite-1.0.6-Windows-x64-Setup.exe',
  browser_download_url: `${PREFIX}1.0.6/H-PDF-Lite-1.0.6-Windows-x64-Setup.exe`,
  size: 144_000_000,
  ...extra,
});
const portable = {
  name: 'H-PDF-Lite-1.0.6-Windows-x64-Portable.exe',
  browser_download_url: `${PREFIX}1.0.6/H-PDF-Lite-1.0.6-Windows-x64-Portable.exe`,
};

describe('findInstaller', () => {
  it("takes the hash from GitHub's own digest", () => {
    expect(
      findInstaller(
        { assets: [portable, setup({ digest: `sha256:${HASH}` })] },
        PREFIX
      )
    ).toEqual({
      name: 'H-PDF-Lite-1.0.6-Windows-x64-Setup.exe',
      url: `${PREFIX}1.0.6/H-PDF-Lite-1.0.6-Windows-x64-Setup.exe`,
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
      body: `- \`H-PDF-Lite-1.0.6-Windows-x64-Setup.exe\`: \`${HASH}\``,
    };
    expect(findInstaller(releaseWithNotes, PREFIX)).toBe(null);
  });

  it('gives up on a digest that is not a SHA-256', () => {
    expect(
      findInstaller({ assets: [setup({ digest: 'sha512:abc' })] }, PREFIX)
    ).toBe(null);
    expect(
      findInstaller(
        { assets: [setup({ digest: `sha256:${'a'.repeat(32)}` })] },
        PREFIX
      )
    ).toBe(null);
    expect(
      findInstaller({ assets: [setup({ digest: 'deadbeef' })] }, PREFIX)
    ).toBe(null);
  });

  it('gives a 32-bit app the x86 installer, never the x64 one', () => {
    const x86 = setup({
      name: 'H-PDF-Lite-1.0.6-Windows-x86-Setup.exe',
      browser_download_url: `${PREFIX}1.0.6/H-PDF-Lite-1.0.6-Windows-x86-Setup.exe`,
      digest: `sha256:${'d'.repeat(64)}`,
    });
    const x64 = setup({ digest: `sha256:${HASH}` });
    expect(findInstaller({ assets: [x64, x86] }, PREFIX, 'ia32')?.name).toBe(
      'H-PDF-Lite-1.0.6-Windows-x86-Setup.exe'
    );
    expect(findInstaller({ assets: [x64] }, PREFIX, 'ia32')).toBe(null);
    expect(findInstaller({ assets: [x64, x86] }, PREFIX, 'x64')?.name).toBe(
      'H-PDF-Lite-1.0.6-Windows-x64-Setup.exe'
    );
    expect(findInstaller({ assets: [x64] }, PREFIX, 'arm64')).toBe(null);
  });

  it('only takes installers from our releases', () => {
    const elsewhere = setup({
      browser_download_url:
        'https://example.com/H-PDF-Lite-1.0.6-Windows-x64-Setup.exe',
      digest: `sha256:${HASH}`,
    });
    expect(findInstaller({ assets: [elsewhere] }, PREFIX)).toBe(null);
    expect(
      findInstaller(
        { assets: [{ ...portable, digest: `sha256:${HASH}` }] },
        PREFIX
      )
    ).toBe(null);
  });
});
