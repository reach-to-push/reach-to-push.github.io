// Reach to Push: shared pieces of the recorded 3D replays (objects, contact checkpoints, failures, method figure).
// Data: assets/push/ (onion_skin/site_push_replays.py). spot.json carries the robot's link geometry and joint model;
// each <name>.json + .bin.gz carries episodes as body pose, object pose and joint angles per recorded frame. The
// robot's links are rebuilt from those by forward kinematics; nothing is animated by hand.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export { THREE };
export const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const BASE = new URL('../push/', import.meta.url);
const OBJECTS = new URL('../objects/', import.meta.url);

export function webglOk() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl')) && 'DecompressionStream' in window;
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
  return buf; // already inflated by the server
}
const readJSON = (url) => fetch(url).then((r) => {
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
});
const memo = (fn) => {
  const cache = new Map();
  return (key) => {
    if (!cache.has(key)) cache.set(key, fn(key).catch((err) => { cache.delete(key); throw err; }));
    return cache.get(key);
  };
};

// ---------------------------------------------------------------- robot geometry (shared by every view)
export const loadRobot = memo(async () => {
  const [meta, bin] = await Promise.all([readJSON(new URL('spot.json', BASE)), readBin(new URL('spot.bin.gz', BASE))]);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.05 });
  const tmp = new THREE.Color();
  const geoms = meta.geoms.map((g) => {
    const qv = new Int16Array(bin, g.pos, g.vcount * 3);
    const pos = new Float32Array(qv.length);
    for (let i = 0; i < qv.length; i += 1) pos[i] = qv[i] * g.scale;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(bin, g.nrm, g.vcount * 3), 3, true));
    const c8 = new Uint8Array(bin, g.col, g.vcount * 3);
    const col = new Float32Array(c8.length);
    for (let i = 0; i < c8.length; i += 3) {
      tmp.setRGB(c8[i] / 255, c8[i + 1] / 255, c8[i + 2] / 255, THREE.SRGBColorSpace);
      col[i] = tmp.r; col[i + 1] = tmp.g; col[i + 2] = tmp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(new (g.wide ? Uint32Array : Uint16Array)(bin, g.idx, g.icount), 1));
    geo.computeBoundingSphere();
    return geo;
  });
  const joints = meta.joints.map((j) => ({
    parent: j.parent, axis: j.axis,
    t: new THREE.Vector3(...j.t),
    q: new THREE.Quaternion(j.q[1], j.q[2], j.q[3], j.q[0]),
  }));
  return { geoms, material, joints };
});

