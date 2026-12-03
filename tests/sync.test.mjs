import test from 'node:test';
import assert from 'node:assert/strict';
import { loadAppsScript } from './fake-apps-script.mjs';
import * as L from '../js/logic.js';

const TABLE = {
  triples: { win: 4, loss: -2 },
  singles: { win: 3, loss: -3 },
  doubles: { win: 2, loss: -2 },
};

const API = 'https://script.google.com/macros/s/fake/exec';
const backend = loadAppsScript();
let online = true;

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
};
globalThis.location = { search: `?api=${encodeURIComponent(API)}`, pathname: '/' };
globalThis.history = { replaceState() {} };
globalThis.document = { addEventListener() {}, visibilityState: 'visible' };
globalThis.addEventListener = () => {};
const tabCsv = (name) => {
  const sh = backend.sheets.get(name);
  if (!sh || sh.getLastRow() < 2) return '';
  return sh
    .getRange(1, 1, sh.getLastRow(), 3)
    .getValues()
    .map((row) => row.map((cell) => JSON.stringify(String(cell))).join(','))
    .join('\n');
};

globalThis.fetch = async (url, opts = {}) => {
  if (!online) throw new TypeError('Failed to fetch');
  const target = String(url);
  const tab = target.match(/[?&]sheet=(\w+)/)?.[1];
  if (tab) return { ok: true, status: 200, text: async () => tabCsv(tab) };
  assert.ok(target.startsWith(API));
  const json = opts.method === 'POST' ? backend.post(JSON.parse(opts.body)) : backend.get();
  return { ok: true, status: 200, json: async () => json };
};

const S = await import('../js/store.js');
const settle = async () => {
  await new Promise((r) => setTimeout(r, 450));
  await S.flush();
};
const rows = (tab) =>
  backend.sheets
    .get(tab)
    .data.slice(1)
    .filter((r) => r.some((v) => v !== ''));

const today = () => S.getViewDate();
const matchRows = (date) => rows('Matches').filter((r) => r[0] === date);
const doubles = (t) => ({
  sides: [
    ['Rick', 'Nate'],
    ['Leo', 'Linh'],
  ],
  out: [],
  win: 0,
  t,
});

test('results are written per day automatically; undo only reverts result changes', async () => {
  await S.pull();
  assert.deepEqual(S.getState().roster, ['Doug', 'Leo', 'Linh', 'Nate', 'Rick']);

  for (const p of ['Rick', 'Leo', 'Linh', 'Nate', 'Doug']) S.togglePlayer(p);
  S.reshuffle();
  assert.equal(S.canUndo(), false, 'check-ins and shuffles are not undoable');
  S.win(0);
  S.win(1);
  S.win(0);
  await settle();
  assert.equal(S.getSync().status, 'idle');
  assert.equal(matchRows(today()).length, 3);
  assert.deepEqual([...backend.sheets.keys()].sort(), ['Matches', 'Players', 'Restaurants', 'Scoring', 'State']);
  const first = S.dayHistory()[0];
  assert.deepEqual(matchRows(today())[0], [
    today(),
    L.formatTimeET(first.t, 'hhmm'),
    first.sides[0].join('+'),
    first.sides[1].join('+'),
    '',
    `Side ${first.win + 1}`,
    first.out.join('+'),
  ]);

  const remote = backend.get();
  assert.equal(remote.matches.length, 3);
  assert.equal(remote.state.data.log, undefined, 'the results live on the Matches tab, not in the saved state');
  assert.equal(remote.state.data.undo.length, 3, 'only results are on the undo stack');
  assert.equal(remote.state.data.redo.length, 0, 'a new result clears redo');

  const lineup = S.getState().live.match;
  const third = S.dayHistory().at(-1);
  S.togglePlayer('Doug');
  const afterToggle = S.getState().live.match;
  S.undo();
  assert.equal(S.dayHistory().length, 2, 'undo reverts the last result');
  assert.equal(S.canRedo(), true, 'undo can be redone');
  assert.ok(S.getState().live.present.includes('Doug'), 'players in the restored lineup are back');
  assert.notEqual(S.getState().live.match, lineup);
  S.redo();
  assert.deepEqual(S.dayHistory().at(-1), third, 'redo puts the result back');
  assert.equal(S.canRedo(), false);
  assert.equal(S.getState().live.match, afterToggle, 'redo restores the court from before the undo');
  S.undo();
  assert.equal(S.dayHistory().length, 2);
  await settle();
  assert.equal(matchRows(today()).length, 2);
  assert.equal(backend.get().state.data.redo.length, 1);

  const flipped = S.dayHistory()[0];
  S.setWinner(today(), 0, 1 - flipped.win);
  await settle();
  assert.equal(matchRows(today())[0][5], `Side ${2 - flipped.win}`, 'winner edited in the sheet');

  S.deleteMatch(today(), 0);
  await settle();
  assert.equal(matchRows(today()).length, 1);
  S.undo();
  await settle();
  assert.equal(matchRows(today()).length, 2, 'undo brings a deleted result back');
});

