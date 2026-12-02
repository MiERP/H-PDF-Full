import { describe, expect, it } from 'vitest';
import {
  buildChecksums,
  buildReleaseNotes,
  liteReleaseStateError,
} from '../../scripts/release-notes.mjs';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

describe('buildChecksums', () => {
  it('writes sha256sum-compatible lines', () => {
    expect(
      buildChecksums([
        { sha256: HASH_A, name: 'H-PDF-Full-1.0.6-Windows-x64-Setup.exe' },
        { sha256: HASH_B, name: 'SHA.txt' },
      ])
    ).toBe(
      `${HASH_A}  H-PDF-Full-1.0.6-Windows-x64-Setup.exe\n${HASH_B}  SHA.txt\n`
    );
  });

  it('refuses an empty list or a malformed hash', () => {
    expect(() => buildChecksums([])).toThrow();
    expect(() => buildChecksums([{ sha256: 'nope', name: 'a.exe' }])).toThrow();
  });

  it('refuses a missing name and a non-list input', () => {
    // A nameless line would produce an unusable sha256sum entry, and a
    // non-list must fail loudly instead of yielding empty notes.
    expect(() => buildChecksums([{ sha256: HASH_A }])).toThrow(
      'Invalid checksum entry'
    );
    expect(() => buildChecksums([{ sha256: HASH_A, name: '' }])).toThrow(
      'Invalid checksum entry'
    );
    expect(() => buildChecksums(undefined)).toThrow('No files to checksum.');
  });

  it('refuses uppercase hex, which release.mjs never writes', () => {
    expect(() =>
      buildChecksums([{ sha256: HASH_A.toUpperCase(), name: 'a.exe' }])
    ).toThrow('Invalid checksum entry');
  });
});

const full = {
  productName: 'H-PDF-Full',
  label:
    'Bản đầy đủ (Full) — kèm sẵn PyMuPDF, Ghostscript, LibreOffice, OCR và CoherentPDF',
  files: [
    'H-PDF-Full-1.0.6-Windows-x64-Setup.exe',
    'H-PDF-Full-1.0.6-Windows-x64-Portable.exe',
  ],
  source: 'H-PDF-Full-1.0.6-Source.zip',
};
const lite = {
  productName: 'H-PDF-Lite',
  label: 'Bản gọn (Lite)',
  files: [
    'H-PDF-Lite-1.0.6-Windows-x64-Setup.exe',
    'H-PDF-Lite-1.0.6-Windows-x64-Portable.exe',
  ],
  source: 'H-PDF-Lite-1.0.6-Source.zip',
};

const checksums = buildChecksums([
  { sha256: HASH_A, name: full.files[0] },
  { sha256: HASH_B, name: lite.files[0] },
]);

describe('buildReleaseNotes', () => {
  const notes = buildReleaseNotes({
    version: '1.0.6',
    tag: 'v1.0.6',
    repo: 'MiERP/H-PDF-Full',
    editions: [full, lite],
    checksums,
  });

  it('links every asset of both editions', () => {
    for (const name of [...full.files, full.source, ...lite.files, lite.source]) {
      expect(notes).toContain(
        `https://github.com/MiERP/H-PDF-Full/releases/download/v1.0.6/${name}`
      );
    }
    expect(notes).toContain('### Bản đầy đủ (Full)');
    expect(notes).toContain('### Bản gọn (Lite)');
  });

  it('lists every hash as name: hash', () => {
    expect(notes).toContain(`\`${full.files[0]}\`: \`${HASH_A}\``);
    expect(notes).toContain(`\`${lite.files[0]}\`: \`${HASH_B}\``);
  });

  it('mentions the Lite installer in the install section', () => {
    expect(notes).toContain('**Bản Lite:**');
  });

  it('leaves the Lite note out when only one edition ships', () => {
    const single = buildReleaseNotes({
      version: '1.0.6',
      tag: 'v1.0.6',
      repo: 'MiERP/H-PDF-Full',
      editions: [full],
      checksums,
    });
    expect(single).not.toContain('**Bản Lite:**');
    expect(single).not.toContain('### Bản gọn (Lite)');
  });

  it('needs at least one edition', () => {
    expect(() =>
      buildReleaseNotes({
        version: '1.0.6',
        tag: 'v1.0.6',
        repo: 'x/y',
        editions: [],
        checksums,
      })
    ).toThrow();
    // A missing list must fail the same way, not fall through.
    expect(() =>
      buildReleaseNotes({
        version: '1.0.6',
        tag: 'v1.0.6',
        repo: 'x/y',
        editions: undefined,
        checksums,
      })
    ).toThrow();
  });

  it('fails fast when the checksum text is missing', () => {
    // Otherwise the notes would ship with a literal "undefined" in the hash
    // section and every download would look unverifiable.
    expect(() =>
      buildReleaseNotes({
        version: '1.0.6',
        tag: 'v1.0.6',
        repo: 'x/y',
        editions: [full],
        checksums: undefined,
      })
    ).toThrow();
  });

  it('omits the source link for an edition that ships none', () => {
    const noSource = { ...lite, source: undefined as string | undefined };
    const notes = buildReleaseNotes({
      version: '1.0.6',
      tag: 'v1.0.6',
      repo: 'MiERP/H-PDF-Full',
      editions: [full, noSource],
      checksums,
    });
    expect(notes).toContain(`- [${lite.files[0]}](`);
    expect(notes).not.toContain('H-PDF-Lite-1.0.6-Source.zip');
    expect(notes).toContain(`- [${full.source}](`);
  });
});

describe('liteReleaseStateError', () => {
  const state = {
    packageVersion: '1.0.7',
    headSubject: 'Release v1.0.7',
    expectedVersion: '1.0.7',
  };

  it('accepts a Lite worktree at the release version and commit', () => {
    expect(liteReleaseStateError(state)).toBe(null);
  });

  it('rejects a rewound Lite worktree whose version is older', () => {
    const error = liteReleaseStateError({
      ...state,
      packageVersion: '1.0.6',
      headSubject: 'Release v1.0.6',
    });
    expect(error).toContain('at 1.0.6, expected 1.0.7');
  });

  it('rejects a matching version whose release commit is missing', () => {
    const error = liteReleaseStateError({
      ...state,
      headSubject: 'Fix the author notice',
    });
    expect(error).toContain('HEAD is "Fix the author notice"');
    expect(error).toContain('Release v1.0.7');
  });
});
