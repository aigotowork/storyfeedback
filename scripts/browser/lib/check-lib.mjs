// Shared helpers for the browser checks: launching the installed Chrome through playwright-core (a
// dev dependency), and reporting results. Run the checks with `pnpm check:browser`
// (scripts/browser/run.mjs), which starts a throwaway Storybook with its own config and
// collection folder and sets $SB and $COLLECTION_DIR for each check.
import { chromium } from 'playwright-core';

export const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const SB = process.env.SB ?? 'http://127.0.0.1:6160';

let failures = 0;
export function check(name, ok, detail) {
  if (ok) console.log(`  ok   ${name}`);
  else {
    failures += 1;
    console.log(`  FAIL ${name}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
  }
}
export function done() {
  console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
  process.exitCode = failures ? 1 : 0;
}

export async function launch({ headless = true, dpr = 2, colorScheme = 'light', width = 1400, height = 900 } = {}) {
  const browser = await chromium.launch({ executablePath: CHROME, headless });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, colorScheme });
  // A missing optional Desktop bridge is a normal browser environment. Return its
  // unavailable response rather than generating connection-refused console noise.
  await context.route(/^http:\/\/127\.0\.0\.1:(47391|58137|61943)\/v1\/composer\/probe$/, (route) =>
    route.fulfill({
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        bridge: 'opencode-composer-bridge',
        version: 1,
        available: false,
        reason: 'composer_unavailable',
      }),
    }),
  );
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  return { browser, context, page, errors };
}
