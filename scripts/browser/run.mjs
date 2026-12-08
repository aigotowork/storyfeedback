// Runs the browser checks (scripts/browser/checks/check-*.mjs) against a throwaway Storybook.
//
//   pnpm check:browser                 # every check
//   pnpm check:browser threads views   # only checks whose file name contains one of the words
//
// It starts `storybook dev` with scripts/browser/storybook (the addon loaded from src/, the example
// stories plus scripts/browser/fixtures) on $PORT (default 6190), with collections in .sb-checks/collections, a
// git-ignored folder it empties before and deletes after the run ($CHECK_WORK_DIR to use another
// folder, e.g. when two runs share a checkout; give each its own $PORT too). It never reads or writes
// .storybook/collections. Needs an installed Google Chrome ($CHROME to override its path).
//
// The hot-reload check mutates CommentTargets.stories.tsx. Snapshot its current contents before
// that check so a deleted fixture can be recovered after a timeout without consulting Git or
// overwriting an edited file. Existing deletions before a run are left alone.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const CHECK_DIR = fileURLToPath(new URL('./checks/', import.meta.url));
const PORT = Number(process.env.PORT ?? 6190);
const SB = `http://127.0.0.1:${PORT}`;
const WORK_DIR = process.env.CHECK_WORK_DIR ? resolve(process.env.CHECK_WORK_DIR) : join(ROOT, '.sb-checks');
const COLLECTION_DIR = join(WORK_DIR, 'collections');
const filters = process.argv.slice(2);
/** A check still running after this long is killed (SIGKILL). */
const CHECK_TIMEOUT = Number(process.env.CHECK_TIMEOUT_MS ?? 10 * 60_000);

let fixtureSnapshot;
/** Restore only this run's missing fixture; exclusive creation never overwrites edits. */
function restoreFixtures() {
  if (!fixtureSnapshot) return;
  const { file, contents } = fixtureSnapshot;
  try {
    writeFileSync(file, contents, { flag: 'wx' });
    console.log(`Restored missing fixture ${fileURLToPath(file)} from this run's snapshot`);
  } catch (error) {
    if (error.code !== 'EEXIST') {
      console.error(`Could not restore browser fixture: ${error.message}`);
      process.exitCode = 1;
    }
  }
  fixtureSnapshot = undefined;
}

const checks = readdirSync(CHECK_DIR)
  .filter((name) => /^check-(collection-.+|story-frame)\.mjs$/.test(name))
  .filter((name) => filters.length === 0 || filters.some((word) => name.includes(word)))
  .sort();
if (checks.length === 0) {
  console.error(`No check matches ${filters.join(', ')}`);
  process.exit(1);
}
const OUT = mkdtempSync(join(tmpdir(), 'storyfeedback-checks-'));

await new Promise((resolve, reject) => {
  const probe = createServer();
  probe.once('error', () => reject(new Error(`Port ${PORT} is in use; set PORT to a free one`)));
  probe.listen(PORT, '127.0.0.1', () => probe.close(resolve));
});

rmSync(WORK_DIR, { recursive: true, force: true });
mkdirSync(COLLECTION_DIR, { recursive: true });

console.log(`Starting Storybook on ${SB} (collections in ${COLLECTION_DIR})…`);
const server = spawn(
  join(ROOT, 'node_modules/.bin/storybook'),
  ['dev', '-p', String(PORT), '--host', '127.0.0.1', '-c', 'scripts/browser/storybook', '--ci', '--quiet'],
  {
    cwd: ROOT,
    detached: true,
    env: { ...process.env, STORYFEEDBACK_CHECK_COLLECTION_DIR: COLLECTION_DIR },
    stdio: ['ignore', 'pipe', 'pipe'],
  },
);
let serverLog = '';
server.stdout.on('data', (chunk) => (serverLog += chunk));
server.stderr.on('data', (chunk) => (serverLog += chunk));

let stopped = false;
function stopServer() {
  if (stopped) return;
  stopped = true;
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {
    // already gone
  }
  rmSync(WORK_DIR, { recursive: true, force: true });
}
process.on('exit', () => {
  stopServer();
  restoreFixtures();
});
for (const [signal, number] of [
  ['SIGINT', 2],
  ['SIGTERM', 15],
  ['SIGHUP', 1],
]) {
  process.on(signal, () => process.exit(128 + number));
}

const results = [];
try {
  const deadline = Date.now() + 180_000;
  for (;;) {
    if (server.exitCode !== null) throw new Error(`Storybook exited early:\n${serverLog}`);
    try {
      if ((await fetch(`${SB}/index.json`)).ok) break;
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline) throw new Error(`Storybook did not start within 3 minutes:\n${serverLog}`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  for (const name of checks) {
    console.log(`\n=== ${name}`);
    if (name === 'check-collection-comments-reload.mjs') {
      const file = new URL('./fixtures/CommentTargets.stories.tsx', import.meta.url);
      fixtureSnapshot = { file, contents: readFileSync(file) };
    }
    const started = Date.now();
    const code = await new Promise((resolve) => {
      const child = spawn(process.execPath, [join(CHECK_DIR, name)], {
        cwd: ROOT,
        env: { ...process.env, SB, COLLECTION_DIR, OUT },
        stdio: 'inherit',
      });
      const timer = setTimeout(() => child.kill('SIGKILL'), CHECK_TIMEOUT);
      child.on('exit', (exitCode) => {
        clearTimeout(timer);
        restoreFixtures();
        resolve(exitCode ?? 1);
      });
    });
    results.push({ name, ok: code === 0, seconds: Math.round((Date.now() - started) / 1000) });
  }
} finally {
  stopServer();
}

console.log('\n=== Summary');
for (const { name, ok, seconds } of results) console.log(`  ${ok ? 'pass' : 'FAIL'}  ${name} (${seconds}s)`);
console.log(`Screenshots and other output: ${OUT}`);
const failed = results.filter((result) => !result.ok).length;
console.log(failed ? `\n${failed} of ${results.length} checks failed` : `\nall ${results.length} checks passed`);
process.exitCode = failed ? 1 : 0;
