/* ==========================================================================
   BlackSlate Transportation — Shared Executive UI Components (bs-ui.js)
   Reusable across Customer (/), Reservation Lookup (/track), and Admin (/admin)
   ========================================================================== */
(() => {
  const selectRegistry = [];
  let globalListenersBound = false;
  let spotlightBound = false;

  function escHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function closeSelects(exceptWrap = null) {
    selectRegistry.forEach((entry) => {
      if (entry.wrap !== exceptWrap) {
        entry.menu.classList.add('hidden');
        entry.trigger.setAttribute('aria-expanded', 'false');
        entry.chevron.classList.remove('rotate-180');
        entry.trigger.classList.remove('border-gold');
      }
    });
  }

  function renderSelectState(entry) {
    const { select, labelEl, menu } = entry;
    const opts = Array.from(select.options);
    const selectedOpt = opts[select.selectedIndex] || opts[0];
    labelEl.textContent = selectedOpt ? selectedOpt.textContent : 'Select...';

    menu.innerHTML = opts
      .map((opt) => {
        const isSel = opt.value === select.value;
        if (opt.disabled) {
          return `<button type="button" disabled class="w-full px-3.5 py-2.5 text-left text-xs sm:text-[13px] text-slate-600 cursor-not-allowed flex items-center justify-between gap-2">
            <span class="truncate">${escHtml(opt.textContent)}</span>
          </button>`;
        }
        if (isSel) {
          return `<button type="button" data-opt-val="${escHtml(opt.value)}" class="bs-opt-btn w-full px-3.5 py-2.5 text-left text-xs sm:text-[13px] bg-gold/[0.14] border-l-2 border-l-gold text-gold-light font-semibold flex items-center justify-between gap-2 transition">
            <span class="truncate">${escHtml(opt.textContent)}</span>
            <svg class="w-3.5 h-3.5 text-gold-light shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
          </button>`;
        }
        return `<button type="button" data-opt-val="${escHtml(opt.value)}" class="bs-opt-btn w-full px-3.5 py-2.5 text-left text-xs sm:text-[13px] text-slate-200 hover:bg-white/[0.06] hover:text-white border-l-2 border-l-transparent hover:border-l-gold/50 font-normal flex items-center justify-between gap-2 transition">
          <span class="truncate">${escHtml(opt.textContent)}</span>
        </button>`;
      })
      .join('');

    menu.querySelectorAll('.bs-opt-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const val = btn.dataset.optVal;
        if (select.value !== val) {
          select.value = val;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }
        renderSelectState(entry);
        closeSelects();
      });
    });
  }

  function syncSelects() {
    selectRegistry.forEach((entry) => renderSelectState(entry));
  }

  function enhanceSelects(root = document, opts = {}) {
    const compact = Boolean(opts.compact);
    root.querySelectorAll('select').forEach((select) => {
      if (select.dataset.bsEnhanced === '1' || select.dataset.bsNative === '1') return;
      select.dataset.bsEnhanced = '1';

      const isHero = Boolean(select.closest('#heroQuickForm'));
      const isCompact = compact || Boolean(select.closest('#manualBookingForm, #addVoucherForm'));

      const wrap = document.createElement('div');
      wrap.className = 'bs-select-wrap w-full';
      select.parentNode.insertBefore(wrap, select);
      wrap.appendChild(select);

      select.className = 'sr-only';
      select.tabIndex = -1;

      const trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.setAttribute('aria-haspopup', 'listbox');
      trigger.setAttribute('aria-expanded', 'false');
      trigger.dataset.bsSelectFor = select.id || '';
      trigger.className = isHero
        ? 'w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-graphite border border-white/15 hover:border-gold/60 text-sm font-medium text-white focus:outline-none focus:border-gold transition flex items-center justify-between gap-2 text-left'
        : isCompact
        ? 'w-full min-h-[40px] px-3.5 py-2.5 rounded-xl bg-obsidian border border-white/15 hover:border-gold/60 text-xs font-medium text-white focus:outline-none focus:border-gold transition flex items-center justify-between gap-2 text-left'
        : 'w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#0B0E15] border border-white/15 hover:border-gold/60 text-sm font-medium text-white focus:outline-none focus:border-gold transition flex items-center justify-between gap-2 text-left';

      const labelEl = document.createElement('span');
      labelEl.className = 'truncate';

      const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      chevron.setAttribute('class', 'w-4 h-4 text-gold-light shrink-0 transition-transform duration-200');
      chevron.setAttribute('viewBox', '0 0 24 24');
      chevron.setAttribute('fill', 'none');
      chevron.setAttribute('stroke', 'currentColor');
      chevron.setAttribute('stroke-width', '2');
      chevron.setAttribute('stroke-linecap', 'round');
      chevron.setAttribute('stroke-linejoin', 'round');
      chevron.innerHTML = '<polyline points="6 9 12 15 18 9"/>';

      trigger.appendChild(labelEl);
      trigger.appendChild(chevron);
      wrap.appendChild(trigger);

      const menu = document.createElement('div');
      menu.setAttribute('role', 'listbox');
      menu.className =
        'bs-select-menu bs-dark-scroll hidden absolute left-0 right-0 z-[80] bg-obsidian text-white border border-gold/35 rounded-2xl shadow-[0_22px_55px_rgba(9,11,16,0.55)] py-1.5 max-h-64 overflow-y-auto divide-y divide-white/[0.06]';
      wrap.appendChild(menu);

      const entry = { select, wrap, trigger, labelEl, chevron, menu };
      selectRegistry.push(entry);

      trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = !menu.classList.contains('hidden');
        closeSelects();
        if (!isOpen) {
          renderSelectState(entry);
          const rect = trigger.getBoundingClientRect();
          const openUpward = rect.bottom + 240 > window.innerHeight && rect.top > 240;
          menu.classList.toggle('bottom-full', openUpward);
          menu.classList.toggle('mb-1.5', openUpward);
          menu.classList.toggle('top-full', !openUpward);
          menu.classList.toggle('mt-1.5', !openUpward);

          menu.classList.remove('hidden');
          trigger.setAttribute('aria-expanded', 'true');
          chevron.classList.add('rotate-180');
          trigger.classList.add('border-gold');
        }
      });

      select.addEventListener('change', () => renderSelectState(entry));

      const mo = new MutationObserver(() => renderSelectState(entry));
      mo.observe(select, { childList: true, subtree: true });

      renderSelectState(entry);
    });

    if (!globalListenersBound) {
      globalListenersBound = true;
      document.addEventListener('click', () => closeSelects());
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeSelects();
      });
    }
  }

  function initSpotlight() {
    if (spotlightBound) return;
    spotlightBound = true;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion || !window.matchMedia('(pointer: fine)').matches) return;
    document.addEventListener(
      'pointermove',
      (e) => {
        const card = e.target?.closest?.('.bs-elev-card, .bs-elev-luxe');
        if (!card) return;
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${(e.clientX - rect.left).toFixed(1)}px`);
        card.style.setProperty('--my', `${(e.clientY - rect.top).toFixed(1)}px`);
      },
      { passive: true }
    );
  }

  function animateNumber(el, targetVal, formatter) {
    if (!el) return;
    const end = Number(targetVal || 0);
    const fmt = formatter || ((n) => '$' + Number(n || 0).toFixed(2));
    const prev = Number(el.dataset.bsNumVal);
    el.dataset.bsNumVal = String(end);

    if (!Number.isFinite(prev) || prev === end || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.textContent = fmt(end);
      return;
    }

    el.classList.remove('bs-fare-pulse');
    void el.offsetWidth;
    el.classList.add('bs-fare-pulse');

    const startTime = performance.now();
    const duration = 340;
    const tick = (now) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = fmt(prev + (end - prev) * eased);
      if (t < 1) requestAnimationFrame(tick);
      else el.textContent = fmt(end);
    };
    requestAnimationFrame(tick);
  }

  window.BlackSlateUI = {
    enhanceSelects,
    syncSelects,
    closeSelects,
    initSpotlight,
    animateNumber,
  };
})();
