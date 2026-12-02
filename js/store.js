import * as L from './logic.js';
import { DEFAULT_API_URL, SHEET_ID } from './config.js';

const STATE_KEY = 'rb.state.v1';
const UNDO_LIMIT = 100;

const blankLive = () => ({ present: [], match: null, day: null });

/** The built-in sheet. Tests point `?api=` at a stand-in before this module loads. */
function sheetUrl() {
  try {
    const fromUrl = new URLSearchParams(globalThis.location?.search || '').get('api');
    if (fromUrl && fromUrl.trim()) return fromUrl.trim();
  } catch {}
  return DEFAULT_API_URL;
}

const listeners = new Set();
let flushing = null;
let inflight = null;
let flushTimer = 0;
let viewDate = null;
let state = loadLocal();
const API_URL = sheetUrl();
let sync = { status: API_URL ? 'idle' : 'local', error: '' };

/**
 * state.log    { 'YYYY-MM-DD': [{ sides, out, win, t }] } — every result, by day
 * state.live   { present, match, day } — who is here, the lineup, and the Eastern Time date it was dealt for
 * state.undo   [{ date, history, match }] — result changes only
 * state.redo   same shape — results put back after an undo, cleared by a new result
 * state.legacy stamped Days rows that have no match log (v1 data, other devices' unsynced days)
 */
function blank() {
  return {
    roster: [...L.DEFAULT_ROSTER],
    restaurants: [],
    mealPicks: {},
    claims: {},
    live: blankLive(),
    log: {},
    undo: [],
    redo: [],
    legacy: [],
    score: null,
    updatedAt: 0,
    pending: [],
    dirty: false,
  };
}

/** v1 kept one live session that was stamped by hand; its unstamped matches become that day's log. */
function fromV1(session) {
  const log = {};
  if (session?.history?.length) log[session.date] = session.history;
  return { live: { present: session?.present || [], match: session?.match || null, day: null }, log };
}

function loadLocal() {
  try {
    const s = JSON.parse(localStorage.getItem(STATE_KEY));
    if (s?.log) return { ...blank(), ...s };
    if (s?.session) {
      const v2 = {
        ...blank(),
        roster: s.roster || L.DEFAULT_ROSTER,
        pending: s.pending || [],
        legacy: s.days || [],
      };
      Object.assign(v2, fromV1(s.session), { dirty: true, updatedAt: Date.now() });
      for (const [date, h] of Object.entries(v2.log)) v2.pending = stampOps(v2.pending, date, h);
      return v2;
    }
  } catch {}
  return blank();
}

const persist = () => localStorage.setItem(STATE_KEY, JSON.stringify(state));
const emit = () => listeners.forEach((fn) => fn());

export const subscribe = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export const getState = () => state;
export const getSync = () => sync;
export const getApiUrl = () => API_URL;

function setSync(patch) {
  sync = { ...sync, ...patch };
  emit();
}

function commit(next, { remoteState = true } = {}) {
  state = { ...state, ...next, updatedAt: Date.now() };
  if (remoteState) state.dirty = true;
  persist();
  emit();
  scheduleFlush();
}

/** Local bookkeeping that must not look newer than the sheet. */
function note(next) {
  state = { ...state, ...next };
  persist();
  emit();
}

// ---- the day being viewed/recorded (this device only) --------------------

export const getViewDate = () => viewDate || L.localDate();
export const isToday = () => getViewDate() === L.localDate();
export function setViewDate(date) {
  viewDate = !date || date >= L.localDate() ? null : date;
  emit();
}

export const dayHistory = (date = getViewDate()) => state.log[date] || [];

// ---- per-day sync ---------------------------------------------------------