export function makeRobot(robot) {
  const root = new THREE.Group();
  const nodes = robot.geoms.map((geo) => {
    const node = new THREE.Object3D();
    const mesh = new THREE.Mesh(geo, robot.material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    node.add(mesh);
    node.matrixAutoUpdate = true;
    root.add(node);
    return node;
  });
  return { root, nodes, joints: robot.joints };
}

// ---------------------------------------------------------------- episodes
export const loadMotion = memo(async (name) => {
  const [meta, bin] = await Promise.all([readJSON(new URL(`${name}.json`, BASE)), readBin(new URL(`${name}.bin.gz`, BASE))]);
  const C = meta.channels;
  const [PS, QS, AS] = meta.scale;
  const unit = (c) => (c < 3 || (c >= 7 && c < 10) ? PS : c < 14 ? 1 / QS : AS);
  meta.episodes.forEach((e) => {
    const F = e.frames;
    const raw = new Int16Array(bin, e.off, C * F);
    const d = new Float32Array(F * C);
    for (let c = 0; c < C; c += 1) {
      const u = unit(c);
      let v = 0;
      for (let f = 0; f < F; f += 1) {
        v = (v + raw[c * F + f]) << 16 >> 16; // the differences wrap in int16, as they were written
        d[f * C + c] = v * u;
      }
    }
    e.C = C;
    e.data = d;
    e.t1 = e.t0 + (F - 1) * e.dt;
    e.goalPos = new THREE.Vector3(...e.goal.pos);
    e.goalQuat = new THREE.Quaternion(e.goal.quat[1], e.goal.quat[2], e.goal.quat[3], e.goal.quat[0]);
    // object track and phases
    e.obj = new Float32Array(F * 2);
    e.robot = new Float32Array(F * 2);
    e.ep = new Float32Array(F);
    e.eyaw = new Float32Array(F);
    const gyaw = 2 * Math.atan2(e.goal.quat[3], e.goal.quat[0]);
    for (let f = 0; f < F; f += 1) {
      const o = f * C;
      e.obj[f * 2] = d[o + 7]; e.obj[f * 2 + 1] = d[o + 8];
      e.robot[f * 2] = d[o]; e.robot[f * 2 + 1] = d[o + 1];
      const w = d[o + 10]; const x = d[o + 11]; const y = d[o + 12]; const z = d[o + 13];
      const yaw = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
      const dy = yaw - gyaw;
      e.ep[f] = Math.hypot(d[o + 7] - e.goal.pos[0], d[o + 8] - e.goal.pos[1]);
      e.eyaw[f] = Math.abs(Math.atan2(Math.sin(dy), Math.cos(dy))) * 180 / Math.PI;
    }
    let push = F - 1;
    for (let f = 0; f < F; f += 1) {
      if (Math.hypot(e.obj[f * 2] - e.obj[0], e.obj[f * 2 + 1] - e.obj[1]) > 0.03) { push = f; break; }
    }
    e.pushFrame = push;
  });
  return meta;
});

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const qj = new THREE.Quaternion();
const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const tv = new THREE.Vector3();

// pose the robot nodes and the object at simulation time t
export function applyPose(e, t, robot, object) {
  const fr = Math.min(Math.max((t - e.t0) / e.dt, 0), e.frames - 1);
  const i = Math.floor(fr);
  const j = Math.min(i + 1, e.frames - 1);
  const a = fr - i;
  const d = e.data;
  const C = e.C;
  const I = i * C;
  const J = j * C;
  const ch = (k) => d[I + k] + (d[J + k] - d[I + k]) * a;
  const n = robot.nodes;
  n[0].position.set(ch(0), ch(1), ch(2));
  qa.set(d[I + 4], d[I + 5], d[I + 6], d[I + 3]);
  qb.set(d[J + 4], d[J + 5], d[J + 6], d[J + 3]);
  n[0].quaternion.slerpQuaternions(qa, qb, a).normalize();
  if (object) {
    object.position.set(ch(7), ch(8), ch(9));
    qa.set(d[I + 11], d[I + 12], d[I + 13], d[I + 10]);
    qb.set(d[J + 11], d[J + 12], d[J + 13], d[J + 10]);
    object.quaternion.slerpQuaternions(qa, qb, a).normalize();
  }
  let k = 14;
  robot.joints.forEach((jt, idx) => {
    const node = n[idx + 1];
    const p = n[jt.parent];
    node.quaternion.copy(p.quaternion).multiply(jt.q);
    if (jt.axis >= 0) {
      qj.setFromAxisAngle(axes[jt.axis], ch(k));
      node.quaternion.multiply(qj);
      k += 1;
    }
    node.position.copy(p.position).add(tv.copy(jt.t).applyQuaternion(p.quaternion));
  });
  return fr;
}

// ---------------------------------------------------------------- objects
// Some USD materials export without their original shading; these surfaces get muted display colors.
const DISPLAY = {
  sappington_chair: [[/wood/i, '#986951'], [/leather/i, '#3e4243'], [/metal/i, '#62686b']],
  armchair_chairs: [[/cushions/i, '#b58d49'], [/legs/i, '#4f555a']],
  chair_array: [[/frame/i, '#8d684c'], [/seat/i, '#545856']],
  chair_desk: [[/seat.back/i, '#a98c73'], [/legs|feet/i, '#75848a']],
  sedie_chair: [[/./, '#786759']],
  table_trolley_b01_01: [[/blue/i, '#4b7196'], [/rubber/i, '#494f53'], [/wood/i, '#9a8d73']],
  wire_computer_cart_a01_01: [[/leather|black|rubber/i, '#474f55']],
  steel_box_truck_a01_01: [[/red/i, '#a2554c']],
};
const gltf = new GLTFLoader();

// the GLB of an object, turned from glTF's Y-up to the simulator's Z-up: its frame is the object's recorded frame
export const loadObject = memo(async (id) => {
  const g = await gltf.loadAsync(new URL(`${id}.glb`, OBJECTS).href);
  const colors = DISPLAY[id] || [];
  g.scene.traverse((node) => {
    if (!node.isMesh) return;
    node.castShadow = true;
    node.receiveShadow = true;
    for (const m of [node.material].flat()) {
      if (!m.color || m.map || m.roughnessMap) continue;
      const hit = colors.find(([re]) => re.test(m.name));
      m.color.set(hit?.[1] || '#818e94');
    }
  });
  g.scene.rotation.x = Math.PI / 2;
  const holder = new THREE.Group();
  holder.add(g.scene);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(holder, true);
  return { model: holder, box };
});

export const goalMaterial = () => new THREE.MeshStandardMaterial({
  color: 0x5fd08f, emissive: 0x1d5a37, transparent: true, opacity: 0.4, roughness: 0.4, depthWrite: true,
});

// a translucent green copy of a model: the goal pose
export function ghostOf(model, material = goalMaterial()) {
  const copy = model.clone(true);
  copy.traverse((node) => {
    if (!node.isMesh) return;
    node.material = material;
    node.castShadow = false;
    node.receiveShadow = false;
    node.renderOrder = 2;
  });
  return copy;
}

// a box or cylinder object from its recorded size, with its goal copy
export function shapeObject(spec) {
  let geo;
  if (spec.shape === 'cuboid') {
    geo = new THREE.BoxGeometry(...spec.size);
  } else {
    geo = new THREE.CylinderGeometry(spec.radius, spec.radius, spec.height, 72);
    geo.rotateX(Math.PI / 2);
  }
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: spec.color || '#ceb695', roughness: 0.38, metalness: 0.04 }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const object = new THREE.Group();
  object.add(mesh);
  const mat = goalMaterial();
  mat.depthWrite = false;
  mat.opacity = 0.34;
  const goal = new THREE.Group();
  const gm = new THREE.Mesh(geo, mat);
  gm.renderOrder = 2;
  goal.add(gm, new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), new THREE.LineBasicMaterial({ color: 0x7fd6a2, transparent: true, opacity: 0.85 })));
  const height = spec.shape === 'cuboid' ? spec.size[2] : spec.height;
  return { object, goal, height };
}

