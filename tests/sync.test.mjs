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
  // Like Google's CSV export, a missing tab answers with the first tab.
  const sh = backend.sheets.get(name) || [...backend.sheets.values()][0];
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

test('results are written per day automatically; undo only reverts result changes', async () => {
  await S.pull();
  assert.deepEqual(S.getState().roster, ['Rick', 'Leo', 'Linh', 'Nate', 'Doug']);

  for (const p of ['Rick', 'Leo', 'Linh', 'Nate', 'Doug']) S.togglePlayer(p);
  S.reshuffle();
  assert.equal(S.canUndo(), false, 'check-ins and shuffles are not undoable');
  S.win(0);
  S.win(1);
  S.win(0);
  await settle();
  assert.equal(S.getSync().status, 'idle');
  assert.equal(matchRows(today()).length, 3);
  assert.ok(
    matchRows(today()).every((r) => r[1] === today()),
    'rows are keyed by date',
  );
  assert.equal(backend.sheets.has('Days'), false, 'the app totals days itself, so no Days tab is written');

  const remote = backend.get().state.data;
  assert.equal(remote.log[today()].length, 3);
  assert.equal(remote.undo.length, 3, 'only results are on the undo stack');
  assert.equal(remote.redo.length, 0, 'a new result clears redo');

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
  assert.equal(S.dayHistory().at(-1), third, 'redo puts the result back');
  assert.equal(S.canRedo(), false);
  assert.equal(S.getState().live.match, afterToggle, 'redo restores the court from before the undo');
  S.undo();
  assert.equal(S.dayHistory().length, 2);
  await settle();
  assert.equal(matchRows(today()).length, 2);
  assert.equal(backend.get().state.data.redo.length, 1);

  const first = S.dayHistory()[0];
  S.setWinner(today(), 0, 1 - first.win);
  await settle();
  assert.equal(matchRows(today())[0][7], first.sides[1 - first.win].join('+'), 'winner edited in the sheet');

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
  assert.deepEqual(backend.get().matchDates, [today()]);
});

test('a newer state saved by another device wins over a stale write', async () => {
  const theirs = { log: S.getState().log, live: { present: ['Nate', 'Doug'], match: null }, undo: [] };
  backend.post({ action: 'saveState', updatedAt: Date.now() + 60_000, state: theirs });
  S.togglePlayer('Rick');
  await settle();
  assert.deepEqual(S.getState().live.present, ['Nate', 'Doug']);
});

test('roster edits are written to the Players tab', async () => {
  S.setRoster([...S.getState().roster, 'Guest']);
  await settle();
  assert.deepEqual(
    rows('Players').map((r) => r[0]),
    ['Rick', 'Leo', 'Linh', 'Nate', 'Doug', 'Guest'],
  );
});

test('appending grows the grid instead of failing past the last row', () => {
  const sh = backend.sheets.get('Matches');
  sh.maxRows = sh.getLastRow();
  const res = backend.post({
    action: 'stamp',
    session: 'grow',
    matches: [['2026-10-22', 'grow', 1, '2v2', 'A+B', 'C+D', '', 'A+B', '', '10:00']],
  });
  assert.equal(res.ok, true);
  assert.equal(rows('Matches').at(-1)[1], 'grow');
});

