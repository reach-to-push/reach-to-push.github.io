// Reach to Push: object generalization. The chair policy (trained on the Sappington chair) pushing the training chair
// and every evaluated unseen object, replayed in 3D from recorded episodes (assets/push/obj-<id>, three starts each),
// next to the paper's Fig. 5 results.

const groups = { train: 'Training object', chair: 'Unseen chairs', other: 'Other unseen objects' };

// Figure 5, evaluated with the settled chair policy. The chairs are pooled.
const outcomes = [
  ['roxana_round_coffee_table', 'Round table', 156, 200],
  ['wire_computer_cart_a01_01', 'Wire computer cart', 137, 200],
  ['table_trolley_b01_01', 'Table trolley', 127, 200],
  ['chair', 'Chairs (mean of 7)', 815, 1400],
  ['steel_box_truck_a01_01', 'Steel box truck', 113, 200],
  ['anza_large', 'Planter', 99, 200],
];
const ROUND = new Set(['anza_large', 'roxana_round_coffee_table']); // scored on position only
const C1 = { pos: 0.15, yaw: 15 };

function buildResults(list) {
  return outcomes.map(([id, label, count, total]) => {
    const rate = count / total;
    const z = 1.96;
    const den = 1 + z * z / total;
    const mid = (rate + z * z / (2 * total)) / den;
    const half = z / den * Math.sqrt(rate * (1 - rate) / total + z * z / (4 * total * total));
    const row = document.createElement('li');
    row.className = 'hbar';
    row.innerHTML = `<span class="hbar__name"></span><span class="hbar__track" aria-hidden="true"><span class="hbar__fill"></span><span class="shelf__interval"></span></span><span class="hbar__val"></span>`;
    row.querySelector('.hbar__name').textContent = label;
    row.querySelector('.hbar__val').textContent = `${(100 * rate).toFixed(1)}%`;
    row.style.setProperty('--v', `${100 * rate}%`);
    row.style.setProperty('--lo', `${100 * (mid - half)}%`);
    row.style.setProperty('--hi', `${100 * (mid + half)}%`);
    list.append(row);
    return { id, row };
  });
}