// ---------------------------------------------------------------- stage: renderer, lights, floor, camera
function floorTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#121316';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(116, 128); g.lineTo(140, 128);
  g.moveTo(128, 116); g.lineTo(128, 140);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.repeat.set(60, 60); // one cross per metre
  return t;
}

export class Stage {
  constructor(view, opts = {}) {
    this.view = view;
    this.opts = opts;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: !!opts.transparent, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.maxDpr || 1.75));
    renderer.shadowMap.enabled = opts.shadows !== false;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if (opts.transparent) renderer.setClearColor(0x000000, 0);
    this.renderer = renderer;
    const canvas = renderer.domElement;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.className = 'stage-canvas';
    view.prepend(canvas);
    this.canvas = canvas;

    const scene = new THREE.Scene();
    this.scene = scene;
    if (!opts.transparent) {
      const BG = 0x08090b;
      scene.background = new THREE.Color(BG);
      scene.fog = new THREE.Fog(BG, 6.5, 17);
    }
    scene.add(new THREE.HemisphereLight(0xffffff, 0x1a1b1e, opts.transparent ? 1.1 : 0.55));
    const key = new THREE.SpotLight(0xffffff, 140, 0, Math.PI / 4.2, 0.65, 1.6);
    key.position.set(-1.8, -2.4, 8);
    key.castShadow = renderer.shadowMap.enabled;
    key.shadow.mapSize.set(opts.shadowSize || 1024, opts.shadowSize || 1024);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    scene.add(key, key.target);
    this.key = key;
    const rim = new THREE.DirectionalLight(0xdfe8ff, opts.transparent ? 1.6 : 0.9);
    rim.position.set(4, 5, 3.5);
    const fill = new THREE.DirectionalLight(0xffffff, opts.transparent ? 0.7 : 0.35);
    fill.position.set(-4, 2, 2);
    scene.add(rim, fill);
    if (opts.floor !== false) {
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.8, metalness: 0 }));
      floor.receiveShadow = true;
      scene.add(floor);
    } else if (renderer.shadowMap.enabled) {
      const catcher = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0.5 }));
      catcher.receiveShadow = true;
      scene.add(catcher);
    }

    const camera = new THREE.PerspectiveCamera(opts.fov || 32, 16 / 10, 0.05, 80);
    camera.up.set(0, 0, 1);
    this.camera = camera;
    this.center = new THREE.Vector3(0, 0, 0.32);
    this.tween = null;
    this.dirty = true;
    this.visible = false;
    this.onTick = null;

    if (opts.interactive !== false) {
      const controls = new OrbitControls(camera, canvas);
      controls.enableDamping = !reduce;
      controls.dampingFactor = 0.08;
      controls.enablePan = false;
      controls.enableZoom = false; // turned on once the visitor clicks the view, so the page still scrolls
      controls.minDistance = 1.2;
      controls.maxDistance = 14;
      controls.maxPolarAngle = Math.PI / 2 - 0.05;
      controls.rotateSpeed = 0.8;
      controls.addEventListener('change', () => { this.dirty = true; });
      controls.addEventListener('start', () => { this.tween = null; view.classList.add('was-dragged'); });
      canvas.style.touchAction = 'pan-y';
      canvas.addEventListener('pointerdown', () => { controls.enableZoom = true; }, { capture: true });
      view.addEventListener('pointerleave', () => { controls.enableZoom = false; });
      this.controls = controls;
      this.keys();
    }

    const resize = () => {
      const w = view.clientWidth;
      const h = view.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (this.framing && !this.view.classList.contains('was-dragged')) this.home(0);
      this.dirty = true;
    };
    this.resize = resize;
    resize();
    new ResizeObserver(resize).observe(view);
    const loop = (now) => {
      this.raf = 0;
      if (!this.visible) return;
      const dt = Math.min((now - (this.last || now)) / 1000, 0.05);
      this.last = now;
      if (this.onTick && this.onTick(dt, now)) this.dirty = true;
      if (this.tween) {
        const k = Math.min(1, (now - this.tween.s) / this.tween.ms);
        const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        camera.position.lerpVectors(this.tween.p0, this.tween.p1, e);
        (this.controls ? this.controls.target : this.center).lerpVectors(this.tween.t0, this.tween.t1, e);
        if (k >= 1) this.tween = null;
        this.dirty = true;
      }
      if (this.focus && !this.tween && this.controls) {
        // drift the view toward the action; the visitor's orbit angle and distance are kept
        const f = this.focus();
        if (f) {
          const d = f.sub(this.controls.target).multiplyScalar(Math.min(1, dt * 2.2));
          if (d.lengthSq() > 1e-9) { this.controls.target.add(d); camera.position.add(d); this.dirty = true; }
        }
      }
      if (this.controls) { if (this.controls.update()) this.dirty = true; } else camera.lookAt(this.center);
      if (this.dirty) {
        this.dirty = false;
        renderer.render(scene, camera);
        if (this.onRender) this.onRender();
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.kick = () => { if (!this.raf && this.visible) { this.last = 0; this.raf = requestAnimationFrame(loop); } };
    const vis = () => {
      const r = view.getBoundingClientRect();
      return !document.hidden && r.bottom > 0 && r.top < window.innerHeight && r.width > 0;
    };
    new IntersectionObserver(([e]) => { this.visible = e.isIntersecting && !document.hidden; this.kick(); }, { threshold: 0.01 }).observe(view);
    document.addEventListener('visibilitychange', () => { this.visible = vis(); this.kick(); });
  }

  target() { return this.controls ? this.controls.target : this.center; }

  // frame a task: the midpoint between start and goal, the span to keep in view, and the direction of travel
  frame({ center, reach, az, el = 0.52, turn = -0.35 }) {
    this.framing = { center: center.clone(), reach, az, el, turn };
    this.home(0);
  }

  homePose() {
    const f = this.framing;
    const v = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const h = Math.atan(Math.tan(v) * this.camera.aspect);
    const d = f.reach / Math.sin(Math.min(v, h));
    const a = f.az + f.turn;
    return {
      pos: new THREE.Vector3(f.center.x + Math.sin(a) * Math.cos(f.el) * d, f.center.y - Math.cos(a) * Math.cos(f.el) * d, f.center.z + Math.sin(f.el) * d),
      target: f.center.clone(),
    };
  }

  home(ms = 700) {
    if (!this.framing) return;
    const p = this.homePose();
    if (reduce || !ms) {
      this.camera.position.copy(p.pos);
      this.target().copy(p.target);
      this.tween = null;
      if (this.controls) this.controls.update();
      else this.camera.lookAt(p.target);
    } else {
      this.tween = { p0: this.camera.position.clone(), t0: this.target().clone(), p1: p.pos, t1: p.target, s: performance.now(), ms };
    }
    this.dirty = true;
  }

  keys() {
    const step = THREE.MathUtils.degToRad(10);
    const move = (hz, vt, zoom) => {
      this.tween = null;
      const c = this.controls;
      const off = this.camera.position.clone().sub(c.target);
      const az = Math.atan2(off.y, off.x) + hz * step;
      const el = THREE.MathUtils.clamp(Math.atan2(off.z, Math.hypot(off.x, off.y)) + vt * step, Math.PI / 2 - c.maxPolarAngle, Math.PI / 2 - 0.001);
      const d = THREE.MathUtils.clamp(off.length() * zoom, c.minDistance, c.maxDistance);
      this.camera.position.copy(c.target).add(off.set(d * Math.cos(el) * Math.cos(az), d * Math.cos(el) * Math.sin(az), d * Math.sin(el)));
      this.dirty = true;
    };
    const rot = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    this.view.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.shiftKey && e.key in rot) { e.preventDefault(); move(...rot[e.key], 1); return; }
      if (e.key === '+' || e.key === '=' || e.key === '-') { e.preventDefault(); move(0, 0, e.key === '-' ? 1.15 : 1 / 1.15); }
    });
  }

  invalidate() { this.dirty = true; this.kick(); }
}