test('data saved by the previous version moves into the per-day log', async () => {
  const history = [
    {
      sides: [
        ['A', 'B'],
        ['C', 'D'],
      ],
      out: [],
      win: 0,
      t: 1,
    },
  ];
  const v1 = {
    roster: ['A', 'B', 'C', 'D'],
    session: { id: 'x', date: '2026-10-05', present: ['A', 'B', 'C', 'D'], seen: [], match: null, history },
    undo: [{ s: {}, h: 0 }],
    updatedAt: 1,
    pending: [],
    dirty: false,
  };
  mem.set('rb.state.v1', JSON.stringify(v1));
  const S1 = await import('../js/store.js?v1');
  const st = S1.getState();
  assert.deepEqual(st.log, { '2026-10-05': history });
  assert.deepEqual(st.live.present, ['A', 'B', 'C', 'D']);
  assert.equal(st.live.day, null);
  assert.equal(S1.rollDay('2026-11-26'), false, 'a saved lineup with no day is dated without a reshuffle');
  assert.equal(S1.getState().live.day, '2026-11-26');
  assert.equal(S1.getState().live.match, null);
  assert.deepEqual(st.undo, []);
  assert.deepEqual(
    S1.allDays().map((d) => [d.date, d.matches]),
    [['2026-10-05', 1]],
  );
  await S1.flush();
  assert.equal(matchRows('2026-10-05').length, 1, 'the unstamped v1 day is written to the sheet');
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

const doubles = (t) => ({
  sides: [
    ['Rick', 'Nate'],
    ['Leo', 'Linh'],
  ],
  out: [],
  win: 0,
  t,
});

test('a lineup save sends a result this phone has not pulled', async () => {
  await settle();
  const date = '2026-08-15';
  const history = [doubles(Date.parse('2026-12-02T00:19:57.720Z'))];
  backend.post({ action: 'stamp', session: date, matches: L.matchRows(date, history) });
  const remote = backend.get().state;
  backend.post({
    action: 'saveState',
    updatedAt: remote.updatedAt - 1,
    state: { ...remote.data, log: { ...remote.data.log, [date]: history } },
  });
  assert.equal(backend.get().state.data.log[date].length, 1);

  const orig = globalThis.fetch;
  const saves = [];
  globalThis.fetch = async (url, opts = {}) => {
    if (opts.method === 'POST') {
      const body = JSON.parse(opts.body);
      if (body.action === 'saveState') saves.push(body);
    }
    return orig(url, opts);
  };
  try {
    S.togglePlayer('Rick');
    await settle();
  } finally {
    globalThis.fetch = orig;
  }
  assert.ok(
    saves.some((body) => body.state.log[date]?.length === 1),
    'the save includes the doubles result this phone had not pulled',
  );
  const day = S.allDays().find((d) => d.date === date);
  const score = (name) => day.rows.find((r) => r.player === name).score;
  assert.equal(score('Rick'), TABLE.doubles.win);
  assert.equal(score('Nate'), TABLE.doubles.win);
  assert.equal(score('Leo'), TABLE.doubles.loss);
  assert.equal(score('Linh'), TABLE.doubles.loss);
  assert.equal(L.formatTimeET(S.dayHistory(date)[0].t, 'hhmm'), '19:19');
});

test('a newer lineup save keeps a doubles result that is still on the sheet', () => {
  const date = '2026-08-15';
  const remote = backend.get().state;
  const log = { ...remote.data.log };
  delete log[date];
  const res = backend.post({
    action: 'saveState',
    updatedAt: remote.updatedAt + 60_000,
    state: { ...remote.data, log, live: { present: ['Nate'], match: null, day: date } },
  });
  assert.equal(res.stale, true, 'the phone is told the result was kept');
  assert.equal(res.state.data.log[date].length, 1);
  assert.deepEqual(res.state.data.live.present, ['Nate']);
  assert.equal(L.playerStats(res.state.data.log[date], [], TABLE).Rick.score, TABLE.doubles.win);
  assert.equal(L.playerStats(res.state.data.log[date], [], TABLE).Leo.score, TABLE.doubles.loss);
});

test('unstamping a day lets the next save drop it', () => {
  const date = '2026-08-15';
  backend.post({ action: 'unstamp', session: date });
  const remote = backend.get().state;
  const log = { ...remote.data.log };
  delete log[date];
  const res = backend.post({
    action: 'saveState',
    updatedAt: remote.updatedAt + 60_000,
    state: { ...remote.data, log },
  });
  assert.equal(res.stale, undefined);
  assert.equal(backend.get().state.data.log[date], undefined);
});

test('a stale save still adds a result that is already on the sheet', () => {
  const date = '2026-08-16';
  const history = [{ sides: [['Rick'], ['Nate'], ['Leo']], out: [], win: 0, t: 1 }];
  backend.post({ action: 'stamp', session: date, matches: L.matchRows(date, history) });
  const remote = backend.get().state;
  const res = backend.post({
    action: 'saveState',
    updatedAt: remote.updatedAt - 1,
    state: { ...remote.data, log: { ...remote.data.log, [date]: history } },
  });
  assert.equal(res.stale, true);
  assert.equal(res.state.data.log[date][0].win, 0);
  const stats = L.playerStats(res.state.data.log[date], [], TABLE);
  assert.equal(stats.Rick.score, TABLE.triples.win);
  assert.equal(stats.Nate.score, TABLE.triples.loss);
  assert.equal(stats.Leo.score, TABLE.triples.loss);
});

test('the app scores from the Scoring tab when the script omits it', async () => {
  const sh = backend.sheets.get('Scoring');
  const values = sh.getRange(1, 1, sh.getLastRow(), 3).getValues();
  const row = values.findIndex((r) => String(r[0]).toLowerCase() === 'triples');
  assert.ok(row > 0);
  sh.getRange(row + 1, 2).setValue(10);
  sh.getRange(row + 1, 3).setValue(-5);
  assert.equal(backend.get().score.triples.win, 10);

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
  const day = S.allDays().find((d) => d.date === '2026-08-16');
  const score = (name) => day.rows.find((r) => r.player === name).score;
  assert.equal(score('Rick'), 10);
  assert.equal(score('Nate'), -5);
  assert.equal(score('Leo'), -5);
});

test('a script deployed before matchDates still tells the app which days the sheet has', async () => {
  const date = '2026-08-17';
  const history = [doubles(5)];
  backend.post({ action: 'stamp', session: date, matches: L.matchRows(date, history) });
  const remote = backend.get().state;
  backend.post({
    action: 'saveState',
    updatedAt: remote.updatedAt - 1,
    state: { ...remote.data, log: { ...remote.data.log, [date]: history } },
  });
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const res = await orig(url, opts);
    if (String(url).includes('sheet=')) return res;
    const json = await res.json();
    if (json.matchDates) {
      json.days = json.matchDates.map((d) => ({ date: d, session: d, player: 'Rick' }));
      delete json.matchDates;
    }
    return { ok: true, status: 200, json: async () => json };
  };
  try {
    S.togglePlayer('Linh');
    await settle();
  } finally {
    globalThis.fetch = orig;
  }
  assert.equal(S.dayHistory(date).length, 1, 'the result this phone had not pulled is kept');
});

test('a Score tab from before the rename becomes Scoring and keeps its numbers', async () => {
  const old = loadAppsScript();
  old.get();
  const sh = old.sheets.get('Scoring');
  sh.getRange(2, 2).setValue(7);
  sh.setName('Score');
  assert.equal(old.sheets.has('Scoring'), false);
  assert.equal(old.get().score.triples.win, 7);
  assert.deepEqual([...old.sheets.keys()].filter((n) => n.startsWith('Scor')), ['Scoring']);

  // Until the script is redeployed the tab is still Score, and the page reads it under that name.
  const sheet = backend.sheets.get('Scoring');
  sheet.setName('Score');
  sheet.getRange(3, 2).setValue(9);
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    if (String(url).includes('sheet=')) return orig(url, opts);
    return { ok: true, status: 200, json: async () => ({ ok: true, state: { updatedAt: 0, data: null }, roster: [] }) };
  };
  try {
    await S.pull();
    assert.equal(backend.sheets.has('Scoring'), false);
    assert.equal(S.getState().score.singles.win, 9);
  } finally {
    globalThis.fetch = orig;
    sheet.getRange(3, 2).setValue(3);
    sheet.setName('Scoring');
  }
});

