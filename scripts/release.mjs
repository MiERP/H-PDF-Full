#!/usr/bin/env node
/**
 * Release H-PDF: both editions, one command.
 *
 * One command does the whole chain, so the version and the installers can
 * never drift apart:
 *
 *   1. bump the version everywhere (scripts/version.mjs)
 *   2. typecheck and test
 *   3. build the Full Windows installer/portable
 *   4. bump, build and commit the Lite edition from the `lite` worktree
 *   5. commit the version files on `main`
 *   6. attach both editions' installers, SHA-256 sums and source archives to
 *      one GitHub release. The release tag is created on GitHub at the pushed
 *      commit; the app's update check reads that tag.
 *
 * Usage:
 *   npm run release                 # patch
 *   npm run release:minor
 *   npm run release:major
 *
 * Options (after `--`):
 *   --skip-tests   skip tsc + vitest
 *   --skip-build   republish the build already in release/ (no version bump)
 *   --no-lite      skip the Lite edition (not recommended: a release ships both)
 *   --no-push      commit locally, do not touch GitHub
 *   --no-github    push, but do not create the release
 *   --allow-dirty  do not require a clean working tree
 *
 * The Lite edition is built from the `lite` worktree (default `.worktrees/lite`,
 * override with LITE_DIR). Its checkout has to be on the `lite` branch, clean,
 * with its dependencies installed. The branch is pushed to the same remote as
 * `main` unless LITE_REMOTE names another one.
 *
 * The GitHub repository is taken from the `origin` remote (or from
 * package.json's `repository`). `gh` must be authenticated, or GH_TOKEN must
 * be set.
 *
 * Git worktrees share one remote list. When several editions live in
 * worktrees, give each repo a different remote name and pass it in:
 *   RELEASE_REMOTE=full npm run release
 * `RELEASE_REPO=owner/name` overrides the repository inferred from the remote.
 */
import { execFileSync, execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkVersions,
  nextVersion,
  readAppVersion,
  setAppVersion,
} from './version.mjs';
import { buildChecksums, buildReleaseNotes } from './release-notes.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const type = args.find((a) => !a.startsWith('--')) || 'patch';
const flags = new Set(args.filter((a) => a.startsWith('--')));
const remoteName = process.env.RELEASE_REMOTE || 'origin';

const RELEASE_FILES = [
  'package.json',
  'package-lock.json',
  'desktop/package.json',
  'desktop/package-lock.json',
  'chart/Chart.yaml',
];

function fail(message) {
  throw new Error(message);
}

function run(command, commandArgs, options = {}) {
  return execFileSync(command, commandArgs, {
    cwd: root,
    stdio: 'inherit',
    ...options,
  });
}

function capture(command, commandArgs) {
  return execFileSync(command, commandArgs, {
    cwd: root,
    encoding: 'utf8',
  }).trim();
}

function git(gitArgs) {
  return capture('git', gitArgs);
}

function runShell(command) {
  execSync(command, { cwd: root, stdio: 'inherit' });
}

function assertCleanTree() {
  if (flags.has('--allow-dirty')) return;
  const status = git(['status', '--porcelain']);
  if (status) {
    fail(
      'The working tree is not clean. Commit the changes first (or pass --allow-dirty).'
    );
  }
}

function readJson(file) {
  return JSON.parse(readFileSync(join(root, file), 'utf8'));
}

/** owner/repo from the remote, falling back to package.json's repository. */
function githubRepo() {
  if (process.env.RELEASE_REPO) return process.env.RELEASE_REPO;
  let url = '';
  try {
    url = git(['remote', 'get-url', remoteName]);
  } catch {
    // No remote yet: fall back to package metadata.
  }
  if (!url) {
    const pkg = readJson('package.json');
    url =
      pkg.repository?.url ||
      readJson('desktop/package.json').repository?.url ||
      '';
  }
  const match = /github\.com[/:]([^/]+)\/([^/.]+?)(?:\.git)?$/.exec(url);
  if (!match) {
    fail(
      'Set an origin remote (or package.json repository) pointing at GitHub.'
    );
  }
  return `${match[1]}/${match[2]}`;
}

