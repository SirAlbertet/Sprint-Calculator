const API_BASE = "https://sprint-calculator-backend.onrender.com";

// Adjustments mirrored from backend/events_config.py -- needed client-side so
// we can bridge in BOTH directions: a standalone mark feeding a 400m target
// (add the adjustment, same as before) AND a 400m-family split feeding a
// sprint target (subtract the adjustment). See that file for how each number
// was derived and validated.
const BRIDGE_400_ADJUSTMENTS = { "100m": 0.98, "150m": 1.156, "180m": 1.194, "200m": 1.19, "250m": 1.08, "300m": 0.83, "350m": 0.44 };

// ---------------------------------------------------------------------------
// Hurdle label helper: "H1" -> "Hurdle 1", but a two-hurdle span like "H1-H4"
// stays as-is (not "Hurdle 1-Hurdle 4").
// ---------------------------------------------------------------------------
function hurdleLabel(key) {
  const m = key.match(/^H(\d+)$/);
  return m ? `Hurdle ${m[1]}` : key;
}

// ---------------------------------------------------------------------------
// 100m / 200m / 400m tab
// ---------------------------------------------------------------------------
// Every selectable point/interval, in one flat pre-sorted list. Each entry:
//   value   - the tagged key used internally (source::column)
//   label   - what the person sees
//   kind    - 'point' | 'interval'
//   dist    - numeric distance (points) or [start,end] (intervals), for sorting
//   target  - true if this can be predicted (backed by a real trained model)
//   bold    - true for the 3 headline race distances (100m/200m/400m)
//
// Sourcing rule (matches the site's own convention): the sprint csvs (100m +
// 200m combined, still served by the original /predict_multiple_csvs/
// endpoint) are the "reference" family and their entries stay bare. Any
// distance that ALSO exists as a split inside the 400m gets a second,
// clearly labeled "(split 400m)" entry from that dataset. Distances that
// exist ONLY inside the 400m (250/300/350) additionally get a synthetic bare
// entry usable as a bridged "as if you ran it standalone" input (not a valid
// target -- there is no such database to train on).
const SPRINT_POINTS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 120, 150, 180, 200, 220];
const SPRINT_INTERVALS = [
  [10, 20], [20, 30], [30, 40], [40, 50], [50, 60], [60, 70], [70, 80], [80, 90], [90, 100],
  [10, 30], [20, 40], [30, 50], [40, 60], [50, 70], [60, 80], [70, 90], [80, 100], [100, 120],
  [10, 40], [20, 50], [30, 60], [40, 70], [50, 80], [60, 90], [70, 100],
  [50, 100], [100, 150], [150, 200], [180, 200], [50, 150], [100, 200],
];
const FOUR_HUNDRED_POINTS = [100, 150, 180, 200, 220, 250, 300, 350, 400]; // 50m dropped from the dropdown per request (still a real column, just not shown)
const FOUR_HUNDRED_INTERVALS = [
  [50, 100], [100, 150], [150, 200], [200, 250], [250, 300], [300, 350], [350, 400],
  [50, 150], [100, 200], [150, 250], [200, 300], [250, 350], [300, 400],
];
// Distances that get a synthetic "normal" (non-split) target/input option,
// bridged in/out of the 400m native scale via BRIDGE_400_ADJUSTMENTS. 150/180
// now included too (interior points, quadratic-interpolated the same way as
// 250/350 -- see backend/events_config.py for the derivation).
const FOUR_HUNDRED_ONLY = [150, 180, 250, 300, 350];
const HEADLINE_DISTANCES = [100, 200, 400];
// These sprint-family distances are actually splits recorded INSIDE a 200m
// effort, not their own race -- label them as such. 150/180 have no other
// sprint source to collide with, so their existing tag is just relabeled.
// 100m is different: it's genuinely a standalone race in its OWN right (the
// 100m csv) AND separately recorded as a split inside the 200m csv (column
// "100m*") -- so it gets a SECOND, distinct entry for the 200m-split value,
// tagged straight to that real column.
const SPRINT_200_SPLIT_RELABEL = [150, 180];
const SPRINT_200_SPLIT_DUPLICATE = [100];

