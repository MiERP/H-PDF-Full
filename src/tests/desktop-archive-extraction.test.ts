import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isSafeArchiveEntry } from '../../desktop/src/safe-path';

// Resolve the tar version the desktop app actually ships (desktop/package.json)
// rather than the build tooling's own copy in the root node_modules.
const requireDesktop = createRequire(path.resolve('desktop', 'package.json'));
const tar = requireDesktop('tar') as {
  c: (options: Record<string, unknown>, files: string[]) => Promise<void>;
  x: (options: Record<string, unknown>) => Promise<void>;
};

const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'h-pdf-archive-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs.length = 0;
});

describe('desktop module archive extraction', () => {
  it('extracts an npm tarball with the app options and the safety filter', async () => {
    const root = tempDir();
    const pkg = path.join(root, 'package');
    mkdirSync(path.join(pkg, 'dist'), { recursive: true });
    writeFileSync(
      path.join(pkg, 'package.json'),
      '{"name":"engine","version":"1.0.0"}'
    );
    writeFileSync(path.join(pkg, 'dist', 'index.js'), 'export default 1;');

    const tarball = path.join(root, 'engine.tgz');
    await tar.c({ gzip: true, file: tarball, cwd: root }, ['package']);

    const out = path.join(root, 'out');
    mkdirSync(out);
    const seen: Array<[string, string | undefined]> = [];
    await tar.x({
      file: tarball,
      cwd: out,
      strip: 1,
      preservePaths: false,
      filter: (entryPath: string, entry: { type?: string }) => {
        seen.push([entryPath, entry.type]);
        return isSafeArchiveEntry(entryPath, entry.type);
      },
    });

    expect(readFileSync(path.join(out, 'package.json'), 'utf8')).toContain(
      'engine'
    );
    expect(
      readFileSync(path.join(out, 'dist', 'index.js'), 'utf8')
    ).toContain('export default 1');
    expect(seen.length).toBeGreaterThan(0);
    expect(
      seen.every(([, type]) => type === 'File' || type === 'Directory')
    ).toBe(true);
    expect(seen.every(([entryPath]) => isSafeArchiveEntry(entryPath, 'File'))).toBe(
      true
    );
  });
});
