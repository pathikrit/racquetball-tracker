// The scoring rules live in index.html, in the <script id="scoring"> block. This file runs that block.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const block = /<script id="scoring">([\s\S]*?)<\/script>/.exec(page)[1];
const { gameOf, parseMatches, pointTable, matchPoints, standings, awards, signed } = new Function(
  `${block}; return { gameOf, parseMatches, pointTable, matchPoints, standings, awards, signed };`,
)();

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

const match = (sides, win = 0) => ({ sides, win, game: gameOf(sides) });
const sum = (points) => Object.values(points).reduce((a, b) => a + b, 0);

test('a match is singles, doubles or triples by its sides', () => {
  assert.equal(gameOf([['A'], ['B']]), 'Singles');
  assert.equal(
    gameOf([
      ['A', 'B'],
      ['C', 'D'],
    ]),
    'Doubles',
  );
  assert.equal(gameOf([['A'], ['B'], ['C']]), 'Triples');
});

test('a Matches row becomes a match', () => {
  assert.deepEqual(parseMatches([['2026-11-18', '20:43', 'Leo+Doug', ' Rick + Nate ', '', 'Side 2']]), [
    {
      row: 0,
      date: '2026-11-18',
      time: '20:43',
      sides: [
        ['Leo', 'Doug'],
        ['Rick', 'Nate'],
      ],
      win: 1,
      game: 'Doubles',
    },
  ]);
  assert.equal(parseMatches([['2026-11-18', '', 'A', 'B', 'C', 'side 3']])[0].win, 2);
});

test('a row that is not a full result is skipped and the others keep their place in the tab', () => {
  const rows = [
    ['', '20:00', 'A', 'B', '', 'Side 1'], // no date
    ['11/18/2026', '20:00', 'A', 'B', '', 'Side 1'], // not YYYY-MM-DD
    ['2026-11-18', '20:00', 'A', '', '', 'Side 1'], // one side
    ['2026-11-18', '20:00', 'A', 'B', '', ''], // no winner
    ['2026-11-18', '20:00', 'A', 'B', '', 'Side 3'], // the winner is not one of the sides
    ['2026-11-18'], // short row
    ['2026-11-18', '20:00', 'A', 'B', '', 'Side 2'],
  ];
  assert.deepEqual(
    parseMatches(rows).map((m) => m.row),
    [6],
  );
});

test('the Scoring tab gives the points for each winning player', () => {
  assert.deepEqual(
    pointTable([
      ['Triples', '4'],
      ['Singles', '3'],
      [' Doubles ', '2'],
      ['', ''],
      ['Note', 'text'],
    ]),
    TABLE,
  );
});

test('the winner of a triple gets 4 and the two losers lose 2 each', () => {
  assert.deepEqual(matchPoints(match([['A'], ['B'], ['C']], 1), TABLE), { B: 4, A: -2, C: -2 });
});

test('the winner of singles gets 3 and the loser loses 3', () => {
  assert.deepEqual(matchPoints(match([['A'], ['B']]), TABLE), { A: 3, B: -3 });
});

test('each doubles winner gets 2 and each loser loses 2', () => {
  assert.deepEqual(
    matchPoints(
      match(
        [
          ['A', 'B'],
          ['C', 'D'],
        ],
        1,
      ),
      TABLE,
    ),
    { C: 2, D: 2, A: -2, B: -2 },
  );
});

test('every match sums to zero, whatever the Scoring tab says', () => {
  const table = { Triples: 5, Singles: 1.5, Doubles: 7 };
  for (const sides of [
    [['A'], ['B'], ['C']],
    [['A'], ['B']],
    [
      ['A', 'B'],
      ['C', 'D'],
    ],
  ]) {
    assert.equal(sum(matchPoints(match(sides), TABLE)), 0);
    assert.equal(sum(matchPoints(match(sides), table)), 0);
  }
  assert.deepEqual(matchPoints(match([['A'], ['B'], ['C']]), table), { A: 5, B: -2.5, C: -2.5 });
});

test('a game the Scoring tab does not list is worth nothing', () => {
  assert.deepEqual(matchPoints(match([['A'], ['B']]), { Doubles: 2 }), { A: 0, B: 0 });
});

test('standings total the score, and wins and games for each game', () => {
  const rows = standings(parseMatches(ROWS), TABLE);
  assert.deepEqual(
    rows.map((r) => [r.player, r.score, r.Total.wins, r.Total.played]),
    [
      ['Rick', 23, 12, 14],
      ['Doug', 0, 1, 2],
      ['Nate', -4, 5, 13],
      ['Leo', -9, 4, 13],
      ['Linh', -10, 2, 9],
    ],
  );
  const rick = rows[0];
  assert.deepEqual(
    [rick.Singles, rick.Doubles, rick.Triples],
    [
      { wins: 1, played: 1 },
      { wins: 10, played: 10 },
      { wins: 1, played: 3 },
    ],
  );
  assert.equal(
    rows.reduce((total, r) => total + r.score, 0),
    0,
  );
});

test('standings of one day count only that day', () => {
  const day = parseMatches(ROWS).filter((m) => m.date === '2026-12-01');
  assert.deepEqual(
    standings(day, TABLE).map((r) => [r.player, r.score]),
    [
      ['Rick', 11],
      ['Nate', 0],
      ['Linh', -4],
      ['Leo', -7],
    ],
  );
});

test('players with the same score are listed by name', () => {
  const rows = standings(
    [
      match([
        ['Zed', 'Amy'],
        ['Bob', 'Cat'],
      ]),
    ],
    TABLE,
  );
  assert.deepEqual(
    rows.map((r) => r.player),
    ['Amy', 'Zed', 'Bob', 'Cat'],
  );
});

test('the crown is the one top score and the poop the one bottom score', () => {
  assert.deepEqual(awards(standings(parseMatches(ROWS), TABLE)), { crown: 'Rick', poop: 'Linh' });
});

test('a tie names nobody, and so does a single player or no player', () => {
  const score = (player, score) => ({ player, score });
  assert.deepEqual(awards([score('A', 2), score('B', 2), score('C', -4)]), { crown: null, poop: 'C' });
  assert.deepEqual(awards([score('A', 4), score('B', -2), score('C', -2)]), { crown: 'A', poop: null });
  assert.deepEqual(awards([score('A', 0), score('B', 0)]), { crown: null, poop: null });
  assert.deepEqual(awards([score('A', 3)]), { crown: null, poop: null });
  assert.deepEqual(awards([]), { crown: null, poop: null });
});

test('points are shown with a sign', () => {
  assert.deepEqual([4, -2, 0, -2.5, 1.25].map(signed), ['+4', '-2', '0', '-2.5', '+1.3']);
});
