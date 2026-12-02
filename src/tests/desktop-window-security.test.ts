import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PathAllowlist } from '../../desktop/src/path-allowlist';

const read = (file: string) =>
  readFileSync(path.resolve(process.cwd(), file), 'utf8');

describe('PathAllowlist', () => {
  it('grants a path only to the window that received it', () => {
    const allowed = new PathAllowlist();
    allowed.allow(1, 'C:\\docs\\a.pdf');

    expect(allowed.allows(1, 'C:\\docs\\a.pdf')).toBe(true);
    expect(allowed.allows(2, 'C:\\docs\\a.pdf')).toBe(false);
  });

  it('rejects a path the window was never granted', () => {
    const allowed = new PathAllowlist();
    allowed.allow(1, 'C:\\docs\\a.pdf');

    expect(allowed.allows(1, 'C:\\docs\\b.pdf')).toBe(false);
    expect(allowed.allows(1, 'C:\\docs\\a.pdf.')).toBe(false);
  });

  it('rejects non-string and missing values', () => {
    const allowed = new PathAllowlist();
    allowed.allow(1, 'C:\\docs\\a.pdf');

    expect(allowed.allows(1, undefined)).toBe(false);
    expect(allowed.allows(1, null)).toBe(false);
    expect(allowed.allows(1, 42)).toBe(false);
    expect(allowed.allows(1, ['C:\\docs\\a.pdf'])).toBe(false);
  });

  it('forgets everything a closed window was granted, and nothing else', () => {
    const allowed = new PathAllowlist();
    allowed.allow(1, 'C:\\docs\\a.pdf');
    allowed.allow(2, 'C:\\docs\\b.pdf');

    allowed.forget(1);

    expect(allowed.allows(1, 'C:\\docs\\a.pdf')).toBe(false);
    expect(allowed.allows(2, 'C:\\docs\\b.pdf')).toBe(true);
  });

  it('can grant more than one path to the same window', () => {
    const allowed = new PathAllowlist();
    allowed.allow(3, 'C:\\docs\\a.pdf');
    allowed.allow(3, 'C:\\docs\\b.pdf');

    expect(allowed.allows(3, 'C:\\docs\\a.pdf')).toBe(true);
    expect(allowed.allows(3, 'C:\\docs\\b.pdf')).toBe(true);
  });
});

describe('desktop window security wiring', () => {
  const main = read(path.join('desktop', 'src', 'main.ts'));
  const flat = main.replace(/\s+/g, ' ');

  it('keeps the renderer sandboxed behind the bundled CommonJS preload', () => {
    expect(flat).toContain("preload: path.join(__dirname, 'preload.cjs')");
    expect(flat).toContain('contextIsolation: true');
    expect(flat).toContain('nodeIntegration: false');
    expect(flat).toContain('sandbox: true');
  });

  it('drops every per-window grant when the window closes', () => {
    const closeHandler = flat.slice(flat.indexOf("win.on('closed'"));
    expect(closeHandler.slice(0, 400)).toContain(
      'saveTargets.delete(contentsId)'
    );
    expect(closeHandler.slice(0, 400)).toContain(
      'allowedOpenPaths.forget(contentsId)'
    );
    expect(closeHandler.slice(0, 400)).toContain(
      'savedDownloads.forget(contentsId)'
    );
  });

  it('authorizes path checks against the calling window, never another one', () => {
    // Every handler that accepts a path must use the event's sender. A
    // regression to activeWindow/contentsId would silently break isolation
    // while the pure PathAllowlist tests above still pass.
    expect(flat).toContain('const id = event.sender.id');
    expect(flat.match(/allowedOpenPaths\.allows\(event\.sender\.id/g)).toHaveLength(3);
    expect(flat.match(/allowedOpenPaths\.allows\(id,/g)).toHaveLength(1);
    expect(flat.match(/savedDownloads\.allows\(event\.sender\.id/g)).toHaveLength(2);
    expect(flat).not.toMatch(/allowedOpenPaths\.allows\((activeWindow|contentsId)/);
    expect(flat).not.toMatch(/savedDownloads\.allows\((activeWindow|contentsId)/);
  });

  it('builds the sandboxed preload as one CommonJS file that only needs electron', () => {
    const build = read(path.join('scripts', 'build-desktop.mjs')).replace(
      /\s+/g,
      ' '
    );

    expect(build).toContain(
      "outfile: resolve(root, 'desktop', 'dist', 'preload.cjs')"
    );
    expect(build).toContain("format: 'cjs'");
    expect(build).toContain("external: ['electron']");
    // The ESM copy tsc writes must not survive into the installer.
    expect(build).toContain(
      "rmSync(resolve(root, 'desktop', 'dist', 'preload.js')"
    );
  });
});
