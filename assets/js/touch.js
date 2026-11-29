// Reach to Push: where the robot touches the chair.
// Left, the recorded episode of one checkpoint replayed in 3D (assets/push/touch; the rendered film is the fallback
// without WebGL). Right, the chair alone in its own frame, collecting every contact point the physics engine reported
// up to the replay's current simulation time. Below, the same episode as a trace.
// Data: assets/data/contact.json (built by onion_skin/site_reach_data.py from the recorded evaluation runs).

const host = document.querySelector('[data-touch]');
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const FPS = 25;
const NS = 'http://www.w3.org/2000/svg';
const ARM = '#62b0ff';
const BODY = '#ff7d63';
const GOAL = '#7fd6a2';
const TOPPLE_DEG = 45.6; // episodes end when the object tilts past this (cos < 0.7)

// what each checkpoint's episode does, checked against its log (episode 57, seed 17)
const CAPTIONS = {
  200: 'The hand only grazes the chair, half a second of contact in all. The chair barely moves.',
  1000: 'It pushes low on the chair with its arm, its legs and its body. The chair tips over.',
  2000: 'The arm brings the chair to the goal, then the robot keeps pushing and knocks it over.',
  4000: 'Three brief touches high on the chair, 0.4 s in all, and it tips over.',
  5800: 'Only the arm touches the chair now, but it stops 21 cm short of the goal.',
  5999: 'The arm pushes the chair into place: 12 cm and 6° from the goal.',
};
const LABEL = { 200: '200', 1000: '1K', 2000: '2K', 4000: '4K', 5800: '5.8K', 5999: '6K' };

const q = (s) => host.querySelector(s);
const qa = (s) => Array.from(host.querySelectorAll(s));
const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v));
  if (parent) parent.appendChild(n);
  return n;
};
const isArm = (g) => g <= 1; // 0 hand (gripper), 1 arm links, 2 legs, 3 body

function webglOk() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch (e) {
    return false;
  }
}

async function readBin(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const buf = await res.arrayBuffer();
  const head = new Uint8Array(buf, 0, 2);
  if (head[0] === 0x1f && head[1] === 0x8b) {
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).arrayBuffer();
  }
  return buf;
}

if (host) {
  const near = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    near.disconnect();
    start().catch((err) => console.error(err));
  }, { rootMargin: '600px 0px' });
  near.observe(host);
}

// the recorded episodes in 3D, played on the clip's timeline
async function start3d() {
  const P = await import('./push3d.js');
  if (!P.webglOk()) return null;
  const [v, motion, chair] = await Promise.all([
    P.clipView(q('.touch__video'), { tight: 0.9 }), P.loadMotion('touch'), P.loadObject('sappington_chair'),
  ]);
  return {
    ...v,
    show(ck) {
      const e = motion.episodes.find((x) => x.iter === ck.iter);
      const object = chair.model.clone(true);
      v.set(e, { object, goal: P.ghostOf(chair.model), height: chair.box.max.z }, ck.t);
    },
  };
}

