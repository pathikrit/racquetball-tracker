/**
 * Racquetball Tracker — Google Sheets backend.
 *
 * Install: open the spreadsheet > Extensions > Apps Script, replace Code.gs with this file,
 * then Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
 * Put the /exec URL in js/config.js. After a later change to this file, use
 * Deploy > Manage deployments > edit > Version: New version, so the URL stays the same.
 *
 * The spreadsheet is the database. It has five tabs, and the app does every calculation:
 *   Players      one name per row
 *   Matches      the log of every match: Date, Time (Eastern, 24-hour), Side 1, Side 2, Side 3,
 *                Winner (`Side 1`), Sat out. Players on a side are joined with `+`.
 *   Scoring      Game, Winner: the points each player on the winning side gets.
 *                The losing players split the same total, so every match sums to zero.
 *   Restaurants  Name, Cuisine, Preferences, Address. The row order is the dinner rotation.
 *                A preference of `-Doug, -Nate` means only when Doug and Nate are both out.
 *   State        the live lineup and the undo and redo history, managed by the app.
 *
 * GET  -> { ok, state: {updatedAt, data}, roster: [...], matches: [[...]], score: { triples, singles, doubles },
 *          restaurants: [{ name, cuisine, preferences, address }] }
 * POST (text/plain JSON body) with action:
 *   saveState   { updatedAt, state }   live lineup + undo and redo (State tab, chunked)
 *   stamp       { date, matches }      replace that day's rows on the Matches tab
 *   unstamp     { date }               remove that day's rows
 *   roster      { roster }             replace the Players tab
 *   restaurants { restaurants }        replace the Restaurants tab
 */

const TABS = {
  Players: ['Players'],
  Matches: ['Date', 'Time', 'Side 1', 'Side 2', 'Side 3', 'Winner', 'Sat out'],
  Scoring: ['Game', 'Winner'],
  Restaurants: ['Name', 'Cuisine', 'Preferences', 'Address'],
  State: [0, 'Live session JSON (A1 = updated-at ms, A2:A = JSON chunks). Managed by the app, do not edit.'],
};

// Written only when the Scoring tab has no rows yet. After that, the tab is what the app reads.
const SCORE_SEED = [
  ['Triples', 4],
  ['Singles', 3],
  ['Doubles', 2],
];
const CHUNK = 45000;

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
        // A phone that has not seen the newer lineup gets it back instead of overwriting it.
        if (cur.updatedAt > req.updatedAt) return out_({ ok: true, stale: true, state: cur });
        writeState_(req.updatedAt, req.state || {});
        return out_({ ok: true });
      }
      case 'stamp':
        unstamp_(req.date);
        append_('Matches', req.matches);
        return out_({ ok: true });
      case 'unstamp':
        unstamp_(req.date);
        return out_({ ok: true });
      case 'roster':
        replace_('Players', (req.roster || []).map((n) => [n]));
        return out_({ ok: true });
      case 'restaurants':
        replace_(
          'Restaurants',
          (req.restaurants || [])
            .filter((r) => r && String(r.name || '').trim())
            .map((r) => [r.name, r.cuisine || '', r.preferences || '', r.address || '']),
        );
        return out_({ ok: true });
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
  if (!sh) {
    sh = ss.insertSheet(name);
    const head = TABS[name];
    sh.getRange(1, 1, 1, head.length).setValues([head]);
    if (name !== 'State') sh.setFrozenRows(1);
  }
  return sh;
}

/** The rows under the header, as the text each cell shows. Rows with an empty first cell are skipped. */
function rows_(name) {
  const sh = tab_(name);
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh
    .getRange(2, 1, n, TABS[name].length)
    .getDisplayValues()
    .filter((r) => String(r[0]).trim() !== '');
}

function readScore_() {
  const sh = tab_('Scoring');
  if (sh.getLastRow() < 2) sh.getRange(2, 1, SCORE_SEED.length, 2).setValues(SCORE_SEED);
  const score = {};
  rows_('Scoring').forEach((r) => {
    const game = String(r[0]).trim().toLowerCase();
    const win = Number(String(r[1]).trim());
    if (game && String(r[1]).trim() !== '' && isFinite(win)) score[game] = win;
  });
  return score;
}

function readAll_() {
  return {
    ok: true,
    state: readState_(),
    roster: rows_('Players').map((r) => String(r[0]).trim()),
    matches: rows_('Matches'),
    score: readScore_(),
    restaurants: rows_('Restaurants').map((r) => ({
      name: String(r[0]).trim(),
      cuisine: String(r[1]).trim(),
      preferences: String(r[2]).trim(),
      address: String(r[3]).trim(),
    })),
  };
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

/** Add rows under the last one, as plain text so a date or a time stays the way it was written. */
function append_(name, rows) {
  if (!rows || !rows.length) return;
  const sh = tab_(name);
  const width = TABS[name].length;
  const start = sh.getLastRow() + 1;
  const missing = start + rows.length - 1 - sh.getMaxRows();
  if (missing > 0) sh.insertRowsAfter(sh.getMaxRows(), missing);
  const r = sh.getRange(start, 1, rows.length, width);
  r.setNumberFormat('@');
  r.setValues(rows.map((row) => row.slice(0, width).concat(Array(Math.max(0, width - row.length)).fill(''))));
}

/** Replace every row under the header. */
function replace_(name, rows) {
  const sh = tab_(name);
  const last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, TABS[name].length).clearContent();
  append_(name, rows);
}

/** Delete the Matches rows of one day. */
function unstamp_(date) {
  if (!date) return;
  const sh = tab_('Matches');
  const n = sh.getLastRow() - 1;
  if (n < 1) return;
  const dates = sh.getRange(2, 1, n, 1).getDisplayValues();
  for (let i = n - 1; i >= 0;) {
    if (String(dates[i][0]).trim() !== String(date)) {
      i--;
      continue;
    }
    let j = i;
    while (j - 1 >= 0 && String(dates[j - 1][0]).trim() === String(date)) j--;
    sh.deleteRows(j + 2, i - j + 1);
    i = j - 1;
  }
}