function setUp(root) {
  const q = (s) => root.querySelector(s);
  const stageEl = q('[data-shelf-view]');
  const ui = {
    status: q('[data-shelf-status]'), name: q('[data-shelf-name]'), meta: q('[data-shelf-meta]'), list: q('[data-shelf-list]'),
    bars: q('[data-shelf-bars]'), chip: q('[data-shelf-chip]'), detail: q('[data-shelf-detail]'), starts: q('[data-shelf-starts]'),
    play: q('[data-shelf-play]'), scrub: q('[data-shelf-scrub]'), time: q('[data-shelf-time]'), dur: q('[data-shelf-dur]'),
    restart: q('[data-shelf-restart]'),
  };
  const rows = buildResults(ui.bars);
  const controls = [ui.play, ui.scrub, ui.restart];
  controls.forEach((c) => { c.disabled = true; });

  function setState(state, message) {
    stageEl.dataset.state = state;
    if (message) ui.status.textContent = message;
  }

  async function start() {
    setState('loading', 'Loading the 3D replays…');
    const [P, objects] = await Promise.all([
      import('./push3d.js'),
      fetch(new URL('../objects/objects.json', import.meta.url)).then((r) => { if (!r.ok) throw new Error(`objects: ${r.status}`); return r.json(); }),
    ]);
    const { THREE, Stage, loadRobot, makeRobot, loadMotion, loadObject, ghostOf, applyPose, framingOf, actionFocus, makeTrail, reduce } = P;
    if (!P.webglOk()) throw new Error('WebGL unavailable');
    const recorded = await fetch(new URL('../push/objects.json', import.meta.url)).then((r) => r.json());
    const hasRun = Object.fromEntries(recorded.map((o) => [o.id, o.episodes > 0]));
    const prefetch = (o) => {
      if (!o) return;
      loadObject(o.id).catch(() => {});
      if (hasRun[o.id]) loadMotion(`obj-${o.id}`).catch(() => {});
    };

    const stage = new Stage(stageEl, { shadowSize: 2048 });
    const robot = makeRobot(await loadRobot());
    stage.scene.add(robot.root);
    let show = null; // { object, holder, goal, trail, episodes, e }
    let t = 0;
    let playing = !reduce;
    let scrubbing = false;
    let hold = 0;
    let userEpisode = false;
    let selected = -1;
    let version = 0;

    // ---------- list of objects
    const choices = [];
    for (const [group, label] of Object.entries(groups)) {
      const heading = document.createElement('h3');
      heading.className = 'shelf__group-label';
      heading.textContent = label;
      const options = document.createElement('div');
      options.className = 'shelf__options';
      objects.forEach((o, i) => {
        if (o.group !== group) return;
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.textContent = o.label;
        b.addEventListener('click', () => select(i));
        b.addEventListener('pointerenter', () => prefetch(o));
        b.addEventListener('focus', () => prefetch(o));
        options.append(b);
        choices[i] = b;
      });
      ui.list.append(heading, options);
    }
    ui.list.addEventListener('keydown', (ev) => {
      const i = choices.indexOf(ev.target);
      if (i < 0) return;
      const n = choices.length;
      const to = { ArrowLeft: (i - 1 + n) % n, ArrowUp: (i - 1 + n) % n, ArrowRight: (i + 1) % n, ArrowDown: (i + 1) % n, Home: 0, End: n - 1 }[ev.key];
      if (to === undefined) return;
      ev.preventDefault();
      select(to);
      choices[to].focus();
    });

    // ---------- playback
    const fmt = (v) => v.toFixed(1);
    function setPlaying(on) {
      playing = on;
      ui.play.classList.toggle('is-paused', !on);
      ui.play.setAttribute('aria-label', on ? 'Pause' : 'Play');
      if (on && show?.e && t >= show.e.t1) t = show.e.t0;
      stage.invalidate();
    }
    let lastChip = '';
    function updateUI() {
      const e = show?.e;
      if (!e) return;
      const fr = Math.min(Math.max((t - e.t0) / e.dt, 0), e.frames - 1);
      const i = Math.round(fr);
      ui.time.textContent = fmt(t - e.t0);
      if (!scrubbing) ui.scrub.value = (t - e.t0).toFixed(2);
      const inGoal = e.ep[i] < C1.pos && (ROUND.has(show.id) || e.eyaw[i] < C1.yaw);
      let chip;
      if (inGoal) chip = ROUND.has(show.id) ? `In the goal · ${Math.round(100 * e.ep[i])} cm` : `In the goal · ${Math.round(100 * e.ep[i])} cm, ${Math.round(e.eyaw[i])}°`;
      else chip = i < e.pushFrame ? 'Walking to a pushing side' : `Pushing · ${(e.ep[i]).toFixed(2)} m to go`;
      if (chip !== lastChip) {
        lastChip = chip;
        ui.chip.textContent = chip;
        ui.chip.classList.toggle('is-ok', inGoal);
        ui.chip.classList.remove('is-static');
      }
    }
    stage.onTick = (dt) => {
      if (!show?.e) return false;
      const e = show.e;
      if (playing && !scrubbing) {
        if (t < e.t1) {
          t = Math.min(e.t1, t + dt);
        } else {
          hold += dt;
          if (hold > 1.6) { // a pause on the result, then the next start of this object (or the same one, if picked)
            hold = 0;
            if (!userEpisode && show.episodes.length > 1) setEpisode((show.k + 1) % show.episodes.length, false);
            else t = e.t0;
          }
        }
      }
      const fr = applyPose(e, t, robot, show.holder);
      show.trail.reveal(fr);
      updateUI();
      return playing || scrubbing;
    };

    function setEpisode(k, byUser) {
      if (!show?.episodes.length) return;
      if (byUser) userEpisode = true;
      show.k = k;
      const e = show.episodes[k];
      show.e = e;
      t = e.t0;
      hold = 0;
      show.goal.position.copy(e.goalPos);
      show.goal.quaternion.copy(e.goalQuat);
      if (show.trail) { show.group.remove(show.trail.group); show.trail.dispose(); }
      show.trail = makeTrail(e);
      show.group.add(show.trail.group);
      const framing = framingOf(e, show.height);
      stage.frame(framing);
      stage.focus = actionFocus(e, () => t, framing.center);
      ui.scrub.max = (e.t1 - e.t0).toFixed(2);
      ui.dur.textContent = fmt(e.t1 - e.t0);
      [...ui.starts.querySelectorAll('button')].forEach((b, j) => {
        b.setAttribute('aria-checked', String(j === k));
        b.tabIndex = j === k ? 0 : -1;
      });
      const yaw = ROUND.has(show.id) ? '' : `, ${Math.round(e.e_yaw)}°`;
      ui.detail.textContent = `Goal ${e.dist.toFixed(1)} m away${ROUND.has(show.id) ? '' : `, turned ${Math.round(e.turn)}°`}. Ends ${Math.round(100 * e.e_pos)} cm${yaw} from it.`;
      lastChip = '';
      applyPose(e, t, robot, show.holder);
      updateUI();
      stage.invalidate();
    }

    function buildStarts() {
      ui.starts.textContent = '';
      show.episodes.forEach((e, k) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.innerHTML = ROUND.has(show.id) ? `${e.dist.toFixed(1)} m` : `${Math.round(e.turn)}°`;
        b.setAttribute('aria-label', ROUND.has(show.id) ? `Start ${k + 1}: goal ${e.dist.toFixed(1)} metres away` : `Start ${k + 1}: goal turned ${Math.round(e.turn)} degrees, ${e.dist.toFixed(1)} metres away`);
        b.addEventListener('click', () => { setEpisode(k, true); setPlaying(true); });
        ui.starts.append(b);
      });
      ui.starts.parentNode.hidden = !show.episodes.length;
      ui.starts.parentNode.querySelector('.shelf__starts-k').textContent = ROUND.has(show.id) ? 'Start' : 'Goal turn';
    }
    if (window.__radioKeys) window.__radioKeys(ui.starts);

    async function select(index) {
      if (index === selected && stageEl.dataset.state !== 'unavailable') return;
      selected = index;
      const v = ++version;
      const o = objects[index];
      choices.forEach((b, i) => { b.setAttribute('aria-checked', String(i === index)); b.tabIndex = i === index ? 0 : -1; });
      rows.forEach(({ id, row }) => row.classList.toggle('is-selected', id === o.id || id === o.group));
      ui.name.textContent = o.label;
      ui.meta.textContent = o.group === 'train' ? 'Seen in training' : 'Unseen in training';
      setState('loading', `Loading ${o.label}…`);
      stageEl.setAttribute('aria-busy', 'true');
      let model; let motion = null;
      try {
        [model, motion] = await Promise.all([loadObject(o.id), hasRun[o.id] ? loadMotion(`obj-${o.id}`) : null]);
      } catch (err) {
        if (v !== version) return;
        console.warn(err);
        setState('unavailable', `Could not load ${o.label}. Select it again to retry.`);
        stageEl.setAttribute('aria-busy', 'false');
        return;
      }
      if (v !== version) return;
      if (show) stage.scene.remove(show.group);
      const group = new THREE.Group();
      const holder = new THREE.Group();
      holder.add(model.model.clone(true));
      const goal = ghostOf(model.model);
      group.add(holder, goal);
      const height = model.box.max.z;
      show = { id: o.id, group, holder, goal, height, episodes: motion ? motion.episodes : [], k: 0, e: null, trail: null };
      stage.scene.add(group);
      buildStarts();
      userEpisode = false;
      robot.root.visible = !!motion;
      controls.forEach((c) => { c.disabled = !motion; });
      if (motion) {
        setEpisode(0, false);
        setPlaying(!reduce);
      } else {
        // no recorded episode: the model alone, on its goal-free floor
        goal.visible = false;
        holder.position.set(0, 0, 0);
        holder.quaternion.identity();
        stage.focus = null;
        stage.frame({ center: new THREE.Vector3(0, 0, height / 2), reach: 0.85, az: 0.6, el: 0.42, turn: 0 });
        ui.chip.textContent = 'No recorded episode';
        ui.chip.classList.add('is-static');
        ui.chip.classList.remove('is-ok');
        lastChip = '';
        ui.detail.textContent = 'This chair has no pose recording; its results are pooled with the other chairs.';
        ui.time.textContent = '0.0';
        ui.dur.textContent = '0.0';
        ui.scrub.value = 0;
        stage.invalidate();
      }
      setState('ready', `${o.label}: replay ready. Drag to orbit.`);
      stageEl.setAttribute('aria-busy', 'false');
      prefetch(objects[(index + 1) % objects.length]);
    }

    ui.play.addEventListener('click', () => setPlaying(!playing));
    ui.restart.addEventListener('click', () => { if (show?.e) { t = show.e.t0; hold = 0; setPlaying(true); } });
    ui.scrub.addEventListener('pointerdown', () => { scrubbing = true; });
    ui.scrub.addEventListener('input', () => { if (show?.e) { t = show.e.t0 + Number(ui.scrub.value); stage.invalidate(); } });
    const endScrub = () => { scrubbing = false; };
    ['pointerup', 'pointercancel', 'lostpointercapture', 'change'].forEach((ev) => ui.scrub.addEventListener(ev, endScrub));
    stageEl.addEventListener('keydown', (ev) => {
      if (ev.shiftKey || !show?.e) return;
      if (ev.key === ' ' || ev.key === 'k') { ev.preventDefault(); setPlaying(!playing); }
      if (ev.key === 'ArrowRight') { ev.preventDefault(); t = Math.min(show.e.t1, t + 0.5); stage.invalidate(); }
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); t = Math.max(show.e.t0, t - 0.5); stage.invalidate(); }
    });
    stageEl.addEventListener('dblclick', () => stage.home());

    await select(0);
    stageEl.classList.add('is-live');
  }

  const near = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    near.disconnect();
    start().catch((err) => {
      console.warn('Could not start the 3D object replays.', err);
      setState('unavailable', 'The 3D replays need WebGL, which this browser does not provide.');
    });
  }, { rootMargin: '700px 0px' });
  near.observe(root);
}

const shelf = document.querySelector('[data-shelf]');
if (shelf) setUp(shelf);