// Option groups shown in the dropdowns, so it is always clear WHERE a time comes from:
// a full race/effort, or a split recorded inside a 100m, 200m or 400m race.
const SPRINT_GROUPS = {
  race: 'Race times (full efforts)',
  in100: 'Splits inside a 100m race',
  in200: 'Splits inside a 200m race',
  in400: 'Splits inside a 400m race',
};
const SPRINT_GROUP_ORDER = ['race', 'in100', 'in200', 'in400'];
// columns of the 200m csv (everything else on the sprint side comes from the 100m csv)
const FROM_200_POINTS = [150, 180, 220];
const FROM_200_INTERVALS = ['50-100', '100-150', '150-200', '180-200', '50-150', '100-200'];

function buildSprintFourHundredEntries() {
  const entries = [];
  const add = (e) => entries.push(Object.assign({ target: true, bold: false }, e));

  // -- full races / efforts --
  // a split inside a 100m race is run flat out from the blocks, so it counts as a full effort
  // over that distance (10m ... 90m, plus 120m running through the finish)
  SPRINT_POINTS.filter(d => d < 100 || d === 120).forEach(d => add({ value: `sprint::${d}m`, label: `${d}m`, kind: 'point', dist: d, group: 'race' }));
  add({ value: 'sprint::100m', label: '100m', kind: 'point', dist: 100, bold: true, group: 'race' });
  add({ value: 'sprint::200m', label: '200m', kind: 'point', dist: 200, bold: true, group: 'race' });
  add({ value: 'sprint::220m', label: '220m', kind: 'point', dist: 220, group: 'race' }); // 200m race, running through the finish
  add({ value: 'four_hundred::400m', label: '400m', kind: 'point', dist: 400, bold: true, group: 'race' });
  // distances that are not raced on their own: a flat-out effort over that distance,
  // bridged to/from the 400m data (e.g. a 300m time trial in training)
  FOUR_HUNDRED_ONLY.forEach(d => add({ value: `bridge400::${d}m`, label: `${d}m`, kind: 'point', dist: d, group: 'race' }));

  // -- segments inside a 100m race (100m csv); 100-120m left out on purpose --
  SPRINT_INTERVALS.filter(([a, b]) => !FROM_200_INTERVALS.includes(`${a}-${b}`) && !(a === 100 && b === 120)).forEach(([a, b]) =>
    add({ value: `sprint::${a}-${b}m`, label: `${a}–${b}m`, kind: 'interval', dist: [a, b], group: 'in100' }));

  // -- splits inside a 200m race (200m csv) --
  add({ value: 'sprint::100m*', label: '100m split', kind: 'point', dist: 100, group: 'in200' });
  FROM_200_POINTS.filter(d => d !== 220).forEach(d => add({ value: `sprint::${d}m`, label: `${d}m split`, kind: 'point', dist: d, group: 'in200' }));
  SPRINT_INTERVALS.filter(([a, b]) => FROM_200_INTERVALS.includes(`${a}-${b}`)).forEach(([a, b]) =>
    add({ value: `sprint::${a}-${b}m`, label: `${a}–${b}m segment`, kind: 'interval', dist: [a, b], group: 'in200' }));

  // -- splits inside a 400m race (400m csv); note its interval columns are "50m-100m" --
  FOUR_HUNDRED_POINTS.filter(d => d < 400).forEach(d => add({ value: `four_hundred::${d}m`, label: `${d}m split`, kind: 'point', dist: d, group: 'in400' }));
  FOUR_HUNDRED_INTERVALS.forEach(([a, b]) => add({ value: `four_hundred::${a}m-${b}m`, label: `${a}–${b}m segment`, kind: 'interval', dist: [a, b], group: 'in400' }));

  const key = (e) => [SPRINT_GROUP_ORDER.indexOf(e.group), e.kind === 'point' ? 0 : 1, e.kind === 'point' ? e.dist : e.dist[0], e.kind === 'point' ? 0 : e.dist[1]];
  entries.sort((x, y) => { const a = key(x), b = key(y); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; });
  return entries;
}

