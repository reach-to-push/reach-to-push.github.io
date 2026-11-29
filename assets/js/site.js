// Reach to Push: page behaviour. Videos, film, lightbox, charts, method diagram, citation.
// The contact section is assets/js/touch.js, the failure analysis assets/js/fails.js, the 3D replay assets/js/replay.js.
(() => {
  const doc = document.documentElement;
  doc.classList.add('js');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const lightbox = $('[data-lightbox]');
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

  /* ---------- header + active section ---------- */
  const bar = $('.bar');
  const onScroll = () => bar && bar.classList.toggle('is-scrolled', window.scrollY > 8);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
  const navLinks = $$('.nav a');
  const sections = navLinks.map((a) => $(a.getAttribute('href'))).filter(Boolean);
  if ('IntersectionObserver' in window && sections.length) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        navLinks.forEach((a) => a.classList.toggle('is-active', a.getAttribute('href') === '#' + e.target.id));
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    sections.forEach((s) => io.observe(s));
  }

  /* ---------- reveal on scroll ---------- */
  const revealTargets = $$('.head, .film__stage, .touch, .replay, .diagram-card, .method-row, .results, .range-strip, .settle, .clips--5, .objects, .hbars-card, .fx, .paper, .cite, .related');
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
      heroToggle.setAttribute('aria-label', heroVideo.paused ? 'Play background video' : 'Pause background video');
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

  /* ---------- film ---------- */
  const film = $('#film-video');
  const stage = $('.film__stage');
  const chapterBtns = $$('.chapters button');
  const chapterTimes = chapterBtns.map((b) => Number(b.dataset.t));
  function startFilm(at) {
    if (!film) return;
    if (!stage.classList.contains('is-started')) {
      stage.classList.add('is-started');
      film.controls = true;
      film.preload = 'auto';
    }
    if (typeof at === 'number') film.currentTime = at;
    film.play().catch(() => {});
  }
  if (film) {
    $('[data-film-start]').addEventListener('click', () => startFilm());
    chapterBtns.forEach((b) => b.addEventListener('click', () => startFilm(Number(b.dataset.t))));
    film.addEventListener('timeupdate', () => {
      const t = film.currentTime;
      chapterBtns.forEach((b, i) => {
        const a = chapterTimes[i];
        const z = i + 1 < chapterTimes.length ? chapterTimes[i + 1] : film.duration || 136.2;
        const on = t >= a && t < z;
        b.classList.toggle('is-on', on);
        b.style.setProperty('--p', on ? ((t - a) / (z - a)).toFixed(3) : t >= z ? 1 : 0);
      });
    });
    film.addEventListener('play', () => { if (heroVideo && !heroVideo.paused) heroVideo.pause(); });
    $$('[data-play-film]').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault();
      $('#film').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      startFilm(0);
    }));
  }

  /* ---------- inline clips: load and play only while visible ---------- */
  const clips = $$('.clip');
  const clipVideos = $$('video[data-lazy]');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        const v = e.target;
        if (e.isIntersecting) {
          if (!v.src) { v.src = v.dataset.lazy; v.preload = 'auto'; }
          if (!reduce && !(lightbox && lightbox.open)) v.play().catch(() => {});
        } else if (!v.paused) {
          v.pause();
        }
      });
    }, { threshold: 0.35 });
    clipVideos.forEach((v) => io.observe(v));
  } else {
    clipVideos.forEach((v) => { v.src = v.dataset.lazy; });
  }

  /* ---------- lightbox ---------- */
  const lbVideo = $('[data-lb-video]');
  let lbIndex = 0;
  function openClip(i) {
    lbIndex = (i + clips.length) % clips.length;
    const c = clips[lbIndex];
    $('[data-lb-title]').textContent = c.dataset.title;
    $('[data-lb-sub]').textContent = c.dataset.sub;
    $('[data-lb-count]').textContent = `${lbIndex + 1} / ${clips.length}`;
    lbVideo.poster = c.dataset.poster;
    lbVideo.src = c.dataset.src;
    lbVideo.loop = true;
    if (!lightbox.open) {
      clipVideos.forEach((v) => v.pause());
      if (typeof lightbox.showModal === 'function') lightbox.showModal();
      else { window.open(c.dataset.src, '_blank'); return; }
    }
    lbVideo.play().catch(() => {});
  }
  clips.forEach((c, i) => c.addEventListener('click', () => openClip(i)));
  if (lightbox) {
    $('[data-lb-close]').addEventListener('click', () => lightbox.close());
    $('[data-lb-next]').addEventListener('click', () => openClip(lbIndex + 1));
    $('[data-lb-prev]').addEventListener('click', () => openClip(lbIndex - 1));
    lightbox.addEventListener('click', (e) => { if (e.target === lightbox) lightbox.close(); });
    lightbox.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' && e.target !== lbVideo) openClip(lbIndex + 1);
      if (e.key === 'ArrowLeft' && e.target !== lbVideo) openClip(lbIndex - 1);
    });
    lightbox.addEventListener('close', () => {
      lbVideo.pause();
      lbVideo.removeAttribute('src');
      lbVideo.load();
      clips[lbIndex].focus({ preventScroll: true });
    });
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

  /* ---------- reward curriculum chart ---------- */
  const curric = $('[data-curric-chart]');
  const phaseNote = $('[data-phase-note]');
  const PHASES = [
    { a: 0, b: 2800, name: 'Discover contact', note: '<b>Discover contact.</b> A high reach weight (2.5) pulls the hand to the sampled target before object-pose rewards are informative.' },
    { a: 2800, b: 4800, name: 'Learn transport', note: '<b>Learn transport.</b> After 2.8K iterations the reach weight drops to 0.63, and pose and goal-velocity rewards take over.' },
    { a: 4800, b: 6000, name: 'Refine pose', note: '<b>Refine the final pose.</b> After 4.8K iterations a completion reward (4.0) pays only within 5 cm and 5° of the goal. Training runs to 22.4K iterations, then a settling stage.' },
  ];
  function drawCurric() {
    const W = curric.clientWidth; const H = curric.clientHeight;
    const pad = { l: 34, r: 12, t: 26, b: 34 };
    const iw = W - pad.l - pad.r; const ih = H - pad.t - pad.b;
    const X = (it) => pad.l + (it / 6000) * iw; const Y = (w) => pad.t + ih - (w / 4.5) * ih;
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Reward weights over training: reach weight 2.5 until 2.8K iterations, then 0.63; completion weight 0 until 4.8K iterations, then 4.0.' });
    const grid = svgEl('g', { class: 'grid' }, svg);
    [0, 1, 2, 3, 4].forEach((v) => {
      if (v) svgEl('line', { x1: pad.l, x2: W - pad.r, y1: Y(v), y2: Y(v) }, grid);
      svgEl('text', { x: pad.l - 8, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, svg).textContent = v;
    });
    svgEl('line', { x1: pad.l, x2: W - pad.r, y1: Y(0), y2: Y(0), class: 'base' }, svg);
    [0, 2000, 4000, 6000].forEach((it) => {
      svgEl('text', { x: X(it), y: H - 12, class: 'tick', 'text-anchor': it === 0 ? 'start' : it === 6000 ? 'end' : 'middle' }, svg).textContent = it ? `${it / 1000}K` : '0';
    });
    PHASES.forEach((p, i) => {
      const g = svgEl('g', { class: 'phase-band', tabindex: 0, role: 'button', 'aria-label': p.note.replace(/<[^>]+>/g, '') }, svg);
      svgEl('rect', { x: X(p.a), y: pad.t - 18, width: X(p.b) - X(p.a), height: ih + 18 }, g);
      svgEl('text', { x: X(p.a) + 6, y: pad.t - 6, class: 'ph-label' }, g).textContent = p.name.toUpperCase();
      if (i) svgEl('line', { x1: X(p.a), x2: X(p.a), y1: pad.t - 18, y2: Y(0), stroke: 'rgba(255,255,255,.14)', 'stroke-width': 1 }, svg);
      const on = () => {
        $$('.phase-band', svg).forEach((b) => b.classList.toggle('is-hot', b === g));
        phaseNote.innerHTML = p.note;
      };
      g.addEventListener('pointerenter', on);
      g.addEventListener('focus', on);
      g.addEventListener('click', on);
    });
    svg.addEventListener('pointerleave', () => $$('.phase-band', svg).forEach((b) => b.classList.remove('is-hot')));
    const line = (d, color) => { const p = svgEl('path', { d, fill: 'none', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'pointer-events': 'none' }, svg); p.style.stroke = color; };
    line(`M${X(0)} ${Y(2.5)} H${X(2800)} V${Y(0.63)} H${X(6000)}`, 'var(--reach)');
    line(`M${X(0)} ${Y(0)} H${X(4800)} V${Y(4)} H${X(6000)}`, 'var(--done)');
    const lab = (x, y, t, anchor = 'start') => { const n = svgEl('text', { x, y, class: 'val', 'text-anchor': anchor, 'pointer-events': 'none' }, svg); n.textContent = t; };
    lab(X(1400), Y(2.5) - 8, '2.5', 'middle');
    lab(X(5400), Y(0.63) - 8, '0.63', 'middle');
    lab(X(5400), Y(4) - 8, '4.0', 'middle');
    curric.textContent = '';
    curric.appendChild(svg);
  }
  if (curric) {
    drawCurric();
    phaseNote.innerHTML = PHASES[0].note;
    new ResizeObserver(drawCurric).observe(curric);
  }

  /* ---------- method diagram ---------- */
  const diagram = $('[data-diagram]');
  const caption = $('[data-diagram-caption]');
  const CAPTIONS = {
    target: '<b>Reach target.</b> One point per episode, sampled on a box around the object or on a cached point cloud of its mesh. Used only in the reward; the policy never sees it.',
    reward: '<b>Reward curriculum.</b> Reach the target first; then object pose, velocity toward the goal, staying upright and a completion bonus take over. A settling stage teaches it to stop.',
    obs: '<b>Observation.</b> Base velocity, gravity direction, previous action, arm joint state, hand-to-object and object-to-goal offsets, and relative rotations.',
    actor: '<b>High-level actor.</b> A 512–256–128 MLP trained with PPO at 50 Hz. One policy coordinates the base, the torso and all six arm joints. The code also has a teacher–student LSTM adaptation module, but its latent converged to a near-constant value, so no result is attributed to it.',
    loco: '<b>Locomotion policy.</b> Pretrained while the arm tracked random targets, so the legs already handle upper-body disturbances. Frozen during task learning.',
    arm: '<b>Arm controllers.</b> Joint impedance controllers track the six arm-joint targets. The gripper stays fixed: no grasp.',
    robot: '<b>Arm contact.</b> The hand pushes the object while the legs reposition and stabilize the body. Unintended contact with other links is penalized.',
  };
  const DEFAULT_CAPTION = 'Hover or focus a block to see what it does.';
  if (diagram) {
    const nodes = $$('.dg-node', diagram);
    const edges = $$('.dg-edge', diagram);
    const focusNode = (id) => {
      diagram.classList.add('is-focus');
      const hot = new Set([id]);
      edges.forEach((e) => {
        const ends = e.dataset.e.split(' ');
        const on = ends.includes(id);
        e.classList.toggle('is-hot', on);
        if (on) ends.forEach((n) => hot.add(n));
      });
      nodes.forEach((n) => n.classList.toggle('is-hot', hot.has(n.dataset.node)));
      caption.innerHTML = CAPTIONS[id] || DEFAULT_CAPTION;
    };
    const clear = () => {
      diagram.classList.remove('is-focus');
      nodes.forEach((n) => n.classList.remove('is-hot'));
      edges.forEach((e) => e.classList.remove('is-hot'));
      caption.textContent = DEFAULT_CAPTION;
    };
    nodes.forEach((n) => {
      n.addEventListener('pointerenter', () => focusNode(n.dataset.node));
      n.addEventListener('focus', () => focusNode(n.dataset.node));
      n.addEventListener('click', () => focusNode(n.dataset.node));
      n.addEventListener('blur', clear);
      n.setAttribute('role', 'button');
      n.setAttribute('aria-label', (CAPTIONS[n.dataset.node] || '').replace(/<[^>]+>/g, ''));
    });
    diagram.addEventListener('pointerleave', clear);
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
