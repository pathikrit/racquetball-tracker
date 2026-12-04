// The rules live in index.html, in the <script id="rules"> block. This file runs that block as it is.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const block = /<script id="rules">([\s\S]*?)<\/script>/.exec(page)[1];
const names = 'gameOf, parseMatches, pointTable, matchPoints, standings, awards, teamKey, split, plan, shuffled, objectors, dinner';
const { gameOf, parseMatches, pointTable, matchPoints, standings, awards, teamKey, split, plan, shuffled, objectors, dinner } =
  new Function(`${block}; return { ${names} };`)();

/** `A+B v C+D` as sides, and as a match that the side at `win` won. */
const sides = (text) => text.split(' v ').map((team) => team.split('+'));
const match = (text, win = 0) => ({ sides: sides(text), win, game: gameOf(sides(text)) });
const sameNames = (a, b) => assert.deepEqual([...a].sort(), [...b].sort());
const pairing = (teams) => teams.map(teamKey).sort().join(' v ');
/** A rule is checked many times over, with a different date wherever the draw itself has to vary. */
const often = (check) => Array.from({ length: 200 }, (_, run) => check(run));

// ---- Scoring ----

const TABLE = { Triples: 4, Singles: 3, Doubles: 2 };
// The sheet's Matches tab on 2026-12-01.
const ROWS = [
  ['2026-11-18', '20:09', 'Leo', 'Nate', 'Rick', 'Side 1'],
  ['2026-11-18', '20:09', 'Rick', 'Nate', 'Leo', 'Side 2'],
  ['2026-11-18', '20:43', 'Leo+Doug', 'Rick+Nate', '', 'Side 2'],
  ['2026-11-18', '21:09', 'Nate+Leo', 'Rick+Doug', '', 'Side 2'],
  ['2026-11-25', '19:24', 'Rick', 'Nate', 'Linh', 'Side 1'],
  ['2026-11-25', '19:59', 'Rick+Nate', 'Leo+Linh', '', 'Side 1'],
  ['2026-11-25', '20:47', 'Leo+Rick', 'Nate+Linh', '', 'Side 1'],
  ['2026-11-25', '20:47', 'Rick+Linh', 'Nate+Leo', '', 'Side 1'],
  ['2026-11-25', '23:31', 'Leo+Rick', 'Linh+Nate', '', 'Side 1'],
  ['2026-12-01', '19:19', 'Rick+Nate', 'Leo+Linh', '', 'Side 1'],
  ['2026-12-01', '19:48', 'Rick+Linh', 'Nate+Leo', '', 'Side 1'],
  ['2026-12-01', '20:07', 'Nate+Linh', 'Leo+Rick', '', 'Side 2'],
  ['2026-12-01', '20:33', 'Nate+Rick', 'Linh+Leo', '', 'Side 1'],
  ['2026-12-01', '20:52', 'Rick', 'Leo', '', 'Side 1'],
];

test('a Matches row becomes a match, and a row that is not a full result is skipped', () => {
  const rows = [
    ['2026-11-18', '20:43', 'Leo+Doug', ' Rick + Nate ', '', 'side 2'],
    ['', '20:00', 'A', 'B', '', 'Side 1'], // no date
    ['11/18/2026', '20:00', 'A', 'B', '', 'Side 1'], // not YYYY-MM-DD
    ['2026-11-18', '20:00', 'A', '', '', 'Side 1'], // one side
    ['2026-11-18', '20:00', 'A', 'B', '', ''], // no winner
    ['2026-11-18', '20:00', 'A', 'B', '', 'Side 3'], // the winner is not one of the sides
    ['2026-11-18'], // short row
    ['2026-11-18', '', 'A', 'B', 'C', 'Side 3'],
  ];
  assert.deepEqual(parseMatches(rows), [
    { row: 0, date: '2026-11-18', time: '20:43', ...match('Leo+Doug v Rick+Nate', 1) },
    { row: 7, date: '2026-11-18', time: '', ...match('A v B v C', 2) },
  ]);
});