test('results can be added to and edited on any past day', async () => {
  const past = '2026-11-01';
  S.setViewDate(past);
  assert.equal(S.getViewDate(), past);
  S.win(0);
  S.win(1);
  S.setViewDate(null);
  await settle();
  assert.equal(S.dayHistory(past).length, 2);
  assert.equal(matchRows(past).length, 2);
  assert.ok(S.allDays().some((d) => d.date === past && d.matches === 2));
  assert.equal(S.allDays()[0].date, today(), 'newest day first');

  S.deleteDays([past]);
  await settle();
  assert.equal(matchRows(past).length, 0);
  assert.equal(S.dayHistory(past).length, 0);

  while (S.canUndo()) S.undo();
  await settle();
  assert.equal(rows('Matches').length, 0, 'undoing every result clears the day from the sheet');
  assert.deepEqual(backend.get().state.data.undo, []);
});

test('works offline and catches up when the connection returns', async () => {
  online = false;
  S.win(0);
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(S.getSync().status, 'error');
  assert.equal(matchRows(today()).length, 0);

  online = true;
  await S.flush();
  assert.equal(S.getSync().status, 'idle');
  assert.equal(matchRows(today()).length, 1);
});

test('a newer lineup saved by another device wins over a stale write', async () => {
  backend.post({
    action: 'saveState',
    updatedAt: Date.now() + 60_000,
    state: { live: { present: ['Nate', 'Doug'], match: null }, undo: [], redo: [] },
  });
  S.togglePlayer('Rick');
  await settle();
  assert.deepEqual(S.getState().live.present, ['Nate', 'Doug']);
  assert.equal(S.dayHistory().length, 1, 'the results stay');
});

test('the results are whatever the Matches tab has', async () => {
  // Another phone records a day, and someone fixes a winner by hand in the sheet.
  const date = '2026-08-15';
  const history = [doubles(L.easternMs(date, '19:19')), { sides: [['Rick'], ['Nate'], ['Leo']], out: ['Doug'], win: 2, t: L.easternMs(date, '19:40') }];
  backend.post({ action: 'stamp', date, matches: L.matchRows(date, history) });
  await S.pull();
  assert.deepEqual(S.dayHistory(date), history, 'sides, winner, sat-outs, and time come back from the rows');
  const day = S.allDays().find((d) => d.date === date);
  const score = (name) => day.rows.find((r) => r.player === name).score;
  assert.equal(score('Rick'), TABLE.doubles.win + TABLE.triples.loss);
  assert.equal(score('Leo'), TABLE.doubles.loss + TABLE.triples.win);
  assert.equal(score('Linh'), TABLE.doubles.loss);
  assert.equal(day.rows.reduce((n, r) => n + r.score, 0), 0, 'every match sums to zero');

  const sh = backend.sheets.get('Matches');
  const at = sh.data.findIndex((r) => r[0] === date);
  sh.getRange(at + 1, 6).setValue('Side 2');
  await S.pull();
  assert.equal(S.dayHistory(date)[0].win, 1);
  assert.equal(S.allDays().find((d) => d.date === date).rows.find((r) => r.player === 'Leo').score, TABLE.doubles.win + TABLE.triples.win);

  // A result this phone has not finished sending is not replaced by an older copy of that day.
  online = false;
  S.setViewDate(date);
  S.deleteMatch(date, 1);
  S.setViewDate(null);
  online = true;
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    if (opts.method === 'POST') throw new TypeError('Failed to fetch');
    return orig(url, opts);
  };
  try {
    await S.pull();
    assert.equal(S.dayHistory(date).length, 1, 'the unsent delete is kept');
  } finally {
    globalThis.fetch = orig;
  }
  await settle();
  assert.equal(matchRows(date).length, 1);
});

test('roster edits are written to the Players tab', async () => {
  S.setRoster([...S.getState().roster, 'Guest']);
  await settle();
  assert.deepEqual(
    rows('Players').map((r) => r[0]),
    ['Doug', 'Leo', 'Linh', 'Nate', 'Rick', 'Guest'],
  );
});

