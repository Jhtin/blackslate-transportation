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
    const { select, trigger, labelEl, menu } = entry;
    const opts = Array.from(select.options);
    const selectedOpt = opts[select.selectedIndex] || opts[0];
    const selectedText = selectedOpt ? selectedOpt.textContent : 'Select...';
    labelEl.textContent = selectedText;
    trigger.title = selectedText;

    menu.innerHTML = opts
      .map((opt) => {
        const isSel = opt.value === select.value;
        if (opt.disabled) {
          return `<button type="button" disabled class="w-full px-3.5 py-2.5 text-left text-xs sm:text-[13px] text-slate-600 cursor-not-allowed flex items-center justify-between gap-3">
            <span class="leading-snug whitespace-normal break-words">${escHtml(opt.textContent)}</span>
          </button>`;
        }
        if (isSel) {
          return `<button type="button" data-opt-val="${escHtml(opt.value)}" class="bs-opt-btn w-full px-3.5 py-2.5 text-left text-xs sm:text-[13px] bg-gold/[0.14] border-l-2 border-l-gold text-gold-light font-semibold flex items-center justify-between gap-3 transition">
            <span class="leading-snug whitespace-normal break-words">${escHtml(opt.textContent)}</span>
            <svg class="w-3.5 h-3.5 text-gold-light shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
          </button>`;
        }
        return `<button type="button" data-opt-val="${escHtml(opt.value)}" class="bs-opt-btn w-full px-3.5 py-2.5 text-left text-xs sm:text-[13px] text-slate-200 hover:bg-white/[0.06] hover:text-white border-l-2 border-l-transparent hover:border-l-gold/50 font-normal flex items-center justify-between gap-3 transition">
          <span class="leading-snug whitespace-normal break-words">${escHtml(opt.textContent)}</span>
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
      if (select.dataset.bsEnhanced === '1' || select.dataset.bsNative === '1' || select.classList.contains('sr-only')) return;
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
        'bs-select-menu bs-dark-scroll hidden absolute left-0 min-w-full w-max max-w-[min(calc(100vw-2rem),26rem)] z-[80] bg-[#12151C] text-white border border-white/[0.12] rounded-2xl shadow-[0_24px_60px_rgba(0,0,0,0.68)] py-1.5 max-h-64 overflow-y-auto divide-y divide-white/[0.06]';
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

          // Default left-aligned, then flip right-aligned if menu would overflow viewport
          menu.classList.add('left-0');
          menu.classList.remove('right-0');
          menu.classList.remove('hidden');
          const menuRect = menu.getBoundingClientRect();
          if (menuRect.right > window.innerWidth - 12 && rect.right - menuRect.width >= 12) {
            menu.classList.remove('left-0');
            menu.classList.add('right-0');
          }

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
    // Disabled per executive preference (keeps static sculptural dark shadows clean)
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

  // =========================================================================
  // REUSABLE EXECUTIVE TABLE SORTER & PAGINATION ENGINE
  // =========================================================================
  function sortItems(items, sortKey, sortDir, accessors = {}) {
    const arr = Array.isArray(items) ? [...items] : [];
    if (!sortKey) return arr;
    const dir = sortDir === 'desc' ? -1 : 1;
    const spec = accessors[sortKey];
    const getter = typeof spec === 'function' ? spec : spec?.get || ((row) => row?.[sortKey]);
    const type = (typeof spec === 'object' && spec?.type) || 'auto';

    return arr.sort((a, b) => {
      const va = getter(a);
      const vb = getter(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;

      if (type === 'number' || (type === 'auto' && typeof va === 'number' && typeof vb === 'number')) {
        return (Number(va) - Number(vb)) * dir;
      }
      if (type === 'date') {
        const ta = new Date(va).getTime() || 0;
        const tb = new Date(vb).getTime() || 0;
        return (ta - tb) * dir;
      }
      return String(va).localeCompare(String(vb), undefined, { numeric: true, sensitivity: 'base' }) * dir;
    });
  }

  function sortHeaderHtml({ key, label, activeKey, activeDir, align = 'left', className = '' }) {
    const isActive = activeKey === key;
    const icon = isActive
      ? activeDir === 'asc'
        ? '<svg class="w-3 h-3 text-gold-light shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>'
        : '<svg class="w-3 h-3 text-gold-light shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>'
      : '<svg class="w-3 h-3 text-slate-600 group-hover:text-gold/70 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/></svg>';
    const alignCls = align === 'right' ? 'text-right justify-end' : 'text-left justify-start';
    return `<th data-bs-sort="${escHtml(key)}" aria-sort="${isActive ? (activeDir === 'asc' ? 'ascending' : 'descending') : 'none'}" class="bs-sort-th group py-2.5 pr-3 ${isActive ? 'is-sorted' : ''} ${align === 'right' ? 'text-right' : ''} ${className}">
      <span class="inline-flex items-center gap-1 ${alignCls}">${escHtml(label)}${icon}</span>
    </th>`;
  }

  function bindSortHeaders(rootEl, stateObj, onChange) {
    if (!rootEl || !stateObj) return;
    rootEl.querySelectorAll('[data-bs-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.dataset.bsSort;
        if (stateObj.key === key) {
          stateObj.dir = stateObj.dir === 'asc' ? 'desc' : 'asc';
        } else {
          stateObj.key = key;
          stateObj.dir = th.dataset.bsDefaultDir || 'asc';
        }
        onChange(stateObj);
      });
    });
  }

  function paginateItems(items, page = 1, pageSize = 10) {
    const totalItems = Array.isArray(items) ? items.length : 0;
    const size = Math.max(1, Number(pageSize) || 10);
    const totalPages = Math.max(1, Math.ceil(totalItems / size));
    const currentPage = Math.min(totalPages, Math.max(1, Number(page) || 1));
    const startIdx = (currentPage - 1) * size;
    const endIdx = Math.min(totalItems, startIdx + size);
    return {
      slice: (items || []).slice(startIdx, endIdx),
      totalItems,
      totalPages,
      page: currentPage,
      pageSize: size,
      startItem: totalItems === 0 ? 0 : startIdx + 1,
      endItem: endIdx,
    };
  }

  function renderPagination(containerEl, opts = {}) {
    if (!containerEl) return;
    const {
      totalItems = 0,
      page = 1,
      pageSize = 10,
      pageSizes = [10, 25, 50],
      hideWhenSinglePage = false,
      onChange,
    } = opts;

    const size = Math.max(1, Number(pageSize) || 10);
    const totalPages = Math.max(1, Math.ceil(totalItems / size));
    const cur = Math.min(totalPages, Math.max(1, Number(page) || 1));

    if (totalItems === 0 || (hideWhenSinglePage && totalPages <= 1)) {
      containerEl.innerHTML = '';
      containerEl.classList.add('hidden');
      return;
    }

    containerEl.classList.remove('hidden');
    const startItem = (cur - 1) * size + 1;
    const endItem = Math.min(totalItems, cur * size);

    // Build compact page button list with ellipsis
    const pages = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (cur > 3) pages.push('…');
      for (let i = Math.max(2, cur - 1); i <= Math.min(totalPages - 1, cur + 1); i++) {
        pages.push(i);
      }
      if (cur < totalPages - 2) pages.push('…');
      pages.push(totalPages);
    }

    const pageBtns = pages
      .map((p) => {
        if (p === '…') return '<span class="px-1 text-slate-600">…</span>';
        const active = p === cur;
        return `<button type="button" data-bs-page="${p}" class="min-w-[28px] h-7 px-2 rounded-lg text-[11px] font-semibold tabular-nums transition ${
          active
            ? 'bg-gold text-obsidian shadow-sm'
            : 'bg-obsidian border border-white/10 text-slate-300 hover:border-gold/50 hover:text-white'
        }">${p}</button>`;
      })
      .join('');

    const sizeSelector =
      Array.isArray(pageSizes) && pageSizes.length > 1
        ? `<div class="inline-flex items-center gap-1 ml-1">
            ${pageSizes
              .map(
                (sz) =>
                  `<button type="button" data-bs-size="${sz}" class="h-7 px-2 rounded-lg text-[10px] font-semibold tabular-nums transition ${
                    sz === size
                      ? 'bg-gold/15 border border-gold/45 text-gold-light'
                      : 'bg-obsidian border border-white/10 text-slate-400 hover:text-white'
                  }">${sz}/pg</button>`
              )
              .join('')}
          </div>`
        : '';

    containerEl.className =
      'flex flex-wrap items-center justify-between gap-2.5 pt-3.5 mt-3 border-t border-white/10 text-[11px] text-slate-400';
    containerEl.innerHTML = `
      <span class="tabular-nums">Showing <strong class="text-slate-200">${startItem}–${endItem}</strong> of <strong class="text-slate-200">${totalItems}</strong></span>
      <div class="flex flex-wrap items-center gap-1.5">
        <button type="button" data-bs-page="${cur - 1}" ${cur <= 1 ? 'disabled' : ''} title="Previous Page" aria-label="Previous Page" class="w-7 h-7 rounded-lg bg-obsidian border border-white/10 text-slate-300 hover:border-gold/50 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center transition">
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
        </button>
        ${pageBtns}
        <button type="button" data-bs-page="${cur + 1}" ${cur >= totalPages ? 'disabled' : ''} title="Next Page" aria-label="Next Page" class="w-7 h-7 rounded-lg bg-obsidian border border-white/10 text-slate-300 hover:border-gold/50 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center transition">
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
        </button>
        ${sizeSelector}
      </div>`;

    containerEl.querySelectorAll('[data-bs-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextP = Number(btn.dataset.bsPage);
        if (nextP >= 1 && nextP <= totalPages && nextP !== cur && typeof onChange === 'function') {
          onChange({ page: nextP, pageSize: size });
        }
      });
    });

    containerEl.querySelectorAll('[data-bs-size]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextSz = Number(btn.dataset.bsSize);
        if (nextSz > 0 && nextSz !== size && typeof onChange === 'function') {
          onChange({ page: 1, pageSize: nextSz });
        }
      });
    });
  }

  // ========================================================================
  // REUSABLE LUCIDE STROKE ICON & EXECUTIVE ACTION BUTTON SYSTEM
  // ========================================================================
  const LUCIDE_PATHS = {
    map: '<polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" x2="9" y1="3" y2="18"/><line x1="15" x2="15" y1="6" y2="21"/>',
    sliders: '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    checkCircle: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
    pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>',
    eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/>',
    power: '<path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" x2="12" y1="2" y2="12"/>',
    pause: '<rect width="4" height="16" x="6" y="4"/><rect width="4" height="16" x="14" y="4"/>',
    play: '<polygon points="5 3 19 12 5 21 5 3"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    briefcase: '<rect width="20" height="14" x="2" y="7" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
    car: '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
    plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
    message: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
    navigation: '<polygon points="3 11 22 2 13 21 11 13 3 11"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    calendar: '<rect width="18" height="18" x="3" y="4" rx="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
    ban: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
    repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  };

  function icon(name, cls = 'w-3.5 h-3.5 shrink-0') {
    const body = LUCIDE_PATHS[name] || LUCIDE_PATHS.check;
    return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  const ACTION_VARIANTS = {
    gold: 'bg-gold hover:bg-gold-light text-obsidian font-semibold shadow-sm shadow-gold/15',
    goldOutline: 'bg-gold/15 hover:bg-gold/25 border border-gold/40 text-gold-light font-semibold',
    neutral: 'bg-obsidian hover:bg-white/[0.06] border border-white/15 hover:border-gold/50 text-slate-200 hover:text-white font-medium',
    emerald: 'bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-300 font-semibold',
    blue: 'bg-blue-500/15 hover:bg-blue-500/25 border border-blue-400/35 text-blue-300 font-semibold',
    danger: 'bg-red-500/10 hover:bg-red-500/20 border border-red-400/30 text-red-300 font-medium',
  };

  function actionBtn({
    icon: iconName,
    label = '',
    title = '',
    variant = 'neutral',
    size = 'sm',
    type = 'button',
    attrs = '',
    extraCls = '',
  }) {
    const vCls = ACTION_VARIANTS[variant] || ACTION_VARIANTS.neutral;
    const isIconOnly = size === 'icon' || !label;
    const sCls = isIconOnly
      ? 'w-8 h-8 rounded-lg justify-center'
      : size === 'md'
      ? 'min-h-[38px] px-3.5 py-2 rounded-xl gap-1.5 text-xs'
      : 'min-h-[32px] px-2.5 py-1.5 rounded-lg gap-1.5 text-[11px]';
    const tip = escHtml(title || label);
    const labelHtml = !isIconOnly && label ? `<span>${escHtml(label)}</span>` : '';
    return `<button type="${type}" ${attrs} title="${tip}" aria-label="${tip}" class="inline-flex items-center ${sCls} ${vCls} transition shrink-0 ${extraCls}">${icon(iconName, isIconOnly ? 'w-3.5 h-3.5' : 'w-3.5 h-3.5 shrink-0')}${labelHtml}</button>`;
  }

  // =========================================================================
  // NASHVILLE CENTRAL TIME (America/Chicago) AUTHORITATIVE TIMEZONE HELPERS
  // Ensures riders & dispatchers in any timezone schedule strictly in Nashville CT
  // =========================================================================
  const NASHVILLE_TZ = 'America/Chicago';

  function getTzOffsetMinutes(date, timeZone = NASHVILLE_TZ) {
    try {
      const fmt = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      });
      const parts = {};
      fmt.formatToParts(date).forEach((p) => {
        if (p.type !== 'literal') parts[p.type] = Number(p.value);
      });
      const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute, parts.second);
      return Math.round((asUtc - date.getTime()) / 60000);
    } catch {
      return -date.getTimezoneOffset();
    }
  }

  function nashvillePartsToMs(y, mo, d, h = 0, mi = 0) {
    const utcGuess = Date.UTC(y, mo - 1, d, h, mi, 0);
    let off = getTzOffsetMinutes(new Date(utcGuess), NASHVILLE_TZ);
    let utcMs = utcGuess - off * 60000;
    const off2 = getTzOffsetMinutes(new Date(utcMs), NASHVILLE_TZ);
    if (off2 !== off) utcMs = utcGuess - off2 * 60000;
    return utcMs;
  }

  function nashvilleToMs(wallStr) {
    const m = String(wallStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    if (!m) {
      const parsed = new Date(wallStr).getTime();
      return Number.isFinite(parsed) ? parsed : Number.NaN;
    }
    return nashvillePartsToMs(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]));
  }

  function nashvilleToIso(wallStr) {
    const ms = nashvilleToMs(wallStr);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
  }

  function isoToNashvilleWall(isoOrDate) {
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (Number.isNaN(d.getTime())) return '';
    try {
      const fmt = new Intl.DateTimeFormat('en-US', {
        timeZone: NASHVILLE_TZ,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      });
      const p = {};
      fmt.formatToParts(d).forEach((x) => {
        if (x.type !== 'literal') p[x.type] = x.value;
      });
      const hh = String(Number(p.hour) % 24).padStart(2, '0');
      return `${p.year}-${p.month}-${p.day}T${hh}:${p.minute}`;
    } catch {
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }
  }

  function formatNashville(isoOrDate, opts = {}) {
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (Number.isNaN(d.getTime())) return '';
    try {
      return d.toLocaleString('en-US', { timeZone: NASHVILLE_TZ, ...opts });
    } catch {
      return d.toLocaleString([], opts);
    }
  }

  // Universal Champagne Gold Click / Tap Shine (Desktop Click + Phone Tap)
  function initGoldClickShine() {
    if (window.__bsGoldShineBound) return;
    window.__bsGoldShineBound = true;
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const target = e.target.closest('.btn-gold-sheen, .bs-gold-shine, .pick-zone-pill, .dest-pill, #swapAddressesBtn, .open-map-btn');
        if (!target || target.disabled) return;

        // Trigger fresh diagonal gold glint sweep
        target.classList.remove('bs-glint-click');
        void target.offsetWidth;
        target.classList.add('bs-glint-click');
        clearTimeout(target.__bsGlintTimer);
        target.__bsGlintTimer = setTimeout(() => target.classList.remove('bs-glint-click'), 620);

        // Spawn crisp point-of-contact gold shine pulse
        const rect = target.getBoundingClientRect();
        const x = Number.isFinite(e.clientX) && e.clientX > 0 ? e.clientX - rect.left : rect.width / 2;
        const y = Number.isFinite(e.clientY) && e.clientY > 0 ? e.clientY - rect.top : rect.height / 2;
        const ripple = document.createElement('span');
        ripple.className = 'bs-shine-ripple';
        ripple.style.left = `${x}px`;
        ripple.style.top = `${y}px`;
        target.appendChild(ripple);
        setTimeout(() => ripple.remove(), 600);
      },
      { passive: true }
    );
  }
  initGoldClickShine();

  // Smooth Desktop Mouse-Wheel Step + Click-Drag Spin for iOS Time Drums
  function bindWheelMouseControls(col, { itemHeight = 44, maxIndex = 0, getIndex, setIndex }) {
    if (!col || col.dataset.bsWheelMouseBound === '1') return;
    col.dataset.bsWheelMouseBound = '1';
    col.setAttribute('data-lenis-prevent', '');

    let wheelAccum = 0;
    let lastWheelStep = 0;
    col.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        const deltaPx =
          e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * itemHeight : e.deltaY;
        if (!deltaPx) return;

        // Discrete mouse wheel notch (usually >= 40px) steps immediately once
        const now = performance.now();
        const isDiscrete = Math.abs(deltaPx) >= 40;
        if (isDiscrete) {
          if (now - lastWheelStep < 75) return;
          lastWheelStep = now;
          wheelAccum = 0;
          const dir = deltaPx > 0 ? 1 : -1;
          const next = Math.min(maxIndex, Math.max(0, getIndex() + dir));
          if (next !== getIndex()) setIndex(next);
          return;
        }

        // Smooth trackpad accumulation
        wheelAccum += deltaPx;
        if (Math.abs(wheelAccum) >= 28) {
          const dir = wheelAccum > 0 ? 1 : -1;
          wheelAccum = 0;
          const next = Math.min(maxIndex, Math.max(0, getIndex() + dir));
          if (next !== getIndex()) setIndex(next);
        }
      },
      { passive: false }
    );

    // Mouse-only click-and-drag to spin the wheel like a real iPhone drum
    let dragging = false;
    let moved = false;
    let startY = 0;
    let startScrollTop = 0;

    col.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      dragging = true;
      moved = false;
      startY = e.clientY;
      startScrollTop = col.scrollTop;
      col.classList.add('is-dragging');
    });

    const onMove = (e) => {
      if (!dragging) return;
      const dy = e.clientY - startY;
      if (Math.abs(dy) > 4) moved = true;
      if (moved) {
        const nextTop = Math.min(maxIndex * itemHeight, Math.max(0, startScrollTop - dy));
        col.scrollTop = nextTop;
      }
    };

    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      col.classList.remove('is-dragging');
      if (moved) {
        const nextIdx = Math.min(maxIndex, Math.max(0, Math.round(col.scrollTop / itemHeight)));
        setIndex(nextIdx);
        col.dataset.bsSuppressClick = '1';
        setTimeout(() => delete col.dataset.bsSuppressClick, 120);
      }
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);

    col.addEventListener(
      'click',
      (e) => {
        if (col.dataset.bsSuppressClick === '1') {
          e.preventDefault();
          e.stopPropagation();
          delete col.dataset.bsSuppressClick;
        }
      },
      true
    );
  }

  window.BlackSlateUI = {
    enhanceSelects,
    syncSelects,
    closeSelects,
    initSpotlight,
    initGoldClickShine,
    bindWheelMouseControls,
    animateNumber,
    sortItems,
    sortHeaderHtml,
    bindSortHeaders,
    paginateItems,
    renderPagination,
    icon,
    actionBtn,
    NASHVILLE_TZ,
    nashvillePartsToMs,
    nashvilleToMs,
    nashvilleToIso,
    isoToNashvilleWall,
    formatNashville,
  };
})();