test('each winner gets the points on the Scoring tab and the losers split the same total', () => {
  const table = pointTable([['Triples', '4'], ['Singles', '3'], [' Doubles ', '2'], ['', ''], ['Note', 'text']]);
  assert.deepEqual(table, TABLE);
  assert.deepEqual(matchPoints(match('A v B v C', 1), table), { B: 4, A: -2, C: -2 });
  assert.deepEqual(matchPoints(match('A v B'), table), { A: 3, B: -3 });
  assert.deepEqual(matchPoints(match('A+B v C+D', 1), table), { C: 2, D: 2, A: -2, B: -2 });
});

test('every match sums to zero whatever the points, and a game the tab does not list is worth nothing', () => {
  const odd = { Triples: 5, Singles: 1.5, Doubles: 7 };
  for (const game of ['A v B v C', 'A v B', 'A+B v C+D']) {
    const total = Object.values(matchPoints(match(game), odd)).reduce((a, b) => a + b);
    assert.equal(total, 0);
  }
  assert.deepEqual(matchPoints(match('A v B v C'), odd), { A: 5, B: -2.5, C: -2.5 });
  assert.deepEqual(matchPoints(match('A v B'), { Doubles: 2 }), { A: 0, B: 0 });
});

test('standings total the score, and the wins and games for each game', () => {
  const rows = standings(parseMatches(ROWS), TABLE);
  const totals = rows.map((r) => [r.player, r.score, r.Total.wins, r.Total.played]);
  assert.deepEqual(totals, [
    ['Rick', 23, 12, 14],
    ['Doug', 0, 1, 2],
    ['Nate', -4, 5, 13],
    ['Leo', -9, 4, 13],
    ['Linh', -10, 2, 9],
  ]);
  const { Singles, Doubles, Triples } = rows[0];
  assert.deepEqual([Singles, Doubles, Triples], [{ wins: 1, played: 1 }, { wins: 10, played: 10 }, { wins: 1, played: 3 }]);
});

test('standings of one day count only that day, and equal scores are listed by name', () => {
  const day = parseMatches(ROWS).filter((m) => m.date === '2026-12-01');
  const scores = standings(day, TABLE).map((r) => [r.player, r.score]);
  assert.deepEqual(scores, [['Rick', 11], ['Nate', 0], ['Linh', -4], ['Leo', -7]]);
  const tied = standings([match('Zed+Amy v Bob+Cat')], TABLE).map((r) => r.player);
  assert.deepEqual(tied, ['Amy', 'Zed', 'Bob', 'Cat']);
});

test('the crown is the one top score and the poop the one bottom score, and a tie names nobody', () => {
  const scored = (...scores) => scores.map((score, i) => ({ player: 'ABC'[i], score }));
  assert.deepEqual(awards(standings(parseMatches(ROWS), TABLE)), { crown: 'Rick', poop: 'Linh' });
  assert.deepEqual(awards(scored(2, 2, -4)), { crown: null, poop: 'C' });
  assert.deepEqual(awards(scored(4, -2, -2)), { crown: 'A', poop: null });
  assert.deepEqual(awards(scored(3)), { crown: null, poop: null });
  assert.deepEqual(awards([]), { crown: null, poop: null });
});

// ---- The lineup ----

const SEVEN = ['Doug', 'Leo', 'Linh', 'Nate', 'Rick', 'Sam', 'Tom'];
const FOUR = SEVEN.slice(0, 4);

test('two play singles, three play triples, four play doubles, and anyone more waits', () => {
  for (const [n, shape] of [[2, [1, 1]], [3, [1, 1, 1]], [4, [2, 2]], [5, [2, 2]], [7, [2, 2]]]) {
    const here = SEVEN.slice(0, n);
    const lineup = plan(here, []);
    assert.deepEqual(lineup.sides.map((side) => side.length), shape);
    sameNames([...lineup.sides.flat(), ...lineup.bench], here);
  }
});

