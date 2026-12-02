import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import {
  installerDigestMatches,
  writeFileWithSha256,
} from '../../desktop/src/release-installer';

const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'h-pdf-update-'));
  dirs.push(dir);
  return dir;
}

const sha256 = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs.length = 0;
});

describe('writeFileWithSha256', () => {
  it('writes the exact bytes and returns their SHA-256', async () => {
    const file = path.join(tempDir(), 'setup.exe');
    const bytes = Buffer.from('installer payload');

    await expect(
      writeFileWithSha256(Readable.from([bytes]), file)
    ).resolves.toBe(sha256(bytes));
    expect(readFileSync(file)).toEqual(bytes);
  });

  it('refuses an installer whose bytes were rewritten', async () => {
    const file = path.join(tempDir(), 'setup.exe');
    const genuine = Buffer.from('genuine installer');
    const tampered = Buffer.from('tampered installer');

    // GitHub's digest for the genuine asset.
    const published = sha256(genuine);
    const downloaded = await writeFileWithSha256(
      Readable.from([tampered]),
      file
    );

    // The caller compares this with GitHub's digest; a mismatch refuses to
    // launch the installer (main.ts INSTALL_UPDATE -> error 'verify').
    expect(installerDigestMatches(published, downloaded)).toBe(false);
    expect(installerDigestMatches(published, sha256(genuine))).toBe(true);
  });

  it('accepts only an exact digest match', () => {
    const digest = 'a'.repeat(64);

    expect(installerDigestMatches(digest, digest)).toBe(true);
    expect(installerDigestMatches(digest, `${'a'.repeat(63)}b`)).toBe(false);
    expect(installerDigestMatches(digest, digest.slice(0, 63))).toBe(false);
    expect(installerDigestMatches('', '')).toBe(false);
    expect(installerDigestMatches('not-a-hash', 'not-a-hash')).toBe(false);
  });

  it('removes the partial file when the download fails midway', async () => {
    const file = path.join(tempDir(), 'setup.exe');
    async function* failing(): AsyncGenerator<Uint8Array> {
      yield Buffer.from('partial');
      throw new Error('network reset');
    }

    await expect(writeFileWithSha256(failing(), file)).rejects.toThrow(
      'network reset'
    );
    expect(existsSync(file)).toBe(false);
  });

  it('reports the running byte count', async () => {
    const file = path.join(tempDir(), 'setup.exe');
    const seen: number[] = [];

    await writeFileWithSha256(
      Readable.from([Buffer.from('abc'), Buffer.from('de')]),
      file,
      (received) => seen.push(received)
    );

    expect(seen.at(-1)).toBe(5);
    expect([...seen].sort((a, b) => a - b)).toEqual(seen);
  });
});