function restoreVersionFiles() {
  try {
    run('git', ['checkout', '--', ...RELEASE_FILES], { stdio: 'ignore' });
  } catch {
    // Nothing to restore.
  }
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function releaseArtifacts(dir, productName, version) {
  const releaseDir = join(dir, 'release');
  if (!existsSync(releaseDir)) {
    fail(`${releaseDir} does not exist. Run the build first.`);
  }
  const prefix = `${productName}-${version}-`;
  const extensions = ['.exe', '.dmg', '.AppImage', '.deb'];
  const files = readdirSync(releaseDir)
    .filter(
      (name) =>
        name.startsWith(prefix) && extensions.some((ext) => name.endsWith(ext))
    )
    .filter((name) => statSync(join(releaseDir, name)).isFile())
    .sort();
  const setup = `${productName}-${version}-Windows-x64-Setup.exe`;
  if (!files.includes(setup)) {
    fail(
      `Missing ${setup} in ${releaseDir}. Build the Windows installer before releasing.`
    );
  }
  return files.map((name) => join(releaseDir, name));
}

function makeSourceArchive(dir, productName, version) {
  const target = join(dir, 'release', `${productName}-${version}-Source.zip`);
  execFileSync(
    'git',
    [
      '-C',
      dir,
      'archive',
      '--format=zip',
      `--prefix=${productName}-${version}/`,
      '-o',
      target,
      'HEAD',
    ],
    { stdio: 'inherit' }
  );
  console.log(`📦 Source archive: ${target}`);
  return target;
}

/** Writes one SHA256SUMS file covering every asset of every edition. */
function makeChecksums(version, files) {
  const text = buildChecksums(
    files.map((file) => ({ sha256: sha256(file), name: basename(file) }))
  );
  const target = join(root, 'release', `SHA256SUMS-H-PDF-${version}.txt`);
  writeFileSync(target, text);
  console.log(`🔐 Checksums: ${target}`);
  return { path: target, text };
}

/**
 * The Lite edition, built from its own worktree: separate source, separate
 * product name, same version and the same GitHub release.
 */
function openLiteEdition() {
  const dir = resolve(process.env.LITE_DIR || join(root, '.worktrees', 'lite'));
  if (!existsSync(join(dir, 'package.json'))) {
    fail(
      `Lite worktree not found at ${dir}. Check it out with "git worktree add .worktrees/lite lite", install its dependencies, or pass --no-lite.`
    );
  }
  const gitLite = (gitArgs) => capture('git', ['-C', dir, ...gitArgs]);
  const runLite = (command, commandArgs, options = {}) =>
    execFileSync(command, commandArgs, {
      cwd: dir,
      stdio: 'inherit',
      ...options,
    });

  const branch = gitLite(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branch !== 'lite') {
    fail(`The Lite worktree at ${dir} is on "${branch}", expected "lite".`);
  }
  const wasClean = gitLite(['status', '--porcelain']) === '';
  if (!wasClean && !flags.has('--allow-dirty')) {
    fail(`The Lite worktree at ${dir} is not clean. Commit or stash first.`);
  }
  if (!existsSync(join(dir, 'node_modules'))) {
    fail(`The Lite worktree has no node_modules. Run "npm install" in ${dir}.`);
  }

  const builder = JSON.parse(
    readFileSync(join(dir, 'electron-builder.json'), 'utf8')
  );
  const productName = builder.productName;
  if (!productName) {
    fail('The Lite worktree has no productName in electron-builder.json.');
  }
  if (!/lite/i.test(productName)) {
    fail(`Expected a Lite productName, found "${productName}".`);
  }

  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  // Where the branch pointed before this run: an interrupted release must put
  // it back, otherwise the next attempt finds the version already bumped and
  // "nothing to commit".
  const baseRevision = gitLite(['rev-parse', 'HEAD']);

  return {
    dir,
    productName,
    baseRevision,
    bumpTo(version) {
      runLite(process.execPath, [
        join(dir, 'scripts', 'version.mjs'),
        'set',
        version,
      ]);
      console.log(`📦 Lite version set to ${version}`);
    },
    build() {
      console.log('🔨 Building the Lite installer...');
      // npm is a .cmd shim on Windows, and Node refuses to spawn .cmd files
      // without a shell (EINVAL). The arguments are fixed strings, never input.
      runLite(npm, ['run', 'desktop:dist'], {
        shell: process.platform === 'win32',
      });
    },
    commit(version) {
      const message = `Release v${version}`;
      runLite('git', ['add', ...RELEASE_FILES]);
      try {
        runLite('git', ['commit', '-m', message]);
      } catch (error) {
        // An earlier run may have committed and pushed before failing later.
        // Reusing that commit is what makes a retry possible.
        const head = gitLite(['log', '-1', '--format=%s']).trim();
        if (head !== message) throw error;
        console.log(`ℹ️  Lite branch already has ${message}; reusing it.`);
      }
      console.log('💾 Committed the Lite version');
    },
    push() {
      const liteRemote = process.env.LITE_REMOTE || remoteName;
      runLite('git', ['push', liteRemote, 'HEAD:lite']);
    },
    /** Drop the commit this run made on the Lite branch. */
    resetToBase() {
      if (!wasClean) {
        // The worktree had local changes (--allow-dirty): a hard reset would
        // destroy them, so leave the branch as it is and say so.
        console.warn(
          `⚠️  Lite branch not reset: ${dir} had uncommitted changes. Remove the "Release v" commit by hand.`
        );
        return;
      }
      runLite('git', ['reset', '--hard', baseRevision]);
      console.log(`↩️  Lite branch reset to ${baseRevision.slice(0, 7)}`);
    },
    restore() {
      if (!wasClean) return; // never discard edits this run did not make
      try {
        runLite('git', ['checkout', '--', ...RELEASE_FILES]);
      } catch {
        // Nothing to restore.
      }
    },
    /**
     * `--skip-build` republishes artifacts already in release/. The Lite side
     * must really be at this version: after a failed run that was reset (or
     * never committed), its source archive would silently carry the older
     * version, while the Full side fails closed on the artifact name.
     */
    assertReady(expectedVersion) {
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      if (pkg.version !== expectedVersion) {
        fail(
          `The Lite worktree is at ${pkg.version}, expected ${expectedVersion}. ` +
            'Run a full release (without --skip-build) so the Lite branch is bumped and committed.'
        );
      }
      const head = gitLite(['log', '-1', '--format=%s']).trim();
      const expectedCommit = `Release v${expectedVersion}`;
      if (head !== expectedCommit) {
        fail(
          `The Lite worktree's HEAD is "${head}", expected "${expectedCommit}". ` +
            'Re-run a full release so the Lite source archive matches its installers.'
        );
      }
    },
  };
}

function ghAvailable() {
  try {
    capture('gh', ['auth', 'status']);
    return true;
  } catch {
    return Boolean(process.env.GH_TOKEN || process.env.GITHUB_TOKEN);
  }
}

function publishRelease({ tag, repo, version, assets, notesPath }) {
  if (!ghAvailable()) {
    fail('gh is not authenticated. Run `gh auth login` or set GH_TOKEN.');
  }
  // One release carries both editions, so the title names the product line,
  // not one installer's productName.
  const title = `H-PDF ${version}`;
  let exists = false;
  try {
    capture('gh', ['release', 'view', tag, '--repo', repo]);
    exists = true;
  } catch {
    // No release for this tag yet.
  }

  if (exists) {
    run('gh', [
      'release',
      'upload',
      tag,
      ...assets,
      '--repo',
      repo,
      '--clobber',
    ]);
    run('gh', [
      'release',
      'edit',
      tag,
      '--repo',
      repo,
      '--title',
      title,
      '--notes-file',
      notesPath,
      '--latest',
    ]);
  } else {
    run('gh', [
      'release',
      'create',
      tag,
      ...assets,
      '--repo',
      repo,
      '--target',
      'main',
      '--title',
      title,
      '--notes-file',
      notesPath,
      '--latest',
    ]);
  }
  console.log(`🎉 https://github.com/${repo}/releases/tag/${tag}`);
}

function main() {
  if (!['patch', 'minor', 'major'].includes(type)) {
    fail(`Invalid release type "${type}". Use patch, minor or major.`);
  }

  assertCleanTree();

  // The release script pushes HEAD to main. Running it from the lite branch
  // (which shares this remote) would publish that branch's code as main.
  if (!flags.has('--no-push')) {
    const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
    if (branch !== 'main') {
      fail(
        `Refusing to publish a release from "${branch}". Switch to main, or use --no-push to only commit locally.`
      );
    }
    if (!flags.has('--no-github') && !ghAvailable()) {
      fail(
        'gh is not authenticated. Run `gh auth login` or set GH_TOKEN before bumping the version.'
      );
    }
  }

  const current = readAppVersion();
  // `--skip-build` republishes the build already in release/: it keeps the
  // current version (bumping first would look for files that do not exist) and
  // makes no commit, because nothing changed.
  const reuseBuild = flags.has('--skip-build');
  const version = reuseBuild ? current : nextVersion(current, type);
  const tag = `v${version}`;

  const pkg = readJson('package.json');
  const builder = readJson('electron-builder.json');
  const productName = builder.productName;
  if (!productName) fail('electron-builder.json has no productName.');
  if (pkg.version !== readJson('desktop/package.json').version) {
    // setAppVersion below fixes it; this is only a hint for a dirty checkout.
    console.log('ℹ️  Root and desktop versions differed; syncing them now.');
  }

  if (reuseBuild) {
    console.log(
      `♻️  --skip-build: republishing ${productName} ${version} from release/ (no version bump).`
    );
  } else {
    console.log(`🚀 ${productName} ${current} → ${version} (${type})`);
  }

  // Both editions ship in one release. `--no-lite` exists for an emergency
  // rebuild only; RELEASE.md says so.
  const lite = flags.has('--no-lite') ? null : openLiteEdition();

  let committed = false;
  let liteCommitted = false;
  let litePushed = false;
  try {
    if (!reuseBuild) {
      setAppVersion(version, { bumpChartVersion: true });
    }
    // Always check: a repo whose version files already disagree must not ship.
    const check = checkVersions();
    if (check.mismatches.length > 0) {
      fail(`Version check failed: ${JSON.stringify(check.mismatches)}`);
    }

    if (!flags.has('--skip-tests')) {
      console.log('🧪 Typecheck...');
      runShell('npx tsc --noEmit');
      console.log('🧪 Tests...');
      runShell('npm run test:run');
    }

    if (!reuseBuild) {
      console.log('🔨 Building the Full Windows installers...');
      runShell('npm run desktop:dist');
    }

    const installers = releaseArtifacts(root, productName, version);

    let liteInstallers = [];
    if (lite) {
      if (reuseBuild) lite.assertReady(version);
      if (!reuseBuild) lite.bumpTo(version);
      if (!reuseBuild) lite.build();
      liteInstallers = releaseArtifacts(lite.dir, lite.productName, version);
      if (!reuseBuild) {
        lite.commit(version);
        liteCommitted = true;
      }
    }

    if (!reuseBuild) {
      run('git', ['add', ...RELEASE_FILES]);
      run('git', ['commit', '-m', `Release v${version}`]);
      committed = true;
      console.log(`💾 Committed version ${version}`);
    }

    const source = makeSourceArchive(root, productName, version);
    const liteSource = lite
      ? makeSourceArchive(lite.dir, lite.productName, version)
      : null;

    const assets = [
      ...installers,
      source,
      ...liteInstallers,
      ...(liteSource ? [liteSource] : []),
    ];
    const sums = makeChecksums(version, assets);
    const notesPath = join(
      root,
      'release',
      `RELEASE_NOTES-H-PDF-${version}.md`
    );

    let repo = 'OWNER/REPO';
    try {
      repo = githubRepo();
    } catch {
      // --no-push can still package the source archive without a remote.
    }

    writeFileSync(
      notesPath,
      buildReleaseNotes({
        version,
        tag,
        repo,
        editions: [
          {
            productName,
            label:
              'Bản đầy đủ (Full) — kèm sẵn PyMuPDF, Ghostscript, LibreOffice, OCR và CoherentPDF',
            files: installers.map((file) => basename(file)),
            source: basename(source),
          },
          ...(lite && liteSource
            ? [
                {
                  productName: lite.productName,
                  label: 'Bản gọn (Lite) — không kèm bộ xử lý nặng',
                  files: liteInstallers.map((file) => basename(file)),
                  source: basename(liteSource),
                },
              ]
            : []),
        ],
        checksums: sums.text,
      })
    );

    if (flags.has('--no-push')) {
      console.log('⏭️  --no-push: stopped before pushing.');
      return;
    }
    if (repo === 'OWNER/REPO') {
      fail('No GitHub repository found. Add an origin remote first.');
    }

    console.log(`📤 Pushing to ${repo}...`);
    run('git', ['push', remoteName, `HEAD:main`]);
    if (lite) {
      console.log('📤 Pushing the Lite branch...');
      lite.push();
      litePushed = true;
    }

    if (flags.has('--no-github')) {
      console.log('⏭️  --no-github: pushed without creating a release.');
      return;
    }

    publishRelease({
      tag,
      repo,
      version,
      assets: [...assets, sums.path],
      notesPath,
    });
  } catch (error) {
    // Roll back only what this run changed. With --skip-build nothing was
    // bumped, so restoring would discard edits the run never made.
    if (!reuseBuild && !committed) restoreVersionFiles();
    if (lite && !reuseBuild) {
      if (litePushed) {
        // The commit is already on the remote: rewinding the local branch
        // would make the next push a non-fast-forward. Keep it; a retry
        // reuses it (see commit()).
        console.warn(
          '⚠️  Lite branch was already pushed: keeping its release commit. Fix the failure and run again.'
        );
      } else if (liteCommitted) {
        lite.resetToBase();
      } else {
        lite.restore();
      }
    }
    throw error;
  }
}

try {
  main();
} catch (error) {
  console.error(`❌ ${error.message}`);
  process.exitCode = 1;
}