async function start() {
  const [data, view3d] = await Promise.all([
    fetch('./assets/data/contact.json').then((r) => r.json()),
    start3d().catch((err) => { console.warn('3D contact replays unavailable; showing the film.', err); return null; }),
  ]);
  const film = q('[data-touch-video]');
  const video = view3d ? view3d.player : film; // the 3D player answers like the <video>
  if (view3d) {
    film.removeAttribute('src');
    host.classList.add('is-3d');
  }
  const view = q('[data-touch-view]');
  const ui = {
    rail: qa('[data-rail] button'), cap: q('[data-touch-cap]'), trace: q('[data-touch-trace]'), speed: q('[data-touch-speed]'),
    pp: q('[data-touch-pp]'), note: q('[data-touch-note]'), share: q('[data-share]'),
  };
  let cur = 0;
  let userPicked = false;
  let visible = false;
  let userPaused = reduce;
  let three = null; // set once the 3D view is ready

  // contacts of each checkpoint, sorted by time, as plain arrays
  data.ckpts.forEach((ck) => {
    const n = ck.ep.step.length;
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => ck.ep.step[a] - ck.ep.step[b]);
    ck.cT = order.map((i) => ck.ep.step[i] * 0.02);
    ck.cG = order.map((i) => ck.ep.g[i]);
    ck.cP = order.map((i) => [ck.ep.p[i * 3] / 1000, ck.ep.p[i * 3 + 1] / 1000, ck.ep.p[i * 3 + 2] / 1000]);
    ck.t0 = ck.t[0];
    ck.t1 = ck.t[ck.t.length - 1];
    const k = ck.tilt.findIndex((v) => v > TOPPLE_DEG);
    ck.toppleT = k < 0 ? null : k * 0.04;
  });

  // ---------- video time -> simulation time
  const frameAt = () => Math.max(0, Math.min(data.ckpts[cur].t.length - 1, Math.floor(video.currentTime * FPS + 1e-3)));
  const simNow = () => data.ckpts[cur].t[frameAt()];
  function speedNow() {
    const t = data.ckpts[cur].t;
    const i = frameAt();
    const a = Math.max(0, i - 3);
    const b = Math.min(t.length - 1, i + 3);
    return b > a ? (t[b] - t[a]) / ((b - a) / FPS) : 0;
  }

  // ---------- trace: distance to goal, toppling, contact lanes, playhead (simulation time)
  let tr = null;
  function buildTrace() {
    const ck = data.ckpts[cur];
    const W = ui.trace.clientWidth || 600;
    const narrow = W < 520;
    const pad = { l: 40, r: narrow ? 12 : 86, t: 22, b: 22 };
    const ph = 78;
    const lane = 8;
    const plotB = pad.t + ph;
    const laneY = plotB + 14;
    const H = laneY + 2 * lane + 6 + pad.b;
    const X = (t) => pad.l + ((t - ck.t0) / (ck.t1 - ck.t0)) * (W - pad.l - pad.r);
    const k0 = Math.floor(ck.t0 / 0.04);
    const k1 = Math.min(ck.dist.length - 1, Math.ceil(ck.t1 / 0.04));
    let dmax = 0.3;
    for (let k = k0; k <= k1; k += 1) dmax = Math.max(dmax, ck.dist[k]);
    dmax = Math.ceil(dmax * 2) / 2;
    const Y = (d) => pad.t + (1 - d / dmax) * ph;
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': 'Distance from the chair to its goal over the episode, with arm and body contacts below.' });
    el('text', { x: pad.l, y: 11, class: 'tr-note' }, svg).textContent = 'distance to goal (m)';
    const grid = el('g', { class: 'grid' }, svg);
    const step = dmax > 1.5 ? 1 : 0.5;
    for (let v = 0; v <= dmax + 1e-6; v += step) {
      if (v > 0) el('line', { x1: pad.l, x2: W - pad.r, y1: Y(v), y2: Y(v) }, grid);
      el('text', { x: pad.l - 8, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, svg).textContent = v;
    }
    if (ck.toppleT !== null && ck.toppleT < ck.t1) {
      const x = X(Math.max(ck.t0, ck.toppleT));
      el('rect', { x, y: pad.t, width: W - pad.r - x, height: ph, class: 'tr-topple' }, svg);
      el('text', { x: W - pad.r - 6, y: pad.t + 12, class: 'tr-note tr-note--warn tr-note--bg', 'text-anchor': 'end' }, svg).textContent = 'tipped past 45°';
    }
    el('line', { x1: pad.l, x2: W - pad.r, y1: Y(0.15), y2: Y(0.15), class: 'tr-ref' }, svg);
    if (!narrow) el('text', { x: W - pad.r + 8, y: Y(0.15) + 4, class: 'tr-note tr-note--goal' }, svg).textContent = '15 cm';
    el('line', { x1: pad.l, x2: W - pad.r, y1: plotB, y2: plotB, class: 'base' }, svg);
    let d = '';
    for (let k = k0; k <= k1; k += 1) {
      const t = Math.min(Math.max(k * 0.04, ck.t0), ck.t1);
      d += `${d ? 'L' : 'M'}${X(t).toFixed(1)},${Y(ck.dist[k]).toFixed(1)}`;
    }
    el('path', { d, class: 'tr-line' }, svg);
    // contact lanes: runs of consecutive contact steps
    [true, false].forEach((arm, li) => {
      const y = laneY + li * (lane + 6);
      el('rect', { x: pad.l, y, width: W - pad.l - pad.r, height: lane, rx: 2, class: 'tr-lane' }, svg);
      if (narrow) el('text', { x: pad.l - 8, y: y + lane - 0.5, class: 'tick tick--sm', 'text-anchor': 'end' }, svg).textContent = arm ? 'arm' : 'body';
      let runA = null;
      let last = -9;
      const g = el('g', {}, svg);
      g.style.fill = arm ? ARM : BODY;
      const flush = () => { if (runA !== null) el('rect', { x: X(runA), y, width: Math.max(1.6, X(last + 0.02) - X(runA)), height: lane, rx: 1 }, g); };
      ck.cT.forEach((t, i) => {
        if (isArm(ck.cG[i]) !== arm || t < ck.t0 || t > ck.t1) return;
        if (t - last > 0.021) { flush(); runA = t; }
        last = t;
      });
      flush();
    });
    if (!narrow) {
      el('text', { x: W - pad.r + 8, y: laneY + lane - 0.5, class: 'tr-note' }, svg).textContent = 'arm, hand';
      el('text', { x: W - pad.r + 8, y: laneY + 2 * lane + 5.5, class: 'tr-note' }, svg).textContent = 'legs, body';
    }
    // time axis
    const span = ck.t1 - ck.t0;
    const tick = span > 16 ? 5 : span > 6 ? 2 : 1;
    for (let t = Math.ceil(ck.t0 / tick) * tick; t <= ck.t1 + 1e-6; t += tick) {
      el('text', { x: X(t), y: H - 5, class: 'tick', 'text-anchor': 'middle' }, svg).textContent = `${t} s`;
    }
    const head = el('line', { y1: pad.t - 4, y2: laneY + 2 * lane + 6, class: 'tr-head' }, svg);
    const dot = el('circle', { r: 4.5, class: 'tr-dot' }, svg);
    const hit = el('rect', { x: pad.l, y: 0, width: W - pad.l - pad.r, height: H - 16, class: 'tr-hit' }, svg);
    ui.trace.textContent = '';
    ui.trace.appendChild(svg);
    tr = { X, Y, head, dot, hit, W, pad, ck };
    bindScrub(hit);
  }
  function drawHead(T) {
    if (!tr || tr.ck !== data.ckpts[cur]) return;
    const ck = tr.ck;
    const x = tr.X(Math.min(Math.max(T, ck.t0), ck.t1));
    tr.head.setAttribute('x1', x);
    tr.head.setAttribute('x2', x);
    const k = Math.min(ck.dist.length - 1, Math.round(T / 0.04));
    tr.dot.setAttribute('cx', x);
    tr.dot.setAttribute('cy', tr.Y(ck.dist[k]));
  }
  function bindScrub(hit) {
    let wasPlaying = false;
    const seek = (e) => {
      const r = hit.getBoundingClientRect();
      const ck = data.ckpts[cur];
      const T = ck.t0 + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (ck.t1 - ck.t0);
      let i = ck.t.findIndex((v) => v >= T);
      if (i < 0) i = ck.t.length - 1;
      video.currentTime = (i + 0.5) / FPS;
      tick(true);
    };
    hit.addEventListener('pointerdown', (e) => {
      wasPlaying = !video.paused;
      video.pause();
      hit.setPointerCapture(e.pointerId);
      seek(e);
    });
    hit.addEventListener('pointermove', (e) => { if (hit.hasPointerCapture(e.pointerId)) seek(e); });
    hit.addEventListener('pointerup', () => { if (wasPlaying) video.play().catch(() => {}); });
  }

  // ---------- share of contact time over 64 episodes, one row per checkpoint
  function buildShare() {
    ui.share.textContent = '';
    data.ckpts.forEach((ck, i) => {
      const s = ck.share;
      const tot = s.gripper + s.arm + s.legs + s.body;
      const pc = (v) => (100 * v) / tot;
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'share__row';
      row.dataset.i = i;
      const armPc = pc(s.gripper + s.arm);
      row.setAttribute('aria-label', `${LABEL[ck.iter]} iterations: arm and hand ${armPc.toFixed(0)}% of contact time, legs and body ${(100 - armPc).toFixed(0)}%`);
      row.innerHTML = `<span class="share__k">${LABEL[ck.iter]}</span><span class="share__bar">
        <i style="width:${pc(s.gripper)}%;background:${ARM};opacity:.62" title="hand ${pc(s.gripper).toFixed(0)}%"></i><i style="width:${pc(s.arm)}%;background:${ARM}" title="arm ${pc(s.arm).toFixed(0)}%"></i><i style="width:${pc(s.legs)}%;background:${BODY}" title="legs ${pc(s.legs).toFixed(0)}%"></i><i style="width:${pc(s.body)}%;background:${BODY};opacity:.62" title="body ${pc(s.body).toFixed(0)}%"></i>
        </span><span class="share__v">${armPc.toFixed(0)}%<small> arm</small></span>`;
      row.addEventListener('click', () => { userPicked = true; select(i); });
      ui.share.appendChild(row);
    });
  }

  // ---------- checkpoint selection
  function select(i, play = true) {
    cur = i;
    const ck = data.ckpts[i];
    ui.rail.forEach((b, k) => b.setAttribute('aria-checked', String(k === i)));
    qa('.share__row').forEach((r, k) => r.classList.toggle('is-on', k === i));
    ui.cap.textContent = CAPTIONS[ck.iter] || '';
    ui.cap.classList.toggle('is-win', ck.iter === 5999);
    if (view3d) {
      view3d.show(ck);
    } else {
      film.poster = ck.poster;
      film.src = ck.video;
      film.preload = 'auto';
    }
    buildTrace();
    if (three) three.reset(ck);
    if (play && visible && !userPaused) video.play().catch(() => {});
    tick(true);
  }
  ui.rail.forEach((b, i) => b.addEventListener('click', () => { userPicked = true; select(i); }));
  if (window.__radioKeys) window.__radioKeys(q('[data-rail]'));
  video.addEventListener('ended', () => {
    if (userPicked || !visible) { video.currentTime = 0; if (!userPaused && visible) video.play().catch(() => {}); return; }
    setTimeout(() => { if (video.ended) select((cur + 1) % data.ckpts.length); }, 700);
  });
  const setPP = () => {
    ui.pp.classList.toggle('is-paused', video.paused);
    ui.pp.setAttribute('aria-label', video.paused ? 'Play' : 'Pause');
  };
  video.addEventListener('play', setPP);
  video.addEventListener('pause', setPP);
  ui.pp.addEventListener('click', () => {
    if (video.paused) { userPaused = false; if (video.ended) video.currentTime = 0; video.play().catch(() => {}); } else { userPaused = true; video.pause(); }
  });

  // ---------- per-frame update
  let lastNote = '';
  let lastSpeed = '';
  function tick(force) {
    const ck = data.ckpts[cur];
    const T = simNow();
    drawHead(T);
    const s = speedNow();
    const sp = s < 0.05 ? '' : s >= 1.5 ? `${Math.round(s)}× speed` : s > 0.85 ? 'real time' : `${s.toFixed(1)}× slow motion`;
    if (sp !== lastSpeed) { lastSpeed = sp; ui.speed.textContent = sp; ui.speed.hidden = !sp; }
    let n = 0;
    while (n < ck.cT.length && ck.cT[n] <= T) n += 1;
    const steps = n ? new Set(ck.cT.slice(0, n)).size : 0; // contact time counts each 20 ms step once
    const note = `t = ${T.toFixed(1)} s · ${n === 0 ? 'no contact yet' : `${(steps * 0.02).toFixed(2)} s of contact so far`}`;
    if (note !== lastNote || force) { lastNote = note; ui.note.textContent = note; }
    if (three) three.update(T, n, force);
  }
  let raf = 0;
  const loop = () => {
    raf = 0;
    if (!visible) return;
    tick(false);
    if (three) three.render();
    raf = requestAnimationFrame(loop);
  };
  const kick = () => { if (!raf && visible) raf = requestAnimationFrame(loop); };
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible) {
      if (!userPaused) video.play().catch(() => {});
      kick();
    } else if (!video.paused) {
      video.pause();
    }
  }, { threshold: 0.25 }).observe(host);
  new ResizeObserver(() => { buildTrace(); tick(true); }).observe(ui.trace);

  buildShare();
  select(0, false);
  setPP();

  if (webglOk() && 'DecompressionStream' in window) {
    try {
      three = await chairView(view, data);
      three.reset(data.ckpts[cur]);
      tick(true);
      view.classList.add('is-live');
      kick();
    } catch (err) {
      console.error(err);
    }
  }
}