test('after a win the winners stay, the losers sit before anyone who waited, and the winning pair is split', () =>
  often((run) => {
    const here = SEVEN.slice(0, 5 + (run % 3));
    let history = [];
    let lineup = plan(here, history);
    for (let game = 0; game < 10; game++) {
      const win = (run + game) % 2;
      const [winners, losers, waited] = [lineup.sides[win], lineup.sides[1 - win], lineup.bench];
      history = [...history, { sides: lineup.sides, win, game: 'Doubles' }];
      lineup = plan(here, history);
      const court = lineup.sides.flat();
      assert.ok(winners.every((p) => court.includes(p)), 'a winner was sat');
      assert.ok(waited.every((p) => court.includes(p)) || !losers.some((p) => court.includes(p)), 'a loser plays while someone waits');
      assert.ok(!lineup.sides.some((side) => teamKey(side) === teamKey(winners)), 'the winning pair is together again');
    }
  }));

test('of the two losers, the one who has played more that day sits', () =>
  // Doug and Leo won, so they stay, and Nate comes in. Linh has played two games and Rick one.
  often(() => assert.deepEqual(plan(SEVEN.slice(0, 5), [match('Doug+Linh v Leo+Nate'), match('Doug+Leo v Linh+Rick')]).bench, ['Linh'])));

test('four players go through all three pairings in three games', () =>
  often((run) => {
    let history = [];
    for (let game = 0; game < 3; game++) history = [...history, { sides: plan(FOUR, history).sides, win: run % 2, game: 'Doubles' }];
    assert.equal(new Set(history.map((m) => pairing(m.sides))).size, 3);
  }));

test('a reshuffle never gives the same pairing back, nor the pair that just won', () =>
  often(() => {
    const history = [match('Doug+Leo v Linh+Nate')];
    const now = plan(FOUR, history).sides;
    const next = shuffled(FOUR, history, now);
    assert.deepEqual(next.bench, []);
    assert.notEqual(pairing(next.sides), pairing(now));
    assert.ok(!next.sides.some((side) => teamKey(side) === 'Doug+Leo'));
  }));

test('a reshuffle draws from everyone here, so a waiting player can come on', () => {
  const here = [...FOUR, 'Rick', 'Sam'];
  const now = sides('Doug+Leo v Linh+Nate');
  const cameOn = new Set();
  for (let n = 0; n < 200; n++) {
    const next = shuffled(here, [], now, `2026-06-${n}`);
    sameNames([...next.sides.flat(), ...next.bench], here);
    assert.deepEqual(next.sides.map((side) => side.length), [2, 2]);
    assert.ok(!next.sides.some((side) => now.some((was) => teamKey(was) === teamKey(side))));
    next.sides.flat().forEach((name) => cameOn.add(name));
  }
  assert.ok(cameOn.has('Rick') && cameOn.has('Sam'));
});

test('one date always picks the same players, so sitting out and playing again puts them back', () => {
  const day = '2026-12-04';
  const here = SEVEN.slice(0, 5);
  const first = plan(here, [], { day });
  const name = first.sides.flat()[0];
  const watched = plan(here, [], { sides: first.sides, out: [name], day });
  assert.ok(!watched.sides.flat().includes(name));
  const again = plan(here, [], { first: [name], day });
  assert.deepEqual(again, first);
  assert.deepEqual(plan(here, [], { day }), plan(here, [], { day }));
  assert.deepEqual(shuffled(here, [], first.sides, day), shuffled(here, [], first.sides, day));
});

test('a swap is a straight trade and nobody else moves', () => {
  const now = sides('Doug+Nate v Leo+Rick');
  const lineup = plan([...now.flat(), 'Linh', 'Sam'], [], { sides: now, out: ['Nate'], first: ['Sam'] });
  assert.deepEqual(lineup, { sides: sides('Doug+Sam v Leo+Rick'), bench: ['Linh', 'Nate'] });
});

