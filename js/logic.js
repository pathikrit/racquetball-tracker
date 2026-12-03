// Pure lineup logic. No DOM, no storage; `rng` is injectable for tests.

export const DEFAULT_ROSTER = ['Doug', 'Leo', 'Linh', 'Nate', 'Rick'];
export const MAX_ON_COURT = 4;

/** 24 Hour Fitness, 260 Route 4, Paramus. Restaurant distance is measured from here. */
export const GYM = { lat: 40.913763, lng: -74.049378 };

const MILES_PER_KM = 0.621371;

/** Restaurant search stays inside this many miles of the gym. */
export const SEARCH_MILES = 30;

/** Box around the gym that contains the search circle. Places outside it are not requested. */
export function searchBounds(here = GYM) {
  const km = SEARCH_MILES / MILES_PER_KM + 1;
  const latDelta = km / 110.574;
  const lngDelta = km / (111.32 * Math.cos((here.lat * Math.PI) / 180));
  return {
    north: here.lat + latDelta,
    south: here.lat - latDelta,
    east: here.lng + lngDelta,
    west: here.lng - lngDelta,
  };
}

/** True when a distance in kilometers is known and no farther than the search limit. */
export function withinSearchMiles(km) {
  const mi = Number(km) * MILES_PER_KM;
  return Number.isFinite(mi) && mi <= SEARCH_MILES;
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const EASTERN = 'America/New_York';

/** Calendar date in Eastern Time, `YYYY-MM-DD`. Evening games stay on that ET day. */
export function localDate(d = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: EASTERN,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Add calendar days to a `YYYY-MM-DD` date. */
export function addDays(date, n) {
  const [y, m, d] = String(date).split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + n));
  const p = (x) => String(x).padStart(2, '0');
  return `${utc.getUTCFullYear()}-${p(utc.getUTCMonth() + 1)}-${p(utc.getUTCDate())}`;
}

const tidy = (value, max) => String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const nameKey = (name) => tidy(name, 80).toLocaleLowerCase();

/**
 * The list used until the sheet's Restaurants tab has rows. The row order is the dinner
 * rotation, and places that share a cuisine take turns on one step. A preference of
 * `-Doug, -Nate` makes the place an option only when Doug and Nate are both out.
 * Cast Iron Pot is the Fairview shop, open until midnight Sunday through Thursday.
 * Old Bukhara's site posts 11am–2am without a day-by-day table. ReBar's bar is open
 * until 1am. Its kitchen closes at 10pm Wednesday and 10:30pm Thursday.
 */
export const DEFAULT_RESTAURANTS = [
  { name: 'Viva Margarita', cuisine: 'Mexican', address: '774 Main St, Hackensack, NJ 07601' },
  { name: 'Lulu', cuisine: 'Mediterranean', address: '63 Nathaniel Place, Englewood, NJ 07631' },
  {
    name: 'Old Bukhara',
    cuisine: 'Uzbek',
    preferences: '-Doug, -Nate',
    address: '606 Kinderkamack Rd, River Edge, NJ 07661',
  },
  { name: 'Obaltan', cuisine: 'Korean BBQ', address: '799 Abbott Blvd, Fort Lee, NJ 07024' },
  { name: 'The Kalbi', cuisine: 'Korean BBQ', address: '150 Sylvan Ave, Englewood Cliffs, NJ 07632' },
  { name: 'Cast Iron Pot', cuisine: 'Korean BBQ', address: '356 Bergen Blvd, Fairview, NJ 07650' },
  { name: 'ReBar', cuisine: 'Sports Bar', preferences: '-Nate', address: '132 Essex St, Lodi, NJ 07644' },
];

/** Rows of the Restaurants tab: a name, and a cuisine, preferences, and address when given.
    The first spelling of a name is kept and later ones are dropped. A bare string is a name. */