// framing for an episode: midpoint of the object's start and goal (the origin), travel direction, span
export function framingOf(e, height = 0.8, tight = 1) {
  const sx = e.obj[0]; const sy = e.obj[1];
  const gx = e.goal.pos[0]; const gy = e.goal.pos[1];
  const span = Math.hypot(gx - sx, gy - sy);
  const dx = (gx - sx) / (span || 1); const dy = (gy - sy) / (span || 1);
  return {
    center: new THREE.Vector3((sx + gx) / 2, (sy + gy) / 2, Math.min(0.5, 0.18 + 0.32 * height)),
    reach: tight * Math.max(1.3, 0.5 * span + 0.55, 0.95 * height),
    az: Math.atan2(-dx, dy) - Math.PI / 2,
  };
}

// a point between the framing centre and the robot and object right now, for Stage.focus
export function actionFocus(e, getT, center, pull = 0.45) {
  const v = new THREE.Vector3();
  return () => {
    const t = getT();
    const fr = Math.min(Math.max((t - e.t0) / e.dt, 0), e.frames - 1);
    const i = Math.round(fr);
    const mx = (e.obj[i * 2] + e.robot[i * 2]) / 2;
    const my = (e.obj[i * 2 + 1] + e.robot[i * 2 + 1]) / 2;
    return v.set(center.x + (mx - center.x) * pull, center.y + (my - center.y) * pull, center.z);
  };
}

