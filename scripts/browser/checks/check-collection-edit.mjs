// Removing and moving stories on the collection page:
// - the remove button in a frame's header removes the story from the file; Undo puts it back where it was;
// - dragging a story's grip moves it on the canvas and saves where it is; the grip's arrow keys move it;
// - no story reloads when one is moved or removed and put back (its iframe stays the same document).
// Run with `pnpm check:browser collection-edit`.
import {
  boxInPage,
  check,
  COLLECTION_URL,
  done,
  itemIds,
  launch,
  readCollection,
  shownIds,
  waitForCollection,
  waitForIds,
  writeCollection,
} from '../lib/collection-lib.mjs';

await writeCollection({ view: 'grid' });
const { browser, page, errors } = await launch({ dpr: 1, width: 1440, height: 900 });
await page.goto(COLLECTION_URL);
await waitForCollection(page, 4);
const preview = page.frameLocator('#storybook-preview-iframe');

// Remove, then Undo.
await preview.locator('[data-storyfeedback-item="item-1"] [data-story-frame] button[aria-label="Remove"]').click();
await page.waitForTimeout(800);
check(
  'the remove button takes the story out of the file',
  JSON.stringify(itemIds()) === '["item-0","item-2","item-3"]',
  itemIds(),
);
check('… and off the page', (await shownIds(page)).join() === 'item-0,item-2,item-3', await shownIds(page));
const undo = preview.locator('[data-storyfeedback-notice-action]');
check('a notice offers Undo', (await undo.textContent()) === 'Undo');
await undo.click();
await page.waitForTimeout(800);
check(
  'Undo puts it back in the same place',
  JSON.stringify(itemIds()) === '["item-0","item-1","item-2","item-3"]',
  itemIds(),
);
await waitForIds(page, ['item-0', 'item-1', 'item-2', 'item-3'], 5000).catch(() => undefined);
check(
  '… on the page too',
  (await shownIds(page)).sort().join() === 'item-0,item-1,item-2,item-3',
  await shownIds(page),
);
await waitForCollection(page, 4);

/** Marks each loaded story iframe's window, to tell later whether it was reloaded. */
const mark = () =>
  page.evaluate(() => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
    for (const item of doc.querySelectorAll('[data-storyfeedback-item]')) {
      const win = item.querySelector('iframe')?.contentWindow;
      if (win) win.__storyfeedbackMark = item.getAttribute('data-storyfeedback-item');
    }
  });
const marked = () =>
  page.evaluate(() => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
    return Object.fromEntries(
      [...doc.querySelectorAll('[data-storyfeedback-item]')].map((item) => [
        item.getAttribute('data-storyfeedback-item'),
        item.querySelector('iframe')?.contentWindow?.__storyfeedbackMark ?? null,
      ]),
    );
  });

/** Presses item `id`'s grip and drags it by (dx, dy) screen px. */
async function dragGrip(id, dx, dy) {
  const grip = await boxInPage(page, `[data-storyfeedback-item="${id}"] [data-storyfeedback-item-grip]`);
  const from = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
  await page.keyboard.down('Alt');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 4 });
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await page.waitForTimeout(800);
}
const shownPosition = (id) =>
  page.evaluate(
    (itemId) =>
      document
        .querySelector('#storybook-preview-iframe')
        .contentDocument.querySelector(`[data-storyfeedback-item="${itemId}"]`)
        ?.getAttribute('data-storyfeedback-position'),
    id,
  );
const zoom = () =>
  page.evaluate(() =>
    Number(
      document
        .querySelector('#storybook-preview-iframe')
        .contentDocument.querySelector('[data-storyfeedback-zoom-level]')
        ?.getAttribute('data-storyfeedback-zoom-level'),
    ),
  );

await page.waitForTimeout(1500);
await mark();
const before = await marked();
const [x0, y0] = (await shownPosition('item-3')).split(',').map(Number);
const scale = await zoom();
await dragGrip('item-3', 100, 60);
const savedAt = readCollection().items.find((item) => item.id === 'item-3').position;
check(
  'dragging a grip moves the story on the canvas and saves where it is',
  savedAt && Math.abs(savedAt.x - (x0 + 100 / scale)) <= 1 && Math.abs(savedAt.y - (y0 + 60 / scale)) <= 1,
  { savedAt, x0, y0, scale },
);
check('… the list order is unchanged', itemIds().join() === 'item-0,item-1,item-2,item-3', itemIds());
const kept = await marked();
check(
  '… and no story reloaded',
  Object.entries(before).every(([id, value]) => value === null || kept[id] === value),
  { before, after: kept },
);

// Keyboard: the grip's arrow keys.
await preview.locator('[data-storyfeedback-item="item-0"] [data-storyfeedback-item-grip]').focus();
const start = readCollection().items.find((item) => item.id === 'item-0').position;
await page.keyboard.press('ArrowRight');
await page.keyboard.press('Shift+ArrowDown');
await page.waitForTimeout(800);
const nudged = readCollection().items.find((item) => item.id === 'item-0').position;
check(
  'the arrow keys on a grip move the story (Shift: larger steps)',
  nudged.x === start.x + 10 && nudged.y === start.y + 50,
  {
    start,
    nudged,
  },
);
const focused = await page.evaluate(
  () =>
    document
      .querySelector('#storybook-preview-iframe')
      .contentDocument.activeElement?.closest('[data-storyfeedback-item]')
      ?.getAttribute('data-storyfeedback-item') ?? null,
);
check('… and the grip keeps focus', focused === 'item-0', focused);
const still = await marked();
check(
  'no story reloaded while moving',
  Object.entries(before).every(([id, value]) => value === null || still[id] === value),
  { before, after: still },
);

check('no page errors', errors.length === 0, errors);
await browser.close();
done();