// ---------------------------------------------------------------------------
// Short Hurdles (per sex): EVERY entry (60mH, 110mH/100mH, every Hurdle-N,
// every interval) is usable as BOTH an input and a target, in any
// combination -- exactly mirroring how the site already treats splits
// elsewhere. Hurdle 1-5 and their intervals are shared by both races
// (validated adjustment 0.0), so which underlying dataset actually gets
// queried is resolved at request time in script.js, based on what's in the
// request: anything touching "60mH" forces the 60H dataset; anything
// touching Hurdle 6-10 or "110mH"/"100mH" forces the long dataset; mixing
// the two is rejected (there's no single race with both).
// ---------------------------------------------------------------------------
function buildShortHurdlesEntries(longEventLabel) {
  const entries = [];
  entries.push({ value: 'hs::60mH', label: '60mH', kind: 'point', target: true, bold: true, order: -2 });
  entries.push({ value: 'hs::110mH', label: longEventLabel, kind: 'point', target: true, bold: true, order: -1 });
  for (let i = 1; i <= 10; i++) {
    entries.push({ value: `hs::H${i}`, label: hurdleLabel(`H${i}`), kind: 'point', dist: i, target: true, bold: false, order: i });
  }
  const seqIntervals = ['H1-H2', 'H2-H3', 'H3-H4', 'H4-H5', 'H5-H6', 'H6-H7', 'H7-H8', 'H8-H9', 'H9-H10'];
  const aggIntervals = ['H1-H4', 'H4-H7', 'H7-H10'];
  [...seqIntervals, ...aggIntervals].forEach((k, i) => {
    entries.push({ value: `hs::${k}`, label: k, kind: 'interval', target: true, bold: false, order: 100 + i });
  });
  return entries;
}

// ---------------------------------------------------------------------------
// Long Hurdles (per sex): H1-H10 + 200m + Official Time (renamed "400mH").
// Run-In removed (near-empty column, not useful).
// ---------------------------------------------------------------------------
function buildLongHurdlesEntries() {
  const order = ['H1', 'H2', 'H3', 'H4', 'H5', '200m', 'H6', 'H7', 'H8', 'H9', 'H10'];
  const entries = [{ value: 'h400::Official Time', label: '400mH', kind: 'point', target: true, bold: true, order: -1 }];
  order.forEach((k, i) => {
    entries.push({ value: `h400::${k}`, label: k === '200m' ? '200m' : hurdleLabel(k), kind: 'point', target: true, bold: false, order: i });
  });
  const intervals = ['H1-H2', 'H2-H3', 'H3-H4', 'H4-H5', 'H6-H7', 'H7-H8', 'H8-H9', 'H9-H10', 'H1-H4', 'H4-H7', 'H7-H10'];
  intervals.forEach((k, i) => {
    entries.push({ value: `h400::${k}`, label: k, kind: 'interval', target: true, bold: false, order: 100 + i });
  });
  return entries;
}

const TABS = {
  "100-200-400": {
    label: "100m / 200m / 400m",
    entries: buildSprintFourHundredEntries(),
    defaultTarget: 'four_hundred::400m',
  },
  "short_hurdles_m": {
    label: "Short Hurdles — Men's",
    entries: buildShortHurdlesEntries('110mH'),
    csvEvent: { short: '60h_m', long: '110h_m' },
    defaultTarget: 'hs::110mH',
  },
  "short_hurdles_w": {
    label: "Short Hurdles — Women's",
    entries: buildShortHurdlesEntries('100mH'),
    csvEvent: { short: '60h_w', long: '100h_w' },
    defaultTarget: 'hs::110mH',
  },
  "long_hurdles_m": {
    label: "Long Hurdles — Men's",
    entries: buildLongHurdlesEntries(),
    csvEvent: '400h_m',
    defaultTarget: 'h400::Official Time',
  },
  "long_hurdles_w": {
    label: "Long Hurdles — Women's",
    entries: buildLongHurdlesEntries(),
    csvEvent: '400h_w',
    defaultTarget: 'h400::Official Time',
  },
};

const MODE_GROUPS = [
  { key: "sprint", label: "Sprint (100m / 200m / 400m)", tabs: { "": "100-200-400" } },
  { key: "short_hurdles", label: "Short Hurdles", tabs: { "Men's": "short_hurdles_m", "Women's": "short_hurdles_w" } },
  { key: "long_hurdles", label: "Long Hurdles", tabs: { "Men's": "long_hurdles_m", "Women's": "long_hurdles_w" } },
];

if (typeof module !== 'undefined') {
  module.exports = {
    BRIDGE_400_ADJUSTMENTS, hurdleLabel, TABS, MODE_GROUPS, SPRINT_GROUPS,
    SPRINT_POINTS, FOUR_HUNDRED_POINTS, FOUR_HUNDRED_ONLY, HEADLINE_DISTANCES,
  };
}
