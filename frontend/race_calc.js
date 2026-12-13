// UI for the middle and long distance calculators. Page config in window.RACE_PAGE:
//   { inputs, outputs, pace: 'lap' | 'road', defaultEvent, spec: {lo, hi, marks: [[dist, label]], ends: [left, right]} }
(function () {
  const NAMES = { '200': '200m', '400': '400m', '600': '600m', '800': '800m', '1000': '1000m', '1500': '1500m', 'Mile': 'Mile',
    '3000': '3000m', '5k': '5K', '10k': '10K', 'HM': 'Half Marathon', 'Mar': 'Marathon' };
  const DIST = { '200': 200, '400': 400, '600': 600, '800': 800, '1000': 1000, '1500': 1500, 'Mile': 1609.344, '3000': 3000,
    '5k': 5000, '10k': 10000, 'HM': 21097.5, 'Mar': 42195 };
  const EXAMPLE = { '200': '24.50', '400': '55.00', '800': '2:10.00', '1000': '2:50.00', '1500': '4:30.00', 'Mile': '4:50.00',
    '3000': '9:45.00', '5k': '21:30', '10k': '45:00', 'HM': '1:40:00', 'Mar': '3:30:00' };
  // plausible range in seconds (anything outside is almost certainly a typo)
  const BOUNDS = { '200': [18.9, 42], '400': [42.5, 100], '800': [99, 240], '1000': [130, 330], '1500': [203, 540], 'Mile': [221, 600],
    '3000': [430, 1200], '5k': [740, 2400], '10k': [1530, 5400], 'HM': [3360, 12600], 'Mar': [7080, 25200] };

  const cfg = window.RACE_PAGE;
  const DEC = (ev) => DIST[ev] <= 1700 ? 2 : DIST[ev] <= 3000 ? 1 : 0;
  const R = window.RaceModel;
  const $ = (id) => document.getElementById(id);
  const state = { sex: 'M', spec: null, specTouched: false, rows: [] };
  const SP = cfg.spec; // {page: 'mid' | 'long', labels: [one per athlete type, short to long]}
  const clamp100 = (v) => Math.max(0, Math.min(100, v));

  function rowHtml(i, ev, val) {
    const opts = cfg.inputs.map(e => `<option value="${e}"${e === ev ? ' selected' : ''}>${NAMES[e]}</option>`).join('');
    return `<div class="rc-row" data-i="${i}">
      <select class="rc-ev" aria-label="Event">${opts}</select>
      <input class="rc-time" type="text" inputmode="decimal" autocomplete="off" placeholder="e.g. ${EXAMPLE[ev]}" value="${val || ''}" aria-label="Time">
      <button type="button" class="rc-del" aria-label="Remove">✕</button>
    </div>`;
  }

  function renderRows() {
    $('rcRows').innerHTML = state.rows.map((r, i) => rowHtml(i, r.ev, r.val)).join('');
    $('rcAdd').style.display = state.rows.length >= 3 ? 'none' : 'block';
    $('rcRows').querySelectorAll('.rc-row').forEach(div => {
      const i = +div.dataset.i;
      div.querySelector('.rc-ev').addEventListener('change', e => {
        state.rows[i].ev = e.target.value;
        div.querySelector('.rc-time').placeholder = 'e.g. ' + EXAMPLE[e.target.value];
        calc();
      });
      div.querySelector('.rc-time').addEventListener('input', e => { state.rows[i].val = e.target.value; calc(); });
      div.querySelector('.rc-del').addEventListener('click', () => {
        state.rows.splice(i, 1);
        if (!state.rows.length) state.rows.push({ ev: cfg.defaultEvent, val: '' });
        renderRows(); calc();
      });
      div.querySelector('.rc-del').style.visibility = state.rows.length > 1 || state.rows[i].val ? 'visible' : 'hidden';
    });
  }

  function paceCells(ev, t) {
    if (cfg.pace === 'lap') return `<td class="rc-pace">${R.fmtTime(t * 400 / DIST[ev], 1)}</td>`;
    const km = t * 1000 / DIST[ev], mi = t * 1609.344 / DIST[ev];
    return `<td class="rc-pace">${R.fmtTime(km, 0)}<span>/km</span></td><td class="rc-pace rc-hide-sm">${R.fmtTime(mi, 0)}<span>/mi</span></td>`;
  }

  // Accept times with or without colons: "45" for a 400m is 45 s, "20" for a 5K is 20:00,
  // "20.30" for a 5K is 20:30, "3.30" or "3" for a marathon is 3:30:00 / 3:00:00.
  function parseSmart(str, ev) {
    if (!str || !str.trim()) return null;
    const s = str.trim().replace(/,/g, '.').replace(/\s+/g, '');
    const [lo, hi] = BOUNDS[ev];
    if (s.includes(':')) return R.parseTime(s);
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    const v = parseFloat(s);
    if (v >= lo && v <= hi) return v;                       // seconds
    const [ip, dp = ''] = s.split('.');
    const sub = dp ? parseFloat((dp + '0').slice(0, 2)) : 0;  // "20.3" = 20:30, "20.30" = 20:30
    if (sub < 60) {
      const asMin = parseInt(ip, 10) * 60 + sub;
      if (asMin >= lo && asMin <= hi) return asMin;           // minutes.seconds
      const asHour = parseInt(ip, 10) * 3600 + sub * 60;
      if (asHour >= lo && asHour <= hi) return asHour;        // hours.minutes
    }
    return v;                                                 // out of range -> error message
  }

  function calc() {
    if (!R.data) return;
    save();
    const err = [];
    const inputs = {};
    const seen = new Set();
    state.rows.forEach(r => {
      if (!r.val || !r.val.trim()) return;
      const t = parseSmart(r.val, r.ev);
      if (t === null) { err.push(`Check the ${NAMES[r.ev]} time: use formats like ${EXAMPLE[r.ev]} or ${EXAMPLE[r.ev].split(/[:.]/)[0]}.`); return; }
      const [lo, hi] = BOUNDS[r.ev];
      if (t < lo || t > hi) { err.push(`The ${NAMES[r.ev]} time looks out of range (${R.fmtTime(lo, 0)} to ${R.fmtTime(hi, 0)}).`); return; }
      if (seen.has(r.ev)) { err.push(`You entered the ${NAMES[r.ev]} twice: the best time is used.`); inputs[r.ev] = Math.min(inputs[r.ev], t); return; }
      seen.add(r.ev); inputs[r.ev] = t;
    });
    $('rcError').style.display = err.length ? 'block' : 'none';
    $('rcError').innerHTML = err.join('<br>');
    const known = Object.keys(inputs);
    // athlete profile slider: free with one time, calculated (and locked) with two or more
    const slider = $('rcSpec');
    let opts = null;
    if (known.length >= 2) {
      setSlider(clamp100(R.posFromInputs(state.sex, SP.page, inputs)), true);
      $('rcSpecTypical').style.display = 'none';
      $('rcSpecHelp').innerHTML = 'Calculated from your times. Remove a time to set it yourself.';
    } else {
      const typ = known.length === 1 ? Math.round(R.typicalPos(state.sex, SP.page, known[0], inputs[known[0]])) : null;
      if (typ !== null && !state.specTouched) state.spec = typ;
      if (state.spec === null) state.spec = Math.round(R.typicalPos(state.sex, SP.page, cfg.defaultEvent));
      setSlider(state.spec, false);
      if (!state.specTouched) $('rcSpecBubble').textContent = 'Typical';
      // the dot marks where the typical athlete sits once you start moving the slider
      $('rcSpecTypical').style.display = 'none';
      if (typ !== null) $('rcSpecTypical').style.left = `calc(${typ}% + ${12 - typ * 0.24}px)`;
      $('rcSpecHelp').innerHTML = !state.specTouched
        ? `Not set: predictions are for the typical athlete${typ !== null ? ` with your ${NAMES[known[0]]} time` : ''}. Drag towards the distance where you are strongest.`
        : 'Drag towards the distance where you are strongest.';
      // until the user picks a type we keep the typical athlete (most accurate on average)
      opts = state.specTouched ? { page: SP.page, p: state.spec } : null;
    }
    if (!known.length) { $('rcResult').style.display = 'none'; return; }
    const type = opts;
    let rows = '', anyEst = false;
    const all = R.predictAll(state.sex, inputs, cfg.outputs, opts);
    for (const ev of cfg.outputs) {
      if (inputs[ev] !== undefined) {
        rows += `<tr class="rc-given"><td>${NAMES[ev]}</td><td class="rc-t">${R.fmtTime(inputs[ev], DEC(ev))}</td><td class="rc-range">your time</td>${paceCells(ev, inputs[ev])}</tr>`;
        continue;
      }
      const p = all[ev];
      if (!p) { rows += `<tr><td>${NAMES[ev]}</td><td class="rc-t">—</td><td class="rc-range">not enough data</td></tr>`; continue; }
      const est = p.interpolated || p.converted || (p.chain !== null && p.chain !== undefined);
      if (est) anyEst = true;
      rows += `<tr><td>${NAMES[ev]}${est ? '<sup>†</sup>' : ''}</td><td class="rc-t">${R.fmtTime(p.t, DEC(ev))}</td>
        <td class="rc-range">${R.fmtTime(p.lo50, DEC(ev))} – ${R.fmtTime(p.hi50, DEC(ev))}</td>${paceCells(ev, p.t)}</tr>`;
    }
    $('rcBody').innerHTML = rows;
    $('rcEstNote').style.display = anyEst ? 'block' : 'none';

    $('rcProfile').style.display = 'none';

    // Riegel comparison for the marathon (running page)
    const rn = $('rcRiegel');
    if (rn) {
      const from = known.filter(e => e !== 'Mar').sort((a, b) => DIST[b] - DIST[a])[0];
      if (from && inputs.Mar === undefined && cfg.outputs.includes('Mar')) {
        const pm = all.Mar || R.predict(state.sex, inputs, 'Mar', opts);
        const rg = R.riegel(from, inputs[from], 'Mar');
        rn.innerHTML = `The classic Riegel formula would predict <strong>${R.fmtTime(rg, 0)}</strong> for the marathon from your ${NAMES[from]}. Our data says <strong>${R.fmtTime(pm.t, 0)}</strong>: in real races, most runners lose more time in the marathon than the old formula assumes.`;
        rn.style.display = Math.abs(rg - pm.t) > 60 ? 'block' : 'none';
      } else rn.style.display = 'none';
    }
    $('rcSummary').textContent = `${state.sex === 'M' ? 'Men' : 'Women'} · based on ${known.map(e => NAMES[e] + ' ' + R.fmtTime(inputs[e], DEC(e))).join(', ')}`;
    $('rcResult').style.display = 'block';
    state.lastInputs = inputs;
  }

  // ---------- remember the last times (this browser only) ----------
  const STORE = 'sc:' + location.pathname;
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify({ sex: state.sex, rows: state.rows, spec: state.specTouched ? state.spec : null })); } catch (e) { /* storage unavailable */ }
  }
  function restore() {
    try {
      const d = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (!d || !Array.isArray(d.rows)) return false;
      state.sex = d.sex === 'W' ? 'W' : 'M';
      state.rows = d.rows.filter(r => cfg.inputs.includes(r.ev)).slice(0, 3);
      if (d.spec !== null && d.spec !== undefined) { state.spec = d.spec; state.specTouched = true; }
      return state.rows.length > 0;
    } catch (e) { return false; }
  }

  // ---------- shareable link ----------
  function shareUrl() {
    const p = new URLSearchParams();
    if (state.sex === 'W') p.set('sex', 'W');
    const inp = state.lastInputs || {};
    for (const [e, t] of Object.entries(inp)) p.set(e, R.fmtTime(t, DEC(e)));
    if (Object.keys(inp).length === 1 && state.specTouched) p.set('profile', Math.round(state.spec));
    return location.origin + location.pathname + '?' + p.toString();
  }
  function copyLink(btn) {
    const url = shareUrl();
    const done = () => { btn.classList.add('done'); btn.lastChild.textContent = 'Link copied'; setTimeout(() => { btn.classList.remove('done'); btn.lastChild.textContent = 'Copy link'; }, 1800); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, () => fallbackCopy(url, done));
    else fallbackCopy(url, done);
  }
  function fallbackCopy(text, done) {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { /* ignore */ }
    ta.remove();
  }

  function setSlider(v, locked) {
    const s = $('rcSpec');
    s.value = v; s.disabled = locked;
    $('rcSpecWrap').classList.toggle('locked', locked);
    const b = $('rcSpecBubble');
    b.textContent = Math.round(v) + '%';
    // keep the bubble centred on the thumb (thumb is 24px wide)
    b.style.left = `calc(${v}% + ${12 - v * 0.24}px)`;
    s.style.setProperty('--fill', v + '%');
  }
  // marks sit where each athlete type really is: the spacing comes from how much the
  // predictions differ between neighbouring types in the data (not from the distances)
  function buildMarks() {
    const box = $('rcSpecMarks');
    const pos = R.data.types[SP.page].pos, L = SP.labels;
    let html = `<span class="spec-end" style="left:0">${L[0]}</span><span class="spec-end right" style="right:0">${L[L.length - 1]}</span>`;
    for (let k = 1; k < pos.length - 1; k++) {
      const p = pos[k];
      html += `<i class="spec-tick" style="left:calc(${p}% + ${12 - p * 0.24}px)"></i><span class="spec-mark" style="left:calc(${p}% + ${12 - p * 0.24}px)">${L[k]}</span>`;
    }
    box.innerHTML = html;
  }

  function init() {
    $('rcSpec').addEventListener('input', e => { state.spec = +e.target.value; state.specTouched = true; calc(); });
    $('rcCopy').addEventListener('click', e => copyLink(e.currentTarget));
    const q = new URLSearchParams(location.search);
    if (q.get('sex') === 'W') state.sex = 'W';
    if (q.get('profile') !== null && !isNaN(+q.get('profile'))) { state.spec = Math.max(0, Math.min(100, +q.get('profile'))); state.specTouched = true; }
    for (const e of cfg.inputs) if (q.get(e) && state.rows.length < 3) state.rows.push({ ev: e, val: q.get(e) });
    if (!state.rows.length) restore();
    if (!state.rows.length) state.rows.push({ ev: cfg.defaultEvent, val: '' });
    $('rcSex').querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.sex === state.sex));
    $('rcSex').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      state.sex = b.dataset.sex;
      $('rcSex').querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
      calc();
    });
    $('rcAdd').addEventListener('click', () => {
      const used = new Set(state.rows.map(r => r.ev));
      const next = cfg.inputs.find(e => !used.has(e)) || cfg.inputs[0];
      state.rows.push({ ev: next, val: '' });
      renderRows();
      const inputs = $('rcRows').querySelectorAll('.rc-time'); inputs[inputs.length - 1].focus();
    });
    renderRows();
    R.load('data/race-model.json').then(() => { buildMarks(); $('rcLoading').style.display = 'none'; $('rcForm').style.display = 'block'; calc(); })
      .catch(() => { $('rcLoading').textContent = 'Could not load the prediction model. Please refresh the page.'; });
  }
  document.addEventListener('DOMContentLoaded', init);
})();