/** Replace any queued write for this day with one that mirrors its current results. */
function stampOps(pending, date, history) {
  const rest = pending.filter(
    (p) => !(p.session === date && (p.action === 'stamp' || p.action === 'unstamp') && p !== inflight),
  );
  if (!history.length) return [...rest, { action: 'unstamp', session: date }];
  const { days, matches } = L.dayRows(date, history);
  return [...rest, { action: 'stamp', session: date, days, matches }];
}

function withDay(log, date, history) {
  const next = { ...log };
  if (history.length) next[date] = history;
  else delete next[date];
  return next;
}

const snapshot = (date) => ({ date, history: dayHistory(date), match: state.live.match });

function restoredLive(entry) {
  if (!entry.match) return state.live;
  return {
    present: [...new Set([...state.live.present, ...L.onCourt(entry.match), ...entry.match.out])],
    match: entry.match,
    day: state.live.day,
  };
}

/** Change one day's results; undoable. `match` replaces the lineup when given. */
function setDay(date, history, match) {
  commit({
    log: withDay(state.log, date, history),
    pending: stampOps(state.pending, date, history),
    undo: [...state.undo, snapshot(date)].slice(-UNDO_LIMIT),
    redo: [],
    ...(match !== undefined && { live: { ...state.live, match } }),
  });
}

const session = (date = getViewDate()) => ({
  date,
  present: state.live.present,
  seen: [],
  match: state.live.match,
  history: dayHistory(date),
});

// ---- results (undoable) ----------------------------------------------------

export function win(sideIdx) {
  const s = session();
  const next = L.recordWin(s, sideIdx);
  if (next !== s) setDay(s.date, next.history, next.match);
}

/** Change who won a recorded match. Fixing the latest result today re-picks the next lineup. */
export function setWinner(date, idx, sideIdx) {
  const h = dayHistory(date);
  if (!h[idx] || h[idx].win === sideIdx) return;
  const history = h.map((m, i) => (i === idx ? { ...m, win: sideIdx } : m));
  const replan = date === getViewDate() && idx === h.length - 1;
  setDay(date, history, replan ? L.planMatch(state.live.present, history) : undefined);
}

export function deleteMatch(date, idx) {
  const h = dayHistory(date);
  if (!h[idx]) return;
  setDay(
    date,
    h.filter((_, i) => i !== idx),
  );
}

export const canUndo = () => state.undo.length > 0;
export const canRedo = () => state.redo.length > 0;

function travel(entry, undo, redo) {
  commit({
    undo,
    redo,
    log: withDay(state.log, entry.date, entry.history),
    pending: stampOps(state.pending, entry.date, entry.history),
    live: restoredLive(entry),
  });
}

export function undo() {
  const e = state.undo.at(-1);
  if (!e) return;
  travel(e, state.undo.slice(0, -1), [...state.redo, snapshot(e.date)].slice(-UNDO_LIMIT));
}

export function redo() {
  const e = state.redo.at(-1);
  if (!e) return;
  travel(e, [...state.undo, snapshot(e.date)].slice(-UNDO_LIMIT), state.redo.slice(0, -1));
}

/** Delete whole days (local log and the sheet). Not undoable. */
export function deleteDays(dates) {
  const drop = new Set(dates);
  let log = state.log;
  let pending = state.pending;
  for (const d of drop) {
    log = withDay(log, d, []);
    pending = stampOps(pending, d, []);
  }
  const legacy = state.legacy.filter((r) => !drop.has(r.date));
  for (const id of new Set(state.legacy.filter((r) => drop.has(r.date)).map((r) => r.session))) {
    if (!drop.has(id)) pending = [...pending, { action: 'unstamp', session: id }];
  }
  commit({
    log,
    pending,
    legacy,
    undo: state.undo.filter((e) => !drop.has(e.date)),
    redo: state.redo.filter((e) => !drop.has(e.date)),
  });
}

// ---- lineup (not undoable) -------------------------------------------------

export function togglePlayer(name) {
  const s = session();
  const next = L.setPresent(s, name, !s.present.includes(name));
  if (next !== s) commit({ live: { present: next.present, match: next.match, day: L.localDate() } });
}