export function cleanRestaurants(list) {
  const out = [];
  const seen = new Set();
  for (const raw of list || []) {
    const from = raw && typeof raw === 'object' ? raw : { name: raw };
    const name = tidy(from.name, 80);
    if (!name || seen.has(nameKey(name))) continue;
    seen.add(nameKey(name));
    const entry = { name };
    const cuisine = tidy(from.cuisine, 40);
    const preferences = tidy(from.preferences, 120);
    const address = tidy(from.address, 180);
    if (cuisine) entry.cuisine = cuisine;
    if (preferences) entry.preferences = preferences;
    if (address) entry.address = address;
    out.push(entry);
  }
  return out;
}

/** The list to show: the tab's rows, or the defaults until it has any. */
export function savedRestaurants(list) {
  const rows = cleanRestaurants(list);
  return rows.length ? rows : cleanRestaurants(DEFAULT_RESTAURANTS);
}

export function withoutRestaurant(list, name) {
  return cleanRestaurants(list).filter((r) => nameKey(r.name) !== nameKey(name));
}

/** Add a place at the end. A name already on the list is left as it is. */
export function withRestaurant(list, place) {
  return cleanRestaurants([...cleanRestaurants(list), place]);
}

/** Replace the address of a place already on the list. */
export function updateRestaurantAddress(list, name, place) {
  const address = tidy(place?.address, 180);
  if (!address) return cleanRestaurants(list);
  return cleanRestaurants(list).map((r) => (nameKey(r.name) === nameKey(name) ? { ...r, address } : r));
}

/** The players a preference such as `-Doug, -Nate` wants out. Anything without a leading minus names nobody. */
export function mustBeOut(preferences) {
  return String(preferences || '')
    .split(/[,;]/)
    .map((part) => /^\s*[-−–]\s*(.+?)\s*$/.exec(part)?.[1])
    .filter(Boolean);
}

function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const lat1 = a.lat * rad;
  const lat2 = b.lat * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Street and city from a Photon place, when the search result has them. */
export function formatPlaceAddress(props = {}) {
  const street = [props.housenumber, props.street].filter(Boolean).join(' ');
  const city = props.city || props.town || props.village || props.locality || '';
  const region = props.state || '';
  return [street, [city, region].filter(Boolean).join(', ')].filter(Boolean).join(', ');
}

/** Named places from a Photon response. With a location, the nearest one is first.
    The same name at the same address is listed once. */
