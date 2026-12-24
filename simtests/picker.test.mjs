import test from 'node:test';
import assert from 'node:assert/strict';
import { journeys } from '../web/journeys.mjs';
import { picker, scenarioTitle } from '../web/scenarios.mjs';

test('four single sends stay one tap away, with every other journey and repeated tests in More', (t) => {
  const previous = globalThis.document;
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const series = { checked: false };
  const ids = (html) => Array.from(html.matchAll(/data-story="([^"]+)"/g), (match) => match[1]);
  let markup, buttons;
  const body = { querySelectorAll: () => buttons };
  globalThis.document = { getElementById: (id) => ({ body, 'case-series': series })[id] };
  const runs = [];
  picker({
    open(title, html) {
      markup = html;
      buttons = ids(html).map((story) => ({ dataset: { story } }));
    },
    icons() {},
    start: (...args) => runs.push(args),
  });
  const [quick, extra] = markup.split('<details>');
  assert.deepEqual(ids(quick), ['stages', 'gate', 'day', 'lone']);
  assert.doesNotMatch(quick, /<input|<select|case-log/);
  assert.match(extra, /id="case-series"/);
  assert.deepEqual(ids(markup).sort(), journeys.map(([key]) => key).sort());
  for (const [key] of journeys) {
    assert.ok(markup.includes(`data-story="${key}"><span>${scenarioTitle(key)}<`), key);
  }
  buttons[0].onclick();
  series.checked = true;
  buttons.find((b) => b.dataset.story === 'cars').onclick();
  assert.deepEqual(runs, [
    ['stages', false],
    ['cars', true],
  ]);
});
