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

  window.BlackSlateUI = {
    enhanceSelects,
    syncSelects,
    closeSelects,
    initSpotlight,
    animateNumber,
    sortItems,
    sortHeaderHtml,
    bindSortHeaders,
    paginateItems,
    renderPagination,
  };
})();