function withMatch(match) {
  if (match === state.live.match) return false;
  commit({ live: { ...state.live, match } });
  return true;
}

export const swap = (a, b) => withMatch(L.swapPlayers(state.live.match, a, b, dayHistory()));
export const bench = (name) => withMatch(L.benchPlayer(state.live.match, name, dayHistory()));
export const unbench = (name) => withMatch(L.unbenchPlayer(state.live.match, name, dayHistory()));
export const reshuffle = () => withMatch(L.reshuffle(state.live.match, dayHistory()));

/** A later Eastern Time date deals the same players again, without yesterday's pairs. */
export function rollDay(today = L.localDate(), rng = Math.random) {
  const live = state.live;
  if (live.day === today || (live.day && live.day > today)) return false;
  if (live.day && live.day < today && live.present.length >= 2 && live.match) {
    const match = L.planMatch(live.present, state.log[today] || [], rng);
    commit({ live: { present: [...live.present], match, day: today } });
    return true;
  }
  note({ live: { ...live, day: today } });
  return false;
}

// ---- stats ------------------------------------------------------------------

const rowToDay = (r) => ({
  date: r[0],
  session: r[1],
  player: r[2],
  played: +r[3],
  wins: +r[4],
  losses: +r[5],
  out: +r[6],
});

/** Days rows without a log don't carry a match count; whoever stayed all session played or sat every match. */
function legacyMatches(rows) {
  const most = {};
  for (const r of rows) most[r.session] = Math.max(most[r.session] || 0, (+r.played || 0) + (+r.out || 0));
  return Object.values(most).reduce((a, b) => a + b, 0);
}

/** Every day with results, newest first: { date, rows (per player), history (null for legacy), matches }. */
export function allDays() {
  const days = Object.entries(state.log).map(([date, history]) => {
    const stats = L.playerStats(history, [], state.score);
    return {
      date,
      history,
      rows: L.dayRows(date, history).days.map((r) => ({
        ...rowToDay(r),
        score: stats[r[2]]?.score ?? 0,
      })),
      matches: history.length,
    };
  });
  const logged = new Set(Object.keys(state.log));
  const legacy = {};
  for (const r of state.legacy) if (!logged.has(r.date)) (legacy[r.date] ||= []).push(r);
  for (const [date, rows] of Object.entries(legacy))
    days.push({ date, history: null, rows, matches: legacyMatches(rows) });
  return days.sort((a, b) => (a.date < b.date ? 1 : -1));
}

// ---- settings -----------------------------------------------------------------

export function gameDates() {
  const days = new Set();
  for (const [date, history] of Object.entries(state.log || {})) if (history?.length) days.add(date);
  const logged = new Set(Object.keys(state.log || {}));
  for (const row of state.legacy || []) if (row?.date && !logged.has(row.date)) days.add(row.date);
  return [...days];
}

export function setRestaurants(list) {
  const clean = L.cleanRestaurants(list);
  const picks = L.cleanMealPicks(state.mealPicks, clean);
  const prev = L.cleanRestaurants(state.restaurants);
  const prevPicks = L.cleanMealPicks(state.mealPicks, prev);
  const sameRow = (a, b) =>
    a.name === b.name &&
    a.weight === b.weight &&
    !!a.removed === !!b.removed &&
    a.address === b.address &&
    a.lat === b.lat &&
    a.lng === b.lng &&
    a.cuisine === b.cuisine &&
    a.url === b.url &&
    a.slot === b.slot;
  const sameList = clean.length === prev.length && clean.every((r, i) => sameRow(r, prev[i]));
  if (sameList && JSON.stringify(picks) === JSON.stringify(prevPicks)) return;
  commit({ restaurants: clean, mealPicks: picks });
}

