// World Athletics points calculator.
// Uses the exact lookup values of the World Athletics Scoring Tables of Athletics
// (2025 revised edition) stored in data/wa-scoring-2025.json -- no curve fitting.
// Official rule: if a performance falls between two values, the LOWER score applies.

(function () {
  const DATA_URL = 'data/wa-scoring-2025.json';
  const GROUP_ORDER = ['Sprints', 'Hurdles', 'Middle distance', 'Long distance', 'Road running',
    'Jumps', 'Throws', 'Combined events', 'Relays', 'Race walking (track)', 'Race walking (road)'];
  // Events shown in the "equivalent marks" table
  const EQUIV = {
    M: { out: ['100m', '200m', '400m', '800m', '1500m', 'Mile', '5000m', '10000m', 'HM', 'Marathon', '110mH', '400mH', 'HJ', 'PV', 'LJ', 'TJ', 'SP', 'DT', 'HT', 'JT'],
         sh: ['60m', '200m sh', '400m sh', '800m sh', '1500m sh', 'Mile sh', '3000m sh', '60mH', 'HJ', 'PV', 'LJ', 'TJ', 'SP'] },
    W: { out: ['100m', '200m', '400m', '800m', '1500m', 'Mile', '5000m', '10000m', 'HM', 'Marathon', '100mH', '400mH', 'HJ', 'PV', 'LJ', 'TJ', 'SP', 'DT', 'HT', 'JT'],
         sh: ['60m', '200m sh', '400m sh', '800m sh', '1500m sh', 'Mile sh', '3000m sh', '60mH', 'HJ', 'PV', 'LJ', 'TJ', 'SP'] },
  };
  // Hand times (from the tables' introduction): sprints and hurdles up to 200m +0.24s; 300m, 400m and 400mH +0.14s
  // In training the watch usually starts on the athlete's first movement: +0.45s (same as our sprint calculator)
  const TRAINING_HAND = 45; // site-wide hand-time conversion (+0.45s)
  const HAND = { '50m': 24, '55m': 24, '60m': 24, '100m': 24, '200m': 24, '200m sh': 24,
    '50mH': 24, '55mH': 24, '60mH': 24, '100mH': 24, '110mH': 24,
    '300m': 14, '300m sh': 14, '400m': 14, '400m sh': 14, '300mH': 14, '400mH': 14 };

  const state = { data: null, sex: 'M', venue: 'out', mode: 'mark' };
  const $ = (id) => document.getElementById(id);

  // ---------- data ----------
  function decode(raw) {
    const out = { M: {}, W: {} };
    for (const sex of ['M', 'W']) {
      for (const [code, e] of Object.entries(raw[sex])) {
        const P = new Array(e.p.length), H = new Array(e.m.length);
        let p = 0, m = 0;
        for (let i = 0; i < e.p.length; i++) {
          p = i === 0 ? e.p[0] : p - e.p[i];
          m = i === 0 ? e.m[0] : (e.lo ? m + e.m[i] : m - e.m[i]);
          P[i] = p; H[i] = m * e.k; // H = mark in hundredths
        }
        out[sex][code] = { code, name: e.n, group: e.g, unit: e.u, lo: e.lo, venue: e.v, P, H, k: e.k, mixed: !!e.mixed };
      }
    }
    // mixed relays are stored once (identical for both sexes)
    for (const [code, e] of Object.entries(out.M)) if (e.mixed) out.W[code] = e;
    return out;
  }

  function eventsFor(sex, venue) {
    return Object.values(state.data[sex]).filter(e =>
      venue === 'sh' ? (e.venue === 'sh' || e.venue === 'both') : (e.venue === 'out' || e.venue === 'both'));
  }

  // ---------- parsing / formatting ----------
  function parseMark(str, ev) {
    if (!str) return null;
    let s = str.trim().replace(',', '.').replace(/\s+/g, '');
    if (ev.unit === 'm' || ev.unit === 'pts') {
      if (!/^\d+(\.\d+)?$/.test(s)) return null;
      return Math.round(parseFloat(s) * 100);
    }
    // time: SS.ss | M:SS.ss | H:MM:SS(.ss)
    const parts = s.split(':');
    if (parts.length > 3 || parts.some(x => x === '' || !/^\d+(\.\d+)?$/.test(x))) return null;
    let sec = 0;
    for (const x of parts) sec = sec * 60 + parseFloat(x);
    return Math.round(sec * 100);
  }

  function fmtMark(h, ev) {
    if (ev.unit === 'm') return (h / 100).toFixed(2) + ' m';
    if (ev.unit === 'pts') return Math.round(h / 100) + ' pts';
    const showHundredths = ev.k === 1;
    let total = h / 100;
    const hrs = Math.floor(total / 3600);
    total -= hrs * 3600;
    const mins = Math.floor(total / 60);
    let secs = total - mins * 60;
    let secStr = showHundredths ? secs.toFixed(2) : Math.round(secs).toString();
    if (hrs > 0 || mins > 0) secStr = secStr.padStart(showHundredths ? 5 : 2, '0');
    if (hrs > 0) return `${hrs}:${String(mins).padStart(2, '0')}:${secStr}`;
    if (mins > 0) return `${mins}:${secStr}`;
    return secStr;
  }

  function placeholder(ev) {
    const r = markFor(ev, 900) || markFor(ev, ev.P[ev.P.length - 1]);
    return 'e.g. ' + fmtMark(r.h, ev).replace(/ (m|pts)$/, '');
  }

  // ---------- lookup ----------
  // points for a mark (hundredths): the lower score applies between table values
  function pointsFor(ev, h) {
    const { P, H, lo } = ev;
    if (lo ? h <= H[0] : h >= H[0]) return P[0];
    // binary search: first index i where H[i] >= h (times) or H[i] <= h (field)
    let a = 0, b = H.length - 1;
    if (lo ? H[b] < h : H[b] > h) return 0;
    while (a < b) {
      const mid = (a + b) >> 1;
      if (lo ? H[mid] >= h : H[mid] <= h) b = mid; else a = mid + 1;
    }
    return P[a];
  }
  // weakest mark that still scores at least `pts`
  function markFor(ev, pts) {
    const { P, H } = ev;
    if (pts > P[0] || pts < 1) return null;
    let a = 0, b = P.length - 1;
    while (a < b) { // last index with P >= pts
      const mid = (a + b + 1) >> 1;
      if (P[mid] >= pts) a = mid; else b = mid - 1;
    }
    return { h: H[a], p: P[a] };
  }

  // ---------- UI ----------
  function setActive(container, attr, val) {
    container.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset[attr] === val));
  }

  function fillEvents(keep) {
    const sel = $('waEvent');
    const prev = keep || sel.value;
    const evs = eventsFor(state.sex, state.venue);
    sel.innerHTML = '';
    for (const g of GROUP_ORDER) {
      const inG = evs.filter(e => e.group === g);
      if (!inG.length) continue;
      const og = document.createElement('optgroup');
      og.label = g;
      if (inG[0].unit === 's') inG.sort((x, y) => x.H[0] - y.H[0]);
      if (g === 'Jumps') inG.sort((x, y) => ['HJ', 'PV', 'LJ', 'TJ'].indexOf(x.code) - ['HJ', 'PV', 'LJ', 'TJ'].indexOf(y.code));
      if (g === 'Throws') inG.sort((x, y) => ['SP', 'DT', 'HT', 'JT'].indexOf(x.code) - ['SP', 'DT', 'HT', 'JT'].indexOf(y.code));
      for (const e of inG) {
        const o = document.createElement('option');
        o.value = e.code; o.textContent = e.name;
        og.appendChild(o);
      }
      sel.appendChild(og);
    }
    const codes = evs.map(e => e.code);
    const fallback = state.venue === 'sh' ? '60m' : '100m';
    // keep the "same" event when switching venue (200m <-> 200m sh)
    let want = prev;
    if (!codes.includes(want)) want = state.venue === 'sh' ? prev + ' sh' : prev.replace(/ sh$/, '');
    sel.value = codes.includes(want) ? want : fallback;
    onEventChange();
  }

  function currentEvent() { return state.data[state.sex][$('waEvent').value]; }

  function onEventChange() {
    const ev = currentEvent();
    $('waMark').placeholder = placeholder(ev);
    $('waMarkLabel').textContent = ev.unit === 'm' ? 'Mark (metres)' : ev.unit === 'pts' ? 'Score (points)' : 'Time';
    const hand = HAND[ev.code] && state.mode === 'mark';
    $('waHandRow').style.display = hand ? 'flex' : 'none';
    if (!hand) $('waTiming').value = 'e';
    calc();
  }

  function calc() {
    if (!state.data) return;
    const ev = currentEvent();
    const err = $('waError');
    err.style.display = 'none';
    let pts, label;
    if (state.mode === 'mark') {
      const raw = $('waMark').value;
      if (!raw.trim()) return showEmpty();
      let h = parseMark(raw, ev);
      if (h === null) { err.textContent = ev.unit === 's' ? 'Enter a time like 10.85, 1:52.40 or 2:45:10.' : 'Enter a number like ' + placeholder(ev).replace('e.g. ', '') + '.'; err.style.display = 'block'; return showEmpty(); }
      let note = '';
      const tm = $('waTiming').value;
      if (tm !== 'e' && HAND[ev.code]) {
        const add = TRAINING_HAND;
        h += add; note = ` (hand time +${(add / 100).toFixed(2)}s)`;
      }
      pts = pointsFor(ev, h);
      label = `${sexName()} ${ev.name}${ev.venue === 'sh' ? ' (short track)' : ''} · ${raw.trim()}${note}`;
      $('waResultBig').textContent = pts;
      $('waResultUnit').textContent = 'points';
      $('waResultSub').textContent = pts === 0 ? 'Below the lowest value in the tables (1 point).' : pts === ev.P[0] ? 'Top of the tables (maximum score).' : '';
    } else {
      const v = parseInt($('waPoints').value, 10);
      if (!$('waPoints').value.trim()) return showEmpty();
      if (!(v >= 1 && v <= 1400)) { err.textContent = 'Enter a score between 1 and 1400.'; err.style.display = 'block'; return showEmpty(); }
      pts = v;
      const r = markFor(ev, pts);
      $('waResultBig').textContent = r ? fmtMark(r.h, ev) : '—';
      $('waResultUnit').textContent = '';
      label = `${sexName()} ${ev.name}${ev.venue === 'sh' ? ' (short track)' : ''} · ${pts} points`;
      $('waResultSub').textContent = r && r.p !== pts ? `Closest table value: ${fmtMark(r.h, ev)} = ${r.p} points` : (r ? '' : 'Outside the range of this table.');
    }
    $('waResultLabel').textContent = label;
    $('waResult').style.display = 'block';
    $('waActions').style.display = 'flex';
    save();
    renderEquiv(pts, ev);
  }

  function sexName() { return state.sex === 'M' ? "Men's" : "Women's"; }

  function showEmpty() { $('waResult').style.display = 'none'; $('waEquiv').style.display = 'none'; $('waActions').style.display = 'none'; save(); }

  function renderEquiv(pts, cur) {
    const box = $('waEquiv');
    if (!pts) { box.style.display = 'none'; return; }
    const list = EQUIV[state.sex][state.venue].filter(c => c !== cur.code && state.data[state.sex][c]);
    const rows = list.map(c => {
      const ev = state.data[state.sex][c];
      const r = markFor(ev, pts);
      return `<tr><td>${ev.name}</td><td class="eq-mark">${r ? fmtMark(r.h, ev) : '—'}</td></tr>`;
    }).join('');
    $('waEquivTitle').textContent = `What ${pts} points is worth in other ${state.sex === 'M' ? "men's" : "women's"} events`;
    $('waEquivBody').innerHTML = rows;
    box.style.display = 'block';
  }

  function setMode(mode) {
    state.mode = mode;
    setActive($('waModeNav'), 'mode', mode);
    $('waMarkField').style.display = mode === 'mark' ? 'block' : 'none';
    $('waPointsField').style.display = mode === 'points' ? 'block' : 'none';
    onEventChange();
  }

  // ---------- remember the last inputs (this browser only) ----------
  const STORE = 'sc:' + location.pathname;
  function save() {
    if (!state.data) return;
    try {
      localStorage.setItem(STORE, JSON.stringify({ sex: state.sex, venue: state.venue, mode: state.mode, event: $('waEvent').value,
        mark: $('waMark').value, points: $('waPoints').value, timing: $('waTiming').value }));
    } catch (e) { /* storage unavailable */ }
  }
  function loadSaved() { try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { return null; } }

  // ---------- shareable link ----------
  function shareUrl() {
    const p = new URLSearchParams();
    if (state.sex === 'W') p.set('sex', 'W');
    if (state.venue === 'sh') p.set('venue', 'sh');
    p.set('event', $('waEvent').value);
    if (state.mode === 'points') p.set('points', $('waPoints').value);
    else { p.set('mark', $('waMark').value.trim()); if ($('waTiming').value !== 'e') p.set('timing', $('waTiming').value); }
    return location.origin + location.pathname + '?' + p.toString();
  }
  function copyLink(btn) {
    const url = shareUrl();
    const done = () => { btn.classList.add('done'); btn.lastChild.textContent = 'Link copied'; setTimeout(() => { btn.classList.remove('done'); btn.lastChild.textContent = 'Copy link'; }, 1800); };
    const fallback = () => { const ta = document.createElement('textarea'); ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); done(); } catch (e) { /* ignore */ } ta.remove(); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, fallback); else fallback();
  }

  function init() {
    $('waModeNav').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setMode(b.dataset.mode); });
    $('waSexNav').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; state.sex = b.dataset.sex; setActive($('waSexNav'), 'sex', state.sex); fillEvents(); });
    $('waVenueNav').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; state.venue = b.dataset.venue; setActive($('waVenueNav'), 'venue', state.venue); fillEvents(); });
    $('waEvent').addEventListener('change', onEventChange);
    $('waMark').addEventListener('input', calc);
    $('waPoints').addEventListener('input', calc);
    $('waTiming').addEventListener('change', calc);
    $('waForm').addEventListener('submit', e => { e.preventDefault(); calc(); });
    $('waCopy').addEventListener('click', e => copyLink(e.currentTarget));

    fetch(DATA_URL).then(r => r.json()).then(raw => {
      state.data = decode(raw);
      // deep link (?sex=W&event=400mH&mark=54.20) or, without one, the last inputs used here
      const q = new URLSearchParams(location.search);
      const hasLink = q.get('event') || q.get('mark') || q.get('points');
      const sv = hasLink ? null : loadSaved();
      const get = (k) => hasLink ? q.get(k) : (sv ? sv[k] : null);
      if (get('sex') === 'W') { state.sex = 'W'; setActive($('waSexNav'), 'sex', 'W'); }
      if (get('venue') === 'sh') { state.venue = 'sh'; setActive($('waVenueNav'), 'venue', 'sh'); }
      fillEvents(get('event') || '100m');
      const pts = hasLink ? q.get('points') : (sv && sv.mode === 'points' ? sv.points : null);
      if (pts) { $('waPoints').value = pts; setMode('points'); }
      else if (get('mark')) {
        $('waMark').value = get('mark');
        if (get('timing') && HAND[$('waEvent').value]) $('waTiming').value = get('timing') === 'e' ? 'e' : 'h';
        calc();
      }
      $('waLoading').style.display = 'none';
      $('waForm').style.display = 'block';
    }).catch(() => {
      $('waLoading').textContent = 'Could not load the scoring tables. Please refresh the page.';
    });
  }

  // expose for testing
  window.__wa = { decode, pointsFor, markFor, parseMark, fmtMark };
  document.addEventListener('DOMContentLoaded', init);
})();