// a 3D view that plays recorded clips like a <video> (see ClipPlayer)
export async function clipView(view, opts = {}) {
  const stage = new Stage(view, opts);
  const robot = makeRobot(await loadRobot());
  stage.scene.add(robot.root);
  const player = new ClipPlayer(stage);
  let cur = null;
  player.onSim = (t) => {
    if (!cur) return;
    cur.t = t;
    const fr = applyPose(cur.e, t, robot, cur.object);
    cur.trail.reveal(fr);
  };
  return {
    stage, player, robot,
    set(e, parts, times) {
      if (cur) { stage.scene.remove(cur.group); cur.trail.dispose(); }
      const group = new THREE.Group();
      parts.goal.position.copy(e.goalPos);
      parts.goal.quaternion.copy(e.goalQuat);
      const trail = makeTrail(e);
      group.add(parts.object, parts.goal, trail.group);
      stage.scene.add(group);
      cur = { e, group, object: parts.object, trail, t: e.t0 };
      const fr = framingOf(e, parts.height, opts.tight || 1);
      stage.frame(fr);
      stage.focus = opts.follow === false ? null : actionFocus(e, () => cur.t, fr.center, 0.45);
      player.setClip(times);
    },
  };
}

// the object's path on the floor, revealed as it is travelled, and a ring where it started
export function makeTrail(e) {
  const F = e.frames;
  const p = new Float32Array(F * 3);
  for (let f = 0; f < F; f += 1) { p[f * 3] = e.obj[f * 2]; p[f * 3 + 1] = e.obj[f * 2 + 1]; p[f * 3 + 2] = 0.004; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xf2c230, transparent: true, opacity: 0.75 }));
  line.renderOrder = 1;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.075, 40), new THREE.MeshBasicMaterial({ color: 0xf2f1ec, transparent: true, opacity: 0.45 }));
  ring.position.set(e.obj[0], e.obj[1], 0.005);
  const group = new THREE.Group();
  group.add(line, ring);
  return {
    group,
    reveal: (fr) => geo.setDrawRange(0, Math.floor(fr) + 1),
    dispose: () => { geo.dispose(); line.material.dispose(); ring.geometry.dispose(); ring.material.dispose(); },
  };
}

