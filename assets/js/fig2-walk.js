// Reach to Push: the simulation panel of Fig. 2, live. Spot takes its last recorded steps up to the training chair
// (chair policy at 6K iterations, the episode of the contact section) and reaches it with its arm; the goal pose is
// the translucent green chair. Recorded poses from assets/push/figure; the camera is fixed to the paper's view.

import {
  THREE, Stage, reduce, webglOk, loadRobot, makeRobot, loadMotion, loadObject, ghostOf, applyPose,
} from './push3d.js';

const WALK = 1.3; // seconds of walking before the hand meets the chair

function floorGlow() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(256, 256, 10, 256, 256, 256);
  r.addColorStop(0, 'rgba(255,255,255,0.13)');
  r.addColorStop(0.55, 'rgba(255,255,255,0.05)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = 'rgba(255,255,255,0.3)';
  g.lineWidth = 2;
  for (let i = 1; i < 10; i += 1) {
    for (let j = 1; j < 10; j += 1) {
      const x = i * 51.2; const y = j * 51.2;
      const d = Math.hypot(x - 256, y - 256);
      if (d > 230) continue;
      g.globalAlpha = Math.max(0, 1 - d / 240);
      g.beginPath(); g.moveTo(x - 5, y); g.lineTo(x + 5, y); g.moveTo(x, y - 5); g.lineTo(x, y + 5); g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export async function start(sim, { goalHit, fig }) {
  if (!webglOk()) throw new Error('WebGL unavailable');
  const [robotData, motion, chair] = await Promise.all([loadRobot(), loadMotion('figure'), loadObject('sappington_chair')]);
  const e = motion.episodes[0];
  const stage = new Stage(sim, { transparent: true, floor: false, interactive: false, fov: 30, maxDpr: 2 });
  const robot = makeRobot(robotData);
  const object = chair.model.clone(true);
  const goal = ghostOf(chair.model);
  goal.position.copy(e.goalPos);
  goal.quaternion.copy(e.goalQuat);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6), new THREE.MeshBasicMaterial({ map: floorGlow(), transparent: true, depthWrite: false }));
  floor.position.set(-0.6, 0.1, 0.001);
  floor.renderOrder = -1;
  stage.scene.add(robot.root, object, goal, floor);
  const back = new THREE.DirectionalLight(0xbfd4ff, 1.4); // outlines the black arm and legs against the dark page
  back.position.set(2, 6, 3);
  stage.scene.add(back);

  // the paper's framing: robot on the left and nearer, chair in the middle, goal to the right and further away
  const aim = (cx, cy, cz, az, el, d) => {
    stage.center.set(cx, cy, cz);
    const a = THREE.MathUtils.degToRad(az); const b = THREE.MathUtils.degToRad(el);
    stage.camera.position.set(cx + d * Math.cos(b) * Math.cos(a), cy + d * Math.cos(b) * Math.sin(a), cz + d * Math.sin(b));
    stage.camera.lookAt(stage.center);
    stage.invalidate();
  };
  aim(-0.82, 0.1, 0.9, -125, 11, 5.3);

  // "GOAL" over the goal chair, and the goal's hover region moved onto the drawn chair
  const label = document.createElement('span');
  label.className = 'f2-goal';
  label.setAttribute('aria-hidden', 'true');
  label.innerHTML = 'Goal<i></i>';
  sim.appendChild(label);
  const v = new THREE.Vector3();
  function place() {
    const w = sim.clientWidth; const h = sim.clientHeight;
    if (!w || !h) return;
    stage.camera.updateMatrixWorld();
    const top = v.set(e.goalPos.x, e.goalPos.y, chair.box.max.z + 0.18).project(stage.camera);
    label.style.left = `${(top.x * 0.5 + 0.5) * 100}%`;
    label.style.top = `${(-top.y * 0.5 + 0.5) * 100}%`;
    if (!goalHit) return;
    const box = new THREE.Box3().setFromObject(goal);
    let x0 = 1; let x1 = -1; let y0 = 1; let y1 = -1;
    for (let k = 0; k < 8; k += 1) {
      v.set(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z).project(stage.camera);
      x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
    }
    const fx = (nx) => fig.sim.x + (nx * 0.5 + 0.5) * fig.sim.w;
    const fy = (ny) => fig.sim.y + (-ny * 0.5 + 0.5) * fig.sim.h;
    goalHit.setAttribute('x', fx(x0).toFixed(1));
    goalHit.setAttribute('width', (fx(x1) - fx(x0)).toFixed(1));
    goalHit.setAttribute('y', (fy(y1) - 8).toFixed(1)); // include the label
    goalHit.setAttribute('height', (fy(y0) - fy(y1) + 8).toFixed(1));
  }
  stage.onRender = place;

  // the walk: played once when the figure comes into view, and again whenever the panel is pointed at
  const t1 = e.t1;
  const t0 = Math.max(e.t0, t1 - WALK);
  let t = reduce ? t1 : t0;
  let playing = !reduce;
  stage.onTick = (dt) => {
    if (playing) {
      t = Math.min(t1, t + dt);
      if (t >= t1) playing = false;
    }
    applyPose(e, t, robot, object);
    return playing;
  };
  applyPose(e, t, robot, object);
  stage.invalidate();
  sim.classList.add('is-live');

  return {
    focus(key) {
      sim.classList.toggle('is-dim', !!key && key !== 'sim' && key !== 'goal');
      if (key === 'sim' && !playing && !reduce) {
        t = t0;
        playing = true;
        stage.invalidate();
      }
    },
  };
}