test('sitting out gives the exact place to the waiting player with the best claim', () =>
  often(() => {
    // Leo and Rick beat Doug and Linh, then took on Sam and Tom. Nate has not played, so he is ahead of the losers.
    const now = sides('Leo+Sam v Rick+Tom');
    const lineup = plan(SEVEN, [match('Doug+Linh v Leo+Rick', 1)], { sides: now, out: ['Leo'] });
    assert.deepEqual(lineup.sides, sides('Nate+Sam v Rick+Tom'));
    assert.equal(lineup.bench.at(-1), 'Leo');
  }));

test('with nobody waiting, sitting out leaves three for triples, and the next win brings the player back', () => {
  const three = plan(FOUR, [], { sides: sides('Doug+Leo v Linh+Nate'), out: ['Doug'] });
  assert.deepEqual([three.sides.map((side) => side.length), three.bench], [[1, 1, 1], ['Doug']]);
  sameNames(plan(FOUR, [{ sides: three.sides, win: 0, game: 'Triples' }]).sides.flat(), FOUR);
});

test('a late arrival leaves a full court alone, and takes a free place ahead of someone who sat out', () => {
  const full = sides('Doug+Leo v Linh+Nate');
  assert.deepEqual(plan([...FOUR, 'Rick'], [], { sides: full, first: ['Rick'] }), { sides: full, bench: ['Rick'] });
  const short = plan([...FOUR, 'Rick'], [], { sides: sides('Leo v Linh v Nate'), first: ['Rick'] });
  sameNames(short.sides.flat(), ['Leo', 'Linh', 'Nate', 'Rick']);
  assert.deepEqual(short.bench, ['Doug']);
});

test('a player who leaves or rests is replaced in place by whoever is waiting', () => {
  const lineup = plan(['Doug', 'Leo', 'Linh', 'Rick'], [], { sides: sides('Doug+Leo v Linh+Nate') });
  assert.deepEqual(lineup, { sides: sides('Doug+Leo v Linh+Rick'), bench: [] });
});

// ---- Dinner ----

const PLACES = [
  { name: 'Viva', cuisine: 'Mexican', preferences: '' },
  { name: 'Lulu', cuisine: 'Thai', preferences: '' },
  { name: 'Obaltan', cuisine: 'Korean', preferences: '' },
  { name: 'Kalbi', cuisine: 'Korean', preferences: '' },
  { name: 'ReBar', cuisine: 'Bar', preferences: '-Nate, -Doug' },
];
const WITH_NATE = ['Leo', 'Nate'];
const after = (...days) => dinner(PLACES, days).name;

test('each game day takes the next cuisine, and places that share a cuisine take turns', () => {
  const picks = [1, 2, 3, 4, 5, 6].map((n) => after(...Array(n).fill(WITH_NATE)));
  assert.deepEqual(picks, ['Viva', 'Lulu', 'Obaltan', 'Viva', 'Lulu', 'Kalbi']);
});

test('a place with a preference is an option only when everyone it names is out', () => {
  const three = Array(3).fill(WITH_NATE);
  assert.equal(after(...three, ['Leo', 'Rick']), 'ReBar');
  assert.equal(after(...three, ['Leo', 'Doug']), 'Viva'); // Doug is named too.
  assert.equal(after(...three, []), 'Viva'); // Nobody is checked in yet.
});

test('only the players who are here rule a place out, and everyone it names until someone is checked in', () => {
  const bar = PLACES.at(-1);
  assert.deepEqual(objectors(bar, ['Leo', 'Nate', 'Doug']), ['Nate', 'Doug']);
  assert.deepEqual(objectors(bar, ['Leo', 'Doug']), ['Doug']);
  assert.deepEqual(objectors(bar, ['Leo', 'Rick']), []);
  assert.deepEqual(objectors(bar, []), ['Nate', 'Doug']);
  assert.deepEqual(objectors(PLACES[0], []), []);
});