test('the restaurant list lives on the Restaurants tab', async () => {
  await S.pull();
  await settle();
  const names = () => rows('Restaurants').map((r) => r[0]);
  assert.deepEqual(names(), L.DEFAULT_RESTAURANTS.map((r) => r.name), 'an empty tab is filled with the defaults');
  assert.deepEqual(rows('Restaurants')[2].slice(0, 4), [
    'Old Bukhara',
    'Uzbek',
    'Without Doug, Nate',
    '606 Kinderkamack Rd, River Edge, NJ 07661',
  ]);
  assert.equal(backend.get().state.data.restaurants, undefined, 'the saved state no longer carries the list');

  S.setRestaurants(L.withRestaurant(L.withoutRestaurant(S.restaurants(), 'Lulu'), { name: 'Pho Place', address: '1 A St' }));
  await settle();
  assert.equal(names().includes('Lulu'), false);
  assert.deepEqual(rows('Restaurants').at(-1).slice(0, 4), ['Pho Place', '', '', '1 A St']);

  // An edit made in the sheet is what every phone shows after its next sync.
  const sh = backend.sheets.get('Restaurants');
  sh.getRange(2, 1, 1, 4).setValues([['Taco Truck', 'Mexican', 'Without Rick', '']]);
  await S.pull();
  assert.deepEqual(S.restaurants()[0], { name: 'Taco Truck', cuisine: 'Mexican', preferences: 'Without Rick' });
});

