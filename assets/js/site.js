// Reach to Push: hero video, results chart, method figure and citation.
(() => {
  const doc = document.documentElement;
  doc.classList.add('js');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const NS = 'http://www.w3.org/2000/svg';
  const svgEl = (tag, attrs = {}, parent) => {
    const n = document.createElementNS(NS, tag);
    Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v));
    if (parent) parent.appendChild(n);
    return n;
  };
  const onVisible = (el, fn, opts = { threshold: 0.3 }) => {
    if (!('IntersectionObserver' in window)) { fn(true); return; }
    new IntersectionObserver(([e]) => fn(e.isIntersecting), opts).observe(el);
  };

  // arrow-key movement inside a radio group of buttons (also used by the 3D replay)
  function radioKeys(group) {
    if (!group) return;
    group.addEventListener('keydown', (e) => {
      const btns = $$('button', group);
      const i = btns.indexOf(document.activeElement);
      if (i < 0) return;
      let j = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % btns.length;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + btns.length) % btns.length;
      if (j === null) return;
      e.preventDefault();
      btns[j].focus();
      btns[j].click();
    });
  }
  window.__radioKeys = radioKeys;

  /* ---------- header ---------- */
  const header = $('header.bar');
  if (header) {
    const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  /* ---------- reveal on scroll ---------- */
  const revealTargets = $$('.head, .abstract, .fig2-card, .touch, .replay, .results, .shelf, .fx, .cite, .related');
  if (!reduce && 'IntersectionObserver' in window) {
    revealTargets.forEach((el) => el.classList.add('reveal'));
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });
    revealTargets.forEach((el) => io.observe(el));
  } else {
    revealTargets.forEach((el) => el.classList.add('is-in'));
  }

  /* ---------- hero background video ---------- */
  const heroVideo = $('.hero__video');
  const heroToggle = $('[data-hero-toggle]');
  if (heroVideo && heroToggle) {
    let userPaused = false;
    const setHeroState = () => {
      heroToggle.classList.toggle('is-paused', heroVideo.paused);
      heroToggle.setAttribute('aria-label', heroVideo.paused ? 'Play demo video' : 'Pause demo video');
    };
    if (reduce) { heroVideo.removeAttribute('autoplay'); heroVideo.pause(); userPaused = true; }
    heroVideo.addEventListener('play', setHeroState);
    heroVideo.addEventListener('pause', setHeroState);
    heroToggle.addEventListener('click', () => {
      if (heroVideo.paused) { userPaused = false; heroVideo.play().catch(() => {}); } else { userPaused = true; heroVideo.pause(); }
    });
    setHeroState();
    onVisible(heroVideo, (vis) => {
      if (userPaused) return;
      if (vis) heroVideo.play().catch(() => {}); else heroVideo.pause();
    }, { threshold: 0.05 });
  }

  /* ---------- results chart (Table III) ---------- */
  const CATS = ['In-distribution', 'Geometry', 'Mass', 'Friction', 'CoM offset', 'Combined physics'];
  const SHORT = ['ID', 'Geom.', 'Mass', 'Fric.', 'CoM', 'Comb.'];
  const SERIES = [{ name: 'Cuboid', color: 'var(--box)' }, { name: 'Cylinder', color: 'var(--cyl)' }];
  const METRICS = {
    c2: { title: 'Success within 10 cm and 10 degrees', unit: '%', max: 100, ticks: [0, 25, 50, 75, 100],
      vals: [[77.0, 90.2], [57.2, 77.4], [36.4, 41.4], [69.0, 88.6], [72.4, 74.0], [69.2, 87.0]] },
    c1: { title: 'Success within 15 cm and 15 degrees', unit: '%', max: 100, ticks: [0, 25, 50, 75, 100],
      vals: [[82.6, 90.8], [67.2, 82.6], [39.6, 43.4], [78.6, 94.2], [75.2, 74.2], [74.6, 90.4]] },
    pos: { title: 'Median final position error', unit: 'cm', max: 45, ticks: [0, 10, 20, 30, 40],
      vals: [[4.2, 2.8], [7.9, 4.5], [26.6, 39.8], [5.1, 3.6], [4.2, 3.2], [4.4, 3.3]] },
  };
  const chartEl = $('[data-chart]');
  const tip = $('[data-tip]');
  let metric = 'c2';
  let shown = METRICS.c2.vals.map((g) => g.map(() => 0));
  let anim = 0;
  const topRounded = (x, y, w, h, r) => {
    if (h <= 0.5) return '';
    const rr = Math.min(r, h, w / 2);
    return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
  };
  function drawChart(norm) {
    const m = METRICS[metric];
    const W = chartEl.clientWidth; const H = chartEl.clientHeight;
    const pad = { l: 40, r: 6, t: 26, b: 40 };
    const iw = W - pad.l - pad.r; const ih = H - pad.t - pad.b;
    const band = iw / CATS.length;
    const narrow = band < 118;
    const bw = narrow ? Math.max(10, Math.min(18, band / 3.4)) : 24;
    const gap = narrow ? 4 : 10;
    const showVals = bw + gap >= 30;
    let svg = $('svg', chartEl);
    if (!svg) { svg = svgEl('svg', { role: 'img' }); chartEl.insertBefore(svg, tip); }
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('aria-label', `${m.title}, cuboids and cylinders, in distribution and under five shifts.`);
    svg.textContent = '';
    const grid = svgEl('g', { class: 'grid' }, svg);
    m.ticks.forEach((tv) => {
      const y = pad.t + ih - (tv / m.max) * ih;
      if (tv > 0) svgEl('line', { x1: pad.l, x2: W - pad.r, y1: y, y2: y }, grid);
      svgEl('text', { x: pad.l - 10, y: y + 4, class: 'tick', 'text-anchor': 'end' }, svg).textContent = tv;
    });
    svgEl('text', { x: pad.l - 10, y: pad.t - 12, class: 'unit', 'text-anchor': 'end' }, svg).textContent = m.unit;
    svgEl('line', { x1: pad.l, x2: W - pad.r, y1: pad.t + ih, y2: pad.t + ih, class: 'base' }, svg);
    CATS.forEach((cat, ci) => {
      const cx = pad.l + band * ci + band / 2;
      svgEl('text', { x: cx, y: H - 12, class: 'cat', 'text-anchor': 'middle' }, svg).textContent = narrow ? SHORT[ci] : cat;
      const groupW = SERIES.length * bw + (SERIES.length - 1) * gap;
      SERIES.forEach((s, si) => {
        const x = cx - groupW / 2 + si * (bw + gap);
        const h = norm[ci][si] * ih;
        const y = pad.t + ih - h;
        const p = svgEl('path', { d: topRounded(x, y, bw, h, 4), class: 'bar', 'data-k': `${ci}-${si}` }, svg);
        p.style.fill = s.color;
        const v = m.vals[ci][si];
        if (showVals) svgEl('text', { x: x + bw / 2, y: y - 7, class: 'val' }, svg).textContent = (norm[ci][si] * m.max).toFixed(1);
        const hit = svgEl('rect', { x: x - gap / 2, y: pad.t, width: bw + gap, height: ih, class: 'hit', tabindex: 0, 'data-k': `${ci}-${si}`,
          'aria-label': `${s.name}, ${cat}: ${v.toFixed(1)} ${m.unit}` }, svg);
        const show = () => {
          chartEl.classList.add('is-hover');
          $$('.bar', svg).forEach((b) => b.classList.toggle('is-hot', b.dataset.k === `${ci}-${si}`));
          tip.hidden = false;
          tip.innerHTML = `<b>${v.toFixed(1)}${m.unit === '%' ? '%' : ' ' + m.unit}</b>${s.name} · ${cat}`;
          tip.style.left = `${((x + bw / 2) / W) * 100}%`;
          tip.style.top = `${Math.max(y, pad.t + 20)}px`;
        };
        const hide = () => { chartEl.classList.remove('is-hover'); tip.hidden = true; };
        hit.addEventListener('pointerenter', show);
        hit.addEventListener('pointerleave', hide);
        hit.addEventListener('focus', show);
        hit.addEventListener('blur', hide);
      });
    });
  }
  function setMetric(key, animate = true) {
    metric = key;
    const m = METRICS[key];
    const target = m.vals.map((g) => g.map((v) => v / m.max));
    cancelAnimationFrame(anim);
    if (!animate || reduce) { shown = target; drawChart(shown); return; }
    const from = shown.map((g) => g.slice());
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 520);
      const e = 1 - Math.pow(1 - k, 3);
      shown = from.map((g, i) => g.map((v, j) => v + (target[i][j] - v) * e));
      drawChart(shown);
      if (k < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }
  if (chartEl) {
    const group = $('[data-metric-group]');
    $$('button', group).forEach((b) => b.addEventListener('click', () => {
      $$('button', group).forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      setMetric(b.dataset.metric);
    }));
    radioKeys(group);
    let first = true;
    onVisible(chartEl, (vis) => { if (vis && first) { first = false; setMetric(metric, true); } });
    drawChart(shown);
    new ResizeObserver(() => drawChart(shown)).observe(chartEl);
  }

  /* ---------- interactive Fig. 2 ---------- */
  const figHost = $('[data-fig2]');
  const figCaption = $('[data-fig2-caption]');
  const figImg = figHost && $('img', figHost);
  const FIG_PROMPT = 'Fig. 2. Hover over, focus or tap a label to explore the policy architecture.';
  const FIG_LABELS = {
    sim: ['Simulation environment', 'Spot uses its arm to push an object and its legs to reposition and stabilize its body.'],
    goal: ['Goal pose', 'The green chair shows the target position and orientation for the object.'],
    prev: ['Previous action', 'The previous command feeds back into the input used to build the observation history.'],
    hist: ['Observation history', 'Recent observations and actions provide context to the adapted encoder.'],
    adapted: ['Adapted LSTM encoder', 'The adapted encoder estimates the context latent from recent observations and actions.'],
    priv: ['Privileged information', 'The simulator supplies object information to the training encoder.'],
    lstm: ['Privileged LSTM encoder', 'The training encoder compresses simulator-provided information into a latent. This latent supervises the adapted encoder.'],
    latent: ['Latent z', 'A compact context vector conditions the high-level actor. The trained parametric policy’s latent converged to a near-constant value.'],
    sup: ['Supervise', 'The adapted encoder learns to match the privileged encoder’s latent.'],
    reg: ['Regularize', 'The training objective also keeps the privileged latent close to the adapted latent.'],
    test: ['Testing path', 'The architecture conditions the actor on the adapted encoder’s output at test time. The paper treats the trained parametric controller as a policy on current state because its latent is nearly constant.'],
    train: ['Training path', 'The actor is conditioned on the output of the privileged encoder during training.'],
    obs: ['Current observation', 'The actor receives base motion, projected gravity, previous action, arm state and relative poses for the hand, object and goal.'],
    hl: ['High-level actor', 'A policy trained with PPO at 50 Hz coordinates planar base motion, torso pose and six arm joints.'],
    arm: ['Six arm-joint commands', 'Joint impedance controllers track the arm targets while the gripper stays fixed.'],
    vel: ['Velocity command', 'The high-level actor sends forward speed, lateral speed and yaw rate to the locomotion controller.'],
    ll: ['Low-level locomotion policy', 'The frozen controller converts the base command and the robot’s proprioceptive state into twelve leg-joint targets.'],
    prop: ['Proprioceptive state', 'Joint and body measurements let the locomotion controller track commands while stabilizing the robot.'],
    leg: ['Twelve leg-joint commands', 'These joint targets execute the locomotion needed to approach, push and settle.'],
    step2: ['Step 2 · High-level training', 'The locomotion policy stays frozen while the high-level actor learns to coordinate the base and arm for pushing.'],
    step1: ['Step 1 · Low-level training', 'The robot learns to walk while the arm tracks randomly resampled targets, exposing the legs to disturbances from the upper body.'],
  };

  function wireFigure(svg) {
    const hits = $$('[data-hit]', svg);
    let hovered = null;
    let focused = null;
    let selected = null;
    let active = null;

    function showActiveHit() {
      const next = hovered || focused || selected;
      if (next === active) return;
      active?.classList.remove('is-active');
      active = next;
      active?.classList.add('is-active');
      if (!active) {
        figCaption.textContent = FIG_PROMPT;
        return;
      }
      const [label, explanation] = FIG_LABELS[active.dataset.hit];
      const title = document.createElement('strong');
      title.textContent = `${label}. `;
      figCaption.replaceChildren(title, explanation);
    }

    hits.forEach((hit) => {
      hit.setAttribute('aria-label', FIG_LABELS[hit.dataset.hit][0]);
      hit.setAttribute('aria-pressed', 'false');
      hit.addEventListener('pointerenter', (event) => {
        if (event.pointerType === 'touch') return;
        hovered = hit;
        showActiveHit();
      });
      hit.addEventListener('pointerleave', () => {
        if (hovered === hit) hovered = null;
        showActiveHit();
      });
      hit.addEventListener('focus', () => {
        if (!hit.matches(':focus-visible')) return;
        hovered = null;
        focused = hit;
        hit.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        showActiveHit();
      });
      hit.addEventListener('blur', () => {
        if (focused === hit) focused = null;
        showActiveHit();
      });

      function selectHit() {
        const next = selected === hit ? null : hit;
        selected?.setAttribute('aria-pressed', 'false');
        selected = next;
        selected?.setAttribute('aria-pressed', 'true');
        showActiveHit();
      }

      hit.addEventListener('click', selectHit);
      hit.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          if (!event.repeat) selectHit();
        } else if (event.key === 'Escape') {
          selected?.setAttribute('aria-pressed', 'false');
          hovered = focused = selected = null;
          showActiveHit();
        }
      });
    });
    figCaption.textContent = FIG_PROMPT;
  }

  if (figImg && figCaption) {
    fetch(figImg.src)
      .then((response) => {
        if (!response.ok) throw new Error(`Figure HTTP ${response.status}`);
        return response.text();
      })
      .then((source) => {
        const svg = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement;
        if (svg.localName !== 'svg') return;
        const figure = document.importNode(svg, true);
        const hits = $$('[data-hit]', figure);
        if (!hits.length || hits.some((hit) => !FIG_LABELS[hit.dataset.hit])) return;
        figure.setAttribute('width', figImg.getAttribute('width'));
        figure.setAttribute('height', figImg.getAttribute('height'));
        figImg.replaceWith(figure);
        wireFigure(figure);
      })
      .catch(() => { /* The original figure remains available as an image. */ });
  }

  /* ---------- citation ---------- */
  const tabs = $$('.tabs [role="tab"]');
  const panels = { bib: $('#cite-bib'), txt: $('#cite-txt') };
  let citeTab = 'bib';
  const bibCode = $('#cite-bib code');
  const bibText = bibCode ? bibCode.textContent : '';
  if (bibCode) {
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    bibCode.innerHTML = esc(bibText)
      .replace(/^(@\w+)\{/m, '<span class="k">$1</span>{')
      .replace(/^(\s+)(\w+)(\s+=)/gm, '$1<span class="f">$2</span>$3');
  }
  function selectTab(name, focus) {
    citeTab = name;
    tabs.forEach((t) => {
      const on = t.dataset.tab === name;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      if (on && focus) t.focus();
    });
    Object.entries(panels).forEach(([k, p]) => { p.hidden = k !== name; });
  }
  tabs.forEach((t) => {
    t.addEventListener('click', () => selectTab(t.dataset.tab));
    t.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const i = tabs.indexOf(t);
      selectTab(tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length].dataset.tab, true);
    });
  });
  const copyBtn = $('[data-copy]');
  const copyLabel = $('[data-copy-label]');
  const copyStatus = $('[data-copy-status]');
  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* fall through */ }
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const ok = await copyText(citeTab === 'bib' ? bibText : panels.txt.textContent.trim());
      copyBtn.classList.toggle('is-done', ok);
      copyLabel.textContent = ok ? 'Copied' : 'Select and copy';
      copyStatus.textContent = ok ? 'Citation copied to the clipboard.' : 'Copy failed. Select the text and copy it.';
      setTimeout(() => { copyBtn.classList.remove('is-done'); copyLabel.textContent = 'Copy'; }, 2200);
    });
  }
})();