export function myName(deviceId) {
  const id = String(deviceId || '');
  return Object.entries(L.cleanClaims(state.claims)).find(([, dev]) => dev === id)?.[0] || '';
}

export function setMealPick(person, restaurant, weight) {
  const all = L.cleanRestaurants(state.restaurants);
  const list = all.filter((r) => !r.removed);
  const picks = L.cleanMealPicks(state.mealPicks, all);
  const who = String(person || '').trim();
  const place = list.find((r) => r.name.toLocaleLowerCase() === String(restaurant || '').trim().toLocaleLowerCase());
  if (!who || !place) return;
  const key = Object.keys(picks).find((n) => n.toLocaleLowerCase() === who.toLocaleLowerCase()) || who;
  const mine = { ...(picks[key] || {}) };
  const w = Math.round(Number(weight));
  if (L.MEAL_WEIGHTS.includes(w)) mine[place.name] = w;
  else delete mine[place.name];
  const next = { ...picks };
  if (Object.keys(mine).length) next[key] = mine;
  else delete next[key];
  const cleaned = L.cleanMealPicks(next, all);
  if (JSON.stringify(cleaned) === JSON.stringify(picks)) return;
  commit({ mealPicks: cleaned });
}

export function claimName(name, deviceId) {
  const result = L.nextClaims(state.claims, state.roster, name, deviceId);
  if (!result.ok) return false;
  if (JSON.stringify(result.claims) !== JSON.stringify(L.cleanClaims(state.claims))) commit({ claims: result.claims });
  return true;
}

export function releaseClaim(deviceId) {
  const result = L.releaseClaims(state.claims, deviceId);
  if (!result.who) return;
  if (JSON.stringify(result.claims) !== JSON.stringify(L.cleanClaims(state.claims))) commit({ claims: result.claims });
}

export function setRoster(roster) {
  const clean = [...new Set(roster.map((n) => n.trim()).filter(Boolean))];
  commit(
    {
      roster: clean,
      pending: [...state.pending.filter((p) => p.action !== 'roster'), { action: 'roster', roster: clean }],
    },
    { remoteState: false },
  );
}

// ---- Google Sheet sync (Apps Script web app) -----------------------------