test('a script from before the Restaurants tab leaves the list on the phone', async () => {
  const before = rows('Restaurants').length;
  const orig = globalThis.fetch;
  const posts = [];
  globalThis.fetch = async (url, opts = {}) => {
    if (opts.method === 'POST') posts.push(JSON.parse(opts.body).action);
    const res = await orig(url, opts);
    if (String(url).includes('sheet=') || opts.method === 'POST') return res;
    const json = await res.json();
    delete json.restaurants;
    return { ok: true, status: 200, json: async () => json };
  };
  mem.delete('rb.state.v1');
  try {
    const S2 = await import('../js/store.js?old-script');
    await S2.pull();
    assert.deepEqual(S2.restaurants(), L.cleanRestaurants(L.DEFAULT_RESTAURANTS));
    S2.setRestaurants(L.withoutRestaurant(S2.restaurants(), 'ReBar'));
    await new Promise((r) => setTimeout(r, 450));
    await S2.flush();
    assert.equal(S2.restaurants().some((r) => r.name === 'ReBar'), false, 'the edit is kept on this phone');
    assert.equal(posts.includes('restaurants'), false, 'nothing the old script does not know is sent');
    assert.equal(S2.getSync().status, 'idle');
  } finally {
    globalThis.fetch = orig;
  }
  assert.equal(rows('Restaurants').length, before);
});

test('the cleanup leaves the five tabs and keeps their rows', () => {
  const old = loadAppsScript();
  old.post({ action: 'stamp', session: '2026-08-01', matches: L.matchRows('2026-08-01', [doubles(1)]) });
  old.get();
  const ss = old.sheets;
  ss.get('Scoring').getRange(2, 2).setValue(7);
  ss.get('Scoring').setName('Score');
  for (const name of ['Days', 'Monthly', 'Yearly', 'Scratch']) {
    ss.set(name, Object.assign(Object.create(Object.getPrototypeOf(ss.get('Matches'))), { name, data: [['x']], maxRows: 10 }));
  }
  assert.deepEqual([...old.simplify()].sort(), ['Days', 'Monthly', 'Scratch', 'Yearly']);
  assert.deepEqual([...ss.keys()].sort(), ['Matches', 'Players', 'Restaurants', 'Scoring', 'State']);
  const after = old.get();
  assert.equal(after.score.triples.win, 7, 'the point table keeps its numbers under the new name');
  assert.deepEqual(after.matchDates, ['2026-08-01']);
});