// ---------------------------------------------------------------- the chair alone, with its contacts
async function chairView(view, data) {
  const THREE = await import('three');
  const { OrbitControls } = await import('three/addons/controls/OrbitControls.js');
  const bin = await readBin('./assets/data/chair.bin.gz');
  const g = data.chair;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  view.prepend(canvas);

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x202226, 0.9));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(-1.4, -1.8, 3.2);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -1, right: 1, top: 1, bottom: -1, near: 0.5, far: 8 });
  key.shadow.bias = -0.0005;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xdfe8ff, 1.1);
  rim.position.set(2, 2.5, 1.5);
  scene.add(rim);

  // floor: soft disc with the film's registration crosses
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const x2 = c.getContext('2d');
  const grad = x2.createRadialGradient(256, 256, 20, 256, 256, 256);
  grad.addColorStop(0, 'rgba(255,255,255,0.10)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  x2.fillStyle = grad;
  x2.fillRect(0, 0, 512, 512);
  x2.strokeStyle = 'rgba(255,255,255,0.28)';
  x2.lineWidth = 2;
  for (let i = 1; i < 8; i += 1) {
    for (let j = 1; j < 8; j += 1) {
      const px = i * 64; const py = j * 64;
      if (Math.hypot(px - 256, py - 256) > 230) continue;
      x2.beginPath(); x2.moveTo(px - 6, py); x2.lineTo(px + 6, py); x2.moveTo(px, py - 6); x2.lineTo(px, py + 6); x2.stroke();
    }
  }
  const floorTex = new THREE.CanvasTexture(c);
  floorTex.colorSpace = THREE.SRGBColorSpace;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), new THREE.MeshBasicMaterial({ map: floorTex, transparent: true, depthWrite: false }));
  scene.add(floor);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), new THREE.ShadowMaterial({ opacity: 0.45 }));
  shadow.position.z = 0.001;
  shadow.receiveShadow = true;
  scene.add(shadow);

  // the chair, from the replay's mesh (same chair frame as the recorded contacts)
  const qv = new Int16Array(bin, g.pos, g.vcount * 3);
  const pos = new Float32Array(qv.length);
  for (let i = 0; i < qv.length; i += 1) pos[i] = qv[i] * g.scale;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(bin, g.nrm, g.vcount * 3), 3, true));
  const c8 = new Uint8Array(bin, g.col, g.vcount * 3);
  const col = new Float32Array(c8.length);
  const tmp = new THREE.Color();
  for (let i = 0; i < c8.length; i += 3) {
    tmp.setRGB(c8[i] / 255, c8[i + 1] / 255, c8[i + 2] / 255, THREE.SRGBColorSpace);
    col[i] = tmp.r * 0.85; col[i + 1] = tmp.g * 0.85; col[i + 2] = tmp.b * 0.85;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, g.idx, g.icount), 1));
  const chair = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.02 }));
  chair.castShadow = true;
  chair.receiveShadow = true;
  scene.add(chair);

  // contacts: one instanced sphere per contact point, drawn twice (solid, and faintly through the chair)
  const MAX = 2600;
  const ball = new THREE.IcosahedronGeometry(1, 2);
  const solid = new THREE.InstancedMesh(ball, new THREE.MeshBasicMaterial({ toneMapped: false }), MAX);
  const ghost = new THREE.InstancedMesh(ball, new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, opacity: 0.2, depthTest: false, depthWrite: false }), MAX);
  solid.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  ghost.instanceMatrix = solid.instanceMatrix;
  solid.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  ghost.instanceColor = solid.instanceColor;
  solid.count = 0;
  ghost.count = 0;
  ghost.renderOrder = 3;
  solid.frustumCulled = false;
  ghost.frustumCulled = false;
  scene.add(solid, ghost);
  const armC = new THREE.Color(ARM);
  const bodyC = new THREE.Color(BODY);

  // the newest contact: an additive halo
  const haloTex = (() => {
    const h = document.createElement('canvas');
    h.width = h.height = 128;
    const hx = h.getContext('2d');
    const gr = hx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    hx.fillStyle = gr;
    hx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(h);
  })();
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: ARM, transparent: true, depthTest: false, blending: THREE.AdditiveBlending }));
  halo.renderOrder = 4;
  halo.visible = false;
  scene.add(halo);

  // direction to the goal, on the floor in the chair's frame
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.02); shape.lineTo(0.17, -0.02); shape.lineTo(0.17, -0.05); shape.lineTo(0.25, 0);
  shape.lineTo(0.17, 0.05); shape.lineTo(0.17, 0.02); shape.lineTo(0, 0.02); shape.closePath();
  const arrowGeo = new THREE.ShapeGeometry(shape);
  arrowGeo.translate(0.52, 0, 0);
  const arrow = new THREE.Mesh(arrowGeo, new THREE.MeshBasicMaterial({ color: GOAL, transparent: true, opacity: 0.85, depthWrite: false }));
  arrow.position.z = 0.004;
  scene.add(arrow);
  let arrowYaw = null;

  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 30);
  camera.up.set(0, 0, 1);
  const target = new THREE.Vector3(0, 0, 0.33);
  camera.position.set(-2.15, -1.55, 1.45);
  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.enableZoom = false;
  controls.minDistance = 1.4;
  controls.maxDistance = 5;
  controls.maxPolarAngle = Math.PI / 2 - 0.04;
  controls.autoRotate = !reduce;
  controls.autoRotateSpeed = 0.55;
  canvas.style.touchAction = 'pan-y';
  canvas.addEventListener('pointerdown', () => {
    view.classList.add('was-dragged');
    controls.autoRotate = false;
    controls.enableZoom = true;
  });
  view.addEventListener('pointerleave', () => { controls.enableZoom = false; });
  canvas.addEventListener('dblclick', () => {
    camera.position.set(-2.15, -1.55, 1.45);
    controls.target.copy(target);
  });
  function resize() {
    const w = view.clientWidth; const h = view.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();
  new ResizeObserver(resize).observe(view);

  const m4 = new THREE.Matrix4();
  const one = new THREE.Vector3();
  const qI = new THREE.Quaternion();
  const pv = new THREE.Vector3();
  let shownN = -1;
  let ckNow = null;

  function setInstance(i, p, s) {
    pv.set(p[0], p[1], p[2]);
    one.set(s, s, s);
    m4.compose(pv, qI, one);
    solid.setMatrixAt(i, m4);
  }

  return {
    reset(ck) {
      ckNow = ck;
      shownN = -1;
      for (let i = 0; i < Math.min(MAX, ck.cG.length); i += 1) solid.setColorAt(i, isArm(ck.cG[i]) ? armC : bodyC);
      solid.instanceColor.needsUpdate = true;
      arrowYaw = null;
    },
    update(T, n, force) {
      const ck = ckNow;
      if (!ck) return;
      n = Math.min(n, MAX);
      // newest contacts are drawn larger and settle to a small bead over 0.4 s of simulation time
      if (n !== shownN || force || (n && T - ck.cT[n - 1] < 0.5)) {
        for (let i = 0; i < n; i += 1) setInstance(i, ck.cP[i], 0.011 + 0.017 * Math.max(0, 1 - (T - ck.cT[i]) / 0.4));
        solid.count = ghost.count = n;
        solid.instanceMatrix.needsUpdate = true;
        shownN = n;
      }
      const lastAge = n ? T - ck.cT[n - 1] : 99;
      halo.visible = lastAge < 0.35;
      if (halo.visible) {
        const p = ck.cP[n - 1];
        halo.position.set(p[0], p[1], p[2]);
        halo.material.color.set(isArm(ck.cG[n - 1]) ? ARM : BODY);
        const k = 1 - lastAge / 0.35;
        halo.scale.setScalar(0.07 + 0.09 * k);
        halo.material.opacity = 0.9 * k;
      }
      const kk = Math.min(ck.gx.length - 1, Math.max(0, Math.round(T / 0.04)));
      const yaw = Math.atan2(ck.gy[kk], ck.gx[kk]);
      if (arrowYaw === null || force) arrowYaw = yaw;
      else arrowYaw += Math.atan2(Math.sin(yaw - arrowYaw), Math.cos(yaw - arrowYaw)) * 0.25;
      arrow.rotation.z = arrowYaw;
    },
    render() {
      controls.update();
      renderer.render(scene, camera);
    },
  };
}
