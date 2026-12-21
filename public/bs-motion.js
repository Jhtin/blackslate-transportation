/* ==========================================================================
   BlackSlate Transportation — 2026 Interactive Luxury Motion Engine
   Powered by GSAP 3.12 + ScrollTrigger + Lenis Smooth Scroll (Desktop Only)
   Theme: Matte Obsidian & Brushed Champagne Gold (#C8A96A / #E3CC9A)
   60fps GPU-only transforms · Full prefers-reduced-motion compliance
   ========================================================================== */
(() => {
  const prefersReducedMotion = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isFinePointer = () =>
    window.matchMedia && window.matchMedia('(min-width: 768px) and (pointer: fine)').matches;

  let lenisInstance = null;
  let lenisTickerFn = null;
  let lastMobileTabIdx = 0;
  const MOBILE_TAB_ORDER = { book: 0, rates: 1, info: 2 };

  // =========================================================================
  // 1. LENIS LUXURY INERTIAL SMOOTH SCROLL (Desktop Fine-Pointer Only)
  // =========================================================================
  function initLenisSmoothScroll() {
    if (prefersReducedMotion() || !isFinePointer() || !window.Lenis) return;
    if (lenisInstance) return;

    const lenis = new window.Lenis({
      duration: 1.05,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      wheelMultiplier: 0.94,
      syncTouch: false,
      touchMultiplier: 1.2,
    });
    lenisInstance = lenis;

    const gsap = window.gsap;
    const ST = window.ScrollTrigger;

    if (ST) {
      lenis.on('scroll', ST.update);
    }

    if (gsap) {
      lenisTickerFn = (time) => lenis.raf(time * 1000);
      gsap.ticker.add(lenisTickerFn);
      gsap.ticker.lagSmoothing(0);
    } else {
      const raf = (time) => {
        lenis.raf(time);
        requestAnimationFrame(raf);
      };
      requestAnimationFrame(raf);
    }

    // Intercept desktop same-page anchor links for silky scroll with sticky header offset
    document.addEventListener('click', (e) => {
      if (window.innerWidth < 768 || !lenisInstance) return;
      const a = e.target.closest('a[href^="#"]');
      if (!a) return;
      const href = a.getAttribute('href');
      if (!href || href === '#') {
        e.preventDefault();
        lenisInstance.scrollTo(0, { duration: 1.05 });
        return;
      }
      const target = document.querySelector(href);
      if (target) {
        e.preventDefault();
        lenisInstance.scrollTo(target, { offset: -76, duration: 1.05 });
      }
    });
  }

  function setSmoothScrollPaused(paused) {
    if (!lenisInstance) return;
    try {
      if (paused) lenisInstance.stop();
      else lenisInstance.start();
    } catch {
      // Ignore if Lenis is unavailable
    }
  }

  // =========================================================================
  // 2. AMBIENT NOCTURNAL CHAMPAGNE GOLD STARLIGHT CANVAS (Desktop Hero Only)
  //    Paused automatically when Hero scrolls off-screen (0% idle CPU)
  // =========================================================================
  function initHeroAmbientDust() {
    if (prefersReducedMotion() || window.innerWidth < 768) return;
    const host = document.getElementById('heroParallaxBg');
    if (!host || document.getElementById('heroAmbientCanvas')) return;

    const canvas = document.createElement('canvas');
    canvas.id = 'heroAmbientCanvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.className = 'absolute inset-0 w-full h-full pointer-events-none z-[1]';
    host.appendChild(canvas);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let visible = true;
    let rafId = null;

    const resize = () => {
      const rect = host.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });

    const MOTES = Array.from({ length: 22 }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.75 + Math.random() * 1.35,
      vx: (Math.random() - 0.5) * 0.14,
      vy: -0.08 - Math.random() * 0.16,
      phase: (i * 0.73) % (Math.PI * 2),
      speed: 0.008 + Math.random() * 0.012,
      warm: i % 3 === 0 ? '227, 204, 154' : '200, 169, 106',
    }));

    const draw = () => {
      if (!visible || document.hidden) {
        rafId = null;
        return;
      }
      ctx.clearRect(0, 0, width, height);
      for (const m of MOTES) {
        m.x += m.vx;
        m.y += m.vy;
        m.phase += m.speed;
        if (m.y < -10) {
          m.y = height + 10;
          m.x = Math.random() * width;
        }
        if (m.x < -10) m.x = width + 10;
        if (m.x > width + 10) m.x = -10;

        const alpha = 0.12 + (Math.sin(m.phase) * 0.5 + 0.5) * 0.24;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${m.warm}, ${alpha.toFixed(3)})`;
        ctx.fill();
      }
      rafId = requestAnimationFrame(draw);
    };

    const start = () => {
      if (!rafId && visible && !document.hidden) rafId = requestAnimationFrame(draw);
    };

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(
        (entries) => {
          visible = Boolean(entries[0]?.isIntersecting);
          if (visible) start();
        },
        { threshold: 0.05 }
      );
      io.observe(host);
    }
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && visible) start();
    });
    start();
  }

  // =========================================================================
  // 3. INTERACTIVE MAGNETIC PRIMARY CTAs (Desktop Fine-Pointer Only)
  // =========================================================================
  function bindMagneticButtons(root = document) {
    if (prefersReducedMotion() || !isFinePointer() || !window.gsap) return;
    const gsap = window.gsap;

    root.querySelectorAll('[data-magnetic]').forEach((el) => {
      if (el.dataset.bsMagBound === '1') return;
      el.dataset.bsMagBound = '1';

      const strength = Math.min(8, Math.max(2, Number(el.dataset.magnetic) || 4.5));
      const xTo = gsap.quickTo(el, 'x', { duration: 0.42, ease: 'power3.out' });
      const yTo = gsap.quickTo(el, 'y', { duration: 0.42, ease: 'power3.out' });

      el.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse') return;
        const rect = el.getBoundingClientRect();
        const relX = (e.clientX - rect.left) / rect.width - 0.5;
        const relY = (e.clientY - rect.top) / rect.height - 0.5;
        xTo(relX * strength * 2);
        yTo(relY * strength * 2);
      });

      el.addEventListener('pointerleave', () => {
        gsap.to(el, {
          x: 0,
          y: 0,
          duration: 0.65,
          ease: 'elastic.out(1, 0.48)',
          overwrite: 'auto',
          clearProps: 'transform',
        });
      });
    });
  }

  // =========================================================================
  // 4. LUXURY SHOWROOM 3D TILT + SPECULAR GLINT ON VEHICLE FRAMES (Desktop)
  // =========================================================================
  function bindVehicleTilt(root = document) {
    if (prefersReducedMotion() || !isFinePointer() || !window.gsap) return;
    const gsap = window.gsap;

    root.querySelectorAll('[data-tilt-frame]').forEach((frame) => {
      if (frame.dataset.bsTiltBound === '1') return;
      frame.dataset.bsTiltBound = '1';

      let sheen = frame.querySelector('.bs-tilt-sheen');
      if (!sheen) {
        sheen = document.createElement('div');
        sheen.className = 'bs-tilt-sheen pointer-events-none absolute inset-0 z-[5] opacity-0 transition-opacity duration-300';
        frame.appendChild(sheen);
      }

      gsap.set(frame, { transformPerspective: 1100, transformStyle: 'preserve-3d' });
      const rxTo = gsap.quickTo(frame, 'rotationX', { duration: 0.52, ease: 'power3.out' });
      const ryTo = gsap.quickTo(frame, 'rotationY', { duration: 0.52, ease: 'power3.out' });

      frame.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse') return;
        const r = frame.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width;
        const py = (e.clientY - r.top) / r.height;
        rxTo((0.5 - py) * 4.4);
        ryTo((px - 0.5) * 4.8);
        sheen.style.opacity = '1';
        sheen.style.background = `linear-gradient(${105 + (px - 0.5) * 35}deg, transparent 22%, rgba(227, 204, 154, 0.11) ${Math.round(px * 100)}%, transparent 78%)`;
      });

      frame.addEventListener('pointerleave', () => {
        sheen.style.opacity = '0';
        gsap.to(frame, {
          rotationX: 0,
          rotationY: 0,
          duration: 0.72,
          ease: 'power3.out',
          overwrite: 'auto',
        });
      });
    });
  }

  // =========================================================================
  // 5. MASKED EDITORIAL HEADLINE REVEAL & STAGGERED SCROLL CHOREOGRAPHY
  // =========================================================================
  function initScrollChoreography() {
    if (prefersReducedMotion() || !window.gsap || !window.ScrollTrigger) return;
    if (window.innerWidth < 768) return;

    const gsap = window.gsap;
    const ST = window.ScrollTrigger;

    // Masked Editorial Headline Unveil on Desktop Section Headings
    document.querySelectorAll('section h2').forEach((h2) => {
      if (h2.dataset.bsHeadlineBound === '1' || h2.closest('[data-m-tab="book"] .md\\:hidden')) return;
      h2.dataset.bsHeadlineBound = '1';
      gsap.fromTo(
        h2,
        { clipPath: 'inset(0 0 100% 0)', y: 18, opacity: 0 },
        {
          clipPath: 'inset(0 0 0% 0)',
          y: 0,
          opacity: 1,
          duration: 0.82,
          ease: 'power3.out',
          clearProps: 'clipPath,transform,opacity',
          scrollTrigger: { trigger: h2, start: 'top 90%', once: true },
        }
      );
    });

    // Staggered Flat BNA Zone Rows (binds dynamically once rendered)
    const bindListStagger = (containerId, childSel, fromVars) => {
      const wrap = document.getElementById(containerId);
      if (!wrap || wrap.dataset.bsStaggerBound === '1') return;
      const items = wrap.querySelectorAll(childSel);
      if (!items.length) return;
      wrap.dataset.bsStaggerBound = '1';
      gsap.fromTo(items, fromVars, {
        x: 0,
        y: 0,
        opacity: 1,
        duration: 0.56,
        stagger: 0.06,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
        scrollTrigger: { trigger: wrap, start: 'top 88%', once: true },
      });
    };

    bindListStagger('ratesZonesTable', 'button', { x: -14, opacity: 0 });
    bindListStagger('regionalDestinationsGrid', '.dest-pill', { y: 18, opacity: 0 });

    // Re-bind after async /api/config renders Fleet & Flat Zones
    const fleetWrap = document.getElementById('fleetContainer');
    if (fleetWrap) {
      const mo = new MutationObserver(() => {
        const imgFrame = fleetWrap.querySelector('#fleetMainImg')?.parentElement;
        if (imgFrame) imgFrame.setAttribute('data-tilt-frame', '1');
        const cta = fleetWrap.querySelector('a[href="#reserve"]');
        if (cta) cta.setAttribute('data-magnetic', '4.5');
        bindVehicleTilt(fleetWrap);
        bindMagneticButtons(fleetWrap);
        ST.refresh();
      });
      mo.observe(fleetWrap, { childList: true, subtree: true });
    }

    const zonesWrap = document.getElementById('ratesZonesTable');
    if (zonesWrap) {
      const mo = new MutationObserver(() => {
        bindListStagger('ratesZonesTable', 'button', { x: -14, opacity: 0 });
      });
      mo.observe(zonesWrap, { childList: true });
    }
  }

  // =========================================================================
  // 6. SMOOTH GSAP FAQ <details> ACCORDION (Phone & Desktop)
  // =========================================================================
  function initSmoothFaq() {
    const detailsList = document.querySelectorAll('#faq details');
    if (!detailsList.length) return;

    detailsList.forEach((det) => {
      if (det.dataset.bsFaqBound === '1') return;
      det.dataset.bsFaqBound = '1';
      const summary = det.querySelector('summary');
      const content = det.querySelector('p');
      if (!summary || !content) return;

      summary.addEventListener('click', (e) => {
        if (!window.gsap || prefersReducedMotion()) return;
        e.preventDefault();
        const gsap = window.gsap;
        const isOpen = det.hasAttribute('open');

        if (isOpen) {
          gsap.to(content, {
            height: 0,
            opacity: 0,
            paddingBottom: 0,
            duration: 0.26,
            ease: 'power2.inOut',
            onComplete: () => {
              det.removeAttribute('open');
              gsap.set(content, { clearProps: 'height,opacity,paddingBottom,overflow' });
            },
          });
        } else {
          // Close sibling FAQs smoothly for a calm luxury accordion
          detailsList.forEach((other) => {
            if (other !== det && other.hasAttribute('open')) {
              const oc = other.querySelector('p');
              if (oc) {
                gsap.to(oc, {
                  height: 0,
                  opacity: 0,
                  paddingBottom: 0,
                  duration: 0.22,
                  ease: 'power2.inOut',
                  onComplete: () => {
                    other.removeAttribute('open');
                    gsap.set(oc, { clearProps: 'height,opacity,paddingBottom,overflow' });
                  },
                });
              } else {
                other.removeAttribute('open');
              }
            }
          });

          det.setAttribute('open', '');
          gsap.fromTo(
            content,
            { height: 0, opacity: 0, overflow: 'hidden' },
            {
              height: 'auto',
              opacity: 1,
              duration: 0.34,
              ease: 'power2.out',
              clearProps: 'height,opacity,overflow',
            }
          );
        }
      });
    });
  }

  // =========================================================================
  // 7. MODAL CHOREOGRAPHY + AUTO LENIS PAUSE/RESUME
  // =========================================================================
  function initModalChoreography() {
    const modalIds = ['mapModal', 'dtPickerModal'];
    const updatePause = () => {
      const anyOpen = modalIds.some((id) => {
        const el = document.getElementById(id);
        return el && !el.classList.contains('hidden');
      });
      setSmoothScrollPaused(anyOpen);
    };

    modalIds.forEach((id) => {
      const modal = document.getElementById(id);
      if (!modal || modal.dataset.bsModalMotionBound === '1') return;
      modal.dataset.bsModalMotionBound = '1';

      let wasHidden = modal.classList.contains('hidden');
      const mo = new MutationObserver(() => {
        const isHidden = modal.classList.contains('hidden');
        if (isHidden === wasHidden) return;
        wasHidden = isHidden;
        updatePause();

        if (!isHidden && window.gsap && !prefersReducedMotion()) {
          const sheet = modal.querySelector('.bs-modal-sheet');
          const isPhone = window.innerWidth < 768;
          window.gsap.fromTo(
            modal,
            { opacity: 0 },
            { opacity: 1, duration: 0.22, ease: 'power2.out', clearProps: 'opacity' }
          );
          if (sheet) {
            window.gsap.fromTo(
              sheet,
              isPhone ? { y: 40, opacity: 0.8 } : { y: 16, scale: 0.965, opacity: 0 },
              {
                y: 0,
                scale: 1,
                opacity: 1,
                duration: isPhone ? 0.38 : 0.32,
                ease: 'power3.out',
                clearProps: 'transform,opacity',
              }
            );
          }
        }
      });
      mo.observe(modal, { attributes: true, attributeFilter: ['class'] });
    });
  }

  // =========================================================================
  // 8. PUBLIC MICRO-INTERACTION HOOKS (Called from app.js)
  // =========================================================================
  function animateDigitRoll(el, direction = 1) {
    if (!el || !window.gsap || prefersReducedMotion()) return;
    const fromY = direction >= 0 ? 11 : -11;
    window.gsap.fromTo(
      el,
      { y: fromY, opacity: 0.35, scale: 0.92 },
      { y: 0, opacity: 1, scale: 1, duration: 0.26, ease: 'back.out(2)', clearProps: 'transform,opacity' }
    );
  }

  function animateMobileTab(tabName) {
    const nextIdx = MOBILE_TAB_ORDER[tabName] ?? 0;
    const dir = nextIdx >= lastMobileTabIdx ? 1 : -1;
    lastMobileTabIdx = nextIdx;
    if (!window.gsap || prefersReducedMotion() || window.innerWidth >= 768) return;

    const gsap = window.gsap;
    const activeSections = document.querySelectorAll(`[data-m-tab="${tabName}"]`);
    if (activeSections.length) {
      gsap.fromTo(
        activeSections,
        { x: dir * 16, opacity: 0.6 },
        { x: 0, opacity: 1, duration: 0.3, ease: 'power3.out', clearProps: 'transform,opacity' }
      );
    }

    const activeBtn = document.querySelector(`[data-m-tab-btn="${tabName}"]`);
    if (activeBtn) {
      gsap.fromTo(
        activeBtn,
        { scale: 0.9 },
        { scale: 1, duration: 0.34, ease: 'back.out(2.2)', clearProps: 'transform' }
      );
    }
  }

  // =========================================================================
  // BOOTSTRAP
  // =========================================================================
  function boot() {
    initLenisSmoothScroll();
    initHeroAmbientDust();
    bindMagneticButtons(document);
    bindVehicleTilt(document);
    initScrollChoreography();
    initSmoothFaq();
    initModalChoreography();
  }

  window.BlackSlateMotion = {
    animateDigitRoll,
    animateMobileTab,
    setSmoothScrollPaused,
    bindMagneticButtons,
    bindVehicleTilt,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