// A <video>-like player for a recorded clip: `times` gives the simulation time of each 25 fps clip frame (the
// clips are time-lapsed where nothing happens), so the trace code that drove the rendered films drives this too.
export class ClipPlayer extends EventTarget {
  constructor(stage) {
    super();
    this.stage = stage;
    this.fps = 25;
    this._t = 0;
    this.paused = true;
    this.ended = false;
    this.loop = false;
    this.times = [0];
    this.onSim = null;
    stage.onTick = (dt) => {
      if (this.paused) return false;
      this._t += dt;
      if (this._t >= this.duration) {
        if (this.loop) { this._t = 0; } else {
          this._t = this.duration;
          this.paused = true;
          this.ended = true;
          this.show();
          this.dispatchEvent(new Event('pause'));
          this.dispatchEvent(new Event('ended'));
          return true;
        }
      }
      this.show();
      return true;
    };
  }

  get duration() { return this.times.length / this.fps; }
  get currentTime() { return this._t; }
  set currentTime(v) {
    this._t = Math.min(Math.max(0, v), this.duration);
    this.ended = false;
    this.show();
    this.stage.invalidate();
  }

  simTime() {
    const f = Math.min(this._t * this.fps, this.times.length - 1);
    const i = Math.floor(f);
    const j = Math.min(i + 1, this.times.length - 1);
    return this.times[i] + (this.times[j] - this.times[i]) * (f - i);
  }

  show() { if (this.onSim) this.onSim(this.simTime()); }

  setClip(times) {
    this.times = times;
    this._t = 0;
    this.ended = false;
    this.show();
    this.stage.invalidate();
  }

  play() {
    if (this.ended || this._t >= this.duration) { this._t = 0; this.ended = false; }
    if (this.paused) {
      this.paused = false;
      this.dispatchEvent(new Event('play'));
    }
    this.stage.invalidate();
    return Promise.resolve();
  }

  pause() {
    if (!this.paused) {
      this.paused = true;
      this.dispatchEvent(new Event('pause'));
    }
  }
}
