// Decathlon / heptathlon / pentathlon calculator.
// Official IAAF (World Athletics) Scoring Tables for Combined Events, 2001 edition (still in force):
//   track:  P = a * (b - T)^c   (T in seconds)
//   jumps:  P = a * (M - b)^c   (M in centimetres)
//   throws: P = a * (D - b)^c   (D in metres)
// Points are rounded DOWN. Manual (hand) times: add 0.24s below 400m, 0.14s for 400m.

(function () {
  // [a, b, c, kind, handAdjustHundredths]
  const C = {
    M: {
      '100m': [25.4347, 18.00, 1.81, 't', 24], '200m': [5.8425, 38.00, 1.81, 't', 24], '400m': [1.53775, 82.00, 1.81, 't', 14],
      '1500m': [0.03768, 480.00, 1.85, 't', 0], '110mH': [5.74352, 28.50, 1.92, 't', 24],
      'HJ': [0.8465, 75.00, 1.42, 'j', 0], 'PV': [0.2797, 100.00, 1.35, 'j', 0], 'LJ': [0.14354, 220.00, 1.40, 'j', 0],
      'SP': [51.39, 1.50, 1.05, 'w', 0], 'DT': [12.91, 4.00, 1.10, 'w', 0], 'JT': [10.14, 7.00, 1.08, 'w', 0],
      '60m': [58.0150, 11.50, 1.81, 't', 24], '1000m': [0.08713, 305.50, 1.85, 't', 0], '60mH': [20.5173, 15.50, 1.92, 't', 24],
    },
    W: {
      '200m': [4.99087, 42.50, 1.81, 't', 24], '800m': [0.11193, 254.00, 1.88, 't', 0], '100mH': [9.23076, 26.70, 1.835, 't', 24],
      'HJ': [1.84523, 75.00, 1.348, 'j', 0], 'LJ': [0.188807, 210.00, 1.41, 'j', 0], 'SP': [56.0211, 1.50, 1.05, 'w', 0],
      'JT': [15.9803, 3.80, 1.04, 'w', 0], '100m': [17.8570, 21.0, 1.81, 't', 24], '400m': [1.34285, 91.7, 1.81, 't', 14],
      '1500m': [0.02883, 535, 1.88, 't', 0], 'PV': [0.44125, 100, 1.35, 'j', 0], 'DT': [12.3311, 3.00, 1.10, 'w', 0],
      '60mH': [20.0479, 17.00, 1.835, 't', 24],
    },
  };
  const NAMES = { '100m': '100m', '200m': '200m', '400m': '400m', '800m': '800m', '1000m': '1000m', '1500m': '1500m', '60m': '60m',
    '110mH': '110m Hurdles', '100mH': '100m Hurdles', '60mH': '60m Hurdles', 'HJ': 'High Jump', 'PV': 'Pole Vault', 'LJ': 'Long Jump',
    'SP': 'Shot Put', 'DT': 'Discus', 'JT': 'Javelin' };
  const FORMATS = {
    dec: { name: "Decathlon (men)", sex: 'M', days: [['100m', 'LJ', 'SP', 'HJ', '400m'], ['110mH', 'DT', 'PV', 'JT', '1500m']] },
    hep: { name: "Heptathlon (women)", sex: 'W', days: [['100mH', 'HJ', 'SP', '200m'], ['LJ', 'JT', '800m']] },
    hepi: { name: "Indoor heptathlon (men)", sex: 'M', days: [['60m', 'LJ', 'SP', 'HJ'], ['60mH', 'PV', '1000m']] },
    pent: { name: "Indoor pentathlon (women)", sex: 'W', days: [['60mH', 'HJ', 'SP', 'LJ', '800m']] },
    decw: { name: "Decathlon (women)", sex: 'W', days: [['100m', 'DT', 'PV', 'JT', '400m'], ['100mH', 'LJ', 'SP', 'HJ', '1500m']] },
  };
  const EXAMPLES = { // placeholders
    '100m': '10.95', '200m': '24.20', '400m': '49.50', '800m': '2:15.00', '1000m': '2:45.00', '1500m': '4:35.00', '60m': '7.05',
    '110mH': '14.60', '100mH': '13.80', '60mH': '8.30', 'HJ': '1.95', 'PV': '4.60', 'LJ': '7.10', 'SP': '13.50', 'DT': '42.00', 'JT': '55.00' };

  const $ = (id) => document.getElementById(id);
  let fmt = 'dec';

  function parse(str, kind) {
    if (!str) return null;
    const s = str.trim().replace(',', '.').replace(/\s+/g, '');
    if (kind !== 't') return /^\d+(\.\d+)?$/.test(s) ? Math.round(parseFloat(s) * 100) : null;
    const parts = s.split(':');
    if (parts.length > 2 || parts.some(x => !/^\d+(\.\d+)?$/.test(x))) return null;
    let sec = 0; for (const x of parts) sec = sec * 60 + parseFloat(x);
    return Math.round(sec * 100);
  }

  // h = performance in hundredths (seconds or metres); returns integer points
  function score(sex, ev, h, hand) {
    const [a, b, c, kind, adj] = C[sex][ev];
    const B = Math.round(b * 100);
    let x;
    if (kind === 't') x = (B - (h + (hand ? adj : 0))) / 100;
    else if (kind === 'j') x = h - b;           // centimetres
    else x = (h - B) / 100;                      // metres
    if (!(x > 0)) return 0;
    return Math.floor(a * Math.pow(x, c) + 1e-9);
  }

  function build() {
    const f = FORMATS[fmt];
    const body = $('ceRows');
    body.innerHTML = '';
    f.days.forEach((day, di) => {
      if (f.days.length > 1) {
        const tr = document.createElement('tr');
        tr.className = 'ce-day';
        tr.innerHTML = `<td colspan="4">Day ${di + 1}</td>`;
        body.appendChild(tr);
      }
      day.forEach(ev => {
        const kind = C[f.sex][ev][3], hand = C[f.sex][ev][4] > 0;
        const tr = document.createElement('tr');
        tr.dataset.ev = ev;
        tr.innerHTML = `<td class="ce-ev">${NAMES[ev]}<span class="ce-unit">${kind === 't' ? 'time' : 'metres'}</span></td>
          <td><input type="text" inputmode="decimal" autocomplete="off" placeholder="${EXAMPLES[ev]}" aria-label="${NAMES[ev]} mark"></td>
          <td class="ce-hand">${hand ? '<label title="Hand timing (+' + (C[f.sex][ev][4] / 100).toFixed(2) + 's)"><input type="checkbox"> hand</label>' : ''}</td>
          <td class="ce-pts">—</td>`;
        body.appendChild(tr);
      });
    });
    body.querySelectorAll('input').forEach(i => i.addEventListener('input', calc));
    calc();
  }

  function calc() {
    const f = FORMATS[fmt];
    let total = 0, n = 0, dayTotals = [], current = 0, filledAll = true, anyError = false;
    const order = f.days.flat();
    $('ceRows').querySelectorAll('tr[data-ev]').forEach(tr => {
      const ev = tr.dataset.ev, kind = C[f.sex][ev][3];
      const inp = tr.querySelector('input[type=text]');
      const hand = tr.querySelector('input[type=checkbox]');
      const cell = tr.querySelector('.ce-pts');
      const raw = inp.value;
      if (!raw.trim()) { cell.textContent = '—'; inp.classList.remove('bad'); filledAll = false; return; }
      const h = parse(raw, kind);
      if (h === null) { cell.textContent = '?'; inp.classList.add('bad'); anyError = true; filledAll = false; return; }
      inp.classList.remove('bad');
      const p = score(f.sex, ev, h, hand && hand.checked);
      cell.textContent = p;
      total += p; n++;
    });
    // day subtotals
    const dayRows = f.days.map(d => d.reduce((s, ev) => {
      const tr = $('ceRows').querySelector(`tr[data-ev="${ev}"]`);
      const v = parseInt(tr.querySelector('.ce-pts').textContent, 10);
      return s + (isNaN(v) ? 0 : v);
    }, 0));
    $('ceTotal').textContent = n ? total.toLocaleString('en-US') : '0';
    $('ceTotalLabel').textContent = `${f.name} · ${n} of ${order.length} events`;
    $('ceDays').textContent = f.days.length > 1 ? dayRows.map((v, i) => `Day ${i + 1}: ${v.toLocaleString('en-US')}`).join('   ·   ') : '';
    $('ceError').style.display = anyError ? 'block' : 'none';
  }

  function init() {
    $('ceFormatNav').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      fmt = b.dataset.fmt;
      $('ceFormatNav').querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
      build();
    });
    $('ceRows').addEventListener('change', calc);
    $('ceReset').addEventListener('click', () => build());
    const q = new URLSearchParams(location.search).get('format');
    if (q && FORMATS[q]) {
      fmt = q;
      $('ceFormatNav').querySelectorAll('button').forEach(x => x.classList.toggle('active', x.dataset.fmt === q));
    }
    build();
  }

  window.__ce = { score, parse, C };
  document.addEventListener('DOMContentLoaded', init);
})();