async function call(body) {
  const url = API_URL;
  const res = body
    ? await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body),
      })
    : await fetch(`${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  if (!json.ok) throw new Error(json.error || 'Sheet error');
  return json;
}

function sheetDates(days) {
  const dates = new Set();
  for (const row of days || []) if (row?.date) dates.add(String(row.date));
  return dates;
}

/** Days in `extra` that `primary` lacks stay when `dates` has them (or `dates` is unknown).
    A phone that has not pulled cannot drop a result by saving a lineup. A deleted day
    is unstamped first, so it is not in `dates` and is not kept. */
function unionLog(primary, extra, dates) {
  const log = {};
  let added = false;
  for (const [date, history] of Object.entries(primary || {})) {
    if (history?.length) log[date] = history;
  }
  for (const [date, history] of Object.entries(extra || {})) {
    if (log[date] || !history?.length) continue;
    if (dates && !dates.has(date)) continue;
    log[date] = history;
    added = true;
  }
  return added ? log : primary || {};
}

async function pullRemote() {
  try {
    return await call();
  } catch {
    return null;
  }
}

/** Fold in results the sheet still has that this phone has not seen. */
async function foldSheetResults() {
  if (!API_URL) return;
  const remote = await pullRemote();
  const extra = remote?.state?.data?.log;
  if (!extra) return;
  const merged = unionLog(state.log, extra, sheetDates(remote.days));
  if (merged === state.log) return;
  state = { ...state, log: merged };
  persist();
  emit();
}

const SCORE_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&sheet=Score`;

/** The Score tab is the point table. A failed read leaves the last table in place. */
async function refreshScore() {
  try {
    const res = await fetch(`${SCORE_URL}&t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const score = L.scoreFromCsv(await res.text());
    if (!score || JSON.stringify(score) === JSON.stringify(state.score)) return;
    state = { ...state, score };
    persist();
    emit();
  } catch {}
}

function adoptRemote(remote) {
  const next = {};
  const pendingSessions = (action) =>
    new Set(state.pending.filter((p) => p.action === action).map((p) => p.session));
  if (Array.isArray(remote.days)) {
    const stamps = pendingSessions('stamp');
    const unstamps = pendingSessions('unstamp');
    next.legacy = [
      ...remote.days.filter((d) => !unstamps.has(d.session) && !stamps.has(d.session)),
      ...state.legacy.filter((d) => stamps.has(d.session)),
    ];
  }
  if (remote.roster?.length && !state.pending.some((p) => p.action === 'roster')) next.roster = remote.roster;
  const score = L.cleanScore(remote.score);
  if (score) next.score = score;
  const rs = remote.state;
  const data = rs?.data;
  if (data && rs.updatedAt > state.updatedAt && !state.dirty) {
    if (data.log) {
      next.log = data.log;
      next.live = data.live || blankLive();
      next.undo = data.undo || [];
      next.redo = data.redo || [];
      if (Array.isArray(data.restaurants)) next.restaurants = data.restaurants;
      if (data.mealPicks && typeof data.mealPicks === 'object') next.mealPicks = data.mealPicks;
      if (data.claims && typeof data.claims === 'object') next.claims = data.claims;
    } else if (data.session) {
      Object.assign(next, fromV1(data.session), { undo: [], redo: [] });
    }
    next.updatedAt = rs.updatedAt;
  }
  state = { ...state, ...next };
  persist();
  emit();
}

export async function pull() {
  if (!API_URL) return;
  try {
    setSync({ status: 'syncing' });
    adoptRemote(await call());
    await refreshScore();
    setSync({ status: 'idle', error: '' });
    if (state.dirty || state.pending.length) scheduleFlush(0);
  } catch (err) {
    await refreshScore();
    setSync({ status: 'error', error: String(err.message || err) });
  }
}

function scheduleFlush(delay = 400) {
  if (!API_URL) return;
  clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, delay);
}

export function flush() {
  if (!API_URL) return Promise.resolve();
  if (!flushing) {
    flushing = drain().finally(() => {
      flushing = null;
      inflight = null;
    });
  }
  return flushing;
}

async function drain() {
  try {
    setSync({ status: 'syncing' });
    let restored = 0;
    while (state.pending.length || state.dirty) {
      if (state.pending.length) {
        inflight = state.pending[0];
        await call(inflight);
        state = { ...state, pending: state.pending.filter((p) => p !== inflight) };
        inflight = null;
        persist();
        continue;
      }
      await foldSheetResults();
      const sentLog = state.log;
      const body = {
        log: sentLog,
        live: state.live,
        undo: state.undo,
        redo: state.redo,
        restaurants: state.restaurants || [],
        mealPicks: state.mealPicks || {},
        claims: state.claims || {},
      };
      state = { ...state, dirty: false };
      persist();
      const res = await call({ action: 'saveState', updatedAt: state.updatedAt, state: body });
      if (res.stale && res.state) {
        adoptRemote(res);
        // The other phone won the lineup, but a result we already stamped has to stay.
        if (!state.dirty) {
          const remote = await pullRemote();
          const merged = unionLog(state.log, sentLog, remote ? sheetDates(remote.days) : null);
          if (merged !== state.log) {
            if (++restored > 3) throw new Error('Results are still catching up');
            commit({ log: merged });
          }
        }
      }
    }
    setSync({ status: 'idle', error: '' });
  } catch (err) {
    state = { ...state, dirty: true };
    persist();
    setSync({ status: 'error', error: String(err.message || err) });
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, 15000);
  }
}

addEventListener('online', () => scheduleFlush(0));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !state.dirty && !state.pending.length) pull();
});
