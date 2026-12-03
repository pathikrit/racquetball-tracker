/**
 * Racquetball 2v2 lineup — Google Sheets backend.
 *
 * Install: open the spreadsheet > Extensions > Apps Script, replace Code.gs with this file,
 * then Deploy > Manage deployments > edit the web app > Version: New version > Deploy.
 * That keeps the /exec URL the app already uses.
 *
 * The spreadsheet has five tabs: Players, Matches, Scoring, Restaurants, and State.
 * Run simplifySheet once from this editor to delete every other tab.
 *
 * GET  -> { ok, state: {updatedAt, data}, roster: [...], matchDates: [...], score: { triples, singles, doubles },
 *          restaurants: [{ name, cuisine, preferences, address }] }
 * POST (text/plain JSON body) with action:
 *   saveState { updatedAt, state }   results by day, live lineup + undo stack (State tab, chunked)
 *   stamp     { session, matches }   write one day's matches (replaces rows of the same session/date)
 *   unstamp   { session }            remove one day's matches
 *   roster    { roster }             replace the Players tab
 *   restaurants { restaurants }      replace the Restaurants tab
 */

const TABS = {
  Matches: ['Date', 'Session', 'Match', 'Mode', 'Side1', 'Side2', 'Side3', 'Winner', 'SatOut', 'Time'],
  Players: ['Name'],
  Scoring: ['Game', 'Each winner', 'Each loser'],
  // The row order is the dinner rotation. Preferences holds `Without <names>`.
  Restaurants: ['Name', 'Cuisine', 'Preferences', 'Address'],
  State: [0, 'Live session JSON (A1 = updated-at ms, A2:A = JSON chunks). Managed by the app, do not edit.'],
};

// Written only when the Scoring tab has no rows yet. After that, the tab is what the app reads.
const SCORE_SEED = [
  ['triples', 4, -2],
  ['singles', 3, -3],
  ['doubles', 2, -2],
];
const SCORE_GAME = {
  triples: 'triples',
  triple: 'triples',
  '3way': 'triples',
  singles: 'singles',
  single: 'singles',
  '1v1': 'singles',
  doubles: 'doubles',
  double: 'doubles',
  '2v2': 'doubles',
};
const CHUNK = 45000;

/**
 * One-time cleanup, run by hand from the script editor. Makes sure the five tabs exist,
 * moves the point table from Score to Scoring, and deletes every other tab. The app
 * totals days, months, and years itself, so Days, Monthly, and Yearly are not needed.
 */
function simplifySheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(TABS).forEach((name) => tab_(name));
  const removed = [];
  ss.getSheets().forEach((sh) => {
    const name = sh.getName();
    if (TABS[name]) return;
    ss.deleteSheet(sh);
    removed.push(name);
  });
  return removed;
}

function dayKey_(value) {
  if (value instanceof Date) return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return String(value || '');
}

function sheetMatchDates_() {
  const dates = {};
  rows_('Matches').forEach((row) => {
    const date = dayKey_(row[0]);
    if (date) dates[date] = true;
  });
  return dates;
}

function copyState_(data, log) {
  const next = {};
  Object.keys(data || {}).forEach((key) => {
    next[key] = data[key];
  });
  next.log = log;
  return next;
}

/**
 * `primary` wins for a day both logs have. A day only in `extra` stays when the
 * Matches tab still has it, so a lineup save from a phone that has not pulled
 * cannot drop a result. Deleting a day removes those rows first, and then it goes.
 */
function unionLog_(primary, extra) {
  const base = (primary && primary.log) || {};
  const add = (extra && extra.log) || {};
  const onSheet = sheetMatchDates_();
  const log = {};
  let added = false;
  Object.keys(base).forEach((date) => {
    if (base[date] && base[date].length) log[date] = base[date];
  });
  Object.keys(add).forEach((date) => {
    if (log[date] || !(add[date] && add[date].length) || !onSheet[date]) return;
    log[date] = add[date];
    added = true;
  });
  return added ? log : base;
}

function sameLog_(a, b) {
  return JSON.stringify(a || {}) === JSON.stringify(b || {});
}

