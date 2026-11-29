// Reach to Push: failure analysis. One recorded episode per failure mode, replayed in 3D (assets/push/fail; the
// rendered film is the fallback without WebGL) and synced to a trace of the signal that defines the mode; the paper's
// Fig. 6 curve (failure rate vs. the object property that drives it) with that episode marked; and Fig. 7 (inside vs.
// outside the training range) as paired columns. Data: assets/data/failures.json (onion_skin/site_reach_data.py).
(() => {
  const host = document.querySelector('[data-fx]');
  if (!host) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const FPS = 25;
  const NS = 'http://www.w3.org/2000/svg';
  const ARM = '#62b0ff';
  const BODY = '#ff7d63';
  const q = (s) => host.querySelector(s);
  const qa = (s) => Array.from(host.querySelectorAll(s));
  const el = (tag, attrs = {}, parent) => {
    const n = document.createElementNS(NS, tag);
    Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v));
    if (parent) parent.appendChild(n);
    return n;
  };

  // how each mode is read: the curve's axis and training range (as in the paper's Fig. 6), the episode's trace,
  // and the explanation from Sec. IV-E
  const MODES = {
    toppled: {
      color: '#e8705c', name: 'Topples', q: 'How often it topples',
      axis: 'height / shorter base side', unit: '×', dom: [0, 6.5], ticks: [1, 2, 3, 4, 5, 6], train: [0.4 / 0.75, 1.0 / 0.25],
      fmt: (x) => `${x.toFixed(1)}×`, clip: (x) => `this box: ${x.toFixed(1)}× taller than wide`,
      trace: [{ key: 'tilt', label: 'tilt (°)', max: 90, ref: 45.6, refLabel: '45.6° limit', above: true }],
      outcome: () => 'It tilts past 45.6°, which ends the episode.',
      why: 'A push above the base turns the object about its bottom edge, and the restoring moment from gravity grows only with the base width. The contact that slides a squat box tips a slender one: 0.2% of objects no taller than they are wide topple, and 82% of those more than four times taller.',
    },
    not_moved: {
      color: '#d9a441', name: 'Not moved', q: 'How often it is not moved',
      axis: 'friction force μmg (N)', unit: 'N', dom: [0, 225], ticks: [0, 50, 100, 150, 200], train: [0, 94.2], ref: [94.2, 'training max 94 N'],
      fmt: (x) => `${x.toFixed(0)} N`, clip: (x) => `this box: ${x.toFixed(0)} N to slide`,
      trace: [{ key: 'dist', label: 'to goal (m)', max: 2.2, ref: 0.5, refLabel: '50 cm', above: false }],
      outcome: (c) => `It needs 206 N to slide; training never needed more than 94 N. The arm pushes, and the box stays ${c.dist[c.dist.length - 1].toFixed(1)} m from the goal.`,
      why: 'To slide an object the robot must overcome its friction force μmg. Below 90 N, 0.5% of objects are not moved; above 120 N, 64–88% are. The transition sits at the largest friction force in training, about 94 N (8 kg at μ = 1.2).',
    },
    slid_past: {
      color: '#5aa9e6', name: 'Slides past', q: 'How often it slides past the goal',
      axis: 'static friction μ', unit: '', dom: [0, 1.25], ticks: [0.2, 0.6, 1.0], train: [0.6, 1.2],
      fmt: (x) => `μ ${x.toFixed(2)}`, clip: (x) => `this cylinder: μ = ${x.toFixed(2)}`,
      trace: [{ key: 'dist', label: 'to goal (m)', max: 2.0, ref: 0.1, refLabel: '10 cm', above: false, enter: true }],
      outcome: (c) => `It comes within ${Math.round(100 * Math.min(...c.dist))} cm of the goal, then slides on and ends ${Math.round(100 * c.dist[c.dist.length - 1])} cm away.`,
      why: 'Friction is also what brings an object to rest. On slippery objects, small corrective pushes near the goal carry it out again: after settling, 3.1% of objects in the training friction range leave the goal once reached, but 18% of those with μ < 0.2.',
    },
    short: {
      color: '#b48ce0', name: 'Stops short', q: 'How often it stops short',
      axis: 'turn needed at the start (°)', unit: '°', dom: [0, 180], ticks: [0, 45, 90, 135, 180], train: [0, 180], trainNote: 'every start turn is in training',
      fmt: (x) => `${x.toFixed(0)}°`, clip: (x) => `this box: goal turned ${x.toFixed(0)}°`,
      trace: [
        { key: 'dist', label: 'to goal (m)', max: 2.0, ref: 0.1, refLabel: '10 cm', above: false },
        { key: 'yaw', label: 'heading error (°)', max: 180, ref: 10, refLabel: '10°', above: false },
      ],
      why: 'One contact both moves and turns the object, so a large turn has to be corrected while it travels. Stopping short grows from 7% below 30° to 16% at 90–150°, and it stays common inside the training range: these objects come close (median 21 cm) without meeting both tolerances.',
    },
  };

  const film = q('[data-fx-video]');
  let video = film; // the 3D player once it is ready; it answers like the <video>
  let view3d = null;
  let motion = null;
  const ui = {
    modes: qa('[data-fx-modes] button'), detail: q('[data-fx-detail]'), trace: q('[data-fx-trace]'), curve: q('[data-fx-curve]'),
    tip: q('[data-fx-tip]'), why: q('[data-fx-why]'), inout: q('[data-fx-inout]'), q: q('[data-fx-q]'), speed: q('[data-fx-speed]'),
    pp: q('[data-fx-pp]'),
  };
  let data = null;
  let cur = null;
  let visible = false;
  let userPaused = reduce;
  let tr = null;

  const frameAt = () => Math.max(0, Math.min(cur.t.length - 1, Math.floor(video.currentTime * FPS + 1e-3)));

  // ---------- episode trace (simulation time on x)
  function buildTrace() {
    const m = MODES[cur.mode];
    const W = ui.trace.clientWidth || 600;
    const narrow = W < 520;
    const panels = m.trace;
    const ph = panels.length > 1 ? 52 : 74;
    const head = 18;
    const lane = 8;
    const pad = { l: 40, r: narrow ? 12 : 104, b: 22 };
    const laneY = panels.length * (head + ph) + 14;
    const H = laneY + 2 * lane + 6 + pad.b;
    const t0 = cur.t[0];
    const t1 = cur.t[cur.t.length - 1];
    const X = (t) => pad.l + ((t - t0) / (t1 - t0 || 1)) * (W - pad.l - pad.r);
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': `${panels.map((p) => p.label).join(' and ')} over the episode, with arm and body contacts.` });
    const Ys = [];
    panels.forEach((p, pi) => {
      const top = pi * (head + ph) + head;
      let max = p.max;
      if (p.key === 'dist') max = Math.max(0.6, Math.ceil(Math.max(...cur.dist) * 2) / 2);
      const Y = (v) => top + (1 - Math.min(v, max) / max) * ph;
      Ys.push(Y);
      el('text', { x: pad.l, y: top - 7, class: 'tr-note' }, svg).textContent = p.label;
      el('line', { x1: pad.l, x2: W - pad.r, y1: top + ph, y2: top + ph, class: 'base' }, svg);
      [0, max].forEach((v) => { el('text', { x: pad.l - 8, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, svg).textContent = v; });
      // shade where the defining condition holds
      const vals = cur[p.key];
      let a = null;
      const flush = (i) => {
        if (a === null) return;
        el('rect', { x: X(cur.t[a]), y: top, width: Math.max(1, X(cur.t[i]) - X(cur.t[a])), height: ph, class: p.above ? 'tr-topple' : 'tr-in' }, svg);
        a = null;
      };
      vals.forEach((v, i) => {
        const on = p.above ? v > p.ref : (p.enter || p.key === 'yaw' || cur.mode === 'short') && v <= p.ref;
        if (on && a === null) a = i;
        if (!on) flush(i);
      });
      flush(vals.length - 1);
      el('line', { x1: pad.l, x2: W - pad.r, y1: Y(p.ref), y2: Y(p.ref), class: p.above ? 'tr-ref tr-ref--warn' : 'tr-ref' }, svg);
      if (!narrow) el('text', { x: W - pad.r + 8, y: Y(p.ref) + 4, class: `tr-note ${p.above ? 'tr-note--warn' : 'tr-note--goal'}` }, svg).textContent = p.refLabel;
      let d = '';
      vals.forEach((v, i) => { d += `${i ? 'L' : 'M'}${X(cur.t[i]).toFixed(1)},${Y(v).toFixed(1)}`; });
      el('path', { d, class: 'tr-line' }, svg);
    });
    [[cur.arm, ARM, 'arm', 'arm, hand'], [cur.other, BODY, 'body', 'legs, body']].forEach(([flags, color, short, long], li) => {
      const y = laneY + li * (lane + 6);
      el('rect', { x: pad.l, y, width: W - pad.l - pad.r, height: lane, rx: 2, class: 'tr-lane' }, svg);
      if (narrow) el('text', { x: pad.l - 8, y: y + lane - 0.5, class: 'tick tick--sm', 'text-anchor': 'end' }, svg).textContent = short;
      else el('text', { x: W - pad.r + 8, y: y + lane - 0.5, class: 'tr-note' }, svg).textContent = long;
      const g = el('g', {}, svg);
      g.style.fill = color;
      let a = null;
      const flush = (i) => { if (a !== null) { el('rect', { x: X(cur.t[a]), y, width: Math.max(1.6, X(cur.t[i]) - X(cur.t[a])), height: lane, rx: 1 }, g); a = null; } };
      flags.forEach((f, i) => { if (f && a === null) a = i; if (!f) flush(i); });
      flush(flags.length - 1);
    });
    const span = t1 - t0;
    const tick = span > 16 ? 5 : span > 6 ? 2 : 1;
    for (let t = Math.ceil(t0 / tick) * tick; t <= t1 + 1e-6; t += tick) {
      el('text', { x: X(t), y: H - 5, class: 'tick', 'text-anchor': 'middle' }, svg).textContent = `${t} s`;
    }
    const line = el('line', { y1: head - 4, y2: laneY + 2 * lane + 6, class: 'tr-head' }, svg);
    const dots = panels.map(() => el('circle', { r: 4, class: 'tr-dot' }, svg));
    const hit = el('rect', { x: pad.l, y: 0, width: W - pad.l - pad.r, height: H - 16, class: 'tr-hit' }, svg);
    ui.trace.textContent = '';
    ui.trace.appendChild(svg);
    tr = { X, Ys, head: line, dots, panels, cur };
    let wasPlaying = false;
    const seek = (e) => {
      const r = hit.getBoundingClientRect();
      const T = t0 + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * span;
      let i = cur.t.findIndex((v) => v >= T);
      if (i < 0) i = cur.t.length - 1;
      video.currentTime = (i + 0.5) / FPS;
      drawHead();
    };
    hit.addEventListener('pointerdown', (e) => { wasPlaying = !video.paused; video.pause(); hit.setPointerCapture(e.pointerId); seek(e); });
    hit.addEventListener('pointermove', (e) => { if (hit.hasPointerCapture(e.pointerId)) seek(e); });
    hit.addEventListener('pointerup', () => { if (wasPlaying) video.play().catch(() => {}); });
  }
  let lastSpeed = '';
  function drawHead() {
    if (!tr || tr.cur !== cur) return;
    const i = frameAt();
    const x = tr.X(cur.t[i]);
    tr.head.setAttribute('x1', x);
    tr.head.setAttribute('x2', x);
    tr.panels.forEach((p, k) => { tr.dots[k].setAttribute('cx', x); tr.dots[k].setAttribute('cy', tr.Ys[k](cur[p.key][i])); });
    const a = Math.max(0, i - 3);
    const b = Math.min(cur.t.length - 1, i + 3);
    const s = b > a ? (cur.t[b] - cur.t[a]) / ((b - a) / FPS) : 0;
    const sp = s < 0.05 ? '' : s >= 1.5 ? `${Math.round(s)}× speed` : s > 0.85 ? 'real time' : `${s.toFixed(1)}× slow motion`;
    if (sp !== lastSpeed) { lastSpeed = sp; ui.speed.textContent = sp; ui.speed.hidden = !sp; }
  }

  // ---------- Fig. 6 curve with the clip's episode marked
  function buildCurve() {
    const m = MODES[cur.mode];
    const W = ui.curve.clientWidth || 420;
    const H = ui.curve.clientHeight || 230;
    const pad = { l: 44, r: 14, t: 16, b: 38 };
    const X = (x) => pad.l + ((x - m.dom[0]) / (m.dom[1] - m.dom[0])) * (W - pad.l - pad.r);
    const Y = (v) => pad.t + (1 - v / 100) * (H - pad.t - pad.b);
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${m.name} rate against ${m.axis}, with 95% confidence band and the training range.` });
    const defs = el('defs', {}, svg);
    const pat = el('pattern', { id: 'fx-hatch', width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
    el('line', { x1: 0, y1: 0, x2: 0, y2: 7, stroke: 'rgba(255,255,255,.14)', 'stroke-width': 2 }, pat);
    el('rect', { x: X(Math.max(m.train[0], m.dom[0])), y: pad.t, width: X(Math.min(m.train[1], m.dom[1])) - X(Math.max(m.train[0], m.dom[0])), height: H - pad.t - pad.b, fill: 'url(#fx-hatch)' }, svg);
    el('text', { x: X(Math.max(m.train[0], m.dom[0])) + 5, y: pad.t + 12, class: 'tr-note' }, svg).textContent = m.trainNote || 'seen in training';
    const grid = el('g', { class: 'grid' }, svg);
    [0, 25, 50, 75, 100].forEach((v) => {
      if (v) el('line', { x1: pad.l, x2: W - pad.r, y1: Y(v), y2: Y(v) }, grid);
      el('text', { x: pad.l - 8, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, svg).textContent = v === 100 ? '100%' : v;
    });
    el('line', { x1: pad.l, x2: W - pad.r, y1: Y(0), y2: Y(0), class: 'base' }, svg);
    m.ticks.forEach((t) => { el('text', { x: X(t), y: H - pad.b + 18, class: 'tick', 'text-anchor': 'middle' }, svg).textContent = t; });
    el('text', { x: (pad.l + W - pad.r) / 2, y: H - 4, class: 'tick tick--axis', 'text-anchor': 'middle' }, svg).textContent = m.axis;
    if (m.ref) {
      el('line', { x1: X(m.ref[0]), x2: X(m.ref[0]), y1: pad.t, y2: Y(0), class: 'tr-ref' }, svg);
    }
    const c = cur.curve; // [x, rate, lo, hi, n]
    let band = '';
    c.forEach((r, i) => { band += `${i ? 'L' : 'M'}${X(r[0])},${Y(r[3])}`; });
    for (let i = c.length - 1; i >= 0; i -= 1) band += `L${X(c[i][0])},${Y(c[i][2])}`;
    el('path', { d: `${band}Z`, fill: m.color, opacity: 0.22 }, svg);
    let line = '';
    c.forEach((r, i) => { line += `${i ? 'L' : 'M'}${X(r[0])},${Y(r[1])}`; });
    const path = el('path', { d: line, fill: 'none', stroke: m.color, 'stroke-width': 2.2, 'stroke-linejoin': 'round' }, svg);
    if (!reduce) {
      const len = path.getTotalLength ? path.getTotalLength() : 0;
      if (len) {
        path.style.strokeDasharray = len;
        path.style.strokeDashoffset = len;
        path.getBoundingClientRect();
        path.style.transition = 'stroke-dashoffset .9s cubic-bezier(.2,.7,.2,1)';
        requestAnimationFrame(() => { path.style.strokeDashoffset = 0; });
      }
    }
    const pts = c.map((r) => el('circle', { cx: X(r[0]), cy: Y(r[1]), r: 3.2, fill: '#0f1114', stroke: m.color, 'stroke-width': 1.6 }, svg));
    // this clip
    const cx = Math.min(cur.x, m.dom[1]);
    let rate = c[0][1];
    for (let i = 1; i < c.length; i += 1) {
      if (cx <= c[i][0]) { const a = (cx - c[i - 1][0]) / (c[i][0] - c[i - 1][0]); rate = c[i - 1][1] + a * (c[i][1] - c[i - 1][1]); break; }
      rate = c[i][1];
    }
    if (cx < c[0][0]) rate = c[0][1];
    el('line', { x1: X(cx), x2: X(cx), y1: Y(rate), y2: Y(0), class: 'fx-clipline' }, svg);
    el('circle', { cx: X(cx), cy: Y(rate), r: 6.5, class: 'fx-clipdot' }, svg).style.fill = m.color;
    const right = X(cx) > W * 0.62;
    const ly = rate > 60 ? Y(rate) + 22 : Y(rate) - 14;
    el('text', { x: X(cx) + (right ? -12 : 12), y: ly, class: 'tr-note tr-note--strong tr-note--bg', 'text-anchor': right ? 'end' : 'start' }, svg).textContent = 'this clip';
    // hover: nearest bin
    const hit = el('rect', { x: pad.l, y: pad.t, width: W - pad.l - pad.r, height: H - pad.t - pad.b, fill: 'transparent', tabindex: 0, 'aria-label': 'Failure rate by bin; use arrow keys to step through.' }, svg);
    let k = -1;
    const show = (i) => {
      k = i;
      const r = c[i];
      pts.forEach((p, j) => p.setAttribute('r', j === i ? 5 : 3.2));
      ui.tip.hidden = false;
      ui.tip.innerHTML = `<b>${r[1].toFixed(1)}% ${m.name.toLowerCase()}</b>near ${m.fmt(r[0])} · 95% CI ${r[2].toFixed(1)}–${r[3].toFixed(1)}% · n = ${r[4].toLocaleString('en-US')}`;
      ui.tip.style.left = `${(X(r[0]) / W) * 100}%`;
      ui.tip.style.top = `${Y(r[3])}px`;
    };
    const hide = () => { ui.tip.hidden = true; pts.forEach((p) => p.setAttribute('r', 3.2)); k = -1; };
    hit.addEventListener('pointermove', (e) => {
      const r = hit.getBoundingClientRect();
      const x = m.dom[0] + ((e.clientX - r.left) / r.width) * (m.dom[1] - m.dom[0]);
      let best = 0;
      c.forEach((row, i) => { if (Math.abs(row[0] - x) < Math.abs(c[best][0] - x)) best = i; });
      show(best);
    });
    hit.addEventListener('pointerleave', hide);
    hit.addEventListener('blur', hide);
    hit.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') { e.preventDefault(); show(Math.min(c.length - 1, k + 1)); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); show(Math.max(0, k < 0 ? 0 : k - 1)); }
    });
    ui.curve.querySelector('svg')?.remove();
    ui.curve.insertBefore(svg, ui.tip);
  }

  // ---------- Fig. 7: inside vs outside the training range, a pair of columns per mode
  function buildInOut() {
    ui.inout.textContent = '';
    const max = 60;
    const H = (v) => `${(Math.min(v, max) / max) * 100}%`;
    const fmt = (v) => (v < 1 ? v.toFixed(1) : v.toFixed(0));
    const plot = document.createElement('div');
    plot.className = 'iob';
    plot.setAttribute('role', 'radiogroup');
    plot.setAttribute('aria-label', 'Failure rate inside and outside the training range, by mode');
    plot.innerHTML = `<div class="iob__grid" aria-hidden="true">${[60, 40, 20, 0].map((v) => `<span style="bottom:${H(v)}"><i>${v}${v === 60 ? '%' : ''}</i></span>`).join('')}</div>`;
    data.modes.forEach((f) => {
      const m = MODES[f.mode];
      const g = document.createElement('button');
      g.type = 'button';
      g.className = 'iob__g';
      g.dataset.mode = f.mode;
      g.setAttribute('role', 'radio');
      g.style.setProperty('--fx', m.color);
      const ratio = f.outside.rate / f.inside.rate;
      const verdict = ratio >= 1.5 ? `${ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1)}×` : 'not higher';
      g.setAttribute('aria-label', `${m.name}: ${f.inside.rate.toFixed(1)}% inside the training range (${f.inside.label}), ${f.outside.rate.toFixed(1)}% outside (${f.outside.label}).`);
      const col = (side, cls) => `<span class="iob__slot iob__slot--${cls}" style="--h:${H(side.rate)};--lo:${H(side.lo)};--hi:${H(side.hi)}"><i class="iob__bar"></i><i class="iob__ci"></i><b>${fmt(side.rate)}</b></span>`;
      g.innerHTML = `<span class="iob__cols">${col(f.inside, 'in')}${col(f.outside, 'out')}</span>
        <span class="iob__name">${m.name}</span><span class="iob__cond">${f.outside.label}</span><span class="iob__x${ratio >= 1.5 ? '' : ' is-flat'}">${verdict}</span>`;
      g.addEventListener('click', () => select(f.mode));
      plot.appendChild(g);
    });
    ui.inout.appendChild(plot);
    const key = document.createElement('p');
    key.className = 'iob__key';
    key.innerHTML = '<span><i class="iob__sw iob__sw--in"></i>inside the training range</span><span><i class="iob__sw iob__sw--out"></i>outside it (condition below each mode)</span>';
    ui.inout.appendChild(key);
    if (window.__radioKeys) window.__radioKeys(plot);
  }

  // ---------- the 3D replay of the selected episode
  async function start3d() {
    const P = await import('./push3d.js');
    if (!P.webglOk()) return;
    const [v, mo] = await Promise.all([P.clipView(q('.fx__video'), { tight: 0.92 }), P.loadMotion('fail')]);
    view3d = { P, ...v };
    motion = mo;
  }
  function show3d() {
    if (!view3d) return;
    const e = motion.episodes.find((x) => x.mode === cur.mode);
    const parts = view3d.P.shapeObject(e.object);
    view3d.set(e, parts, cur.t);
  }

  function select(mode) {
    cur = data.modes.find((f) => f.mode === mode);
    const m = MODES[mode];
    host.style.setProperty('--fx', m.color);
    ui.modes.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === mode)));
    qa('.iob__g').forEach((r) => {
      const on = r.dataset.mode === mode;
      r.classList.toggle('is-on', on);
      r.setAttribute('aria-checked', String(on));
      r.tabIndex = on ? 0 : -1;
    });
    ui.q.textContent = m.q;
    ui.why.textContent = m.why;
    const out = m.outcome ? m.outcome(cur) : `${cur.outcome.charAt(0).toUpperCase()}${cur.outcome.slice(1)}.`;
    ui.detail.innerHTML = `<b>${cur.detail}.</b> ${out}`;
    if (view3d) {
      show3d();
    } else {
      film.poster = cur.poster;
      film.src = cur.video;
      film.preload = 'auto';
    }
    buildTrace();
    buildCurve();
    drawHead();
    if (visible && !userPaused) video.play().catch(() => {});
  }

  async function start() {
    [data] = await Promise.all([
      fetch('./assets/data/failures.json').then((r) => r.json()),
      start3d().catch((err) => { console.warn('3D failure replays unavailable; showing the film.', err); view3d = null; }),
    ]);
    if (view3d) {
      video = view3d.player;
      video.loop = true;
      film.removeAttribute('src');
      host.classList.add('is-3d');
    }
    ui.modes.forEach((b) => b.addEventListener('click', () => select(b.dataset.mode)));
    if (window.__radioKeys) window.__radioKeys(q('[data-fx-modes]'));
    buildInOut();
    const setPP = () => { ui.pp.classList.toggle('is-paused', video.paused); ui.pp.setAttribute('aria-label', video.paused ? 'Play' : 'Pause'); };
    video.addEventListener('play', setPP);
    video.addEventListener('pause', setPP);
    ui.pp.addEventListener('click', () => {
      if (video.paused) { userPaused = false; video.play().catch(() => {}); } else { userPaused = true; video.pause(); }
    });
    select('toppled');
    setPP();
    let raf = 0;
    const loop = () => { raf = 0; if (!visible) return; drawHead(); raf = requestAnimationFrame(loop); };
    new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) { if (!userPaused) video.play().catch(() => {}); if (!raf) raf = requestAnimationFrame(loop); } else if (!video.paused) video.pause();
    }, { threshold: 0.2 }).observe(host);
    let w = 0;
    new ResizeObserver(() => {
      if (Math.abs(ui.curve.clientWidth - w) < 2) return;
      w = ui.curve.clientWidth;
      buildTrace(); buildCurve(); drawHead();
    }).observe(host);
  }

  const near = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    near.disconnect();
    start().catch((err) => console.error(err));
  }, { rootMargin: '600px 0px' });
  near.observe(host);
})();
