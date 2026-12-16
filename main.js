/* Project_Ashua × A_Viscode — interactions
   1. Header + mobile menu + status toast
   2. LED field: "PROJECT ASHUA" as a 3D dot matrix that runs warm under the pointer
   3. Plugin selection rail (Work page) — corner-bracketed active card, dots, pause
*/
(function () {
  'use strict';
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ------------------------------------------------ header, menu, toast */
  const header = document.querySelector('.site-header');
  if (header) {
    const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }
  const menuBtn = document.querySelector('.menu-toggle');
  const navLinks = document.querySelector('.nav-links');
  if (menuBtn && navLinks) {
    menuBtn.addEventListener('click', () => {
      const open = navLinks.classList.toggle('is-open');
      menuBtn.setAttribute('aria-expanded', String(open));
    });
    navLinks.querySelectorAll('a').forEach(a => a.addEventListener('click', () => {
      navLinks.classList.remove('is-open');
      menuBtn.setAttribute('aria-expanded', 'false');
    }));
  }
  const toast = document.querySelector('.toast');
  if (toast) {
    const close = toast.querySelector('.toast-close');
    if (close) close.addEventListener('click', () => {
      toast.classList.add('is-hidden');
      toast.setAttribute('aria-hidden', 'true');
    });
  }

  /* ------------------------------------------------ LED field */
  const canvas = document.getElementById('led');
  if (canvas) initLed(canvas);

  function initLed(canvas) {
    const ctx = canvas.getContext('2d');
    let W = 0, H = 0, dpr = 1;
    let dots = [];              // {x,y,z, r0} world units (pixels at scale 1)
    let pointer = { x: 0, y: 0, active: false, heat: 0 };
    let target = { x: 0, y: 0, active: false };
    let raf = null, running = false, lastFrame = 0;
    const start = performance.now();

    function buildDots() {
      W = canvas.clientWidth || canvas.parentElement.clientWidth || 900;
      H = canvas.clientHeight || canvas.parentElement.clientHeight || 300;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);

      const twoLines = W < 640;
      const off = document.createElement('canvas');
      const OW = 1000, OH = twoLines ? 520 : 240;
      off.width = OW; off.height = OH;
      const o = off.getContext('2d');
      o.fillStyle = '#fff';
      o.textAlign = 'center';
      o.textBaseline = 'middle';
      o.font = '800 160px "Plus Jakarta Sans", "Segoe UI", sans-serif';
      const font = '800 160px "Plus Jakarta Sans", "Segoe UI", sans-serif';
      if (twoLines) {
        o.font = font.replace('160px', '150px');
        o.fillText('PROJECT', OW / 2, OH * 0.29);
        o.fillText('ASHUA', OW / 2, OH * 0.71);
      } else {
        // fit the single line to the canvas width
        let size = 190;
        o.font = font.replace('160px', size + 'px');
        while (o.measureText('PROJECT ASHUA').width > OW * 0.94 && size > 60) {
          size -= 4;
          o.font = '800 ' + size + 'px "Plus Jakarta Sans", "Segoe UI", sans-serif';
        }
        o.fillText('PROJECT ASHUA', OW / 2, OH / 2);
      }
      const data = o.getImageData(0, 0, OW, OH).data;
      const step = twoLines ? 9 : 6;
      const raw = [];
      let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
      for (let y = 0; y < OH; y += step) {
        for (let x = 0; x < OW; x += step) {
          if (data[(y * OW + x) * 4 + 3] > 140) {
            raw.push([x, y]);
            if (x < minX) minX = x; if (x > maxX) maxX = x;
            if (y < minY) minY = y; if (y > maxY) maxY = y;
          }
        }
      }
      const mw = Math.max(1, maxX - minX), mh = Math.max(1, maxY - minY);
      const scale = Math.min((W * 0.9) / mw, (H * 0.86) / mh);
      const cx = W / 2, cy = H / 2;
      dots = raw.map(([px, py]) => ({
        x: (px - (minX + mw / 2)) * scale,
        y: (py - (minY + mh / 2)) * scale,
        // each dot sits on a slightly rippled sheet — the field is alive, not a flat bitmap
        z: 0,
        r: Math.max(1.15, Math.min(3.4, scale * step * 0.36))
      }));
      return { cx, cy };
    }

    function tempColor(t, alpha) {
      // emerald-hi (cool) → orange (warm) → pale amber (hot)
      const stops = [
        [0.0, 0, 165, 127],
        [0.45, 255, 102, 0],
        [0.78, 255, 138, 61],
        [1.0, 255, 232, 190]
      ];
      let c = stops[stops.length - 1];
      for (let i = 0; i < stops.length - 1; i++) {
        if (t <= stops[i + 1][0]) {
          const a = stops[i], b = stops[i + 1];
          const k = (t - a[0]) / (b[0] - a[0]);
          c = [t, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k];
          break;
        }
      }
      return 'rgba(' + Math.round(c[1]) + ',' + Math.round(c[2]) + ',' + Math.round(c[3]) + ',' + alpha + ')';
    }

    let sizeInfo = { cx: 0, cy: 0 };

    function draw(now) {
      const t = (now - start) / 1000;
      // smooth pointer follow
      pointer.x += (target.x - pointer.x) * 0.08;
      pointer.y += (target.y - pointer.y) * 0.08;
      pointer.heat += ((target.active ? 1 : 0) - pointer.heat) * 0.06;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      // gentle parallax rotation driven by pointer + slow drift
      const py = (pointer.y / H - 0.5);
      const px = (pointer.x / W - 0.5);
      const rotY = Math.sin(t * 0.32) * 0.16 + px * 0.32;
      const rotX = Math.sin(t * 0.27) * 0.045 + py * 0.14;
      const cosY = Math.cos(rotY), sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX), sinX = Math.sin(rotX);
      const cx = W / 2, cy = H / 2;
      const D = Math.max(700, W * 0.82);

      for (let i = 0; i < dots.length; i++) {
        const d = dots[i];
        // world-space ripple (depth) — slight breathing surface
        let z0 = Math.sin(d.x * 0.012 + t * 0.9) * 10 + Math.sin(d.y * 0.02 - t * 0.6) * 5;
        // rotate around Y then X
        let x1 = d.x * cosY - z0 * sinY;
        let z1 = d.x * sinY + z0 * cosY;
        let y2 = d.y * cosX - z1 * sinX;
        let z2 = d.y * sinX + z1 * cosX;
        const s = D / (D - z2);
        const sx = cx + x1 * s, sy = cy + y2 * s;
        if (sx < -20 || sx > W + 20 || sy < -20 || sy > H + 20) continue;

        // temperature field: cool ambient waves + pointer heat + a warm sweep
        const wave = 0.5 + 0.5 * Math.sin(x1 * 0.0036 + t * 0.55 + Math.sin(y2 * 0.006 + t * 0.35) * 1.4);
        let heat = wave * 0.42;
        const sweep = Math.max(0, Math.sin(t * 0.4 + 1.2)) ** 6; // occasional soft warm band
        heat += sweep * 0.25 * Math.exp(-Math.pow((x1 / (W * 0.42)), 2));
        if (pointer.heat > 0.01) {
          const dxp = sx - pointer.x, dyp = sy - pointer.y;
          const radius = Math.max(110, W * 0.17);
          const ph = Math.exp(-(dxp * dxp + dyp * dyp) / (2 * radius * radius)) * pointer.heat;
          heat = Math.min(1, heat + ph * 0.95);
        } else {
          heat = Math.min(0.92, heat + 0.08);
        }
        const rad = d.r * s * (0.82 + 0.38 * heat);
        // soft bloom for hot dots
        if (heat > 0.55) {
          ctx.fillStyle = tempColor(heat, 0.10 + (heat - 0.55) * 0.18);
          ctx.beginPath(); ctx.arc(sx, sy, rad * 2.6, 0, 6.2832); ctx.fill();
        }
        ctx.fillStyle = tempColor(heat, 0.85 + heat * 0.15);
        ctx.beginPath(); ctx.arc(sx, sy, rad, 0, 6.2832); ctx.fill();
      }
    }

    function loop(now) {
      if (!running) return;
      // cap near 60fps naturally; draw
      draw(now);
      raf = requestAnimationFrame(loop);
    }
    function startLoop() {
      if (running) return;
      running = true;
      if (raf == null) raf = requestAnimationFrame((n) => { raf = null; loop(n); });
    }
    function stopLoop() {
      running = false;
      if (raf != null) { cancelAnimationFrame(raf); raf = null; }
    }

    function relayout() {
      sizeInfo = buildDots();
      if (reduceMotion) draw(performance.now());
      else if (running) { /* next frame handles it */ }
    }

    function onPointer(e) {
      const r = canvas.getBoundingClientRect();
      target.x = e.clientX - r.left;
      target.y = e.clientY - r.top;
      target.active = true;
    }
    canvas.addEventListener('pointermove', onPointer);
    canvas.addEventListener('pointerdown', onPointer);
    canvas.addEventListener('pointerleave', () => { target.active = false; });
    canvas.addEventListener('pointercancel', () => { target.active = false; });

    let resizeTimer = null;
    window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(relayout, 120); });

    const ready = (document.fonts && document.fonts.load) ? document.fonts.load('800 160px "Plus Jakarta Sans"').catch(() => {}) : Promise.resolve();
    ready.then(() => {
      relayout();
      if (reduceMotion) { draw(performance.now()); return; }
      // only run while visible
      if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver((entries) => {
          entries.forEach(en => { if (en.isIntersecting) startLoop(); else stopLoop(); });
        }, { threshold: 0.02 });
        io.observe(canvas);
      } else startLoop();
      document.addEventListener('visibilitychange', () => { if (document.hidden) stopLoop(); else startLoop(); });
    });
  }

  /* ------------------------------------------------ plugin selection rail */
  const stage = document.querySelector('.rail-stage');
  if (stage) initRail(stage);

  function initRail(stage) {
    const cards = Array.from(stage.querySelectorAll('.rail-card'));
    const dotsWrap = document.querySelector('.rail-dots');
    const pauseBtn = document.querySelector('.rail-pause');
    const rail = stage.closest('.rail');
    if (!cards.length) return;
    const n = cards.length;
    let active = Math.max(0, cards.findIndex(c => c.classList.contains('is-active')));
    let paused = reduceMotion;
    let hoverHold = false;
    let timer = null;
    const INTERVAL = 5200;

    const dots = cards.map((c, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'rail-dot';
      b.setAttribute('aria-label', 'Show ' + (c.querySelector('h3')?.textContent || 'item ' + (i + 1)));
      b.addEventListener('click', () => { setActive(i); restart(); });
      dotsWrap.appendChild(b);
      return b;
    });

    function setActive(i) {
      active = ((i % n) + n) % n;
      cards.forEach((card, idx) => {
        let off = idx - active;
        if (off > n / 2) off -= n;
        if (off < -n / 2) off += n;
        card.dataset.off = String(off);
        const abs = Math.abs(off);
        const visible = abs <= 2;
        card.style.transform =
          'translate(-50%,-50%) translateX(' + (off * (abs === 0 ? 0 : 62)) + '%) ' +
          'translateZ(' + (-abs * 170) + 'px) rotateY(' + (-off * 26) + 'deg) ' +
          'scale(' + (1 - abs * 0.055) + ')';
        card.style.opacity = visible ? String(1 - abs * 0.28) : '0';
        card.style.zIndex = String(20 - abs * 3);
        card.style.pointerEvents = visible ? 'auto' : 'none';
        card.style.filter = abs ? 'saturate(0.82) brightness(0.9)' : 'none';
        card.classList.toggle('is-active', idx === active);
        card.setAttribute('aria-hidden', visible ? 'false' : 'true');
        card.tabIndex = visible ? 0 : -1;
        if (idx === active) dots[idx].setAttribute('aria-current', 'true'); else dots[idx].removeAttribute('aria-current');
      });
    }

    cards.forEach((card, i) => {
      card.addEventListener('click', (e) => {
        // First click selects the card; clicking the selected card follows its link to the Logbook.
        if (i !== active) { e.preventDefault(); setActive(i); restart(); }
      });
      card.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') { e.preventDefault(); setActive(active + 1); restart(); cards[active].focus(); }
        if (e.key === 'ArrowLeft') { e.preventDefault(); setActive(active - 1); restart(); cards[active].focus(); }
      });
    });

    function tick() { if (!paused && !hoverHold && !document.hidden) setActive(active + 1); }
    function restart() { clearInterval(timer); if (!reduceMotion) timer = setInterval(tick, INTERVAL); }

    if (pauseBtn) {
      const iconPause = '<svg viewBox="0 0 14 14" aria-hidden="true"><rect x="2" y="1" width="3.4" height="12" rx="1"/><rect x="8.6" y="1" width="3.4" height="12" rx="1"/></svg>';
      const iconPlay = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 1.5 12 7l-9 5.5z"/></svg>';
      pauseBtn.innerHTML = paused ? iconPlay : iconPause;
      pauseBtn.setAttribute('aria-label', paused ? 'Play the selection rail' : 'Pause the selection rail');
      pauseBtn.addEventListener('click', () => {
        paused = !paused;
        pauseBtn.innerHTML = paused ? iconPlay : iconPause;
        pauseBtn.setAttribute('aria-label', paused ? 'Play the selection rail' : 'Pause the selection rail');
      });
    }
    if (rail) {
      rail.addEventListener('mouseenter', () => { hoverHold = true; });
      rail.addEventListener('mouseleave', () => { hoverHold = false; });
      rail.addEventListener('focusin', () => { hoverHold = true; });
      rail.addEventListener('focusout', () => { hoverHold = false; });
    }
    stage.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') { e.preventDefault(); setActive(active + 1); restart(); cards[active].focus(); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); setActive(active - 1); restart(); cards[active].focus(); }
    });

    setActive(active);
    restart();
  }
})();