function doGet() {
  return out_(readAll_());
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    switch (req.action) {
      case 'saveState': {
        const cur = readState_();
        const incoming = req.state || {};
        // An older phone keeps the newer lineup, and still contributes a result
        // the newer phone has not seen.
        if (cur.updatedAt > req.updatedAt) {
          const log = unionLog_(cur.data, incoming);
          if (!sameLog_(log, cur.data && cur.data.log)) writeState_(cur.updatedAt, copyState_(cur.data, log));
          return out_({ ok: true, stale: true, state: readState_() });
        }
        const log = unionLog_(incoming, cur.data);
        // Tell the writer when a result was kept, so its copy of the log catches up.
        // The bumped time is what makes that phone adopt the merged log.
        if (!sameLog_(log, incoming.log)) {
          writeState_(Math.max(cur.updatedAt, req.updatedAt) + 1, copyState_(incoming, log));
          return out_({ ok: true, stale: true, state: readState_() });
        }
        writeState_(req.updatedAt, incoming);
        return out_({ ok: true });
      }
      case 'stamp':
        unstamp_(req.session);
        append_('Matches', req.matches);
        return out_({ ok: true });
      case 'unstamp':
        unstamp_(req.session);
        return out_({ ok: true });
      case 'roster': {
        const sh = tab_('Players');
        if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 1).clearContent();
        if (req.roster.length) sh.getRange(2, 1, req.roster.length, 1).setValues(req.roster.map((n) => [n]));
        return out_({ ok: true });
      }
      case 'restaurants': {
        const sh = tab_('Restaurants');
        const width = TABS.Restaurants.length;
        const list = (req.restaurants || []).filter((r) => r && String(r.name || '').trim());
        if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, width).clearContent();
        append_('Restaurants', list.map((r) => [r.name, r.cuisine || '', r.preferences || '', r.address || '']));
        return out_({ ok: true });
      }
      default:
        return out_({ ok: false, error: 'Unknown action: ' + req.action });
    }
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function tab_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  // The point table used to be the Score tab. Keep its values under the new name.
  if (!sh && name === 'Scoring' && ss.getSheetByName('Score')) {
    sh = ss.getSheetByName('Score');
    sh.setName('Scoring');
  }
  if (!sh) {
    sh = ss.insertSheet(name);
    const head = TABS[name];
    sh.getRange(1, 1, 1, head.length).setValues([head]);
    if (name !== 'State') sh.setFrozenRows(1);
  }
  return sh;
}

function scoreNum_(value) {
  if (value === '' || value == null) return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim().replace(/[−–—]/g, '-'));
  return Number.isFinite(n) ? n : null;
}

function readScore_() {
  const sh = tab_('Scoring');
  if (sh.getLastRow() < 2) sh.getRange(2, 1, SCORE_SEED.length, 3).setValues(SCORE_SEED);
  const score = {};
  rows_('Scoring').forEach((r) => {
    const game =
      SCORE_GAME[
        String(r[0] || '')
          .trim()
          .toLowerCase()
      ];
    if (!game) return;
    const win = scoreNum_(r[1]);
    const loss = scoreNum_(r[2]);
    if (win == null || loss == null) return;
    score[game] = { win: win, loss: loss };
  });
  return score;
}

function readAll_() {
  const roster = rows_('Players')
    .map((r) => String(r[0]).trim())
    .filter(String);
  // The app totals days, months, and years itself. It only needs to know which days the log has.
  const restaurants = rows_('Restaurants').map((r) => ({
    name: String(r[0]).trim(),
    cuisine: String(r[1] || '').trim(),
    preferences: String(r[2] || '').trim(),
    address: String(r[3] || '').trim(),
  }));
  return {
    ok: true,
    state: readState_(),
    roster: roster,
    matchDates: Object.keys(sheetMatchDates_()),
    score: readScore_(),
    restaurants: restaurants,
  };
}

function rows_(name) {
  const sh = tab_(name);
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh
    .getRange(2, 1, n, TABS[name].length)
    .getValues()
    .filter((r) => r[0] !== '' && r[0] !== null);
}

function readState_() {
  const sh = tab_('State');
  const updatedAt = +sh.getRange(1, 1).getValue() || 0;
  const n = sh.getLastRow() - 1;
  if (n < 1) return { updatedAt: updatedAt, data: null };
  const json = sh
    .getRange(2, 1, n, 1)
    .getValues()
    .map((r) => r[0])
    .join('');
  let data = null;
  try {
    data = json ? JSON.parse(json) : null;
  } catch (err) {}
  return { updatedAt: updatedAt, data: data };
}

function writeState_(updatedAt, data) {
  const sh = tab_('State');
  const json = JSON.stringify(data);
  const chunks = [];
  for (let i = 0; i < json.length; i += CHUNK) chunks.push([json.slice(i, i + CHUNK)]);
  const last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, 1).clearContent();
  if (chunks.length) {
    const r = sh.getRange(2, 1, chunks.length, 1);
    r.setNumberFormat('@');
    r.setValues(chunks);
  }
  sh.getRange(1, 1).setValue(updatedAt);
}

function append_(name, rows) {
  if (!rows || !rows.length) return;
  const sh = tab_(name);
  const width = TABS[name].length;
  const start = sh.getLastRow() + 1;
  const missing = start + rows.length - 1 - sh.getMaxRows();
  if (missing > 0) sh.insertRowsAfter(sh.getMaxRows(), missing);
  const r = sh.getRange(start, 1, rows.length, width);
  // Dates and session ids stay text. Restaurant rows are plain values.
  if (name === 'Matches') sh.getRange(start, 1, rows.length, 2).setNumberFormat('@');
  r.setValues(rows.map((row) => row.slice(0, width).concat(Array(Math.max(0, width - row.length)).fill(''))));
}

function unstamp_(session) {
  if (!session) return;
  const sh = tab_('Matches');
  const n = sh.getLastRow() - 1;
  if (n < 1) return;
  const ids = sh.getRange(2, 2, n, 1).getValues();
  for (let i = n - 1; i >= 0;) {
    if (String(ids[i][0]) !== String(session)) {
      i--;
      continue;
    }
    let j = i;
    while (j - 1 >= 0 && String(ids[j - 1][0]) === String(session)) j--;
    sh.deleteRows(j + 2, i - j + 1);
    i = j - 1;
  }
}