test('appending grows the grid instead of failing past the last row', () => {
  const sh = backend.sheets.get('Matches');
  sh.maxRows = sh.getLastRow();
  const res = backend.post({
    action: 'stamp',
    date: '2026-10-22',
    matches: [['2026-10-22', '10:00', 'A+B', 'C+D', '', 'Side 1', '']],
  });
  assert.equal(res.ok, true);
  assert.equal(rows('Matches').at(-1)[0], '2026-10-22');
  backend.post({ action: 'unstamp', date: '2026-10-22' });
});

test('a new Eastern Time day deals the same players a fresh lineup', () => {
  const names = ['Rick', 'Leo', 'Linh', 'Nate'];
  for (const p of [...S.getState().live.present]) {
    if (!names.includes(p)) S.togglePlayer(p);
  }
  for (const p of names) {
    if (!S.getState().live.present.includes(p)) S.togglePlayer(p);
  }
  if (!S.dayHistory().length) S.win(0);
  assert.equal(S.getState().live.day, L.localDate());
  const present = [...S.getState().live.present];
  let seed = 9;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const fresh = L.planMatch(present, [], rng);
  seed = 9;
  assert.equal(S.rollDay('2099-04-02', rng), true);
  assert.equal(S.getState().live.day, '2099-04-02');
  assert.deepEqual([...S.getState().live.present], present);
  assert.deepEqual(S.getState().live.match.sides, fresh.sides);
  assert.deepEqual(S.getState().live.match.out, fresh.out);
  assert.equal(S.dayHistory().length > 0, true, "today's results stay put");
  assert.equal(S.rollDay('2099-04-02'), false);
});

test('the app scores from the Scoring tab when the script omits it', async () => {
  await settle();
  const sh = backend.sheets.get('Scoring');
  const values = sh.getRange(1, 1, sh.getLastRow(), 2).getValues();
  const row = values.findIndex((r) => String(r[0]).toLowerCase() === 'triples');
  assert.ok(row > 0);
  sh.getRange(row + 1, 2).setValue(10);
  assert.equal(backend.get().score.triples, 10);

  const orig = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const res = await orig(url, opts);
    if (String(url).includes('sheet=')) return res;
    const json = await res.json();
    delete json.score;
    return { ok: true, status: 200, json: async () => json };
  };
  try {
    await S.pull();
  } finally {
    globalThis.fetch = orig;
  }

  assert.deepEqual(S.getState().score, {
    triples: { win: 10, loss: -5 },
    singles: { win: 3, loss: -3 },
    doubles: { win: 2, loss: -2 },
  });
  const day = S.allDays().find((d) => d.date === '2026-08-15');
  assert.equal(day.rows.find((r) => r.player === 'Rick').score, TABLE.doubles.loss, 'the triple was deleted, the doubles loss stays');
});

test('the restaurant list lives on the Restaurants tab', async () => {
  await S.pull();
  await settle();
  const names = () => rows('Restaurants').map((r) => r[0]);
  assert.deepEqual(names(), L.DEFAULT_RESTAURANTS.map((r) => r.name), 'an empty tab is filled with the defaults');
  assert.deepEqual(rows('Restaurants')[2].slice(0, 4), [
    'Old Bukhara',
    'Uzbek',
    '-Doug, -Nate',
    '606 Kinderkamack Rd, River Edge, NJ 07661',
  ]);

  S.setRestaurants(L.withRestaurant(L.withoutRestaurant(S.restaurants(), 'Lulu'), { name: 'Pho Place', address: '1 A St' }));
  await settle();
  assert.equal(names().includes('Lulu'), false);
  assert.deepEqual(rows('Restaurants').at(-1).slice(0, 4), ['Pho Place', '', '', '1 A St']);

  // An edit made in the sheet is what every phone shows after its next sync.
  const sh = backend.sheets.get('Restaurants');
  sh.getRange(2, 1, 1, 4).setValues([['Taco Truck', 'Mexican', '-Rick', '']]);
  await S.pull();
  assert.deepEqual(S.restaurants()[0], { name: 'Taco Truck', cuisine: 'Mexican', preferences: '-Rick' });
});

test('with no script URL the app keeps results on the device', async () => {
  globalThis.location = { search: '', pathname: '/' };
  mem.delete('rb.state.v2');
  const before = rows('Matches').length;
  const S2 = await import('../js/store.js?local');
  assert.equal(S2.getSync().status, 'local');
  for (const p of ['Rick', 'Leo']) S2.togglePlayer(p);
  S2.win(0);
  await new Promise((r) => setTimeout(r, 450));
  await S2.flush();
  assert.equal(S2.dayHistory().length, 1);
  assert.equal(rows('Matches').length, before);
});
