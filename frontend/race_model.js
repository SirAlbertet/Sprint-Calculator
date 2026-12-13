// Shared race-time prediction engine for the middle-distance and running calculators.
//
// Model: for every target event and every combination of up to 3 known events, a median
// (quantile) regression on log-times, fitted on ~365,000 athlete-seasons of real season
// bests (UK Power of 10 and Italian FIDAL rankings). Each model also stores the
// distribution of its residuals (5th..95th percentile), which gives the "likely range".
// Predictions use the most precise model available for the times the user knows;
// if no direct model exists, two models are chained through an intermediate event.

(function () {
  const EVENTS = ['100', '200', '400', '800', '1000', '1500', 'Mile', '3000', '5k', '10k', 'HM', 'Mar'];
  const QS = [5, 10, 25, 50, 75, 90, 95];
  let M = null;

  async function load(url) {
    if (M) return M;
    const r = await fetch(url || 'data/race-model.json');
    M = await r.json();
    return M;
  }

  const idx = (e) => EVENTS.indexOf(e);

  function combos(arr, k) {
    const out = [];
    (function rec(start, cur) {
      if (cur.length === k) { out.push(cur.slice()); return; }
      for (let i = start; i < arr.length; i++) { cur.push(arr[i]); rec(i + 1, cur); cur.pop(); }
    })(0, []);
    return out;
  }

  // Evaluate one model at log-times x (object idx->logt). Inputs outside the training range are
  // clamped and extended linearly with the local slope (no wild quadratic extrapolation).
  function evalModel(sexData, j, S, m, x) {
    const cen = sexData.cen, s = S.length, b = m.b;
    const xc = S.map(i => x[i] - cen[i]);
    const cl = xc.map((v, a) => Math.min(Math.max(v, m.lo[a]), m.hi[a]));
    let f = b[0];
    for (let a = 0; a < s; a++) f += b[1 + a] * cl[a] + b[1 + s + a] * cl[a] * cl[a];
    const pairs = [];
    if (m.x) { for (let p = 0; p < s; p++) for (let q = p + 1; q < s; q++) pairs.push([p, q]); }
    pairs.forEach(([p, q], k) => { f += b[1 + 2 * s + k] * cl[p] * cl[q]; });
    if (xc.some((v, a) => v !== cl[a])) {
      // outside the data: extend with the local slope, normalised so that scaling every known
      // time by k scales the prediction by k (keeps race-to-race ratios constant at the edge)
      const g = cl.map((_, a) => {
        let v = b[1 + a] + 2 * b[1 + s + a] * cl[a];
        pairs.forEach(([p, q], k) => { if (p === a) v += b[1 + 2 * s + k] * cl[q]; if (q === a) v += b[1 + 2 * s + k] * cl[p]; });
        return v;
      });
      const G = g.reduce((u, v) => u + v, 0);
      const ok = G >= 0.5 && G <= 1.5 && g.every(v => Math.abs(v) <= 2);
      for (let a = 0; a < s; a++) if (xc[a] !== cl[a]) f += (ok ? g[a] / G : 1 / s) * (xc[a] - cl[a]);
    }
    return f + cen[j];
  }


  function interpPos(xs, ys, x) {
    if (x <= xs[0]) return ys[0];
    for (let k = 1; k < xs.length; k++) if (x <= xs[k]) return ys[k - 1] + (ys[k] - ys[k - 1]) * (x - xs[k - 1]) / (xs[k] - xs[k - 1]);
    return ys[ys.length - 1];
  }

  // World Athletics points of a time (compact curve: log time at 50, 100, ... 1400 points)
  function waPoints(sex, eventName, t) {
    const c = M[sex].wa[eventName]; const [p0, , step] = M.wagrid; const lt = Math.log(t);
    if (lt >= c[0]) return p0 - (lt - c[0]) / (c[0] - c[1]) * step;
    for (let k = 1; k < c.length; k++) if (lt >= c[k]) return p0 + step * (k - 1 + (c[k - 1] - lt) / (c[k - 1] - c[k]));
    const n = c.length - 1; return p0 + step * n + (c[n] - lt) / (c[n - 1] - c[n]) * step;
  }
  // athlete specialization from 2+ times: soft-argmax of log distance weighted by WA points
  function specFromInputs(sex, inputsByName) {
    const inp = Object.assign({}, inputsByName);
    if (inp.Mile !== undefined) { if (inp['1500'] === undefined) inp['1500'] = inp.Mile / MILE_RATIO[sex]; delete inp.Mile; }
    const names = Object.keys(inp); if (names.length < 2) return null;
    const pts = names.map(e => waPoints(sex, e, inp[e])); const mx = Math.max(...pts);
    let sw = 0, sz = 0;
    names.forEach((e, k) => { const w = Math.exp((pts[k] - mx) / M.tau); sw += w; sz += w * Math.log(M.dist[idx(e)]); });
    return sz / sw;
  }
  // athlete-type shift for event j given one known time (log units). Tables hold, for each performance
  // level, how athletes of each type (best event on the World Athletics scale) differ from the typical
  // athlete with the same time; we interpolate between types (slider) and between levels (input points).
  // log time of an event at a given World Athletics score (inverse of waPoints)
  function waLogt(sex, eventName, P) {
    const c = M[sex].wa[eventName]; const [p0, , step] = M.wagrid;
    const x = (P - p0) / step, k = Math.max(0, Math.min(c.length - 2, Math.floor(x)));
    return c[k] + (c[k + 1] - c[k]) * (x - k);
  }
  // Athlete-type table row for target j from known event i (time t): one value per athlete type,
  // interpolated between performance levels. null if the pair has no table.
  // weight of the world-class adjustments: 0 up to 1050 World Athletics points, 1 from 1300,
  // with a smooth (S-shaped) transition so predictions never bend abruptly
  function eliteW(P) { const x = Math.max(0, Math.min(1, (P - 1050) / 250)); return x * x * (3 - 2 * x); }
  function typeRow(sex, page, j, i, t) {
    const T = M.types && M.types[page];
    const tab = T && T[sex] && T[sex][j + '|' + i];
    if (!tab) return null;
    if (!T.lvl) return tab.slice();
    const P = waPoints(sex, EVENTS[i], t);
    return tab[0].map((_, k) => interpPos(T.lvl, tab.map(r => r[k]), P));
  }
  function typeShift(sex, page, j, i, t, p) {
    const row = typeRow(sex, page, j, i, t);
    return row ? interpPos(M.types[page].pos, row, p) : null;
  }
  // slider position closest to the typical athlete with this time (least squares over all events)
  function typicalPos(sex, page, eventName, t) {
    const e = eventName === 'Mile' ? '1500' : eventName;
    if (t !== undefined && eventName === 'Mile') t = t / MILE_RATIO[sex];
    const i = idx(e);
    if (t === undefined) t = Math.exp(M[sex].cen[i]);
    let best = 50, bv = Infinity;
    for (let p = 0; p <= 100; p += 0.5) {
      let ss = 0, n = 0;
      for (let j = 0; j < EVENTS.length; j++) {
        if (j === i) continue;
        const s = typeShift(sex, page, j, i, t, p);
        if (s !== null) { ss += s * s; n++; }
      }
      if (n && ss < bv) { bv = ss; best = p; }
    }
    return best;
  }
  // slider position implied by 2+ times: specialization (log distance of the best event) mapped onto the slider
  function posFromInputs(sex, page, inputsByName) {
    const z = specFromInputs(sex, inputsByName);
    if (z === null) return null;
    const T = M.types[page];
    return interpPos(T.events.map(e => Math.log(M.dist[idx(e)])), T.pos, z);
  }

  const iqr = (q) => q[4] - q[2];

  function bestDirect(sexData, j, U) {
    let best = null;
    for (let s = Math.min(3, U.length); s >= 1; s--) {
      for (const S of combos(U.slice().sort((a, b) => a - b), s)) {
        const m = sexData.m[j + '|' + S.join(',')];
        if (!m) continue;
        if (!best || iqr(m.q) < iqr(best.m.q)) best = { S, m };
      }
    }
    return best;
  }

  // residual quantile at probability p (0..1), interpolated from the stored percentiles
  function qAt(q, p) {
    const P = p * 100;
    if (P <= QS[0]) return q[0];
    if (P >= QS[QS.length - 1]) return q[q.length - 1];
    for (let i = 1; i < QS.length; i++) if (P <= QS[i]) {
      const t = (P - QS[i - 1]) / (QS[i] - QS[i - 1]);
      return q[i - 1] + t * (q[i] - q[i - 1]);
    }
  }
  // probability position of residual r within the stored percentiles
  function pOf(q, r) {
    if (r <= q[0]) return 0.04;
    if (r >= q[q.length - 1]) return 0.96;
    for (let i = 1; i < q.length; i++) if (r <= q[i]) {
      const t = (r - q[i - 1]) / ((q[i] - q[i - 1]) || 1e-9);
      return (QS[i - 1] + t * (QS[i] - QS[i - 1])) / 100;
    }
  }

  // Predict log-time of event j. inputs: {idx: seconds}. opts: {page, p} athlete-profile slider (single input only)
  function predictIdx(sex, inputs, j, opts) {
    const D = M[sex];
    const U = Object.keys(inputs).map(Number);
    const x = {}; U.forEach(i => { x[i] = Math.log(inputs[i]); });
    if (x[j] !== undefined) return { logt: x[j], q: [0, 0, 0, 0, 0, 0, 0], given: true };
    let res = null;
    const d = bestDirect(D, j, U);
    if (d) {
      res = { logt: evalModel(D, j, d.S, d.m, x), q: d.m.q.slice(), S: d.S, n: d.m.n, chain: null };
    } else {
      // chain through an intermediate event k
      let best = null;
      for (let k = 0; k < EVENTS.length; k++) {
        if (U.includes(k) || k === j) continue;
        const d1 = bestDirect(D, k, U); const m2 = D.m[j + '|' + k];
        if (!d1 || !m2) continue;
        const c = Math.hypot(iqr(d1.m.q), iqr(m2.q));
        if (!best || c < best.c) best = { c, k, d1, m2 };
      }
      if (!best) return null;
      const xk = Object.assign({}, x); xk[best.k] = evalModel(D, best.k, best.d1.S, best.d1.m, x);
      const q = best.d1.m.q.map((v, i) => { const a = v - best.d1.m.q[3], b = best.m2.q[i] - best.m2.q[3]; return Math.sign(a + b || 1) * Math.hypot(a, b); });
      res = { logt: evalModel(D, j, [best.k], best.m2, xk), q, S: best.d1.S, chain: best.k, xk: xk[best.k] };
    }
    // World-class level (above ~1100 World Athletics points our race data gets thin and comes mostly from
    // secondary races): for LONGER distances move smoothly towards the World Athletics equivalence, which
    // is built from elite performances, the athlete-type adjustment is applied on top. 75% weight from 1300 points.
    // Only between endurance events (1500m and up): from 400m/800m, or towards them, equal points would be
    // far too fast (sprinters rarely race the 1500m, distance runners rarely race the 400m).
    if (U.length === 1 && M.dist[j] > M.dist[U[0]] && M.dist[U[0]] >= 1500 && M[sex].wa[EVENTS[j]] && M[sex].wa[EVENTS[U[0]]]) {
      const Pin = waPoints(sex, EVENTS[U[0]], inputs[U[0]]);
      const w = 0.75 * eliteW(Pin);   // the data keeps a 25% say
      if (w > 0) {
        const waBase = waLogt(sex, EVENTS[j], Pin);
        res.logt = (1 - w) * res.logt + w * waBase; res.elite = w;
      }
    }
    // athlete profile -- only with a single known time and only once the user has chosen a type.
    // The type of each athlete in the data comes from their OTHER seasons, so the tables measure how
    // a known profile changes the result, not the luck of the season being predicted.
    // Without a choice we keep the typical athlete (the base model, most accurate on average).
    if (opts && opts.page && opts.p !== undefined && opts.p !== null && U.length === 1) {
      const T = M.types && M.types[opts.page], i = U[0], t = inputs[i];
      let row = typeRow(sex, opts.page, j, i, t);
      if (!row && res.chain !== null && res.chain !== undefined) {
        // no athlete in the data ran both: go through the intermediate event used for the prediction
        const a = typeRow(sex, opts.page, res.chain, i, t), b = typeRow(sex, opts.page, j, res.chain, Math.exp(res.xk));
        if (a && b) row = a.map((v, k) => v + b[k]);
      }
      if (row) {
        // World-class level (above ~1100 World Athletics points, beyond almost all athletes in our data),
        // phased in smoothly from 1050 to 1300 points; no effect for club and national-level athletes:
        // 1) between endurance events (1500m+) athletes race and train for all of them, so profiles are
        //    closer: type effect halved;
        // 2) a "pure j" runner's best event is j, so at that mark j reaches at least the same
        //    World Athletics points as the known time.
        const kj = T.events.indexOf(EVENTS[j]), Pin = waPoints(sex, EVENTS[i], t);
        const w = eliteW(Pin);
        if (w > 0) {
          if (M.dist[i] >= 1500 && M.dist[j] >= 1500) row = row.map(v => v * (1 - 0.5 * w));
          if (kj >= 0) { const need = waLogt(sex, EVENTS[j], Pin) - res.logt; if (row[kj] > need) row[kj] -= w * (row[kj] - need); }
        }
        const sh = interpPos(T.pos, row, opts.p);
        res.specShift = sh; res.logt += sh;
      }
    }
    // Consistency at world-class level between endurance events (1500m and up): predicting a SHORTER
    // distance must invert the prediction in the other direction (if 7:17 for 3000m gives 26:00 for
    // 10K, then 26:00 must give back 7:17), with the same athlete profile. Phased in from 1050 to
    // 1300 points like the rest of the world-class adjustments; club and national level keep the data.
    if (U.length === 1 && !(opts && opts._inv) && M.dist[j] < M.dist[U[0]] && M.dist[j] >= 1500 && M[sex].wa[EVENTS[U[0]]]) {
      const i = U[0], Pin = waPoints(sex, EVENTS[i], inputs[i]);
      const w = eliteW(Pin);
      if (w > 0) {
        const o2 = Object.assign({}, opts || {}, { _inv: true }); delete o2._outs;
        const target = Math.log(inputs[i]);
        // forward prediction exactly as the page shows it (same list of events, so the same pace smoothing)
        const outs = opts && opts._outs ? Array.from(new Set(opts._outs.concat([EVENTS[i]]))).filter(e => e !== 'Mile' && e !== '600') : null;
        const fwd = x => {
          if (outs) { const A = predictAll(sex, { [EVENTS[j]]: Math.exp(x) }, outs, o2); return A[EVENTS[i]] ? Math.log(A[EVENTS[i]].t) : null; }
          const r = predictIdx(sex, { [j]: Math.exp(x) }, i, o2); return r ? r.logt : null;
        };
        let lo = res.logt - 0.2, hi = res.logt + 0.2;
        const flo = fwd(lo), fhi = fwd(hi);
        if (flo !== null && fhi !== null && flo <= target && fhi >= target) {
          for (let it = 0; it < 40; it++) { const mid = (lo + hi) / 2; if (fwd(mid) < target) lo = mid; else hi = mid; }
          res.logt = (1 - w) * res.logt + w * (lo + hi) / 2; res.inverted = w;
        }
      }
    }
    return res;
  }

  // Mile <-> 1500m: in the race data the mile is mostly a secondary race and looks ~1.5% "slow",
  // so we use the World Athletics tables' equivalence instead (constant across levels).
  const MILE_RATIO = { M: 1.079, W: 1.0755 };

  // Public: predict an event by name ('600' is interpolated from 400 and 800)
  function predict(sex, inputsByName, eventName, opts) {
    const inputs = {};
    for (const [k, v] of Object.entries(inputsByName)) {
      if (k === 'Mile') continue;
      inputs[idx(k)] = v;
    }
    if (inputsByName.Mile !== undefined && inputs[idx('1500')] === undefined) inputs[idx('1500')] = inputsByName.Mile / MILE_RATIO[sex];
    if (eventName === '1500' && inputsByName['1500'] === undefined && inputsByName.Mile !== undefined) {
      return finish(Math.log(inputs[idx('1500')]), [-0.02, -0.015, -0.007, 0, 0.007, 0.015, 0.02], { converted: true });
    }
    if (eventName === 'Mile') {
      if (inputsByName.Mile !== undefined) return finish(Math.log(inputsByName.Mile), [0, 0, 0, 0, 0, 0, 0], { given: true });
      const r = predictIdx(sex, inputs, idx('1500'), opts);
      if (!r) return null;
      const conv = [-0.02, -0.015, -0.007, 0, 0.007, 0.015, 0.02];
      if (r.given) return finish(r.logt + Math.log(MILE_RATIO[sex]), conv, { converted: true });
      return finish(r.logt + Math.log(MILE_RATIO[sex]), r.q.map((v, i) => Math.sign(v) * Math.hypot(v, conv[i])), r);
    }
    if (eventName === '600') {
      const a = predictIdx(sex, inputs, idx('400'), opts), b = predictIdx(sex, inputs, idx('800'), opts);
      if (!a || !b) return null;
      const f = Math.log(600 / 400) / Math.log(800 / 400);
      const logt = a.logt + f * (b.logt - a.logt) + M.c600[sex];
      // 600m has no dataset of its own: widen the range a little
      const q = a.q.map((v, i) => (1 - f) * v + f * b.q[i]).map((v, i) => v * 1.25);
      return finish(logt, q, { interpolated: true });
    }
    const r = predictIdx(sex, inputs, idx(eventName), opts);
    if (!r) return null;
    return finish(r.logt, r.q, r);
  }

  function finish(logt, q, extra) {
    const med = q[3] || 0;
    const t = Math.exp(logt);
    return Object.assign({}, extra, {
      t,
      lo50: Math.exp(logt + q[2] - med), hi50: Math.exp(logt + q[4] - med),
      lo80: Math.exp(logt + q[1] - med), hi80: Math.exp(logt + q[5] - med),
    });
  }

  // Predict several events at once and make them physiologically consistent: average pace
  // must get slower (by a minimum amount) as the distance gets longer. Violations (rare, from thin data) are
  // resolved with weighted isotonic regression on log pace (known times are fixed points).
  const EXPO_MIN = 1.035;
  function predictAll(sex, inputsByName, eventNames, opts) {
    const DISTS = { '600': 600 };
    EVENTS.forEach((e, i) => { DISTS[e] = M.dist[i]; });
    const res = {};
    const optsAll = Object.assign({}, opts || {}, { _outs: eventNames });
    eventNames.forEach(e => { res[e] = inputsByName[e] !== undefined ? { t: inputsByName[e], given: true } : predict(sex, inputsByName, e, optsAll); });
    const pts = eventNames.filter(e => res[e]).map(e => {
      const r = res[e];
      const w = r.given ? 1e6 : 1 / Math.pow(Math.log(r.hi50 / r.lo50) + 0.005, 2);
      // monotone in log(t) - 1.035*log(d): even world-class athletes slow down at least this much
      // as the distance grows (world records follow an exponent of about 1.04-1.08)
      return { e, v: Math.log(r.t) - EXPO_MIN * Math.log(DISTS[e]), w, d: DISTS[e] };
    }).sort((a, b) => a.d - b.d);
    // pool adjacent violators (non-decreasing)
    const blocks = [];
    for (const p of pts) {
      blocks.push({ v: p.v, w: p.w, items: [p] });
      while (blocks.length > 1 && blocks[blocks.length - 2].v > blocks[blocks.length - 1].v) {
        const b2 = blocks.pop(), b1 = blocks.pop();
        const w = b1.w + b2.w;
        blocks.push({ v: (b1.v * b1.w + b2.v * b2.w) / w, w, items: b1.items.concat(b2.items) });
      }
    }
    for (const b of blocks) {
      // a block that contains a time the athlete actually ran is pinned to that time
      const g = b.items.find(p => res[p.e].given);
      if (g) b.v = g.v;
    }
    for (const b of blocks) for (const p of b.items) {
      const r = res[p.e];
      if (r.given || Math.abs(b.v - p.v) < 1e-9) continue;
      const k = Math.exp(b.v - p.v);
      r.t *= k; r.lo50 *= k; r.hi50 *= k; r.lo80 *= k; r.hi80 *= k; r.adjusted = true;
    }
    // never faster than the top of the World Athletics tables (1400 points, beyond world-record level)
    for (const e of eventNames) {
      const r = res[e], c = M[sex].wa[e];
      if (!r || r.given || !c) continue;
      const tmin = Math.exp(c[c.length - 1]);
      if (r.t < tmin) { const k = tmin / r.t; r.t *= k; r.lo50 *= k; r.hi50 *= k; r.lo80 *= k; r.hi80 *= k; r.capped = true; }
    }
    return res;
  }

  // Athlete profile from 2+ known times: where the longest time sits in the distribution
  // of athletes with the same shortest time. >0.5 = relatively slower over the longer distance.
  function profile(sex, inputsByName) {
    inputsByName = Object.assign({}, inputsByName);
    if (inputsByName.Mile !== undefined) {
      if (inputsByName['1500'] === undefined) inputsByName['1500'] = inputsByName.Mile / MILE_RATIO[sex];
      delete inputsByName.Mile;
    }
    const names = Object.keys(inputsByName);
    if (names.length < 2) return null;
    names.sort((a, b) => M.dist[idx(a)] - M.dist[idx(b)]);
    const sh = idx(names[0]), lg = idx(names[names.length - 1]);
    const D = M[sex], m = D.m[lg + '|' + sh];
    if (!m) return null;
    const x = {}; x[sh] = Math.log(inputsByName[names[0]]);
    const pred = evalModel(D, lg, [sh], m, x);
    const p = pOf(m.q, Math.log(inputsByName[names[names.length - 1]]) - pred);
    return { p, short: names[0], long: names[names.length - 1] };
  }

  // Riegel (1977) for comparison
  function riegel(fromName, t, toName) {
    return t * Math.pow(M.dist[idx(toName)] / M.dist[idx(fromName)], 1.06);
  }

  // ---------- shared time helpers ----------
  function parseTime(str) {
    if (!str) return null;
    const s = str.trim().replace(/,/g, '.').replace(/\s+/g, '');
    const parts = s.split(':');
    if (parts.length > 3 || parts.some(x => !/^\d+(\.\d+)?$/.test(x))) return null;
    let sec = 0; for (const x of parts) sec = sec * 60 + parseFloat(x);
    return sec > 0 ? sec : null;
  }
  function fmtTime(sec, decimals) {
    if (decimals === undefined) decimals = sec < 600 ? 2 : sec < 3600 ? 1 : 0;
    const f = Math.pow(10, decimals);
    sec = Math.round(sec * f) / f;
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec - h * 3600 - m * 60;
    let ss = s.toFixed(decimals);
    if (h || m) ss = ss.padStart(decimals ? 3 + decimals : 2, '0');
    if (h) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
    if (m) return `${m}:${ss}`;
    return ss;
  }

  window.RaceModel = { load, typeShift, typeRow, predict, predictAll, profile, specFromInputs, typicalPos, posFromInputs, waPoints, riegel, parseTime, fmtTime, EVENTS, _evalModel: evalModel, _predictIdx: predictIdx, get data() { return M; } };
})();
