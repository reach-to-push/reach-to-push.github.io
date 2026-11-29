// Reach to Push: page behaviour. Videos, film, lightbox, results chart, method diagram, citation.
(() => {
  const doc = document.documentElement;
  doc.classList.add('js');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const lightbox = $('[data-lightbox]');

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
  const revealTargets = $$('.head, .clips, .stage, .replay, .diagram-card, .phases, .results, .curves, .raw, .paper, .cite, .related, .stats');
  if (!reduce && 'IntersectionObserver' in window) {
    revealTargets.forEach((el) => el.classList.add('reveal'));
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });
    revealTargets.forEach((el) => io.observe(el));
  }

  /* ---------- hero background video ---------- */
  const heroVideo = $('.hero__video');
  const heroToggle = $('[data-hero-toggle]');
  if (heroVideo) {
    const setHeroState = () => {
      const paused = heroVideo.paused;
      heroToggle.classList.toggle('is-paused', paused);
      heroToggle.setAttribute('aria-label', paused ? 'Play background video' : 'Pause background video');
    };
    if (reduce) { heroVideo.removeAttribute('autoplay'); heroVideo.pause(); }
    heroVideo.addEventListener('play', setHeroState);
    heroVideo.addEventListener('pause', setHeroState);
    heroToggle.addEventListener('click', () => (heroVideo.paused ? heroVideo.play() : heroVideo.pause()));
    setHeroState();
    // pause the loop while it is off screen
    new IntersectionObserver(([e]) => {
      if (reduce || heroVideo.dataset.userPaused) return;
      if (e.isIntersecting) heroVideo.play().catch(() => {});
      else heroVideo.pause();
    }, { threshold: 0.05 }).observe(heroVideo);
    heroToggle.addEventListener('click', () => { heroVideo.dataset.userPaused = heroVideo.paused ? '1' : ''; });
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
        const z = i + 1 < chapterTimes.length ? chapterTimes[i + 1] : film.duration || 57.2;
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
  const clipVideos = clips.map((c) => $('video', c));
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        const v = e.target;
        if (e.isIntersecting) {
          if (!v.src) { v.src = v.dataset.lazy; v.preload = 'auto'; }
          if (!reduce && !lightbox.open) v.play().catch(() => {});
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

  /* ---------- results chart ---------- */
  const CATS = ['ID', 'OOD-Geometry', 'OOD-Physics'];
  const SHORT = ['ID', 'OOD-Geom.', 'OOD-Phys.'];
  const SERIES = [
    { name: 'Cuboid', color: 'var(--box)' },
    { name: 'Cylinder', color: 'var(--cyl)' },
  ];
  const METRICS = {
    c1: { title: 'Success rate within 15 cm and 15°', unit: '%', max: 100, ticks: [0, 25, 50, 75, 100], dp: 1, full: 2, vals: [[86.69, 82.33], [59.2, 73.5], [67.5, 51.0]] },
    c2: { title: 'Success rate within 10 cm and 10°', unit: '%', max: 100, ticks: [0, 25, 50, 75, 100], dp: 1, full: 2, vals: [[79.38, 79.56], [35.4, 64.5], [38.12, 47.5]] },
    pos: { title: 'Final position error', unit: 'cm', max: 35, ticks: [0, 10, 20, 30], dp: 1, full: 1, vals: [[11.6, 9.3], [18.3, 16.2], [17.5, 30.8]] },
    yaw: { title: 'Final yaw error', unit: '°', max: 20, ticks: [0, 5, 10, 15, 20], dp: 1, full: 1, vals: [[11.0, 11.8], [17.7, 13.5], [12.6, 17.3]] },
  };
  const chartEl = $('[data-chart]');
  const tip = $('[data-tip]');
  const NS = 'http://www.w3.org/2000/svg';
  let metric = 'c1';
  let shown = METRICS.c1.vals.map((g) => g.map(() => 0)); // normalized heights currently drawn
  let anim = 0;

  function topRounded(x, y, w, h, r) {
    if (h <= 0.5) return '';
    const rr = Math.min(r, h, w / 2);
    return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
  }
  const el = (tag, attrs = {}, parent) => {
    const n = document.createElementNS(NS, tag);
    Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v));
    if (parent) parent.appendChild(n);
    return n;
  };
  const fmt = (v, d) => v.toFixed(d);

  function drawChart(norm) {
    const m = METRICS[metric];
    const W = chartEl.clientWidth;
    const H = chartEl.clientHeight;
    const pad = { l: 40, r: 6, t: 26, b: 40 };
    const iw = W - pad.l - pad.r;
    const ih = H - pad.t - pad.b;
    const band = iw / CATS.length;
    const narrow = band < 125;
    const bw = narrow ? 20 : 24;
    const gap = 10;

    let svg = $('svg', chartEl);
    if (!svg) {
      svg = el('svg', { role: 'img' });
      chartEl.insertBefore(svg, tip);
    }
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('aria-label', `${m.title} for cuboids and cylinders, in distribution and under geometry and physics shifts.`);
    svg.textContent = '';

    const grid = el('g', { class: 'grid' }, svg);
    m.ticks.forEach((tv) => {
      const y = pad.t + ih - (tv / m.max) * ih;
      if (tv > 0) el('line', { x1: pad.l, x2: W - pad.r, y1: y, y2: y }, grid);
      const t = el('text', { x: pad.l - 10, y: y + 4, class: 'tick', 'text-anchor': 'end' }, svg);
      t.textContent = tv;
    });
    const u = el('text', { x: pad.l - 10, y: pad.t - 12, class: 'unit', 'text-anchor': 'end' }, svg);
    u.textContent = m.unit;
    el('line', { x1: pad.l, x2: W - pad.r, y1: pad.t + ih, y2: pad.t + ih, class: 'base' }, svg);

    CATS.forEach((cat, ci) => {
      const cx = pad.l + band * ci + band / 2;
      const label = el('text', { x: cx, y: H - 12, class: 'cat', 'text-anchor': 'middle' }, svg);
      label.textContent = narrow ? SHORT[ci] : cat;
      const groupW = SERIES.length * bw + (SERIES.length - 1) * gap;
      SERIES.forEach((s, si) => {
        const x = cx - groupW / 2 + si * (bw + gap);
        const h = norm[ci][si] * ih;
        const y = pad.t + ih - h;
        const p = el('path', { d: topRounded(x, y, bw, h, 4), fill: s.color, class: 'bar', 'data-k': `${ci}-${si}` }, svg);
        p.style.fill = s.color;
        const v = m.vals[ci][si];
        const val = el('text', { x: x + bw / 2, y: y - 7, class: 'val' }, svg);
        val.textContent = fmt(norm[ci][si] * m.max, m.dp);
        // a hit area taller and wider than the bar
        const hit = el('rect', { x: x - gap / 2, y: pad.t, width: bw + gap, height: ih, class: 'hit', tabindex: 0, 'data-k': `${ci}-${si}`, 'aria-label': `${s.name}, ${cat}: ${fmt(v, m.full)} ${m.unit}` }, svg);
        const show = () => {
          chartEl.classList.add('is-hover');
          $$('.bar', svg).forEach((b) => b.classList.toggle('is-hot', b.dataset.k === `${ci}-${si}`));
          tip.hidden = false;
          tip.innerHTML = `<b>${fmt(v, m.full)}${m.unit === '%' ? '%' : ' ' + m.unit}</b>${s.name} · ${cat}`;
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
    const D = 520;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / D);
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
    new IntersectionObserver(([e], obs) => {
      if (!e.isIntersecting) return;
      obs.disconnect();
      setMetric(metric, first);
      first = false;
    }, { threshold: 0.3 }).observe(chartEl);
    drawChart(shown);
    new ResizeObserver(() => drawChart(shown)).observe(chartEl);
  }

  // arrow-key movement inside a radio group of buttons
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

  /* ---------- method diagram ---------- */
  const diagram = $('[data-diagram]');
  const caption = $('[data-diagram-caption]');
  const CAPTIONS = {
    ctx: '<b>Object context.</b> What the simulator knows about the object, including physical properties a robot cannot see directly. Used during training.',
    enc: '<b>LSTM encoder.</b> Compresses a short history of that context into a compact latent <i>z</i>.',
    z: '<b>Latent z.</b> A summary of the object and its dynamics that conditions the high-level policy.',
    student: '<b>Adapted LSTM, the next step.</b> Learns to predict the same <i>z</i> from observation and action history alone, removing privileged information. The reported results use privileged context.',
    obs: '<b>Task observation.</b> Base motion, gravity direction, the previous action, and the relative positions, headings and velocities of robot, object and goal.',
    hl: '<b>High-level policy.</b> Trained with PPO. Chooses where to approach, how hard to push and when to stop, and outputs [v<sub>x</sub>, v<sub>y</sub>, ω<sub>z</sub>].',
    ll: '<b>Locomotion policy.</b> Pre-trained and frozen, one per robot. Tracks the velocity command from proprioception and outputs 12 leg joint targets.',
    robot: '<b>Whole-body contact.</b> No arm and no grasp. The legs and body move the object, and the physics engine resolves every contact.',
  };
  const DEFAULT_CAPTION = 'Hover or focus a block to see what it does.';
  if (diagram) {
    const nodes = $$('.dg-node', diagram);
    const edges = $$('.dg-edge', diagram);
    const focusNode = (id) => {
      diagram.classList.add('is-focus');
      const hotNodes = new Set([id]);
      edges.forEach((e) => {
        const ends = e.dataset.e.split(' ');
        const hot = ends.includes(id);
        e.classList.toggle('is-hot', hot);
        if (hot) ends.forEach((n) => hotNodes.add(n));
      });
      nodes.forEach((n) => n.classList.toggle('is-hot', hotNodes.has(n.dataset.node)));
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
    // light syntax colouring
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
      const j = (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      selectTab(tabs[j].dataset.tab, true);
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
      const text = citeTab === 'bib' ? bibText : panels.txt.textContent.trim();
      const ok = await copyText(text);
      copyBtn.classList.toggle('is-done', ok);
      copyLabel.textContent = ok ? 'Copied' : 'Select and copy';
      copyStatus.textContent = ok ? 'Citation copied to the clipboard.' : 'Copy failed. Select the text and copy it.';
      setTimeout(() => { copyBtn.classList.remove('is-done'); copyLabel.textContent = 'Copy'; }, 2200);
    });
  }
})();