export function placesFromPhoton(features, here) {
  const found = [];
  for (const feature of features || []) {
    const props = feature?.properties || {};
    const name = String(props.name || '').trim().replace(/\s+/g, ' ');
    const [lng, lat] = feature?.geometry?.coordinates || [];
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const place = { name, lat, lng };
    const address = formatPlaceAddress(props);
    if (address) place.address = address;
    if (here) place.km = distanceKm(here, place);
    found.push(place);
  }
  if (here) found.sort((a, b) => a.km - b.km || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const out = [];
  const seen = new Set();
  for (const place of found) {
    const where = place.address
      ? place.address.toLocaleLowerCase()
      : `${place.lat.toFixed(3)},${place.lng.toFixed(3)}`;
    const key = `${place.name.toLocaleLowerCase()}|${where}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(place);
  }
  return out;
}

/** Place predictions from Google, in the order Google returned them.
    The same name at the same address is listed once. `distanceMeters` becomes kilometers. */
export function placesFromGoogle(predictions) {
  const out = [];
  const seen = new Set();
  for (const raw of predictions || []) {
    const name = String(raw?.name || '').trim().replace(/\s+/g, ' ');
    if (!name) continue;
    const address = String(raw?.address || '').trim().replace(/\s+/g, ' ');
    const where = address ? address.toLocaleLowerCase() : String(raw?.placeId || name).toLocaleLowerCase();
    const key = `${name.toLocaleLowerCase()}|${where}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const place = { name };
    if (address) place.address = address;
    const meters = Number(raw?.distanceMeters);
    if (Number.isFinite(meters)) place.km = meters / 1000;
    if (raw?.placeId) place.placeId = raw.placeId;
    out.push(place);
  }
  return out;
}

const REGION =
  /^(?:AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)(?:\s+\d{5}(?:-\d{4})?)?$/i;
const REGION_NAMES = new Set([
  'alabama', 'alaska', 'arizona', 'arkansas', 'california', 'colorado', 'connecticut', 'delaware',
  'district of columbia', 'florida', 'georgia', 'hawaii', 'idaho', 'illinois', 'indiana', 'iowa',
  'kansas', 'kentucky', 'louisiana', 'maine', 'maryland', 'massachusetts', 'michigan', 'minnesota',
  'mississippi', 'missouri', 'montana', 'nebraska', 'nevada', 'new hampshire', 'new jersey',
  'new mexico', 'new york', 'north carolina', 'north dakota', 'ohio', 'oklahoma', 'oregon',
  'pennsylvania', 'rhode island', 'south carolina', 'south dakota', 'tennessee', 'texas', 'utah',
  'vermont', 'virginia', 'washington', 'west virginia', 'wisconsin', 'wyoming',
]);

function isRegion(part) {
  return REGION.test(part) || REGION_NAMES.has(part.toLowerCase());
}

/** City from a saved place address, such as Fort Lee in "799 Abbott Blvd, Fort Lee, NJ 07024, USA". */
export function placeCity(address) {
  let parts = String(address || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (/^(?:usa|u\.s\.a\.|us|united states(?: of america)?)$/i.test(parts.at(-1) || '')) parts = parts.slice(0, -1);
  if (parts.length < 2) return '';
  const last = parts[parts.length - 1];
  return isRegion(last) ? parts[parts.length - 2] : last;
}

export function formatMiles(km) {
  const mi = Number(km) * MILES_PER_KM;
  if (!Number.isFinite(mi)) return '';
  if (mi < 10) return `${(Math.round(mi * 10) / 10).toFixed(1)} mi`;
  return `${Math.round(mi)} mi`;
}

/** A link that opens the maps app at this place. `platform` is ios, android, or web. */
/** Google Maps search for this place. The name is included so the pin matches the restaurant. */
export function googleMapsUrl(place) {
  const query = [tidy(place?.name, 80), tidy(place?.address, 180)].filter(Boolean).join(' ');
  if (!query) return '';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function missingAll(present, names) {
  if (!Array.isArray(present)) return false;
  const here = new Set(present.map((n) => String(n).trim().toLocaleLowerCase()).filter(Boolean));
  return names.every((n) => !here.has(n.toLocaleLowerCase()));
}

/** Whether a place is an option for the players who are there. With nobody known yet,
    a place that depends on who is out is not. */
const isOpen = (place, present) => {
  const out = mustBeOut(place.preferences);
  return !out.length || missingAll(present, out);
};

/** The places that are options for the players who are there, in list order. */
export function openRestaurants(list, present) {
  return cleanRestaurants(list).filter((r) => isOpen(r, present));
}

/**
 * The place for `date`. Game days before it each take one step, and so does `date`.
 * A day with no games is not a step for the days after it.
 * The steps are the cuisines in list order. Places that share a cuisine take turns each
 * time that step is used. A step with no place open for the players there is skipped.
 * `presentByDate` maps a day to the names who are there.
 */
export function restaurantFor(date, list, gameDays = [], presentByDate = {}) {
  const entries = cleanRestaurants(list);
  if (!entries.length) return '';
  const stepOf = (r) => (r.cuisine ? `cuisine:${r.cuisine.toLocaleLowerCase()}` : `name:${nameKey(r.name)}`);
  const steps = [...new Set(entries.map(stepOf))];
  const days = [...new Set((gameDays || []).filter((d) => d && d < date))].sort();
  days.push(date);
  const attendance = presentByDate && typeof presentByDate === 'object' ? presentByDate : {};
  const used = {};
  let stepAt = 0;
  let pick = '';
  for (const day of days) {
    const present = Object.prototype.hasOwnProperty.call(attendance, day) ? attendance[day] : null;
    let chosen = '';
    for (let tries = 0; tries < steps.length && !chosen; tries++) {
      const step = steps[stepAt % steps.length];
      stepAt += 1;
      const places = entries.filter((r) => stepOf(r) === step && isOpen(r, present));
      if (!places.length) continue;
      used[step] = (used[step] || 0) + 1;
      chosen = places[(used[step] - 1) % places.length].name;
    }
    if (chosen) pick = chosen;
  }
  return pick;
}

/** The position `shift` steps from `start` in a list of `count`, wrapping at both ends. */
export function cycleIndex(start, shift, count) {
  if (!(count > 0)) return -1;
  return (((start + shift) % count) + count) % count;
}

export function newSession() {
  return { id: uid(), date: localDate(), present: [], seen: [], match: null, history: [] };
}

export const modeOf = (sides) =>
  !sides ? '' : sides.length === 3 ? '3way' : sides[0].length === 2 ? '2v2' : '1v1';

const GAMES = ['triples', 'singles', 'doubles'];
const GAME_NAME = {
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

const scoreNum = (value) => {
  if (value == null) return NaN;
  const text = String(value).trim().replace(/[−–—]/g, '-');
  if (!text) return NaN;
  return Number(text);
};

/** Losing players for each winning player: two in a triple, one in singles and doubles. */
const LOSERS_PER_WINNER = { triples: 2, singles: 1, doubles: 1 };

/**
 * The point table from the Scoring tab's winner points ({ triples: 4, singles: 3, doubles: 2 }).
 * The losing players split the winners' total, so a match sums to zero. An incomplete table is rejected.
 */
export function cleanScore(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (const game of GAMES) {
    const given = raw[game];
    const win = scoreNum(given && typeof given === 'object' ? given.win : given);
    if (!Number.isFinite(win)) return null;
    out[game] = { win, loss: win ? -win / LOSERS_PER_WINNER[game] : 0 };
  }
  return out;
}

const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const src = String(text || '').replace(/^\uFEFF/, '');
  const pushRow = () => {
    row.push(cell);
    cell = '';
    if (row.some((value) => value !== '')) rows.push(row);
    row = [];
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      pushRow();
    } else cell += c;
  }
  if (cell !== '' || row.length) pushRow();
  return rows;
};

/** Parse the Scoring tab's CSV export (Game, Winner) into the point table. */
export function scoreFromCsv(text) {
  const raw = {};
  for (const record of parseCsv(text)) {
    const game = GAME_NAME[String(record[0] || '').trim().toLowerCase()];
    if (!game) continue;
    raw[game] = record[1];
  }
  return cleanScore(raw);
}

const scoreRow = (sides, score) => {
  if (!score) return null;
  const mode = modeOf(sides);
  const game = mode === '3way' ? 'triples' : mode === '2v2' ? 'doubles' : 'singles';
  return score[game] || null;
};

/** Points one player gains or loses for a match. Sitters are not on a side. `score` is the point table. */
export const pointsFor = (m, won, score) => {
  const row = scoreRow(m.sides, score);
  if (!row) return 0;
  return won ? row.win : row.loss;
};

export const winnersOf = (m) => m.sides[m.win];
export const losersOf = (m) => m.sides.filter((_, i) => i !== m.win).flat();
export const onCourt = (match) => (match ? match.sides.flat() : []);

const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const teamKey = (team) => [...team].sort().join('+');
const matchupKey = (sides) => sides.map(teamKey).sort().join(' v ');

export function playerStats(history, names = [], score) {
  const s = {};
  const get = (n) => (s[n] ??= { played: 0, wins: 0, losses: 0, out: 0, score: 0 });
  names.forEach(get);
  for (const m of history) {
    m.sides.forEach((side, i) =>
      side.forEach((p) => {
        const r = get(p);
        const won = i === m.win;
        r.played++;
        if (won) r.wins++;
        else r.losses++;
        r.score += pointsFor(m, won, score);
      }),
    );
    (m.out || []).forEach((p) => get(p).out++);
  }
  return s;
}

export function pairCounts(history) {
  const pc = {};
  const mc = {};
  for (const m of history) {
    if (modeOf(m.sides) !== '2v2') continue;
    for (const [a, b] of m.sides) pc[pairKey(a, b)] = (pc[pairKey(a, b)] || 0) + 1;
    const k = matchupKey(m.sides);
    mc[k] = (mc[k] || 0) + 1;
  }
  return { pc, mc };
}

/** The last result's winning pair (2v2 only) — they must not be teammates next. */
export function blockedPair(history) {
  const last = history.at(-1);
  if (!last || modeOf(last.sides) !== '2v2') return null;
  return winnersOf(last);
}

function shuffle(arr, rng) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function combinations(arr, k) {
  if (k === 0) return [[]];
  if (arr.length < k) return [];
  const [head, ...rest] = arr;
  return [...combinations(rest, k - 1).map((c) => [head, ...c]), ...combinations(rest, k)];
}

const isBlocked = (team, blocked) =>
  !!blocked && team.length === 2 && team.includes(blocked[0]) && team.includes(blocked[1]);

/** All legal side arrangements for the given on-court players, each with a score (lower = better). */
export function arrangements(active, history) {
  if (active.length < 2) return [];
  if (active.length !== 4) return [{ sides: active.map((p) => [p]), score: 0 }];
  const { pc, mc } = pairCounts(history);
  const blocked = blockedPair(history);
  const [a, b, c, d] = active;
  return [
    [
      [a, b],
      [c, d],
    ],
    [
      [a, c],
      [b, d],
    ],
    [
      [a, d],
      [b, c],
    ],
  ]
    .filter((sides) => !sides.some((t) => isBlocked(t, blocked)))
    .map((sides) => ({
      sides,
      score:
        (pc[pairKey(...sides[0])] || 0) +
        (pc[pairKey(...sides[1])] || 0) +
        0.1 * (mc[matchupKey(sides)] || 0),
    }));
}

function pickBest(options, rng) {
  if (!options.length) return null;
  const min = Math.min(...options.map((o) => o.score));
  const best = options.filter((o) => o.score - min < 1e-9);
  return best[Math.floor(rng() * best.length)];
}

/**
 * Sit-out priority (first = sits out first):
 *   1. losers of the last match (winners stay on, per the house rule),
 *   2. everyone else except the last winners,
 *   3. the last winners;
 * within a tier, whoever has played the most today sits first, then whoever has sat out least.
 */
function sitOutKey(p, st, history) {
  const last = history.at(-1);
  let tier = 1;
  if (last) {
    if (losersOf(last).includes(p)) tier = 0;
    else if (winnersOf(last).includes(p)) tier = 2;
  }
  const r = st[p] || { played: 0, out: 0 };
  return [tier, -r.played, r.out];
}

const cmpKey = (x, y) => {
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};

/** Choose who sits out and how the rest are split, given who is present. */
export function planMatch(present, history, rng = Math.random) {
  if (present.length < 2) return null;
  const outCount = Math.max(0, present.length - MAX_ON_COURT);
  const st = playerStats(history, present);

  let outChoices = [[]];
  if (outCount > 0) {
    const ranked = shuffle(present, rng)
      .map((p) => ({ p, k: sitOutKey(p, st, history) }))
      .sort((x, y) => cmpKey(x.k, y.k));
    const boundary = ranked[outCount - 1].k;
    const fixed = ranked.filter((r) => cmpKey(r.k, boundary) < 0).map((r) => r.p);
    const tied = ranked.filter((r) => cmpKey(r.k, boundary) === 0).map((r) => r.p);
    outChoices = combinations(tied, outCount - fixed.length).map((c) => [...fixed, ...c]);
  }

  const options = outChoices.flatMap((out) => {
    const active = shuffle(
      present.filter((p) => !out.includes(p)),
      rng,
    );
    return arrangements(active, history).map((a) => ({ ...a, out }));
  });
  const best = pickBest(options, rng);
  return best && { sides: best.sides, out: best.out };
}

/** Re-split the current on-court players into a different legal arrangement, keeping the bench. */
export function reshuffle(match, history, rng = Math.random) {
  if (!match) return match;
  const active = onCourt(match);
  const current = matchupKey(match.sides);
  const all = arrangements(shuffle(active, rng), history);
  const others = all.filter((a) => matchupKey(a.sides) !== current);
  const pick = pickBest(others.length ? others : all, rng);
  return pick ? { sides: pick.sides, out: [...match.out] } : match;
}

/** Rebuild sides after the on-court set changed by one (manual bench/unbench). */
function reshape(active, prevSides, history, rng) {
  if (active.length < 2) return null;
  if (active.length === 4) {
    const keep = prevSides && prevSides.length === 2 && prevSides.every((t) => t.length === 2);
    if (keep && active.every((p) => prevSides.flat().includes(p))) return prevSides;
    return pickBest(arrangements(shuffle(active, rng), history), rng).sides;
  }
  return active.map((p) => [p]);
}

export function benchPlayer(match, name, history, rng = Math.random) {
  if (!match || !onCourt(match).includes(name)) return match;
  const active = onCourt(match).filter((p) => p !== name);
  if (active.length < 2) return match;
  return { sides: reshape(active, null, history, rng), out: [...match.out, name] };
}

export function unbenchPlayer(match, name, history, rng = Math.random) {
  if (!match || !match.out.includes(name)) return match;
  const active = onCourt(match);
  if (active.length >= MAX_ON_COURT) return match;
  return {
    sides: reshape([...active, name], null, history, rng),
    out: match.out.filter((p) => p !== name),
  };
}

/**
 * Swap two players' spots. Court<->bench changes who plays, so the teams are re-picked (never just
 * the newcomer dropped into the old spot when another legal split exists). Court<->court swaps that
 * would team up the last winning pair are refused (the same match is returned).
 */
export function swapPlayers(match, a, b, history = [], rng = Math.random) {
  if (!match || a === b) return match;
  const sw = (p) => (p === a ? b : p === b ? a : p);
  const swapped = { sides: match.sides.map((t) => t.map(sw)), out: match.out.map(sw) };
  const benchChanged = match.out.includes(a) !== match.out.includes(b);
  if (benchChanged) {
    const active = onCourt(swapped);
    if (active.length !== 4) return swapped;
    const inPlace = matchupKey(swapped.sides);
    const all = arrangements(shuffle(active, rng), history);
    const fresh = all.filter((o) => matchupKey(o.sides) !== inPlace);
    const pick = pickBest(fresh.length ? fresh : all, rng);
    return pick ? { sides: pick.sides, out: swapped.out } : swapped;
  }
  const blocked = blockedPair(history);
  return swapped.sides.some((t) => isBlocked(t, blocked)) ? match : swapped;
}

export function recordWin(session, sideIdx, rng = Math.random, now = Date.now()) {
  const m = session.match;
  if (!m || sideIdx < 0 || sideIdx >= m.sides.length) return session;
  const history = [...session.history, { sides: m.sides, out: m.out, win: sideIdx, t: now }];
  return { ...session, history, match: planMatch(session.present, history, rng) };
}

export function setPresent(session, name, isPresent, rng = Math.random) {
  const has = session.present.includes(name);
  if (has === isPresent) return session;
  const present = isPresent ? [...session.present, name] : session.present.filter((p) => p !== name);
  const seen = session.seen.includes(name) || !isPresent ? session.seen : [...session.seen, name];
  const date = session.present.length || session.history.length ? session.date : localDate();
  return { ...session, date, present, seen, match: planMatch(present, session.history, rng) };
}

/**
 * Wall clock of a win's real timestamp (epoch ms) in Eastern Time.
 * 'hhmm' is 24-hour "13:30" for the sheet; the default is "1:30 PM" for the UI.
 * Missing or non-positive values return ''.
 */
export function formatTimeET(ms, kind = 'label') {
  const n = +ms;
  if (!Number.isFinite(n) || n <= 0) return '';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: EASTERN,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(n));
  const hh = parts.find((p) => p.type === 'hour')?.value;
  const mm = parts.find((p) => p.type === 'minute')?.value;
  if (hh == null || mm == null) return '';
  let h = Number(hh);
  if (h === 24) h = 0;
  if (kind === 'hhmm') return `${String(h).padStart(2, '0')}:${mm}`;
  return `${h % 12 || 12}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Rows for the Matches tab: Date, Time, Side 1, Side 2, Side 3, Winner, Sat out. */
export function matchRows(date, history) {
  return history.map((m) => {
    const sides = m.sides.map((t) => t.join('+'));
    return [
      date,
      formatTimeET(m.t, 'hhmm'),
      sides[0] || '',
      sides[1] || '',
      sides[2] || '',
      `Side ${m.win + 1}`,
      (m.out || []).join('+'),
    ];
  });
}

/** The instant of a `YYYY-MM-DD` date and `HH:MM` time on an Eastern Time clock. 0 when either is not valid. */
export function easternMs(date, time) {
  const clock = /^(\d{1,2}):(\d{2})/.exec(String(time || '').trim());
  if (!clock || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return 0;
  const hhmm = `${clock[1].padStart(2, '0')}:${clock[2]}`;
  const utc = Date.parse(`${date}T${hhmm}:00Z`);
  if (!Number.isFinite(utc)) return 0;
  // Eastern Time is five hours behind UTC, or four in summer.
  for (const hours of [5, 4]) {
    const t = utc + hours * 3600000;
    if (localDate(new Date(t)) === date && formatTimeET(t, 'hhmm') === hhmm) return t;
  }
  return utc + 5 * 3600000;
}

const sideNames = (cell) =>
  String(cell || '')
    .split('+')
    .map((n) => n.trim())
    .filter(Boolean);

/**
 * The results by day, { 'YYYY-MM-DD': [{ sides, win, out, t }] }, from the Matches tab's rows,
 * in row order. A row without a date, two sides, or a winner on one of its sides is skipped.
 */
export function logFromRows(rows) {
  const log = {};
  for (const row of rows || []) {
    const date = String(row?.[0] || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const sides = [row[2], row[3], row[4]].map(sideNames).filter((side) => side.length);
    const winner = String(row[5] || '').trim();
    const numbered = /^(?:side\s*)?(\d)$/i.exec(winner);
    // `Side 2` is the usual form. The winning side's names, `Rick+Nate`, are read as well.
    const win = numbered ? +numbered[1] - 1 : sides.findIndex((side) => side.join('+') === sideNames(winner).join('+'));
    if (sides.length < 2 || !(win >= 0 && win < sides.length)) continue;
    (log[date] ||= []).push({ sides, out: sideNames(row[6]), win, t: easternMs(date, row[1]) });
  }
  return log;
}

/** One day's totals per player: { date, player, played, wins, losses, out, score }. */
export function dayTotals(date, history, score) {
  const names = [...new Set(history.flatMap((m) => [...m.sides.flat(), ...(m.out || [])]))];
  const st = playerStats(history, names, score);
  return names.map((player) => {
    const r = st[player];
    return { date, player, played: r.played, wins: r.wins, losses: r.losses, out: r.out, score: r.score };
  });
}

/**
 * Order stats rows. Singles, Doubles, Triples, and Total use win percent.
 * A player with no games in that column stays last whether the rest go up or down.
 * Score uses the point total. Names break a tie, A–Z.
 */
export function compareStatRows(a, b, key, dir) {
  const byPlayer = String(a.player).localeCompare(String(b.player), undefined, { sensitivity: 'base' });
  if (!key || key === 'player') return key === 'player' && dir === 'desc' ? -byPlayer : byPlayer;
  const sign = dir === 'asc' ? 1 : -1;
  const value = (row) => {
    if (key === 'score') return Number.isFinite(+row.score) ? +row.score : null;
    const rec = key === 'played' ? row : row[key] || {};
    const played = +rec.played || 0;
    if (!played) return null;
    return (+rec.wins || 0) / played;
  };
  const av = value(a);
  const bv = value(b);
  if (av == null || bv == null) {
    if (av == null && bv == null) return byPlayer;
    return av == null ? 1 : -1;
  }
  const diff = av - bv;
  return diff ? sign * diff : byPlayer;
}

const blankMode = () => ({ wins: 0, played: 0 });
const MODE_KEY = { '1v1': 'singles', '2v2': 'doubles', '3way': 'triples' };

/** Per player for the stats table, totaled from the match logs of `days`. */
export function matchTotals(days, score) {
  const by = {};
  const get = (player) =>
    (by[player] ??= {
      player,
      played: 0,
      wins: 0,
      losses: 0,
      score: 0,
      singles: blankMode(),
      doubles: blankMode(),
      triples: blankMode(),
    });
  for (const day of days || []) {
    for (const m of day.history || []) {
      const mode = MODE_KEY[modeOf(m.sides)];
      m.sides.forEach((side, i) => {
        const won = i === m.win;
        for (const p of side) {
          const r = get(p);
          r.played++;
          if (won) r.wins++;
          else r.losses++;
          r.score += pointsFor(m, won, score);
          if (!mode) continue;
          r[mode].played++;
          if (won) r[mode].wins++;
        }
      });
      for (const p of m.out || []) get(p);
    }
  }
  return Object.values(by);
}

/** The day an arrow may open. Forward can land on today. It does not pass today or the first result. */
export function neighborDate(date, dates, dir, today) {
  const played = [...new Set((dates || []).filter(Boolean))].sort();
  if (dir < 0) return played.filter((d) => d < date).at(-1) || '';
  const next = played.find((d) => d > date && d <= today);
  if (next) return next;
  if (date < today) return today;
  return '';
}

/** Keep a year or month offset inside the first result period and the current period. */
export function clampPeriodOffset(scope, offset, today, firstDate) {
  const n = Number(offset) || 0;
  if (scope !== 'year' && scope !== 'month') return 0;
  const [year, month] = String(today).split('-').map(Number);
  if (!year || !month) return 0;
  const first = firstDate && firstDate <= today ? firstDate : today;
  if (scope === 'year') {
    const min = Number(first.slice(0, 4));
    const y = Math.min(year, Math.max(min, year + n));
    return y - year;
  }
  const [fy, fm] = first.split('-').map(Number);
  const min = fy * 12 + (fm - 1);
  const max = year * 12 + (month - 1);
  const index = Math.min(max, Math.max(min, max + n));
  return index - max;
}

/** The 4 / 3 / 2 table, used when the sheet has not loaded. */
export const STANDARD_SCORE = {
  triples: { win: 4, loss: -2 },
  singles: { win: 3, loss: -3 },
  doubles: { win: 2, loss: -2 },
};

/** The score dialog: who has the harder win, then the points for each game, hardest first. */
export function scoreReasons(score) {
  const table = cleanScore(score) || STANDARD_SCORE;
  const t = table.triples;
  const s = table.singles;
  const d = table.doubles;
  const n = formatScore;
  return {
    lead: 'Winning from hardest to easiest:',
    order: 'Triples > Singles > Doubles',
    games: [
      { name: 'Triples', text: `${n(t.win)} for winner; ${n(t.loss)} each for the two losers` },
      { name: 'Singles', text: `${n(s.win)} for winner; ${n(s.loss)} for loser` },
      { name: 'Doubles', text: `${n(d.win)} each for the two winners; ${n(d.loss)} each for the two losers` },
    ],
  };
}

/** Signed points, with a plus on positive totals. Halves stay one decimal. */
export function formatScore(n) {
  const v = Math.round(+n * 10) / 10;
  const text = Number.isInteger(v) ? String(v) : v.toFixed(1);
  return v > 0 ? `+${text}` : text;
}

/**
 * Crown: the highest score. Poop: the lowest score.
 * Only someone who played at least one game is eligible. A tie for either
 * names no one. Someone who would hold both keeps only the crown.
 */
export const dayStars = (history, score) =>
  starsOf(Object.entries(playerStats(history, [], score)).map(([player, r]) => ({ player, ...r })));

/** Same as dayStars, from per-player totals ({ player, played, score } or wins and losses). */
export function starsOf(records) {
  const ranked = records
    .filter((r) => r.played >= 1)
    .map((r) => ({
      p: r.player,
      score: r.score != null ? +r.score : (+r.wins || 0) - (+r.losses || 0),
    }));
  if (ranked.length < 2) return { crown: null, poop: null };
  const high = [...ranked].sort((a, b) => b.score - a.score);
  const low = [...ranked].sort((a, b) => a.score - b.score);
  const crown = high[0].score === high[1].score ? null : high[0].p;
  const poop = low[0].score === low[1].score ? null : low[0].p;
  return { crown, poop: poop === crown ? null : poop };
}
