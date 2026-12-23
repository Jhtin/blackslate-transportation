(() => {
  const $ = (id) => document.getElementById(id);
  let revenueChart = null;
  let serviceChart = null;
  let activeTab = 'overview';
  let activeStatusFilter = 'all';
  let calYear = new Date().getFullYear();
  let calMonth = new Date().getMonth(); // 0-indexed
  let calSelectedDateKey = toLocalDateKey(new Date());
  let calBookingsCache = [];
  let calBlackoutsCache = [];

  // Shared Table Sorting & Pagination State across Admin Portal
  let recentLogsCache = [];
  const logsSort = { key: 'created_at', dir: 'desc' };
  let logsPage = 1;
  let logsPageSize = 10;

  let bookingsCache = [];
  let bkViewMode = 'cards'; // 'cards' | 'table'
  const bkSort = { key: 'created_at', dir: 'desc' };
  let bkPage = 1;
  let bkPageSize = 10;

  let calAgendaPage = 1;
  let blackoutsPage = 1;

  let fleetCache = [];
  let fleetPage = 1;
  let driversCache = [];

  let zonesCache = [];
  const zonesSort = { key: 'flat_rate', dir: 'asc' };
  let zonesPage = 1;
  let zonesPageSize = 10;

  let vouchersCache = [];
  let editingVoucherId = null;
  let voucherFilter = 'all'; // 'all' | 'active' | 'used' | 'card'
  let voucherSearchQuery = '';
  const vouchersSort = { key: 'code', dir: 'asc' };
  let vouchersPage = 1;
  let vouchersPageSize = 10;

  function buildConfirmedSmsHref(b) {
    const dt = fmtDate(b.pickup_datetime);
    const trackUrl = `${window.location.origin}/track?ref=${encodeURIComponent(b.reference_code)}`;
    return buildQuickSmsHref(
      b.customer_phone,
      `Hello ${b.customer_name}, your BlackSlate Transportation reservation (${b.reference_code}) is CONFIRMED for ${dt}. Pickup: ${b.pickup_address}${b.dropoff_address ? ' -> ' + b.dropoff_address : ''}. Vehicle: ${b.vehicle_name}. Est. Total: ${money(b.estimated_total)} (Pay In-Person). Track & receipt: ${trackUrl}`
    );
  }

  function cloneBookingToManualModal(b) {
    if (!b) return;
    openManualBookingModal({ cloneFrom: b });
    toast(`Pre-filled repeat ride for ${b.customer_name}`);
  }

  function buildQuickSmsHref(phone, message) {
    const digits = String(phone || '').replace(/\D/g, '');
    const normalized = digits.length === 10 ? `+1${digits}` : digits ? `+${digits}` : '';
    return `sms:${normalized}?&body=${encodeURIComponent(message)}`;
  }

  function toLocalDateKey(d) {
    if (window.BlackSlateUI?.isoToNashvilleWall) {
      const wall = window.BlackSlateUI.isoToNashvilleWall(d);
      if (wall && wall.length >= 10) return wall.slice(0, 10);
    }
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function fmtTimeCT(iso) {
    if (!iso) return '';
    if (window.BlackSlateUI?.formatNashville) {
      return window.BlackSlateUI.formatNashville(iso, { hour: 'numeric', minute: '2-digit' });
    }
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  const TAB_META = {
    overview: {
      title: 'Executive Overview',
      subtitle: 'Live reservations, projected revenue, and SMS/Email dispatch health.',
    },
    bookings: {
      title: 'Reservations & Dispatch',
      subtitle: 'Review trip details, open GPS pins, confirm rides, and send rider SMS updates.',
    },
    calendar: {
      title: 'Dispatch Calendar',
      subtitle: 'Monthly schedule overview with color-coded statuses and chronological day agenda.',
    },
    fleet: {
      title: 'Fleet Management',
      subtitle: 'Update your 2025 Black Chevrolet Suburban details or add new vehicles.',
    },
    rates: {
      title: 'Rates & BNA Airport Zones',
      subtitle: 'Control live Point-to-Point, Hourly Charter, and flat BNA zone fares.',
    },
    vouchers: {
      title: 'Vouchers & Promo Codes',
      subtitle: 'Create, pause, and track courtesy codes for corporate and VIP clients.',
    },
    settings: {
      title: 'Dispatch & Site Settings',
      subtitle: 'Manage public contact info, private calendar/SMS dispatch routing, and bio.',
    },
  };

  function toast(msg, isError = false) {
    const el = $('toast');
    el.textContent = msg;
    el.className = `fixed bottom-24 lg:bottom-5 right-4 lg:right-5 z-[60] max-w-sm px-4 py-3 rounded-xl bg-graphite border text-xs font-medium shadow-2xl ${
      isError ? 'border-red-400/60 text-red-200' : 'border-gold/60 text-white'
    }`;
    el.classList.remove('hidden');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.add('hidden'), isError ? 4600 : 3200);
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function money(n) {
    return '$' + Number(n || 0).toFixed(2);
  }

  function statusBadgeCls(st) {
    if (st === 'confirmed') return 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35';
    if (st === 'completed') return 'bg-blue-500/15 text-blue-300 border-blue-400/35';
    if (st === 'cancelled') return 'bg-red-500/15 text-red-300 border-red-400/35';
    return 'bg-amber-500/15 text-amber-300 border-amber-400/35';
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    if (window.BlackSlateUI?.formatNashville) {
      return `${window.BlackSlateUI.formatNashville(d, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })} CT`;
    }
    return d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      ...opts,
      headers: {
        'Content-Type': 'application/json',
        ...(opts.headers || {}),
      },
    });
    if (res.status === 401) {
      showLogin();
      throw new Error('Unauthorized');
    }
    const raw = await res.text();
    try {
      return JSON.parse(raw);
    } catch {
      return { ok: false, error: `Server returned HTTP ${res.status}. Please try again.` };
    }
  }

  function showLogin() {
    $('adminApp').classList.add('hidden');
    $('loginView').classList.remove('hidden');
  }

  function showApp() {
    $('loginView').classList.add('hidden');
    $('adminApp').classList.remove('hidden');
  }

  function switchTab(tab) {
    activeTab = tab;
    const meta = TAB_META[tab] || TAB_META.overview;
    $('pageTitle').textContent = meta.title;
    $('pageSubtitle').textContent = meta.subtitle;

    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
    const activePanel = $('tab-' + tab);
    if (activePanel) {
      activePanel.classList.remove('hidden', 'bs-step-enter');
      void activePanel.offsetWidth;
      activePanel.classList.add('bs-step-enter');
    }

    document.querySelectorAll('.tab-btn').forEach((b) => {
      const active = b.dataset.tab === tab;
      const isSidebar = Boolean(b.closest('#sidebarNav'));
      const isBottomBar = Boolean(b.closest('#adminMobileTabBar'));
      const isMoreSheet = Boolean(b.closest('#adminMobileMoreSheet'));
      if (isSidebar) {
        b.className = `tab-btn w-full flex items-center ${
          b.dataset.tab === 'bookings' ? 'justify-between gap-2' : 'gap-3'
        } px-3.5 py-3 rounded-xl transition text-left ${
          active
            ? 'bg-gold text-obsidian font-semibold shadow-md shadow-gold/15'
            : 'text-slate-300 hover:bg-white/5 hover:text-white'
        }`;
      } else if (isBottomBar) {
        b.className = `tab-btn ${b.dataset.tab === 'bookings' ? 'relative ' : ''}flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl text-[10px] transition ${
          active ? 'text-gold-light font-semibold' : 'text-slate-400 font-medium'
        }`;
      } else if (isMoreSheet) {
        b.className = `tab-btn mobile-more-item p-3.5 rounded-2xl text-left flex items-center gap-2.5 transition ${
          active
            ? 'bg-gold/15 border border-gold/50 text-gold-light font-semibold'
            : 'bg-obsidian border border-white/10 text-slate-200 hover:border-gold/50'
        }`;
      }
    });

    const moreBtn = $('adminMobileMoreBtn');
    if (moreBtn) {
      const inMore = ['fleet', 'rates', 'vouchers', 'settings'].includes(tab);
      moreBtn.className = `flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl text-[10px] transition ${
        inMore ? 'text-gold-light font-semibold' : 'text-slate-400 font-medium'
      }`;
    }
    $('adminMobileMoreSheet')?.classList.add('hidden');

    if (tab === 'overview') loadOverview();
    if (tab === 'bookings') loadBookings();
    if (tab === 'calendar') loadCalendar();
    if (tab === 'fleet') loadFleet();
    if (tab === 'rates') loadRatesAndZones();
    if (tab === 'vouchers') loadVouchers();
    if (tab === 'settings') loadSettings();
  }

  async function loadOverview() {
    const data = await api('/api/admin/overview');
    const s = data.summary || {};
    const pending = Number(s.pending_bookings || 0);

    if (window.BlackSlateUI) {
      window.BlackSlateUI.animateNumber($('kpiTotal'), s.total_bookings || 0, (n) => String(Math.round(n)));
      window.BlackSlateUI.animateNumber($('kpiPending'), pending, (n) => String(Math.round(n)));
      window.BlackSlateUI.animateNumber($('kpiRevenue'), s.projected_revenue || 0, money);
    } else {
      $('kpiTotal').textContent = s.total_bookings || 0;
      $('kpiPending').textContent = pending;
      $('kpiRevenue').textContent = money(s.projected_revenue || 0);
    }
    if ($('kpiCompletedRev')) {
      $('kpiCompletedRev').textContent = `Completed: ${money(s.completed_revenue || 0)}`;
    }
    $('kpiVouchers').textContent = `${data.voucher_stats?.active_vouchers || 0} / ${data.voucher_stats?.total_redemptions || 0}`;

    const badgeEl = $('sidebarPendingBadge');
    if (badgeEl) {
      badgeEl.textContent = String(pending);
      badgeEl.classList.toggle('hidden', pending === 0);
    }
    const mobileBadgeEl = $('mobilePendingBadge');
    if (mobileBadgeEl) {
      mobileBadgeEl.textContent = String(pending);
      mobileBadgeEl.classList.toggle('hidden', pending === 0);
    }

    // Render Next Upcoming Ride Chauffeur Command Card (Right-Handed Thumb-Optimized + Live Map)
    const nextCard = $('nextRideCard');
    const nr = data.next_upcoming;
    if (nextCard) {
      if (nr) {
        const ui = window.BlackSlateUI;
        const pickupDate = new Date(nr.pickup_datetime);
        const dtStr = window.BlackSlateUI?.formatNashville
          ? `${window.BlackSlateUI.formatNashville(pickupDate, {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            })} CT`
          : pickupDate.toLocaleString([], {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            });
        const diffMin = Math.round((pickupDate.getTime() - Date.now()) / 60000);
        const countdownLabel =
          diffMin <= 0
            ? 'In Progress'
            : diffMin < 60
            ? `In ${diffMin}m`
            : diffMin < 24 * 60
            ? `In ${Math.floor(diffMin / 60)}h ${diffMin % 60}m`
            : `In ${Math.round(diffMin / (24 * 60))}d`;

        nextCard.innerHTML = `
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div class="space-y-1.5 min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-[10px] font-semibold uppercase tracking-[0.22em] text-gold">Next Upcoming Pickup</span>
                <span class="px-2 py-0.5 rounded-full bg-gold/15 border border-gold/35 text-gold-light text-[10px] font-semibold tabular-nums">${esc(countdownLabel)}</span>
                <span class="px-2 py-0.5 rounded-full border text-[10px] uppercase tracking-wider font-semibold ${statusBadgeCls(nr.status)}">${esc(nr.status)}</span>
              </div>
              <h2 class="font-serif text-xl sm:text-2xl font-semibold text-white">${esc(dtStr)} · ${esc(nr.customer_name)}</h2>
              <p class="text-xs text-slate-300 leading-relaxed">
                <span>${esc(nr.pickup_address)}${nr.dropoff_address ? ' → ' + esc(nr.dropoff_address) : ''}</span>
                <span class="text-slate-500 mx-1.5">·</span>
                <span class="font-mono text-gold-light">${esc(nr.reference_code)}</span>
                <span class="text-white font-semibold tabular-nums ml-1.5">${money(nr.estimated_total)}</span>
              </p>
            </div>
            <div class="flex items-center gap-2 text-xs shrink-0">
              ${
                nr.status === 'pending'
                  ? `<button type="button" id="dispatchNextRideBtn" data-id="${nr.id}" class="min-h-[40px] px-4 py-2 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-300 font-semibold inline-flex items-center justify-center gap-1.5 transition">
                      ${ui.icon('check', 'w-3.5 h-3.5 shrink-0')}
                      <span>Confirm</span>
                    </button>`
                  : `<a href="tel:${esc(nr.customer_phone.replace(/\D/g, ''))}" class="min-h-[40px] px-4 py-2 rounded-full bg-obsidian border border-white/15 hover:border-gold/50 text-white font-semibold inline-flex items-center justify-center gap-1.5 transition">
                      ${ui.icon('phone', 'w-3.5 h-3.5 text-gold-light shrink-0')}
                      <span>Call</span>
                    </a>`
              }
              <button type="button" id="openNextRideBriefBtn" class="btn-gold-sheen min-h-[40px] px-5 py-2 rounded-full bg-gradient-to-r from-gold-light via-gold to-gold-dark text-[#090B10] font-bold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition">
                ${ui.icon('map', 'w-3.5 h-3.5 shrink-0')}
                <span>Live Map &amp; Brief</span>
              </button>
            </div>
          </div>`;
        nextCard.classList.remove('hidden');
        $('openNextRideBriefBtn')?.addEventListener('click', () => {
          openTripBriefModal(nr);
        });
        $('dispatchNextRideBtn')?.addEventListener('click', () => {
          openDispatchModal(nr);
        });
      } else {
        nextCard.classList.add('hidden');
      }
    }

    const badge = (label, ok, statusText = null) =>
      `<span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border ${
        ok
          ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
          : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
      }"><span class="w-1.5 h-1.5 rounded-full ${ok ? 'bg-emerald-400' : 'bg-amber-400'}"></span>${label}: ${statusText || (ok ? 'Live' : 'Dry-Run')}</span>`;

    const cg = data.cost_guardrails;
    $('integrationBadges').innerHTML = [
      badge('Resend Email/.ics', data.integrations?.resend_configured),
      badge('Twilio SMS', data.integrations?.twilio_configured),
      data.integrations?.google_maps_configured
        ? badge('Google Maps', true, 'Live')
        : badge('Maps & Routing', true, 'Live (OSRM · $0)'),
      cg
        ? badge('24h Budget Cap', true, `SMS ${cg.sms_sent_24h}/${cg.sms_daily_cap} · Email ${cg.email_sent_24h}/${cg.email_daily_cap}`)
        : '',
    ]
      .filter(Boolean)
      .join('');

    // Charts
    const days = data.charts?.by_day || [];
    const revCtx = $('revenueChart').getContext('2d');
    if (revenueChart) revenueChart.destroy();
    revenueChart = new Chart(revCtx, {
      type: 'bar',
      data: {
        labels: days.length ? days.map((d) => d.day) : ['No bookings yet'],
        datasets: [
          {
            label: 'Estimated Revenue ($)',
            data: days.length ? days.map((d) => Number(d.revenue || 0)) : [0],
            backgroundColor: 'rgba(200, 169, 106, 0.78)',
            borderColor: '#E3CC9A',
            borderWidth: 1,
            borderRadius: 8,
            maxBarThickness: 44,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: '#94A3B8' }, grid: { color: 'rgba(255,255,255,0.05)' } },
          y: { ticks: { color: '#94A3B8' }, grid: { color: 'rgba(255,255,255,0.05)' } },
        },
      },
    });

    const svc = data.charts?.by_service || [];
    const svcCtx = $('serviceChart').getContext('2d');
    if (serviceChart) serviceChart.destroy();
    serviceChart = new Chart(svcCtx, {
      type: 'doughnut',
      data: {
        labels: svc.length ? svc.map((x) => x.service_type.replace(/_/g, ' ')) : ['No data'],
        datasets: [
          {
            data: svc.length ? svc.map((x) => Number(x.count || 0)) : [1],
            backgroundColor: ['#C8A96A', '#34D399', '#60A5FA', '#A78BFA', '#F472B6'],
            borderColor: '#11151E',
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom', labels: { color: '#CBD5E1', font: { size: 11 } } } },
      },
    });

    recentLogsCache = data.recent_logs || [];
    renderRecentLogsTable();
  }

  function renderRecentLogsTable() {
    const ui = window.BlackSlateUI;
    const headEl = $('recentLogsHead');
    const bodyEl = $('recentLogsBody');
    if (!headEl || !bodyEl) return;

    const cols = [
      { key: 'created_at', label: 'Time' },
      { key: 'booking_ref', label: 'Ref' },
      { key: 'channel', label: 'Channel' },
      { key: 'recipient', label: 'Recipient' },
      { key: 'status', label: 'Status' },
      { key: 'detail', label: 'Detail' },
    ];

    headEl.innerHTML = `<tr class="border-b border-white/10 text-slate-400 uppercase text-[10px] tracking-wider">${cols
      .map((c) => ui.sortHeaderHtml({ key: c.key, label: c.label, activeKey: logsSort.key, activeDir: logsSort.dir }))
      .join('')}</tr>`;

    ui.bindSortHeaders(headEl, logsSort, () => {
      logsPage = 1;
      renderRecentLogsTable();
    });

    const sorted = ui.sortItems(recentLogsCache, logsSort.key, logsSort.dir, {
      created_at: { get: (r) => r.created_at, type: 'date' },
    });
    const paged = ui.paginateItems(sorted, logsPage, logsPageSize);
    logsPage = paged.page;

    bodyEl.innerHTML = paged.slice.length
      ? paged.slice
          .map(
            (l) => `
        <tr class="hover:bg-white/[0.03] transition">
          <td class="py-2.5 pr-3 whitespace-nowrap text-slate-400 tabular-nums">${esc(l.created_at)}</td>
          <td class="py-2.5 pr-3 font-mono text-gold-light">${esc(l.booking_ref)}</td>
          <td class="py-2.5 pr-3"><span class="px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase ${
            l.channel === 'sms' ? 'bg-blue-500/15 text-blue-300' : 'bg-gold/15 text-gold-light'
          }">${esc(l.channel)}</span></td>
          <td class="py-2.5 pr-3">${esc(l.recipient)}</td>
          <td class="py-2.5 pr-3"><span class="px-2 py-0.5 rounded-md bg-obsidian border border-white/10 text-[10px] uppercase">${esc(l.status)}</span></td>
          <td class="py-2.5 text-slate-400">${esc(l.detail)}</td>
        </tr>`
          )
          .join('')
      : '<tr><td colspan="6" class="py-6 text-center text-slate-500">No dispatch activity recorded yet.</td></tr>';

    ui.renderPagination($('recentLogsPager'), {
      totalItems: paged.totalItems,
      page: paged.page,
      pageSize: paged.pageSize,
      pageSizes: [10, 25, 50],
      onChange: ({ page, pageSize }) => {
        logsPage = page;
        logsPageSize = pageSize;
        renderRecentLogsTable();
      },
    });
  }

  function updateStatusPills() {
    document.querySelectorAll('.status-pill').forEach((btn) => {
      const active = btn.dataset.status === activeStatusFilter;
      btn.className = `status-pill px-3.5 py-1.5 rounded-lg transition ${
        active
          ? 'bg-gold text-obsidian font-semibold'
          : 'bg-obsidian text-slate-300 hover:text-white border border-white/10'
      }`;
    });
  }

  async function loadBookings() {
    const q = $('bookingSearch').value.trim();
    const params = new URLSearchParams();
    if (activeStatusFilter && activeStatusFilter !== 'all') params.set('status', activeStatusFilter);
    if (q) params.set('q', q);

    const data = await api('/api/admin/bookings?' + params.toString());
    bookingsCache = data.bookings || [];
    renderBookingsView();
  }

  function syncBookingSortControls() {
    const sel = $('bookingSortSelect');
    if (sel && sel.value !== bkSort.key) {
      sel.value = bkSort.key;
      window.BlackSlateUI?.syncSelects();
    }
    const dirIcon = $('bookingSortDirIcon');
    if (dirIcon) {
      dirIcon.innerHTML =
        bkSort.dir === 'asc'
          ? '<path d="m3 8 4-4 4 4"/><path d="M7 4v16"/><path d="M11 12h4"/><path d="M11 16h7"/><path d="M11 20h10"/>'
          : '<path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="M11 4h10"/><path d="M11 8h7"/><path d="M11 12h4"/>';
    }
    const cardsBtn = $('bkViewCardsBtn');
    const tableBtn = $('bkViewTableBtn');
    if (cardsBtn && tableBtn) {
      cardsBtn.className = `w-8 h-8 rounded-lg flex items-center justify-center transition ${
        bkViewMode === 'cards' ? 'bg-gold text-obsidian shadow-sm' : 'text-slate-400 hover:text-white'
      }`;
      tableBtn.className = `w-8 h-8 rounded-lg flex items-center justify-center transition ${
        bkViewMode === 'table' ? 'bg-gold text-obsidian shadow-sm' : 'text-slate-400 hover:text-white'
      }`;
    }
  }

  function renderBookingsView() {
    const ui = window.BlackSlateUI;
    const container = $('bookingsList');
    const pagerEl = $('bookingsPager');
    if (!container) return;

    syncBookingSortControls();

    if (!bookingsCache.length) {
      container.innerHTML =
        '<div class="p-10 text-center text-xs text-slate-400 bg-graphite rounded-2xl border border-white/10">No reservations match this filter.</div>';
      pagerEl?.classList.add('hidden');
      return;
    }

    const sorted = ui.sortItems(bookingsCache, bkSort.key, bkSort.dir, {
      pickup_datetime: { get: (b) => b.pickup_datetime, type: 'date' },
      created_at: { get: (b) => b.created_at, type: 'date' },
      estimated_total: { get: (b) => Number(b.estimated_total || 0), type: 'number' },
      customer_name: (b) => b.customer_name || '',
      service_type: (b) => b.service_type || '',
      status: (b) => b.status || '',
      reference_code: (b) => b.reference_code || '',
    });

    const paged = ui.paginateItems(sorted, bkPage, bkPageSize);
    bkPage = paged.page;

    const statusBadgeCls = (st) =>
      st === 'confirmed'
        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40'
        : st === 'completed'
        ? 'bg-blue-500/15 text-blue-300 border-blue-400/40'
        : st === 'cancelled'
        ? 'bg-red-500/15 text-red-300 border-red-400/40'
        : 'bg-amber-500/15 text-amber-300 border-amber-400/40';

    if (bkViewMode === 'table') {
      const cols = [
        { key: 'reference_code', label: 'Ref' },
        { key: 'pickup_datetime', label: 'Pickup Date' },
        { key: 'customer_name', label: 'Passenger' },
        { key: 'service_type', label: 'Service & Route' },
        { key: 'status', label: 'Status' },
        { key: 'estimated_total', label: 'Total', align: 'right' },
      ];
      container.innerHTML = `
        <div class="bs-elev-card p-5 rounded-2xl bg-graphite border border-white/10 overflow-x-auto bs-dark-scroll">
          <table id="bookingsAdminTable" class="w-full text-left text-xs border-collapse">
            <thead>
              <tr class="border-b border-white/10 text-slate-400 uppercase text-[10px] tracking-wider">
                ${cols
                  .map((c) =>
                    ui.sortHeaderHtml({
                      key: c.key,
                      label: c.label,
                      activeKey: bkSort.key,
                      activeDir: bkSort.dir,
                      align: c.align || 'left',
                    })
                  )
                  .join('')}
                <th class="py-2.5 pl-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-white/10 text-slate-300">
              ${paged.slice
                .map(
                  (b) => `
                <tr class="hover:bg-white/[0.03] transition">
                  <td class="py-3 pr-3 font-mono font-bold text-gold-light whitespace-nowrap">${esc(b.reference_code)}</td>
                  <td class="py-3 pr-3 whitespace-nowrap tabular-nums text-white">${esc(fmtDate(b.pickup_datetime))}</td>
                  <td class="py-3 pr-3">
                    <p class="font-semibold text-white">${esc(b.customer_name)}</p>
                    <p class="text-[11px] text-slate-400 tabular-nums">${esc(b.customer_phone)}</p>
                  </td>
                  <td class="py-3 pr-3 max-w-[240px]">
                    <p class="text-[11px] uppercase tracking-wider text-gold-light/90">${esc(b.service_type.replace(/_/g, ' '))}</p>
                    <p class="truncate text-slate-300">${esc(b.pickup_address)}${b.dropoff_address ? ' → ' + esc(b.dropoff_address) : ''}</p>
                  </td>
                  <td class="py-3 pr-3 whitespace-nowrap">
                    <span class="px-2.5 py-0.5 rounded-full border text-[10px] uppercase tracking-wider font-semibold ${statusBadgeCls(
                      b.status
                    )}">${esc(b.status)}</span>
                  </td>
                  <td class="py-3 pr-3 text-right font-serif text-base font-semibold text-white tabular-nums whitespace-nowrap">${money(
                    b.estimated_total
                  )}</td>
                  <td class="py-3 pl-3 text-right whitespace-nowrap">
                    <div class="inline-flex items-center gap-1.5">
                      ${ui.actionBtn({ icon: 'map', title: 'Live Map & Trip Brief', variant: 'goldOutline', size: 'icon', attrs: `data-brief-id="${b.id}"`, extraCls: 'open-brief-btn' })}
                      ${ui.actionBtn({ icon: 'sliders', title: 'Dispatch & Schedule Check', variant: 'neutral', size: 'icon', attrs: `data-dispatch-id="${b.id}"`, extraCls: 'open-dispatch-btn' })}
                      ${
                        b.status === 'pending'
                          ? ui.actionBtn({ icon: 'check', title: 'Confirm Ride', variant: 'emerald', size: 'icon', attrs: `data-id="${b.id}" data-status="confirmed"`, extraCls: 'status-action' })
                          : ''
                      }
                      ${
                        b.status === 'confirmed'
                          ? ui.actionBtn({ icon: 'checkCircle', title: 'Mark Completed', variant: 'blue', size: 'icon', attrs: `data-id="${b.id}" data-status="completed"`, extraCls: 'status-action' })
                          : ''
                      }
                      ${
                        b.status !== 'cancelled' && b.status !== 'completed'
                          ? ui.actionBtn({ icon: 'x', title: 'Cancel Booking', variant: 'danger', size: 'icon', attrs: `data-id="${b.id}" data-status="cancelled"`, extraCls: 'status-action' })
                          : ui.actionBtn({ icon: 'repeat', title: 'Reopen & Revalidate Booking', variant: 'goldOutline', size: 'icon', attrs: `data-dispatch-id="${b.id}"`, extraCls: 'open-dispatch-btn' })
                      }
                    </div>
                  </td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>`;

      ui.bindSortHeaders(container, bkSort, () => {
        bkPage = 1;
        renderBookingsView();
      });
    } else {
      container.innerHTML = paged.slice
        .map((b) => {
          const statusColor = statusBadgeCls(b.status);
          const confirmedHref = buildConfirmedSmsHref(b);
          const enRouteHref = buildQuickSmsHref(
            b.customer_phone,
            `Hello ${b.customer_name}, this is Kyle with BlackSlate Transportation. I am en route in the 2025 Black Chevrolet Suburban for your pickup (${b.reference_code}).`
          );
          const arrivedHref = buildQuickSmsHref(
            b.customer_phone,
            `Hello ${b.customer_name}, this is Kyle with BlackSlate Transportation. I have arrived at your pickup location (${b.reference_code}).`
          );

          const primaryActions =
            b.status === 'pending'
              ? `
                <button data-id="${b.id}" data-status="confirmed" class="status-action min-h-[38px] px-4 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-300 font-semibold inline-flex items-center gap-1.5 transition">
                  <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                  <span>Confirm</span>
                </button>
                <button data-brief-id="${b.id}" class="open-brief-btn min-h-[38px] px-3.5 py-2 rounded-xl bg-obsidian border border-gold/40 hover:bg-gold/15 text-gold-light font-semibold inline-flex items-center gap-1.5 transition">
                  <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" x2="9" y1="3" y2="18"/><line x1="15" x2="15" y1="6" y2="21"/></svg>
                  <span>Live Map</span>
                </button>`
              : b.status === 'confirmed'
                ? `
                <button data-brief-id="${b.id}" class="open-brief-btn min-h-[38px] px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-obsidian font-semibold inline-flex items-center gap-1.5 transition shadow-md shadow-gold/15">
                  <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" x2="9" y1="3" y2="18"/><line x1="15" x2="15" y1="6" y2="21"/></svg>
                  <span>Live Map</span>
                </button>
                <button data-id="${b.id}" data-status="completed" class="status-action min-h-[38px] px-3.5 py-2 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-400/35 text-blue-300 font-semibold inline-flex items-center gap-1.5 transition">
                  <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                  <span>Complete</span>
                </button>`
                : `
                <button data-brief-id="${b.id}" class="open-brief-btn min-h-[38px] px-3.5 py-2 rounded-xl bg-obsidian border border-gold/40 hover:bg-gold/15 text-gold-light font-semibold inline-flex items-center gap-1.5 transition">
                  <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" x2="9" y1="3" y2="18"/><line x1="15" x2="15" y1="6" y2="21"/></svg>
                  <span>Trip Brief</span>
                </button>`;

          return `
        <div class="bs-elev-card p-4 sm:p-5 rounded-2xl bg-graphite border border-white/[0.08] space-y-4">
          <!-- Card Header: Ref, Status, Service, Fare + Contextual Actions -->
          <div class="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/[0.07] pb-3">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-mono text-sm font-bold text-gold-light">${esc(b.reference_code)}</span>
              <span class="px-2.5 py-0.5 rounded-full border text-[10px] uppercase tracking-wider font-semibold ${statusColor}">${esc(b.status)}</span>
              <span class="px-2.5 py-0.5 rounded-full bg-obsidian border border-white/[0.08] text-[10px] uppercase tracking-wider text-slate-300">${esc(b.service_type.replace(/_/g, ' '))}</span>
              ${b.scheduling_status && b.scheduling_status !== 'UNVERIFIED' ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider ${
                b.scheduling_status === 'AVAILABLE'
                  ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-400/25'
                  : b.scheduling_status === 'ALTERNATIVE_AVAILABLE'
                    ? 'bg-gold/15 text-gold-light border border-gold/35'
                    : 'bg-amber-500/15 text-amber-300 border border-amber-400/35'
              }">${esc(b.scheduling_status.replace(/_/g, ' '))}</span>` : ''}
            </div>
            <span class="font-serif text-2xl font-semibold text-white tabular-nums">${money(b.estimated_total)}</span>
          </div>

          <!-- Clean 3-Column Scannable Icon Grid -->
          <div class="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs text-slate-300">
            <div class="space-y-1.5">
              <p class="font-semibold text-white text-sm">${esc(b.customer_name)}</p>
              <a href="tel:${esc(b.customer_phone.replace(/\D/g, ''))}" class="flex items-center gap-2 text-gold-light hover:underline tabular-nums">
                <svg class="w-3.5 h-3.5 text-gold/80 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
                <span>${esc(b.customer_phone)}</span>
              </a>
              <p class="text-slate-400 truncate">${esc(b.customer_email)}</p>
            </div>

            <div class="space-y-1.5">
              <p class="font-semibold text-white flex items-center gap-1.5 tabular-nums">
                <svg class="w-3.5 h-3.5 text-gold/80 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect width="18" height="18" x="3" y="4" rx="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/></svg>
                <span>${esc(fmtDate(b.pickup_datetime))}${b.estimated_end_datetime ? ` → ${esc(fmtDate(b.estimated_end_datetime))}` : ''}</span>
              </p>
              <p class="flex items-start gap-1.5">
                <svg class="w-3.5 h-3.5 text-gold-light shrink-0 mt-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
                <span class="text-white">${esc(b.pickup_address)}</span>
              </p>
              ${b.dropoff_address ? `<p class="flex items-start gap-1.5"><svg class="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/></svg><span>${esc(b.dropoff_address)}</span></p>` : ''}
            </div>

            <div class="space-y-1.5">
              <p class="flex items-center gap-1.5 text-white">
                <svg class="w-3.5 h-3.5 text-gold/80 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                <span>${esc(b.driver_name || 'Unassigned')}</span>
              </p>
              <p class="text-slate-400">${b.passengers} pax · ${b.luggage} bags · ${esc(b.vehicle_name)}</p>
              ${b.route_distance_miles ? `<p class="text-[11px] text-gold-light tabular-nums">${b.route_distance_miles} mi · ~${Math.round(b.route_duration_minutes || 0)} min</p>` : ''}
              ${b.flight_number ? `<p class="text-gold-light">Flight ${esc(b.flight_number)} (${esc((b.airport_pickup_style || 'curbside').replace(/_/g, ' '))})</p>` : ''}
              ${b.special_requests ? `<p class="text-amber-200 line-clamp-1">${esc(b.special_requests)}</p>` : ''}
              ${b.admin_notes ? `<p class="text-[11px] text-slate-500 line-clamp-1">Note: ${esc(b.admin_notes)}</p>` : ''}
            </div>
          </div>

          <!-- Streamlined Action Bar (Primary + Secondary + Contextual Overflow Menu) -->
          <div class="pt-3 border-t border-white/[0.07] flex items-center justify-between gap-2 text-xs">
            <div class="flex flex-wrap items-center gap-2">
              ${primaryActions}
            </div>

            <div class="relative">
              <button type="button" data-menu-toggle="${b.id}" aria-label="More actions" aria-haspopup="true" class="bk-menu-toggle min-h-[38px] px-3 py-2 rounded-xl bg-obsidian border border-white/15 hover:border-gold/50 text-slate-200 hover:text-white inline-flex items-center gap-1.5 transition">
                <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>
                <span class="hidden sm:inline">Actions</span>
              </button>
              <div id="bkMenu-${b.id}" class="bk-action-menu hidden absolute right-0 bottom-full mb-2 w-52 rounded-2xl bg-obsidian border border-gold/30 shadow-2xl p-1.5 z-30 space-y-0.5 text-xs">
                <button type="button" data-dispatch-id="${b.id}" class="open-dispatch-btn w-full px-3 py-2.5 rounded-xl hover:bg-white/5 text-left text-slate-200 flex items-center gap-2.5 transition">
                  <svg class="w-3.5 h-3.5 text-gold-light" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/></svg>
                  <span>Dispatch &amp; Reassign</span>
                </button>
                <button type="button" data-clone-id="${b.id}" class="clone-booking-btn w-full px-3 py-2.5 rounded-xl hover:bg-white/5 text-left text-slate-200 flex items-center gap-2.5 transition">
                  ${ui.icon('repeat', 'w-3.5 h-3.5 text-gold-light shrink-0')}
                  <span>Repeat / Clone Ride</span>
                </button>
                <a href="${esc(confirmedHref)}" class="w-full px-3 py-2.5 rounded-xl hover:bg-white/5 text-slate-200 flex items-center gap-2.5 transition">
                  ${ui.icon('check', 'w-3.5 h-3.5 text-emerald-400 shrink-0')}
                  <span>Text: Confirmed</span>
                </a>
                <a href="${esc(enRouteHref)}" class="w-full px-3 py-2.5 rounded-xl hover:bg-white/5 text-slate-200 flex items-center gap-2.5 transition">
                  <svg class="w-3.5 h-3.5 text-gold-light" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg>
                  <span>Text: En Route</span>
                </a>
                <a href="${esc(arrivedHref)}" class="w-full px-3 py-2.5 rounded-xl hover:bg-white/5 text-slate-200 flex items-center gap-2.5 transition">
                  <svg class="w-3.5 h-3.5 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                  <span>Text: Arrived</span>
                </a>
                <a href="/api/bookings/${encodeURIComponent(b.reference_code)}/receipt" target="_blank" class="w-full px-3 py-2.5 rounded-xl hover:bg-white/5 text-slate-200 flex items-center gap-2.5 transition">
                  <svg class="w-3.5 h-3.5 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/></svg>
                  <span>Corporate Receipt</span>
                </a>
                <a href="/api/bookings/${encodeURIComponent(b.reference_code)}/ics" class="w-full px-3 py-2.5 rounded-xl hover:bg-white/5 text-slate-200 flex items-center gap-2.5 transition">
                  <svg class="w-3.5 h-3.5 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect width="18" height="18" x="3" y="4" rx="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/></svg>
                  <span>Download .ics</span>
                </a>
                <button type="button" data-toggle-note="${b.id}" class="w-full px-3 py-2.5 rounded-xl hover:bg-white/5 text-left text-slate-200 flex items-center gap-2.5 transition">
                  <svg class="w-3.5 h-3.5 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
                  <span>Edit Note</span>
                </button>
                ${
                  b.status !== 'cancelled' && b.status !== 'completed'
                    ? `<div class="my-1 border-t border-white/10"></div>
                       <button type="button" data-id="${b.id}" data-status="cancelled" class="status-action w-full px-3 py-2.5 rounded-xl hover:bg-red-500/15 text-left text-red-300 flex items-center gap-2.5 transition">
                         <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/></svg>
                         <span>Cancel Ride</span>
                       </button>`
                    : `<div class="my-1 border-t border-white/10"></div>
                       <button type="button" data-dispatch-id="${b.id}" class="open-dispatch-btn w-full px-3 py-2.5 rounded-xl hover:bg-gold/15 text-left text-gold-light flex items-center gap-2.5 transition">
                         ${ui.icon('repeat', 'w-3.5 h-3.5 shrink-0')}
                         <span>Reopen Booking</span>
                       </button>`
                }
              </div>
            </div>
          </div>

          <!-- On-Demand Internal Note Editor (Hidden until "Edit Note" clicked) -->
          <div id="bkNoteRow-${b.id}" class="hidden pt-2 flex items-center gap-2">
            <input type="text" data-note-input="${b.id}" value="${esc(b.admin_notes || '')}" placeholder="Internal chauffeur note..." class="flex-1 min-w-0 px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-gold" />
            <button data-save-note="${b.id}" class="min-h-[38px] px-3.5 py-2 rounded-xl bg-gold/15 border border-gold/40 hover:bg-gold/25 text-xs text-gold-light font-semibold transition shrink-0">Save</button>
          </div>
        </div>`;
        })
        .join('');
    }

    container.querySelectorAll('.bk-menu-toggle').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const menu = $(`bkMenu-${btn.dataset.menuToggle}`);
        const isOpen = menu && !menu.classList.contains('hidden');
        document.querySelectorAll('.bk-action-menu').forEach((m) => m.classList.add('hidden'));
        if (menu && !isOpen) menu.classList.remove('hidden');
      });
    });

    container.querySelectorAll('[data-toggle-note]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.bk-action-menu').forEach((m) => m.classList.add('hidden'));
        const row = $(`bkNoteRow-${btn.dataset.toggleNote}`);
        if (row) {
          row.classList.toggle('hidden');
          if (!row.classList.contains('hidden')) row.querySelector('input')?.focus();
        }
      });
    });

    container.querySelectorAll('.open-brief-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.bk-action-menu').forEach((m) => m.classList.add('hidden'));
        const bk = bookingsCache.find((x) => Number(x.id) === Number(btn.dataset.briefId));
        if (bk) openTripBriefModal(bk);
      });
    });

    container.querySelectorAll('.open-dispatch-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.bk-action-menu').forEach((m) => m.classList.add('hidden'));
        const bk = bookingsCache.find((x) => Number(x.id) === Number(btn.dataset.dispatchId));
        if (bk) openDispatchModal(bk);
      });
    });

    container.querySelectorAll('.clone-booking-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.bk-action-menu').forEach((m) => m.classList.add('hidden'));
        const bk = bookingsCache.find((x) => Number(x.id) === Number(btn.dataset.cloneId));
        if (bk) cloneBookingToManualModal(bk);
      });
    });

    container.querySelectorAll('.status-action').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (btn.disabled) return;
        document.querySelectorAll('.bk-action-menu').forEach((m) => m.classList.add('hidden'));
        if (btn.dataset.status === 'cancelled' && !confirm('Cancel this reservation and release its assigned driver & vehicle?')) {
          return;
        }
        if (btn.dataset.status === 'completed') {
          const bk = bookingsCache.find((x) => Number(x.id) === Number(btn.dataset.id));
          if (bk) {
            openCompleteTripModal(bk);
            return;
          }
        }
        btn.disabled = true;
        try {
          const res = await api(`/api/admin/bookings/${btn.dataset.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              status: btn.dataset.status,
              notify_client_sms: $('notifySmsOnStatus').checked,
            }),
          });
          if (!res.ok) {
            toast(res.error || 'Scheduling conflict prevented confirmation', true);
            const bk = bookingsCache.find((x) => Number(x.id) === Number(btn.dataset.id));
            if (bk && res.scheduling) openDispatchModal(bk, res.scheduling);
            loadBookings();
            return;
          }
          toast(`Reservation marked ${btn.dataset.status}`);
          loadBookings();
          loadOverview();
        } finally {
          btn.disabled = false;
        }
      });
    });

    container.querySelectorAll('[data-save-note]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (btn.disabled) return;
        const id = btn.dataset.saveNote;
        const note = document.querySelector(`[data-note-input="${id}"]`).value;
        btn.disabled = true;
        try {
          const res = await api(`/api/admin/bookings/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ admin_notes: note }),
          });
          if (!res.ok) {
            toast(res.error || 'Could not save note', true);
            return;
          }
          $(`bkNoteRow-${id}`)?.classList.add('hidden');
          toast('Chauffeur note saved');
          loadBookings();
        } finally {
          btn.disabled = false;
        }
      });
    });

    ui.renderPagination(pagerEl, {
      totalItems: paged.totalItems,
      page: paged.page,
      pageSize: paged.pageSize,
      pageSizes: [10, 25, 50],
      onChange: ({ page, pageSize }) => {
        bkPage = page;
        bkPageSize = pageSize;
        renderBookingsView();
      },
    });
  }

  async function loadCalendar() {
    const [bData, boData] = await Promise.all([
      api('/api/admin/bookings'),
      api('/api/admin/blackouts'),
    ]);
    calBookingsCache = bData.bookings || [];
    calBlackoutsCache = boData.blackouts || [];
    renderBlackoutsList();
    renderCalendar();
  }

  function renderBlackoutsList() {
    const el = $('blackoutsList');
    const pagerEl = $('blackoutsPager');
    if (!el) return;
    if (!calBlackoutsCache.length) {
      el.innerHTML = '<p class="text-[11px] text-slate-500">No unavailable windows blocked.</p>';
      pagerEl?.classList.add('hidden');
      return;
    }
    const paged = window.BlackSlateUI.paginateItems(calBlackoutsCache, blackoutsPage, 5);
    blackoutsPage = paged.page;

    el.innerHTML = paged.slice
      .map(
        (slot) => `
      <div class="p-2.5 rounded-xl bg-obsidian border border-red-400/25 flex items-center justify-between gap-2 text-[11px]">
        <div class="min-w-0">
          <p class="font-semibold text-red-200 truncate">${esc(slot.reason)}</p>
          <p class="text-slate-400">${esc(fmtDate(slot.start_datetime))} → ${esc(fmtDate(slot.end_datetime))}</p>
        </div>
        ${window.BlackSlateUI.actionBtn({ icon: 'trash', title: 'Remove Blackout Window', variant: 'danger', size: 'icon', attrs: `data-del-blackout="${slot.id}"` })}
      </div>`
      )
      .join('');

    el.querySelectorAll('[data-del-blackout]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (btn.disabled) return;
        if (!confirm('Remove this blackout window and reopen those hours for bookings?')) return;
        btn.disabled = true;
        try {
          const res = await api(`/api/admin/blackouts/${btn.dataset.delBlackout}`, { method: 'DELETE' });
          if (!res.ok) {
            toast(res.error || 'Could not remove blackout', true);
            return;
          }
          toast('Blackout removed');
          loadCalendar();
        } finally {
          btn.disabled = false;
        }
      });
    });

    window.BlackSlateUI.renderPagination(pagerEl, {
      totalItems: paged.totalItems,
      page: paged.page,
      pageSize: 5,
      pageSizes: [],
      hideWhenSinglePage: true,
      onChange: ({ page }) => {
        blackoutsPage = page;
        renderBlackoutsList();
      },
    });
  }

  function renderCalendar() {
    const monthNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ];
    $('calMonthLabel').textContent = `${monthNames[calMonth]} ${calYear}`;

    // Group bookings by local YYYY-MM-DD of pickup_datetime
    const byDate = {};
    for (const b of calBookingsCache) {
      const dt = new Date(b.pickup_datetime);
      if (Number.isNaN(dt.getTime())) continue;
      const key = toLocalDateKey(dt);
      if (!byDate[key]) byDate[key] = [];
      byDate[key].push(b);
    }
    Object.values(byDate).forEach((arr) =>
      arr.sort((a, b) => new Date(a.pickup_datetime).getTime() - new Date(b.pickup_datetime).getTime())
    );

    const firstDay = new Date(calYear, calMonth, 1).getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const todayKey = toLocalDateKey(new Date());
    const pad = (n) => String(n).padStart(2, '0');

    let cells = '';
    for (let i = 0; i < firstDay; i++) {
      cells += '<div class="min-h-[64px] sm:min-h-[82px] rounded-xl bg-obsidian/30 border border-white/5"></div>';
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const key = `${calYear}-${pad(calMonth + 1)}-${pad(day)}`;
      const items = byDate[key] || [];
      const isToday = key === todayKey;
      const isSelected = key === calSelectedDateKey;

      const dots = items
        .slice(0, 4)
        .map((b) => {
          const c =
            b.status === 'confirmed'
              ? 'bg-emerald-400'
              : b.status === 'completed'
              ? 'bg-blue-400'
              : b.status === 'cancelled'
              ? 'bg-red-400/70'
              : 'bg-amber-400';
          return `<span class="w-1.5 h-1.5 rounded-full ${c}"></span>`;
        })
        .join('');

      const firstTime = items[0] ? fmtTimeCT(items[0].pickup_datetime) : '';

      cells += `
        <button type="button" data-cal-date="${key}" class="cal-day-btn min-h-[64px] sm:min-h-[82px] p-2 rounded-xl border text-left flex flex-col justify-between transition ${
          isSelected
            ? 'bg-gold/15 border-gold shadow-md'
            : isToday
            ? 'bg-obsidian border-gold/50'
            : 'bg-obsidian/80 border-white/10 hover:border-white/30'
        }">
          <div class="flex items-center justify-between gap-1">
            <span class="text-xs font-semibold tabular-nums ${
              isSelected || isToday ? 'text-gold-light' : 'text-slate-200'
            }">${day}</span>
            ${
              items.length
                ? `<span class="text-[10px] px-1.5 py-0.5 rounded-md bg-white/10 text-white font-semibold tabular-nums">${items.length}</span>`
                : ''
            }
          </div>
          <div class="space-y-1">
            ${
              firstTime
                ? `<p class="hidden sm:block text-[10px] text-slate-300 truncate">${esc(firstTime)}</p>`
                : ''
            }
            <div class="flex items-center gap-1">${dots}</div>
          </div>
        </button>`;
    }

    $('calGrid').innerHTML = cells;
    document.querySelectorAll('.cal-day-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        calSelectedDateKey = btn.dataset.calDate;
        calAgendaPage = 1;
        renderCalendar();
      });
    });

    // Render Selected Day Agenda (Paginated)
    const [sy, sm, sd] = calSelectedDateKey.split('-').map(Number);
    const selDate = new Date(sy, sm - 1, sd);
    const dayItems = byDate[calSelectedDateKey] || [];
    $('calSelectedDayLabel').textContent = selDate.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    $('calSelectedDayCount').textContent =
      dayItems.length === 1 ? '1 reservation scheduled' : `${dayItems.length} reservations scheduled`;

    if (!dayItems.length) {
      $('calDayAgenda').innerHTML =
        '<div class="p-6 text-center rounded-xl bg-obsidian/70 border border-white/10 text-xs text-slate-400">No pickups scheduled for this date.</div>';
      $('calAgendaPager')?.classList.add('hidden');
      return;
    }

    const pagedAgenda = window.BlackSlateUI.paginateItems(dayItems, calAgendaPage, 5);
    calAgendaPage = pagedAgenda.page;

    $('calDayAgenda').innerHTML = pagedAgenda.slice
      .map((b) => {
        const t = fmtTimeCT(b.pickup_datetime);
        const endT = b.estimated_end_datetime ? fmtTimeCT(b.estimated_end_datetime) : '';
        const badge = statusBadgeCls(b.status);
        return `
        <div data-cal-card="${b.id}" class="cal-agenda-card p-4 rounded-xl bg-obsidian border border-white/[0.08] hover:border-gold/45 space-y-2.5 text-xs cursor-pointer transition group">
          <div class="flex items-center justify-between gap-2">
            <span class="font-semibold text-gold-light tabular-nums">${esc(t)}${endT ? ` → ${esc(endT)}` : ''} · <span class="font-mono">${esc(b.reference_code)}</span></span>
            <span class="px-2 py-0.5 rounded-full border text-[10px] uppercase font-semibold ${badge}">${esc(b.status)}</span>
          </div>
          <div class="space-y-1">
            <div class="flex items-center justify-between gap-2">
              <p class="font-semibold text-white truncate">${esc(b.customer_name)}</p>
              <span class="text-[11px] text-slate-400 shrink-0">${esc(b.driver_name || 'Unassigned')} · ${b.passengers} pax</span>
            </div>
            <p class="text-slate-300 flex items-center gap-1.5 truncate">
              <svg class="w-3 h-3 text-gold-light shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
              <span class="truncate">${esc(b.pickup_address)}</span>
            </p>
            ${
              b.dropoff_address
                ? `<p class="text-slate-400 flex items-center gap-1.5 truncate">
                    <svg class="w-3 h-3 text-emerald-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/></svg>
                    <span class="truncate">${esc(b.dropoff_address)}</span>
                  </p>`
                : ''
            }
          </div>
          <div class="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
            <span class="font-serif text-base font-semibold text-white tabular-nums">${money(b.estimated_total)}</span>
            <div class="flex items-center gap-1.5">
              ${
                b.status === 'pending'
                  ? `<button type="button" data-cal-status="${b.id}" data-next="confirmed" class="cal-quick-btn px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-300 font-semibold transition">Confirm</button>`
                  : ''
              }
              <button type="button" data-cal-brief="${b.id}" class="cal-brief-btn px-3 py-1.5 rounded-lg bg-gold/15 group-hover:bg-gold group-hover:text-obsidian border border-gold/40 text-gold-light font-semibold inline-flex items-center gap-1.5 transition">
                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" x2="9" y1="3" y2="18"/><line x1="15" x2="15" y1="6" y2="21"/></svg>
                <span>Trip Brief</span>
              </button>
            </div>
          </div>
        </div>`;
      })
      .join('');

    document.querySelectorAll('.cal-agenda-card').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('button, a')) return;
        const bk = calBookingsCache.find((x) => Number(x.id) === Number(card.dataset.calCard));
        if (bk) openTripBriefModal(bk);
      });
    });

    document.querySelectorAll('.cal-brief-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const bk = calBookingsCache.find((x) => Number(x.id) === Number(btn.dataset.calBrief));
        if (bk) openTripBriefModal(bk);
      });
    });

    document.querySelectorAll('.cal-quick-btn').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (btn.disabled) return;
        btn.disabled = true;
        try {
          const res = await api(`/api/admin/bookings/${btn.dataset.calStatus}`, {
            method: 'PATCH',
            body: JSON.stringify({
              status: btn.dataset.next,
              notify_client_sms: $('notifySmsOnStatus')?.checked ?? true,
            }),
          });
          if (!res.ok) {
            toast(res.error || 'Scheduling conflict prevented confirmation', true);
            const bk = calBookingsCache.find((x) => Number(x.id) === Number(btn.dataset.calStatus));
            if (bk && res.scheduling) openDispatchModal(bk, res.scheduling);
            loadCalendar();
            return;
          }
          toast('Reservation confirmed');
          loadCalendar();
          loadOverview();
        } finally {
          btn.disabled = false;
        }
      });
    });

    window.BlackSlateUI.renderPagination($('calAgendaPager'), {
      totalItems: pagedAgenda.totalItems,
      page: pagedAgenda.page,
      pageSize: 5,
      pageSizes: [],
      hideWhenSinglePage: true,
      onChange: ({ page }) => {
        calAgendaPage = page;
        renderCalendar();
      },
    });
  }

  async function loadFleet() {
    const [fData, dData] = await Promise.all([api('/api/admin/fleet'), api('/api/admin/drivers')]);
    fleetCache = fData.fleet || [];
    driversCache = dData.drivers || [];
    renderFleetList();
    renderDriversList();
  }

  function renderDriversList() {
    const list = $('driversAdminList');
    if (!list) return;
    const ui = window.BlackSlateUI;
    if (!driversCache.length) {
      list.innerHTML = '<p class="text-xs text-slate-500">No drivers configured yet.</p>';
      return;
    }
    list.innerHTML = driversCache
      .map(
        (d) => `
      <div class="p-3.5 rounded-xl bg-obsidian border border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div>
          <p class="font-semibold text-white">${esc(d.name)} <span class="ml-2 px-2 py-0.5 rounded-full text-[10px] ${
            d.active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-700 text-slate-400'
          }">${d.active ? 'Active' : 'Inactive'}</span></p>
          <p class="text-slate-400 mt-0.5">${esc(d.phone || 'No phone')} · ${esc(d.email || 'No email')}</p>
        </div>
        <div class="flex items-center gap-1.5">
          ${ui.actionBtn({
            icon: 'power',
            label: d.active ? 'Disable' : 'Enable',
            title: d.active ? 'Disable Driver' : 'Enable Driver',
            variant: 'neutral',
            size: 'sm',
            attrs: `data-toggle-driver="${d.id}"`,
          })}
          ${ui.actionBtn({
            icon: 'trash',
            title: 'Remove Driver',
            variant: 'danger',
            size: 'icon',
            attrs: `data-del-driver="${d.id}"`,
          })}
        </div>
      </div>`
      )
      .join('');

    list.querySelectorAll('[data-toggle-driver]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (btn.disabled) return;
        const d = driversCache.find((x) => Number(x.id) === Number(btn.dataset.toggleDriver));
        if (!d) return;
        btn.disabled = true;
        try {
          const res = await api(`/api/admin/drivers/${d.id}`, {
            method: 'PUT',
            body: JSON.stringify({ ...d, active: d.active ? 0 : 1 }),
          });
          if (!res.ok) {
            toast(res.error || 'Could not update driver', true);
            return;
          }
          toast(`Driver ${d.active ? 'disabled' : 'enabled'}`);
          loadFleet();
        } finally {
          btn.disabled = false;
        }
      });
    });

    list.querySelectorAll('[data-del-driver]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Remove this driver from the roster?')) return;
        const res = await api(`/api/admin/drivers/${btn.dataset.delDriver}`, { method: 'DELETE' });
        if (!res.ok) {
          toast(res.error || 'Could not remove driver', true);
          return;
        }
        toast('Driver removed');
        loadFleet();
      });
    });
  }

  // =========================================================================
  // DIRECT VEHICLE PHOTO UPLOAD (Client-Side Smart Resize + D1 Media API)
  // =========================================================================
  async function compressFleetImageFile(file) {
    if (!file || !file.type || !/^image\/(jpeg|jpg|png|webp|heic|heif)$/i.test(file.type)) {
      throw new Error('Please choose a JPG, PNG, or WebP photo.');
    }
    const imgUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not read that image file. Try JPG, PNG, or WebP.'));
        el.src = imgUrl;
      });

      const encodeAt = async (maxDim, quality) => {
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
        const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', quality));
        if (!blob) throw new Error('Unable to optimize photo.');
        return blob;
      };

      let blob = await encodeAt(1400, 0.85);
      if (blob.size > 650000) blob = await encodeAt(1200, 0.78);
      if (blob.size > 850000) blob = await encodeAt(1000, 0.7);
      if (blob.size > 900000) throw new Error('Photo is still too large after compression. Try a smaller image.');
      return blob;
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  }

  async function uploadFleetPhotoFile(file, { urlInput, previewImg, cardImg, statusEl, uploadBtn }) {
    if (!file) return;
    if (uploadBtn) uploadBtn.disabled = true;
    if (statusEl) {
      statusEl.className = 'text-[11px] text-gold-light';
      statusEl.textContent = 'Optimizing photo...';
    }
    try {
      const blob = await compressFleetImageFile(file);
      if (statusEl) statusEl.textContent = `Uploading (${Math.max(1, Math.round(blob.size / 1024))} KB)...`;

      const res = await fetch('/api/admin/media', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': blob.type || 'image/jpeg' },
        body: blob,
      });
      const data = await res.json().catch(() => ({ ok: false, error: 'Upload failed.' }));
      if (!res.ok || !data.ok || !data.url) {
        throw new Error(data.error || 'Could not upload photo.');
      }

      if (urlInput) urlInput.value = data.url;
      if (previewImg) previewImg.src = data.url;
      if (cardImg) cardImg.src = data.url;
      if (statusEl) {
        statusEl.className = 'text-[11px] text-emerald-300 font-medium';
        statusEl.textContent = `✓ Uploaded (${Math.max(1, Math.round((data.byte_size || blob.size) / 1024))} KB) — click Save Vehicle`;
      }
      toast('Photo uploaded — click Save Vehicle to publish');
    } catch (err) {
      if (statusEl) {
        statusEl.className = 'text-[11px] text-rose-300';
        statusEl.textContent = err?.message || 'Upload failed';
      }
      toast(err?.message || 'Could not upload photo', true);
    } finally {
      if (uploadBtn) uploadBtn.disabled = false;
    }
  }

  function bindFleetPhotoDropzone({ dropEl, fileInput, uploadBtn, urlInput, previewImg, cardImg, statusEl }) {
    if (!fileInput || !uploadBtn) return;
    uploadBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', async () => {
      const f = fileInput.files?.[0];
      if (f) await uploadFleetPhotoFile(f, { urlInput, previewImg, cardImg, statusEl, uploadBtn });
      fileInput.value = '';
    });
    if (urlInput && previewImg) {
      urlInput.addEventListener('change', () => {
        const val = urlInput.value.trim();
        if (val) previewImg.src = val;
      });
    }
    if (dropEl) {
      ['dragenter', 'dragover'].forEach((ev) => {
        dropEl.addEventListener(ev, (e) => {
          e.preventDefault();
          dropEl.classList.add('border-gold', 'bg-gold/10');
        });
      });
      ['dragleave', 'drop'].forEach((ev) => {
        dropEl.addEventListener(ev, (e) => {
          e.preventDefault();
          dropEl.classList.remove('border-gold', 'bg-gold/10');
        });
      });
      dropEl.addEventListener('drop', async (e) => {
        const f = e.dataTransfer?.files?.[0];
        if (f) await uploadFleetPhotoFile(f, { urlInput, previewImg, cardImg, statusEl, uploadBtn });
      });
    }
  }

  // Bind + Add Vehicle photo uploader once
  bindFleetPhotoDropzone({
    dropEl: $('newFleetUploadDrop'),
    fileInput: $('newFleetFileInput'),
    uploadBtn: $('newFleetUploadBtn'),
    urlInput: $('newFleetImage'),
    previewImg: $('newFleetPreview'),
    statusEl: $('newFleetUploadStatus'),
  });

  function renderFleetList() {
    const ui = window.BlackSlateUI;
    const paged = ui.paginateItems(fleetCache, fleetPage, 5);
    fleetPage = paged.page;

    $('fleetAdminList').innerHTML = paged.slice
      .map(
        (v) => `
      <div data-fleet-card="${v.id}" class="rounded-2xl bg-graphite border border-white/10 overflow-hidden text-xs">
        <div class="p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center gap-4">
          <img src="${esc(v.image_url)}" alt="${esc(v.name)}" data-fleet-card-img="${v.id}" class="w-full sm:w-36 h-32 sm:h-24 object-cover rounded-xl border border-white/10 shrink-0" />
          <div class="min-w-0 flex-1 space-y-1.5">
            <div class="flex flex-wrap items-center gap-2">
              <h4 class="text-sm sm:text-base font-semibold text-white truncate">${esc(v.name)}</h4>
              <span class="px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider ${
                v.active ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30' : 'bg-slate-700/60 text-slate-400 border border-white/10'
              }">${v.active ? 'Visible' : 'Hidden'}</span>
            </div>
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
              <span class="inline-flex items-center gap-1">${ui.icon('users', 'w-3.5 h-3.5 text-gold-light')} ${v.max_passengers} pax</span>
              <span class="inline-flex items-center gap-1">${ui.icon('briefcase', 'w-3.5 h-3.5 text-gold-light')} ${v.max_luggage} bags</span>
              <span>${v.year} · ${esc(v.color || 'Obsidian Black')}</span>
            </div>
            ${v.description ? `<p class="text-[11px] text-slate-400 line-clamp-2">${esc(v.description)}</p>` : ''}
          </div>
          <div class="flex items-center gap-1.5 self-end sm:self-center shrink-0">
            ${ui.actionBtn({
              icon: 'pencil',
              label: 'Edit',
              title: 'Edit Vehicle Details',
              variant: 'goldOutline',
              size: 'sm',
              attrs: `data-fleet-edit-toggle="${v.id}"`,
            })}
            ${ui.actionBtn({
              icon: v.active ? 'eyeOff' : 'eye',
              title: v.active ? 'Hide from Public Website' : 'Show on Public Website',
              variant: 'neutral',
              size: 'icon',
              attrs: `data-fleet-toggle-active="${v.id}"`,
            })}
            ${ui.actionBtn({
              icon: 'trash',
              title: 'Delete Vehicle',
              variant: 'danger',
              size: 'icon',
              attrs: `data-fleet-delete="${v.id}"`,
            })}
          </div>
        </div>

        <form data-fleet-id="${v.id}" class="fleet-edit-form hidden border-t border-white/10 bg-obsidian/55 p-4 sm:p-5 space-y-3">
          <div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <label class="sm:col-span-2 space-y-1">
              <span class="text-slate-400">Vehicle Name</span>
              <input name="name" value="${esc(v.name)}" class="w-full px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-white" />
            </label>
            <label class="space-y-1">
              <span class="text-slate-400">Max Pax</span>
              <input name="max_passengers" type="number" value="${v.max_passengers}" class="w-full px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-white" />
            </label>
            <label class="space-y-1">
              <span class="text-slate-400">Max Luggage</span>
              <input name="max_luggage" type="number" value="${v.max_luggage}" class="w-full px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-white" />
            </label>
            <label class="space-y-1">
              <span class="text-slate-400">Color</span>
              <input name="color" value="${esc(v.color)}" class="w-full px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-white" />
            </label>
            <label class="space-y-1">
              <span class="text-slate-400">Year</span>
              <input name="year" type="number" value="${v.year}" class="w-full px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-white" />
            </label>
            <div class="sm:col-span-4 space-y-1.5">
              <span class="block text-slate-400">Vehicle Photo (Upload directly or paste URL)</span>
              <div class="fleet-photo-drop p-3 rounded-xl bg-obsidian border border-dashed border-white/15 hover:border-gold/50 flex flex-col sm:flex-row items-start sm:items-center gap-3 transition">
                <img src="${esc(v.image_url)}" alt="${esc(v.name)} preview" class="fleet-photo-preview w-24 h-16 rounded-lg object-cover border border-white/10 shrink-0" />
                <div class="flex-1 min-w-0 w-full space-y-2">
                  <div class="flex flex-wrap items-center gap-2">
                    <input type="file" accept="image/jpeg,image/png,image/webp" class="fleet-photo-file hidden" />
                    <button type="button" class="fleet-photo-upload-btn px-3.5 py-2 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/40 text-gold-light font-semibold text-xs inline-flex items-center gap-1.5 transition">
                      <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/></svg>
                      <span>Upload Photo</span>
                    </button>
                    <span class="fleet-photo-status text-[11px] text-slate-400">JPG, PNG, or WebP · Drag &amp; drop or tap to choose</span>
                  </div>
                  <input name="image_url" value="${esc(v.image_url)}" placeholder="Or paste /assets/... or https://... URL" class="w-full px-3 py-1.5 rounded-lg bg-graphite border border-white/10 text-[11px] text-slate-300 focus:outline-none focus:border-gold/60" />
                </div>
              </div>
            </div>
            <label class="sm:col-span-4 space-y-1">
              <span class="text-slate-400">Description</span>
              <textarea name="description" rows="3" class="w-full px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-white">${esc(v.description)}</textarea>
            </label>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label class="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
              <input name="active" type="checkbox" ${v.active ? 'checked' : ''} class="accent-[#C8A96A]" /> Active on public website
            </label>
            <div class="flex items-center gap-2">
              ${ui.actionBtn({ icon: 'x', label: 'Cancel', title: 'Close Editor', variant: 'neutral', size: 'sm', attrs: `data-fleet-edit-cancel="${v.id}"` })}
              ${ui.actionBtn({ icon: 'save', label: 'Save Vehicle', title: 'Save Vehicle', variant: 'gold', size: 'sm', type: 'submit' })}
            </div>
          </div>
        </form>
      </div>`
      )
      .join('');

    document.querySelectorAll('[data-fleet-edit-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const card = btn.closest('[data-fleet-card]');
        card?.querySelector('.fleet-edit-form')?.classList.toggle('hidden');
      });
    });

    document.querySelectorAll('[data-fleet-edit-cancel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const card = btn.closest('[data-fleet-card]');
        card?.querySelector('.fleet-edit-form')?.classList.add('hidden');
      });
    });

    document.querySelectorAll('[data-fleet-toggle-active]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (btn.disabled) return;
        const id = Number(btn.dataset.fleetToggleActive);
        const orig = fleetCache.find((x) => x.id === id);
        if (!orig) return;
        btn.disabled = true;
        try {
          const res = await api(`/api/admin/fleet/${id}`, {
            method: 'PUT',
            body: JSON.stringify({ ...orig, active: !orig.active }),
          });
          if (!res.ok) {
            toast(res.error || 'Could not update vehicle visibility', true);
            return;
          }
          toast(orig.active ? 'Vehicle hidden from website' : 'Vehicle visible on website');
          loadFleet();
        } finally {
          btn.disabled = false;
        }
      });
    });

    document.querySelectorAll('[data-fleet-delete]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.fleetDelete);
        const orig = fleetCache.find((x) => x.id === id);
        if (!confirm(`Delete "${orig?.name || 'this vehicle'}" from your fleet?`)) return;
        const res = await api(`/api/admin/fleet/${id}`, { method: 'DELETE' });
        if (!res.ok) {
          toast(res.error || 'Could not delete vehicle', true);
          return;
        }
        toast('Vehicle deleted');
        loadFleet();
      });
    });

    document.querySelectorAll('.fleet-edit-form').forEach((form) => {
      const card = form.closest('[data-fleet-card]');
      bindFleetPhotoDropzone({
        dropEl: form.querySelector('.fleet-photo-drop'),
        fileInput: form.querySelector('.fleet-photo-file'),
        uploadBtn: form.querySelector('.fleet-photo-upload-btn'),
        urlInput: form.querySelector('input[name="image_url"]'),
        previewImg: form.querySelector('.fleet-photo-preview'),
        cardImg: card?.querySelector('[data-fleet-card-img]'),
        statusEl: form.querySelector('.fleet-photo-status'),
      });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        await withSubmitLock(form, async () => {
          const fd = new FormData(form);
          const orig = fleetCache.find((x) => x.id === Number(form.dataset.fleetId));
          const res = await api(`/api/admin/fleet/${form.dataset.fleetId}`, {
            method: 'PUT',
            body: JSON.stringify({
              name: fd.get('name'),
              year: Number(fd.get('year')),
              make_model: fd.get('name'),
              color: fd.get('color'),
              max_passengers: Number(fd.get('max_passengers')),
              max_luggage: Number(fd.get('max_luggage')),
              image_url: fd.get('image_url'),
              description: fd.get('description'),
              amenities: orig?.amenities || [],
              active: form.querySelector('input[name="active"]').checked,
            }),
          });
          if (!res.ok) {
            toast(res.error || 'Could not save vehicle', true);
            return;
          }
          toast('Vehicle saved');
          loadFleet();
        });
      });
    });

    ui.renderPagination($('fleetPager'), {
      totalItems: paged.totalItems,
      page: paged.page,
      pageSize: 5,
      pageSizes: [],
      hideWhenSinglePage: true,
      onChange: ({ page }) => {
        fleetPage = page;
        renderFleetList();
      },
    });
  }

  async function loadRatesAndZones() {
    const [pRes, zRes] = await Promise.all([api('/api/admin/pricing'), api('/api/admin/zones')]);
    const p = pRes.pricing;
    $('cfgBase').value = p.p2p_base_fare;
    $('cfgMile').value = p.p2p_per_mile;
    $('cfgMinFare').value = p.p2p_min_fare;
    $('cfgHourly').value = p.hourly_rate;
    $('cfgHourlyMin').value = p.hourly_min_hours;
    $('cfgNotice').value = p.min_advance_notice_hours;
    if ($('cfgOpBuffer')) $('cfgOpBuffer').value = p.operational_buffer_minutes ?? 15;
    if ($('cfgSafetyMult')) $('cfgSafetyMult').value = p.traffic_safety_multiplier ?? 1.15;

    zonesCache = zRes.zones || [];
    renderZonesTable();
  }

  function renderZonesTable() {
    const ui = window.BlackSlateUI;
    const container = $('zonesAdminList');
    const pagerEl = $('zonesPager');
    if (!container) return;

    if (!zonesCache.length) {
      container.innerHTML = '<p class="text-xs text-slate-500">No flat airport zones configured.</p>';
      pagerEl?.classList.add('hidden');
      return;
    }

    const sorted = ui.sortItems(zonesCache, zonesSort.key, zonesSort.dir, {
      name: (z) => z.name || '',
      origin_label: (z) => `${z.origin_label || ''} ${z.direction || ''}`,
      flat_rate: { get: (z) => Number(z.flat_rate || 0), type: 'number' },
    });

    const paged = ui.paginateItems(sorted, zonesPage, zonesPageSize);
    zonesPage = paged.page;

    const cols = [
      { key: 'name', label: 'Zone' },
      { key: 'origin_label', label: 'Origin · Direction' },
      { key: 'flat_rate', label: 'Flat Rate ($)', align: 'right' },
    ];

    container.innerHTML = `
      <table id="zonesAdminTable" class="w-full text-left text-xs border-collapse">
        <thead>
          <tr class="border-b border-white/10 text-slate-400 uppercase text-[10px] tracking-wider">
            ${cols
              .map((c) =>
                ui.sortHeaderHtml({
                  key: c.key,
                  label: c.label,
                  activeKey: zonesSort.key,
                  activeDir: zonesSort.dir,
                  align: c.align || 'left',
                })
              )
              .join('')}
            <th class="py-2.5 pl-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-white/10 text-slate-300">
          ${paged.slice
            .map(
              (z) => `
            <tr class="hover:bg-white/[0.03] transition">
              <td class="py-3 pr-3 font-semibold text-white whitespace-nowrap">${esc(z.name)}</td>
              <td class="py-3 pr-3 text-slate-400">${esc(z.origin_label)} · ${esc(z.direction)}</td>
              <td class="py-3 pr-3 text-right whitespace-nowrap">
                <div class="inline-flex items-center gap-1.5 justify-end">
                  <span class="text-slate-500">$</span>
                  <input type="number" step="1" value="${z.flat_rate}" data-zone-rate="${z.id}" class="w-20 px-2.5 py-1.5 rounded-lg bg-obsidian border border-white/15 text-white text-right font-semibold tabular-nums" />
                </div>
              </td>
              <td class="py-3 pl-3 text-right whitespace-nowrap">
                <div class="inline-flex items-center gap-1.5">
                  ${ui.actionBtn({ icon: 'save', title: 'Save Flat Rate', variant: 'gold', size: 'icon', attrs: `data-save-zone="${z.id}"` })}
                  ${ui.actionBtn({ icon: 'trash', title: 'Delete Zone', variant: 'danger', size: 'icon', attrs: `data-del-zone="${z.id}"` })}
                </div>
              </td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>`;

    ui.bindSortHeaders(container, zonesSort, () => {
      zonesPage = 1;
      renderZonesTable();
    });

    container.querySelectorAll('[data-save-zone]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (btn.disabled) return;
        const id = Number(btn.dataset.saveZone);
        const z = zonesCache.find((x) => x.id === id);
        const rate = Number(container.querySelector(`[data-zone-rate="${id}"]`).value);
        btn.disabled = true;
        try {
          const res = await api(`/api/admin/zones/${id}`, {
            method: 'PUT',
            body: JSON.stringify({ ...z, flat_rate: rate }),
          });
          if (!res.ok) {
            toast(res.error || 'Could not update flat rate', true);
            return;
          }
          toast('Flat zone rate updated');
          loadRatesAndZones();
        } finally {
          btn.disabled = false;
        }
      });
    });

    container.querySelectorAll('[data-del-zone]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this flat zone?')) return;
        const res = await api(`/api/admin/zones/${btn.dataset.delZone}`, { method: 'DELETE' });
        if (!res.ok) {
          toast(res.error || 'Could not delete zone', true);
          return;
        }
        toast('Zone deleted');
        loadRatesAndZones();
      });
    });

    ui.renderPagination(pagerEl, {
      totalItems: paged.totalItems,
      page: paged.page,
      pageSize: paged.pageSize,
      pageSizes: [10, 25],
      onChange: ({ page, pageSize }) => {
        zonesPage = page;
        zonesPageSize = pageSize;
        renderZonesTable();
      },
    });
  }

  async function loadVouchers() {
    const data = await api('/api/admin/vouchers');
    vouchersCache = data.vouchers || [];
    renderVouchersTable();
  }

  function renderVouchersTable() {
    const ui = window.BlackSlateUI;
    const container = $('vouchersAdminList');
    const pagerEl = $('vouchersPager');
    if (!container) return;

    if (!vouchersCache.length) {
      container.innerHTML = '<p class="text-xs text-slate-500">No vouchers created yet.</p>';
      pagerEl?.classList.add('hidden');
      return;
    }

    const q = voucherSearchQuery.trim().toLowerCase();
    const filtered = vouchersCache.filter((v) => {
      const isExhausted = Boolean(v.max_uses && Number(v.uses_count) >= Number(v.max_uses));
      const isCard = Number(v.max_uses) === 1;
      if (voucherFilter === 'active' && (!v.active || isExhausted)) return false;
      if (voucherFilter === 'used' && !isExhausted && Number(v.uses_count || 0) === 0) return false;
      if (voucherFilter === 'card' && !isCard) return false;
      if (q) {
        const hay = `${v.code || ''} ${v.description || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!filtered.length) {
      container.innerHTML = '<p class="text-xs text-slate-500 py-4 text-center">No promo codes match your search or filter.</p>';
      pagerEl?.classList.add('hidden');
      return;
    }

    const sorted = ui.sortItems(filtered, vouchersSort.key, vouchersSort.dir, {
      code: (v) => v.code || '',
      discount_value: { get: (v) => Number(v.discount_value || 0), type: 'number' },
      min_fare: { get: (v) => Number(v.min_fare || 0), type: 'number' },
      uses_count: { get: (v) => Number(v.uses_count || 0), type: 'number' },
      active: { get: (v) => Number(v.active || 0), type: 'number' },
    });

    const paged = ui.paginateItems(sorted, vouchersPage, vouchersPageSize);
    vouchersPage = paged.page;

    const cols = [
      { key: 'code', label: 'Code' },
      { key: 'discount_value', label: 'Discount' },
      { key: 'min_fare', label: 'Min Fare' },
      { key: 'uses_count', label: 'Uses' },
      { key: 'active', label: 'Status' },
    ];

    container.innerHTML = `
      <table id="vouchersAdminTable" class="w-full text-left text-xs border-collapse">
        <thead>
          <tr class="border-b border-white/10 text-slate-400 uppercase text-[10px] tracking-wider">
            ${cols
              .map((c) =>
                ui.sortHeaderHtml({
                  key: c.key,
                  label: c.label,
                  activeKey: vouchersSort.key,
                  activeDir: vouchersSort.dir,
                })
              )
              .join('')}
            <th class="py-2.5 pl-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-white/10 text-slate-300">
          ${paged.slice
            .map(
              (v) => `
            <tr class="hover:bg-white/[0.03] transition">
              <td class="py-3 pr-3">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <p class="font-mono font-bold text-gold-light">${esc(v.code)}</p>
                  ${Number(v.max_uses) === 1 ? '<span class="px-1.5 py-0.5 rounded bg-gold/15 border border-gold/30 text-[9px] uppercase tracking-wider text-gold-light font-semibold">1-Use Card</span>' : ''}
                  ${v.max_uses && Number(v.uses_count) >= Number(v.max_uses) ? '<span class="px-1.5 py-0.5 rounded bg-slate-700/70 text-[9px] uppercase tracking-wider text-slate-300 font-semibold">Used</span>' : ''}
                </div>
                <p class="text-[11px] text-slate-400 truncate max-w-[180px]">${esc(v.description || 'Promo code')}</p>
              </td>
              <td class="py-3 pr-3 whitespace-nowrap text-white font-medium tabular-nums">${
                v.discount_type === 'percent' ? v.discount_value + '% off' : money(v.discount_value) + ' off'
              }</td>
              <td class="py-3 pr-3 whitespace-nowrap tabular-nums text-slate-300">${money(v.min_fare)}</td>
              <td class="py-3 pr-3 whitespace-nowrap tabular-nums text-slate-300">${v.uses_count}${v.max_uses ? '/' + v.max_uses : ''}</td>
              <td class="py-3 pr-3 whitespace-nowrap">
                ${ui.actionBtn({
                  icon: v.active ? 'pause' : 'play',
                  label: v.active ? 'Active' : 'Paused',
                  title: v.active ? 'Pause Promo Code' : 'Activate Promo Code',
                  variant: v.active ? 'emerald' : 'neutral',
                  size: 'sm',
                  attrs: `data-toggle-v="${v.id}" data-active="${v.active}"`,
                })}
              </td>
              <td class="py-3 pl-3 text-right whitespace-nowrap">
                <div class="inline-flex items-center gap-1.5">
                  ${ui.actionBtn({ icon: 'pencil', title: 'Edit Promo Code', variant: 'goldOutline', size: 'icon', attrs: `data-edit-v="${v.id}"` })}
                  ${ui.actionBtn({ icon: 'trash', title: 'Delete Promo Code', variant: 'danger', size: 'icon', attrs: `data-del-v="${v.id}"` })}
                </div>
              </td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>`;

    ui.bindSortHeaders(container, vouchersSort, () => {
      vouchersPage = 1;
      renderVouchersTable();
    });

    container.querySelectorAll('[data-toggle-v]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (btn.disabled) return;
        btn.disabled = true;
        try {
          const res = await api(`/api/admin/vouchers/${btn.dataset.toggleV}`, {
            method: 'PUT',
            body: JSON.stringify({ active: btn.dataset.active !== '1' }),
          });
          if (!res.ok) {
            toast(res.error || 'Could not update promo code', true);
            return;
          }
          toast('Voucher updated');
          loadVouchers();
        } finally {
          btn.disabled = false;
        }
      });
    });

    container.querySelectorAll('[data-edit-v]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const v = vouchersCache.find((x) => Number(x.id) === Number(btn.dataset.editV));
        if (!v) return;
        editingVoucherId = v.id;
        $('vCode').value = v.code || '';
        $('vDesc').value = v.description || '';
        $('vType').value = v.discount_type || 'percent';
        $('vValue').value = v.discount_value ?? 10;
        $('vMinFare').value = v.min_fare ?? 0;
        $('vMaxUses').value = v.max_uses ?? '';
        if ($('voucherFormTitle')) $('voucherFormTitle').textContent = `Edit Promo Code · ${v.code}`;
        if ($('voucherFormSubmitBtn')) $('voucherFormSubmitBtn').textContent = 'Update Promo';
        window.BlackSlateUI?.syncSelects();
        $('addVoucherForm')?.classList.remove('hidden');
        $('addVoucherForm')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    });

    container.querySelectorAll('[data-del-v]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this promo code?')) return;
        const res = await api(`/api/admin/vouchers/${btn.dataset.delV}`, { method: 'DELETE' });
        if (!res.ok) {
          toast(res.error || 'Could not delete promo code', true);
          return;
        }
        toast('Voucher deleted');
        loadVouchers();
      });
    });

    ui.renderPagination(pagerEl, {
      totalItems: paged.totalItems,
      page: paged.page,
      pageSize: paged.pageSize,
      pageSizes: [10, 25],
      onChange: ({ page, pageSize }) => {
        vouchersPage = page;
        vouchersPageSize = pageSize;
        renderVouchersTable();
      },
    });
  }

  async function loadSettings() {
    const data = await api('/api/admin/settings');
    const s = data.settings;
    $('setPublicPhone').value = s.public_phone;
    $('setPublicEmail').value = s.public_email;
    $('setDispatchEmail').value = s.dispatch_email;
    $('setDispatchPhone').value = s.dispatch_phone;
    $('setSmsEnabled').checked = s.sms_enabled === 1;
    $('setEmailEnabled').checked = s.email_enabled === 1;
    $('setBio').value = s.executive_bio;
    $('setCancel').value = s.cancellation_policy;
    $('setWait').value = s.wait_time_policy;
  }

  // Wire up controls
  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('loginBtn');
    if (btn?.disabled) return;
    $('loginError').classList.add('hidden');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Signing In...';
    }
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: $('adminPassword').value }),
      });
      const raw = await res.text();
      let data = { ok: false, error: 'Unable to sign in.' };
      try { data = JSON.parse(raw); } catch {}
      if (!data.ok) {
        $('loginError').textContent = data.error || 'Invalid password';
        $('loginError').classList.remove('hidden');
        return;
      }
      if ($('adminPassword')) $('adminPassword').value = '';
      showApp();
      switchTab('overview');
    } catch {
      $('loginError').textContent = 'Network error. Please check your connection and try again.';
      $('loginError').classList.remove('hidden');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Sign In';
      }
    }
  });

  const handleLogout = async () => {
    await fetch('/api/admin/logout', { method: 'POST' });
    if ($('adminPassword')) $('adminPassword').value = '';
    showLogin();
  };
  $('logoutBtn')?.addEventListener('click', handleLogout);
  $('mobileLogoutBtn')?.addEventListener('click', handleLogout);

  $('globalRefreshBtn')?.addEventListener('click', () => {
    switchTab(activeTab);
    toast('Refreshed');
  });

  $('jumpPendingBtn')?.addEventListener('click', () => {
    activeStatusFilter = 'pending';
    updateStatusPills();
    switchTab('bookings');
  });

  $('kpiTotalCard')?.addEventListener('click', () => {
    activeStatusFilter = 'all';
    updateStatusPills();
    switchTab('bookings');
  });
  $('kpiVouchersCard')?.addEventListener('click', () => switchTab('vouchers'));

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll('.status-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeStatusFilter = btn.dataset.status;
      bkPage = 1;
      updateStatusPills();
      loadBookings();
    });
  });

  $('bookingSearch')?.addEventListener('input', () => {
    clearTimeout($('bookingSearch')._t);
    $('bookingSearch')._t = setTimeout(() => {
      bkPage = 1;
      loadBookings();
    }, 220);
  });

  $('voucherSearch')?.addEventListener('input', (e) => {
    voucherSearchQuery = e.target.value || '';
    vouchersPage = 1;
    renderVouchersTable();
  });

  document.querySelectorAll('.v-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      voucherFilter = btn.dataset.vFilter || 'all';
      vouchersPage = 1;
      document.querySelectorAll('.v-filter-btn').forEach((b) => {
        const active = b === btn;
        b.className = `v-filter-btn px-3 py-1.5 rounded-lg transition ${
          active
            ? 'bg-gold text-obsidian font-semibold'
            : 'bg-obsidian border border-white/10 text-slate-300 hover:border-gold/40 font-medium'
        }`;
      });
      renderVouchersTable();
    });
  });

  $('bookingSortSelect')?.addEventListener('change', (e) => {
    bkSort.key = e.target.value;
    bkPage = 1;
    renderBookingsView();
  });

  $('bookingSortDirBtn')?.addEventListener('click', () => {
    bkSort.dir = bkSort.dir === 'asc' ? 'desc' : 'asc';
    bkPage = 1;
    renderBookingsView();
  });

  $('bkViewCardsBtn')?.addEventListener('click', () => {
    bkViewMode = 'cards';
    renderBookingsView();
  });

  $('bkViewTableBtn')?.addEventListener('click', () => {
    bkViewMode = 'table';
    renderBookingsView();
  });

  $('calPrevBtn')?.addEventListener('click', () => {
    calMonth -= 1;
    if (calMonth < 0) { calMonth = 11; calYear -= 1; }
    renderCalendar();
  });
  $('calNextBtn')?.addEventListener('click', () => {
    calMonth += 1;
    if (calMonth > 11) { calMonth = 0; calYear += 1; }
    renderCalendar();
  });
  $('calTodayBtn')?.addEventListener('click', () => {
    const now = new Date();
    calYear = now.getFullYear();
    calMonth = now.getMonth();
    calSelectedDateKey = toLocalDateKey(now);
    renderCalendar();
  });

  // =========================================================================
  // ADMIN APPLE iOS DATE & TIME PICKER (Frameless Calendar + 3-Col Wheel)
  // =========================================================================
  const ADMIN_WHEEL_ITEM_H = 44;
  const ADMIN_WHEEL_HOURS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const ADMIN_WHEEL_MINUTES = [0, 15, 30, 45];
  const ADMIN_WHEEL_MERIDIEMS = ['AM', 'PM'];

  const adminDtState = {
    viewYear: new Date().getFullYear(),
    viewMonth: new Date().getMonth(),
    selectedDate: new Date(),
    selectedHour12: 9,
    selectedMinute: 0,
    meridiem: 'AM',
    busySlots: [],
    activeFleetCount: 1,
    durationMs: 2 * 3600 * 1000,
    onConfirm: null,
    wheelSyncing: false,
    wheelBound: false,
  };

  function adminTo24Hour(h12, mer) {
    const h = Number(h12) % 12;
    return mer === 'PM' ? h + 12 : h;
  }

  function adminFrom24Hour(h24) {
    const mer = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return { hour12: h12, meridiem: mer };
  }

  function adminWallMs(y, m0, d, h24, min) {
    if (window.BlackSlateUI?.nashvillePartsToMs) {
      return window.BlackSlateUI.nashvillePartsToMs(y, m0 + 1, d, h24, min);
    }
    return new Date(y, m0, d, h24, min, 0, 0).getTime();
  }

  function formatAdminDatetimeLabel(dateYmd, timeHHMM) {
    if (!dateYmd || !timeHHMM) return 'Select pickup date & time';
    const mDate = dateYmd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const mTime = timeHHMM.match(/^(\d{2}):(\d{2})$/);
    if (!mDate || !mTime) return `${dateYmd} ${timeHHMM}`;
    const dObj = new Date(Number(mDate[1]), Number(mDate[2]) - 1, Number(mDate[3]), 12, 0, 0);
    const dayStr = dObj.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
    const h24 = Number(mTime[1]);
    const min = mTime[2];
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    const mer = h24 >= 12 ? 'PM' : 'AM';
    return `${dayStr} · ${h12}:${min} ${mer}`;
  }

  async function refreshAdminBusySlots() {
    try {
      const r = await fetch('/api/availability');
      if (!r.ok) return;
      const fresh = await r.json();
      if (fresh?.ok) {
        adminDtState.busySlots = fresh.busy_slots || [];
        adminDtState.activeFleetCount = Math.max(1, Number(fresh.active_fleet_count) || 1);
      }
    } catch {}
  }

  function findAdminBusyConflict(slotMs, durMs) {
    const slotEnd = slotMs + durMs;
    // /api/availability busy_slots already represent full-fleet-occupied or blackout windows
    // with fields: { start_datetime, end_datetime, kind: 'blackout' | 'reserved' }
    for (const s of adminDtState.busySlots || []) {
      const sStart = new Date(s.start_datetime || s.start).getTime();
      const sEnd = new Date(s.end_datetime || s.end).getTime();
      if (Number.isFinite(sStart) && Number.isFinite(sEnd) && slotMs < sEnd && slotEnd > sStart) {
        return s;
      }
    }
    return null;
  }

  function findAdminNextOpenSlot(startMs, durMs) {
    const stepMs = 15 * 60 * 1000;
    let cursor = Math.ceil(startMs / stepMs) * stepMs;
    for (let i = 0; i < 96 * 14; i++) {
      if (!findAdminBusyConflict(cursor, durMs)) return cursor;
      cursor += stepMs;
    }
    return Math.ceil(startMs / stepMs) * stepMs;
  }

  function getAdminDaySummary(year, month0, day, durMs) {
    let openCount = 0;
    let bookedCount = 0;
    for (let h = 0; h < 24; h++) {
      for (const m of [0, 30]) {
        const ms = adminWallMs(year, month0, day, h, m);
        if (findAdminBusyConflict(ms, durMs)) bookedCount++;
        else openCount++;
      }
    }
    return { openCount, bookedCount };
  }

  function scrollAdminWheelToIndex(el, idx, smooth = false) {
    if (!el) return;
    const targetTop = Math.max(0, idx) * ADMIN_WHEEL_ITEM_H;
    if (Math.abs(el.scrollTop - targetTop) < 2) return;
    adminDtState.wheelSyncing = true;
    try {
      el.scrollTo({ top: targetTop, behavior: smooth ? 'smooth' : 'auto' });
    } catch {
      el.scrollTop = targetTop;
    }
    clearTimeout(el._syncClear);
    el._syncClear = setTimeout(() => { adminDtState.wheelSyncing = false; }, smooth ? 260 : 80);
  }

  function bindAdminWheelListeners() {
    if (adminDtState.wheelBound) return;
    adminDtState.wheelBound = true;
    const bindCol = (colId, values, getCurIdx, onChange) => {
      const col = $(colId);
      if (!col) return;
      let timer = null;
      col.addEventListener('scroll', () => {
        if (adminDtState.wheelSyncing || col.classList.contains('is-dragging')) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          const idx = Math.min(values.length - 1, Math.max(0, Math.round(col.scrollTop / ADMIN_WHEEL_ITEM_H)));
          onChange(values[idx]);
        }, 90);
      }, { passive: true });

      window.BlackSlateUI?.bindWheelMouseControls?.(col, {
        itemHeight: ADMIN_WHEEL_ITEM_H,
        maxIndex: values.length - 1,
        getIndex: getCurIdx,
        setIndex: (idx) => {
          scrollAdminWheelToIndex(col, idx, true);
          onChange(values[idx]);
        },
      });
    };
    bindCol(
      'adminDtWheelHour',
      ADMIN_WHEEL_HOURS,
      () => Math.max(0, ADMIN_WHEEL_HOURS.indexOf(adminDtState.selectedHour12)),
      (h12) => {
        if (adminDtState.selectedHour12 !== h12) {
          adminDtState.selectedHour12 = h12;
          renderAdminDtWheels(false);
        }
      }
    );
    bindCol(
      'adminDtWheelMinute',
      ADMIN_WHEEL_MINUTES,
      () => Math.max(0, ADMIN_WHEEL_MINUTES.indexOf(adminDtState.selectedMinute)),
      (min) => {
        if (adminDtState.selectedMinute !== min) {
          adminDtState.selectedMinute = min;
          renderAdminDtWheels(false);
        }
      }
    );
    bindCol(
      'adminDtWheelMeridiem',
      ADMIN_WHEEL_MERIDIEMS,
      () => Math.max(0, ADMIN_WHEEL_MERIDIEMS.indexOf(adminDtState.meridiem)),
      (mer) => {
        if (adminDtState.meridiem !== mer) {
          adminDtState.meridiem = mer;
          renderAdminDtWheels(false);
        }
      }
    );
  }

  function renderAdminDtCalendar() {
    const grid = $('adminDtCalGrid');
    const monthLabel = $('adminDtMonthLabel');
    if (!grid || !monthLabel) return;
    const { viewYear, viewMonth, selectedDate, durationMs } = adminDtState;
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    monthLabel.textContent = firstOfMonth.toLocaleDateString([], { month: 'long', year: 'numeric' });
    const startDow = firstOfMonth.getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

    const nowWall = window.BlackSlateUI?.isoToNashvilleWall ? window.BlackSlateUI.isoToNashvilleWall(new Date()) : '';
    const mNow = nowWall.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const todayKey = mNow ? `${Number(mNow[1])}-${Number(mNow[2]) - 1}-${Number(mNow[3])}` : '';
    const selKey = selectedDate
      ? `${selectedDate.getFullYear()}-${selectedDate.getMonth()}-${selectedDate.getDate()}`
      : '';

    let html = '';
    for (let i = 0; i < startDow; i++) html += '<div></div>';

    for (let day = 1; day <= daysInMonth; day++) {
      const { bookedCount } = getAdminDaySummary(viewYear, viewMonth, day, durationMs);
      const dayKey = `${viewYear}-${viewMonth}-${day}`;
      const isSelected = dayKey === selKey;
      const isToday = dayKey === todayKey;
      const cls = isSelected
        ? 'bg-gold text-obsidian font-bold shadow-md shadow-gold/30'
        : isToday
        ? 'text-gold-light font-semibold hover:bg-white/[0.08]'
        : 'text-slate-200 hover:bg-white/[0.08] hover:text-white font-medium';
      const dot = bookedCount > 0
        ? `<span class="w-1 h-1 rounded-full ${isSelected ? 'bg-obsidian/70' : 'bg-gold/80'} -mt-0.5"></span>`
        : '';
      html += `<div class="flex items-center justify-center h-9"><button type="button" data-admin-dt-day="${day}" class="admin-dt-day-btn w-9 h-9 rounded-full text-xs tabular-nums transition flex flex-col items-center justify-center ${cls}"><span>${day}</span>${dot}</button></div>`;
    }
    grid.innerHTML = html;
    grid.querySelectorAll('.admin-dt-day-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const day = Number(btn.dataset.adminDtDay);
        adminDtState.selectedDate = new Date(adminDtState.viewYear, adminDtState.viewMonth, day, 0, 0, 0, 0);
        renderAdminDtCalendar();
        renderAdminDtWheels(false);
      });
    });
  }

  function renderAdminDtWheels(syncScroll = true) {
    bindAdminWheelListeners();
    const hourCol = $('adminDtWheelHour');
    const minCol = $('adminDtWheelMinute');
    const merCol = $('adminDtWheelMeridiem');
    if (!hourCol || !minCol || !merCol || !adminDtState.selectedDate) return;

    const d = adminDtState.selectedDate;
    const pad2 = (n) => String(n).padStart(2, '0');
    const durMs = adminDtState.durationMs;

    if ($('adminDtSelectedDateLabel')) {
      $('adminDtSelectedDateLabel').textContent = d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
    }

    const byHour24 = Array.from({ length: 24 }, () => []);
    let firstOpenSlot = null;
    for (let h = 0; h < 24; h++) {
      for (const m of ADMIN_WHEEL_MINUTES) {
        const ms = adminWallMs(d.getFullYear(), d.getMonth(), d.getDate(), h, m);
        const h12 = h % 12 === 0 ? 12 : h % 12;
        const label = `${h12}:${pad2(m)} ${h >= 12 ? 'PM' : 'AM'}`;
        const conflict = findAdminBusyConflict(ms, durMs);
        const item = { h, m, ms, label, conflict };
        byHour24[h].push(item);
        if (!conflict && !firstOpenSlot && ms >= Date.now() - 15 * 60 * 1000) {
          firstOpenSlot = item;
        }
      }
    }

    const curH24 = adminTo24Hour(adminDtState.selectedHour12, adminDtState.meridiem);
    const curSlot = byHour24[curH24]?.find((s) => s.m === adminDtState.selectedMinute) || null;
    const isBusy = Boolean(curSlot?.conflict);
    const isPast = Boolean(curSlot && curSlot.ms < Date.now() - 15 * 60 * 1000);

    if ($('adminDtOpenSummary')) {
      $('adminDtOpenSummary').textContent = firstOpenSlot ? `Open from ${firstOpenSlot.label}` : 'Scroll or tap wheel';
    }

    const syncAdminWheelCol = (colEl, values, getCls, getLabel, onClickIdx) => {
      if (colEl.children.length !== values.length) {
        colEl.innerHTML = values
          .map((_, idx) => `<button type="button" data-wheel-idx="${idx}" class="bs-ios-wheel-item tabular-nums"></button>`)
          .join('');
        colEl.querySelectorAll('.bs-ios-wheel-item').forEach((btn) => {
          btn.addEventListener('click', () => onClickIdx(Number(btn.dataset.wheelIdx)));
        });
      }
      Array.from(colEl.children).forEach((btn, idx) => {
        const cls = getCls(values[idx]);
        btn.className = `bs-ios-wheel-item tabular-nums ${cls}`;
        btn.textContent = getLabel(values[idx]);
      });
    };

    syncAdminWheelCol(
      hourCol,
      ADMIN_WHEEL_HOURS,
      (h12) => {
        const h24 = adminTo24Hour(h12, adminDtState.meridiem);
        const hasOpen = byHour24[h24].some((s) => !s.conflict);
        const isSel = h12 === adminDtState.selectedHour12;
        return isSel
          ? hasOpen
            ? 'text-gold-light text-lg font-semibold scale-105'
            : 'text-amber-300 text-lg font-semibold'
          : hasOpen
          ? 'text-slate-300 text-base font-normal hover:text-white'
          : 'text-slate-600/80 text-sm line-through';
      },
      (h12) => String(h12),
      (idx) => {
        adminDtState.selectedHour12 = ADMIN_WHEEL_HOURS[idx];
        scrollAdminWheelToIndex(hourCol, idx, true);
        renderAdminDtWheels(false);
      }
    );

    const curHourSlots = byHour24[curH24] || [];
    syncAdminWheelCol(
      minCol,
      ADMIN_WHEEL_MINUTES,
      (m) => {
        const slot = curHourSlots.find((s) => s.m === m);
        const isOpen = slot && !slot.conflict;
        const isSel = m === adminDtState.selectedMinute;
        return isSel
          ? isOpen
            ? 'text-gold-light text-lg font-semibold scale-105'
            : 'text-amber-300 text-lg font-semibold'
          : isOpen
          ? 'text-slate-300 text-base font-normal hover:text-white'
          : 'text-slate-600/80 text-sm line-through';
      },
      (m) => pad2(m),
      (idx) => {
        adminDtState.selectedMinute = ADMIN_WHEEL_MINUTES[idx];
        scrollAdminWheelToIndex(minCol, idx, true);
        renderAdminDtWheels(false);
      }
    );

    syncAdminWheelCol(
      merCol,
      ADMIN_WHEEL_MERIDIEMS,
      (mer) => {
        const isSel = mer === adminDtState.meridiem;
        return isSel
          ? 'text-gold-light text-base font-semibold tracking-wider scale-105'
          : 'text-slate-400 text-sm font-medium tracking-wider hover:text-white';
      },
      (mer) => mer,
      (idx) => {
        adminDtState.meridiem = ADMIN_WHEEL_MERIDIEMS[idx];
        scrollAdminWheelToIndex(merCol, idx, true);
        renderAdminDtWheels(false);
      }
    );

    if (syncScroll) {
      requestAnimationFrame(() => {
        scrollAdminWheelToIndex(hourCol, ADMIN_WHEEL_HOURS.indexOf(adminDtState.selectedHour12), false);
        scrollAdminWheelToIndex(minCol, ADMIN_WHEEL_MINUTES.indexOf(adminDtState.selectedMinute), false);
        scrollAdminWheelToIndex(merCol, ADMIN_WHEEL_MERIDIEMS.indexOf(adminDtState.meridiem), false);
      });
    }

    const statusEl = $('adminDtStatusText');
    if (statusEl && curSlot) {
      if (isBusy) {
        const jumpHtml = firstOpenSlot
          ? `<button type="button" id="adminDtJumpOpenBtn" class="text-gold-light font-semibold underline decoration-gold/50 underline-offset-2 hover:text-white">Jump to ${esc(firstOpenSlot.label)}</button>`
          : '';
        statusEl.innerHTML = `<span class="inline-flex flex-wrap items-center gap-1.5 text-amber-300"><span class="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"></span><span>Overlaps schedule${jumpHtml ? ' ·' : ''}</span>${jumpHtml}</span>`;
        $('adminDtJumpOpenBtn')?.addEventListener('click', () => {
          const p = adminFrom24Hour(firstOpenSlot.h);
          adminDtState.meridiem = p.meridiem;
          adminDtState.selectedHour12 = p.hour12;
          adminDtState.selectedMinute = firstOpenSlot.m;
          renderAdminDtWheels(true);
        });
      } else if (isPast) {
        statusEl.innerHTML = `<span class="inline-flex items-center gap-1.5 text-amber-300/90"><span class="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"></span><span>Past time (allowed for backdated logs)</span></span>`;
      } else {
        statusEl.innerHTML = `<span class="inline-flex items-center gap-1.5 text-emerald-300 font-medium"><span class="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"></span><span>${esc(curSlot.label)} is open</span></span>`;
      }
    }

    if ($('adminDtPreviewText')) {
      const dayStr = d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
      $('adminDtPreviewText').textContent = `${dayStr} · ${adminDtState.selectedHour12}:${pad2(adminDtState.selectedMinute)} ${adminDtState.meridiem}`;
    }
  }

  async function openAdminDtPicker({ title, dateYmd, timeHHMM, durationMs = 2 * 3600 * 1000, onConfirm }) {
    if ($('adminDtTitle')) $('adminDtTitle').textContent = title || 'Select Pickup Date & Time';
    adminDtState.durationMs = durationMs;
    adminDtState.onConfirm = onConfirm;

    const mDate = (dateYmd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const mTime = (timeHHMM || '').match(/^(\d{2}):(\d{2})$/);
    const nowWall = window.BlackSlateUI?.isoToNashvilleWall ? window.BlackSlateUI.isoToNashvilleWall(new Date()) : '';
    const mNow = nowWall.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);

    const y = mDate ? Number(mDate[1]) : (mNow ? Number(mNow[1]) : new Date().getFullYear());
    const mo0 = mDate ? Number(mDate[2]) - 1 : (mNow ? Number(mNow[2]) - 1 : new Date().getMonth());
    const day = mDate ? Number(mDate[3]) : (mNow ? Number(mNow[3]) : new Date().getDate());
    const h24 = mTime ? Number(mTime[1]) : 9;
    const min = mTime ? Math.floor(Number(mTime[2]) / 15) * 15 : 0;

    const parts = adminFrom24Hour(h24);
    adminDtState.viewYear = y;
    adminDtState.viewMonth = mo0;
    adminDtState.selectedDate = new Date(y, mo0, day, 0, 0, 0, 0);
    adminDtState.selectedHour12 = parts.hour12;
    adminDtState.selectedMinute = ADMIN_WHEEL_MINUTES.includes(min) ? min : 0;
    adminDtState.meridiem = parts.meridiem;

    $('adminDtModal')?.classList.remove('hidden');
    renderAdminDtCalendar();
    renderAdminDtWheels(true);

    await refreshAdminBusySlots();
    if (!$('adminDtModal')?.classList.contains('hidden')) {
      renderAdminDtCalendar();
      renderAdminDtWheels(false);
    }
  }

  $('closeAdminDtBtn')?.addEventListener('click', () => $('adminDtModal')?.classList.add('hidden'));
  $('adminDtModal')?.addEventListener('click', (e) => {
    if (e.target === $('adminDtModal')) $('adminDtModal').classList.add('hidden');
  });
  $('adminDtPrevMonthBtn')?.addEventListener('click', () => {
    const prev = new Date(adminDtState.viewYear, adminDtState.viewMonth - 1, 1);
    adminDtState.viewYear = prev.getFullYear();
    adminDtState.viewMonth = prev.getMonth();
    renderAdminDtCalendar();
  });
  $('adminDtNextMonthBtn')?.addEventListener('click', () => {
    const next = new Date(adminDtState.viewYear, adminDtState.viewMonth + 1, 1);
    adminDtState.viewYear = next.getFullYear();
    adminDtState.viewMonth = next.getMonth();
    renderAdminDtCalendar();
  });
  $('adminDtNextOpenBtn')?.addEventListener('click', () => {
    const nextMs = findAdminNextOpenSlot(Date.now() + 15 * 60 * 1000, adminDtState.durationMs);
    const wall = window.BlackSlateUI?.isoToNashvilleWall ? window.BlackSlateUI.isoToNashvilleWall(new Date(nextMs)) : '';
    const m = wall.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    if (m) {
      adminDtState.viewYear = Number(m[1]);
      adminDtState.viewMonth = Number(m[2]) - 1;
      adminDtState.selectedDate = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
      const parts = adminFrom24Hour(Number(m[4]));
      adminDtState.selectedHour12 = parts.hour12;
      adminDtState.meridiem = parts.meridiem;
      const snappedMin = Math.floor(Number(m[5]) / 15) * 15;
      adminDtState.selectedMinute = ADMIN_WHEEL_MINUTES.includes(snappedMin) ? snappedMin : 0;
      renderAdminDtCalendar();
      renderAdminDtWheels(true);
    }
  });
  $('confirmAdminDtBtn')?.addEventListener('click', () => {
    const pad2 = (n) => String(n).padStart(2, '0');
    const d = adminDtState.selectedDate;
    const h24 = adminTo24Hour(adminDtState.selectedHour12, adminDtState.meridiem);
    const dateYmd = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    const timeHHMM = `${pad2(h24)}:${pad2(adminDtState.selectedMinute)}`;
    $('adminDtModal')?.classList.add('hidden');
    if (typeof adminDtState.onConfirm === 'function') {
      adminDtState.onConfirm(dateYmd, timeHHMM);
    }
  });

  function syncMbDatetimeDisplay() {
    const dateYmd = $('mbDate')?.value || '';
    const timeHHMM = $('mbTime')?.value || '';
    if ($('mbDatetimeDisplay')) {
      $('mbDatetimeDisplay').textContent = formatAdminDatetimeLabel(dateYmd, timeHHMM);
    }
    const badge = $('mbAvailBadge');
    if (!badge || !dateYmd || !timeHHMM) return;
    const mD = dateYmd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const mT = timeHHMM.match(/^(\d{2}):(\d{2})$/);
    if (!mD || !mT) return;
    const svc = $('mbService')?.value || 'airport_transfer';
    const durMs = svc === 'hourly_charter' ? Number($('mbHours')?.value || 2) * 3600 * 1000 : 2 * 3600 * 1000;
    const ms = adminWallMs(Number(mD[1]), Number(mD[2]) - 1, Number(mD[3]), Number(mT[1]), Number(mT[2]));
    const conflict = findAdminBusyConflict(ms, durMs);
    badge.classList.remove('hidden');
    if (conflict) {
      badge.className = 'inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-300';
      badge.innerHTML = '<span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span><span>Busy slot</span>';
    } else {
      badge.className = 'inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-300';
      badge.innerHTML = '<span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span><span>Open</span>';
    }
  }

  // =========================================================================
  // DIRECT DISPATCH — LOG PHONE / TEXT BOOKING (Autocomplete, Pin Map, Auto-Fare)
  // =========================================================================
  let mbPricingCache = { p2p_base_fare: 25, p2p_per_mile: 3, p2p_min_fare: 50, hourly_rate: 65, hourly_min_hours: 2 };
  const mbState = {
    pins: { pickup: null, dropoff: null },
    distanceMiles: null,
    mapTarget: 'pickup',
    map: null,
    pickupMarker: null,
    dropoffMarker: null,
    routeLine: null,
    userEditedFare: false,
  };

  async function ensureManualBookingData() {
    try {
      const reqs = [];
      if (!zonesCache.length) reqs.push(api('/api/admin/zones').then((r) => { if (r?.ok) zonesCache = r.zones || []; }));
      if (!fleetCache.length) reqs.push(api('/api/admin/fleet').then((r) => { if (r?.ok) fleetCache = r.fleet || []; }));
      if (!driversCache.length) reqs.push(api('/api/admin/drivers').then((r) => { if (r?.ok) driversCache = r.drivers || []; }));
      reqs.push(api('/api/admin/pricing').then((r) => { if (r?.ok && r.pricing) mbPricingCache = r.pricing; }));
      await Promise.all(reqs);
    } catch {}

    const zoneSel = $('mbZoneSelect');
    if (zoneSel) {
      const activeZones = zonesCache.filter((z) => z.active !== 0);
      zoneSel.innerHTML =
        `<option value="">Custom / Manual Fare</option>` +
        activeZones
          .map((z) => {
            const label = z.name || z.origin_label || 'BNA Zone';
            return `<option value="${z.id}" data-rate="${z.flat_rate}" data-name="${esc(label)}">${esc(label)} — $${Number(z.flat_rate).toFixed(0)}</option>`;
          })
          .join('');
    }
    const drvSel = $('mbDriver');
    if (drvSel) {
      const activeDrivers = driversCache.filter((d) => d.active !== 0);
      drvSel.innerHTML = activeDrivers.length
        ? activeDrivers.map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('')
        : '<option value="">Default Chauffeur</option>';
    }
    const vehSel = $('mbVehicle');
    if (vehSel) {
      const activeFleet = fleetCache.filter((v) => v.active !== 0);
      vehSel.innerHTML = activeFleet.length
        ? activeFleet.map((v) => `<option value="${v.id}">${esc(v.name)} (${v.max_passengers} pax)</option>`).join('')
        : '<option value="">2025 Black Chevrolet Suburban</option>';
    }
    window.BlackSlateUI?.syncSelects();
  }

  function updateMbPinBadges() {
    const pb = $('mbPickupPinBadge');
    const db = $('mbDropoffPinBadge');
    if (pb) {
      if (mbState.pins.pickup) {
        pb.textContent = `✓ GPS pinned (${mbState.pins.pickup.lat.toFixed(4)}, ${mbState.pins.pickup.lng.toFixed(4)})`;
        pb.classList.remove('hidden');
      } else {
        pb.classList.add('hidden');
      }
    }
    if (db) {
      if (mbState.pins.dropoff) {
        db.textContent = `✓ GPS pinned (${mbState.pins.dropoff.lat.toFixed(4)}, ${mbState.pins.dropoff.lng.toFixed(4)})`;
        db.classList.remove('hidden');
      } else {
        db.classList.add('hidden');
      }
    }
  }

  function syncMbServiceUi(autoFillFare = true) {
    const svc = $('mbService')?.value || 'airport_transfer';
    $('mbZoneWrap')?.classList.toggle('hidden', svc !== 'airport_transfer');
    $('mbHoursWrap')?.classList.toggle('hidden', svc !== 'hourly_charter');
    $('mbDistanceInfoWrap')?.classList.toggle('hidden', svc === 'airport_transfer' || svc === 'hourly_charter');

    if (!autoFillFare || mbState.userEditedFare) return;
    if (svc === 'hourly_charter') {
      const hrs = Number($('mbHours')?.value || mbPricingCache.hourly_min_hours || 2);
      const rate = Number(mbPricingCache.hourly_rate || 65);
      if ($('mbTotal')) $('mbTotal').value = String(Math.round(hrs * rate));
    } else if (svc === 'airport_transfer') {
      const opt = $('mbZoneSelect')?.selectedOptions?.[0];
      const zRate = Number(opt?.dataset?.rate || 0);
      if (zRate > 0 && $('mbTotal')) $('mbTotal').value = String(Math.round(zRate));
    } else if (mbState.distanceMiles != null) {
      const est = Math.max(
        Number(mbPricingCache.p2p_min_fare || 50),
        Number(mbPricingCache.p2p_base_fare || 25) + mbState.distanceMiles * Number(mbPricingCache.p2p_per_mile || 3)
      );
      if ($('mbTotal')) $('mbTotal').value = String(Math.round(est));
    }
  }

  async function updateMbRouteCalculation() {
    const p = mbState.pins.pickup;
    const d = mbState.pins.dropoff;
    if (mbState.routeLine && mbState.map) {
      mbState.map.removeLayer(mbState.routeLine);
      mbState.routeLine = null;
    }
    if (!p || !d) {
      mbState.distanceMiles = null;
      if ($('mbRouteText')) $('mbRouteText').textContent = 'Type or pin addresses to calculate miles';
      return;
    }
    try {
      const res = await fetch(
        `https://router.project-osrm.org/route/v1/driving/${p.lng},${p.lat};${d.lng},${d.lat}?overview=full&geometries=geojson`
      );
      if (!res.ok) return;
      const data = await res.json();
      const route = data.routes?.[0];
      if (!route) return;
      const miles = Math.round((route.distance / 1609.344) * 10) / 10;
      const mins = Math.round(route.duration / 60);
      mbState.distanceMiles = miles;
      if ($('mbRouteText')) $('mbRouteText').textContent = `${miles} mi · ~${mins} min drive`;
      if ($('mbMapStatus')) $('mbMapStatus').textContent = `Route: ${miles} miles (~${mins} min drive) · GPS pins attached.`;
      if (mbState.map && window.L && route.geometry?.coordinates) {
        const coords = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
        mbState.routeLine = window.L.polyline(coords, { color: '#C8A96A', weight: 4, opacity: 0.9 }).addTo(mbState.map);
        mbState.map.fitBounds(mbState.routeLine.getBounds(), { padding: [26, 26] });
      }
      syncMbServiceUi(true);
    } catch {}
  }

  function setMbMapTarget(target) {
    mbState.mapTarget = target === 'dropoff' ? 'dropoff' : 'pickup';
    const pBtn = $('mbMapTargetPickup');
    const dBtn = $('mbMapTargetDropoff');
    if (mbState.mapTarget === 'pickup') {
      if (pBtn) pBtn.className = 'px-3 py-1 rounded-md bg-gold text-obsidian font-semibold transition';
      if (dBtn) dBtn.className = 'px-3 py-1 rounded-md text-slate-300 hover:text-white font-medium transition';
      if ($('mbMapStatus')) $('mbMapStatus').textContent = 'Tap anywhere on the map to drop your Pickup pin.';
    } else {
      if (dBtn) dBtn.className = 'px-3 py-1 rounded-md bg-emerald-400 text-obsidian font-semibold transition';
      if (pBtn) pBtn.className = 'px-3 py-1 rounded-md text-slate-300 hover:text-white font-medium transition';
      if ($('mbMapStatus')) $('mbMapStatus').textContent = 'Tap anywhere on the map to drop your Drop-off pin.';
    }
  }

  function makeMbPinIcon(colorHex, label) {
    return window.L.divIcon({
      className: 'bs-map-pin',
      html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
        <div style="background:${colorHex};color:#090B10;font-weight:700;font-size:10px;padding:2px 7px;border-radius:999px;border:2px solid #090B10;white-space:nowrap;">${label}</div>
        <div style="width:9px;height:9px;background:${colorHex};border:2px solid #090B10;border-radius:999px;margin-top:2px;"></div>
      </div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });
  }

  async function placeMbPin(target, lat, lng, presetLabel = null) {
    mbState.pins[target] = { lat, lng };
    if (mbState.map && window.L) {
      if (target === 'pickup') {
        if (mbState.pickupMarker) mbState.map.removeLayer(mbState.pickupMarker);
        mbState.pickupMarker = window.L.marker([lat, lng], { icon: makeMbPinIcon('#E3CC9A', 'PICKUP') }).addTo(mbState.map);
      } else {
        if (mbState.dropoffMarker) mbState.map.removeLayer(mbState.dropoffMarker);
        mbState.dropoffMarker = window.L.marker([lat, lng], { icon: makeMbPinIcon('#34D399', 'DROP-OFF') }).addTo(mbState.map);
      }
    }
    updateMbPinBadges();

    let addr = presetLabel;
    if (!addr) {
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`, { headers: { Accept: 'application/json' } });
        if (res.ok) {
          const d = await res.json();
          if (d.display_name) addr = d.display_name.split(',').slice(0, 3).join(',').trim();
        }
      } catch {}
    }
    const inputEl = $(target === 'pickup' ? 'mbPickup' : 'mbDropoff');
    if (inputEl && addr) inputEl.value = addr;

    await updateMbRouteCalculation();
    if (target === 'pickup' && !mbState.pins.dropoff) setMbMapTarget('dropoff');
  }

  function initMbMap() {
    if (!window.L || !$('mbLeafletMap')) return;
    if (!mbState.map) {
      mbState.map = window.L.map('mbLeafletMap', { zoomControl: true }).setView([36.1627, -86.7816], 11);
      window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap',
      }).addTo(mbState.map);
      mbState.map.on('click', (e) => {
        placeMbPin(mbState.mapTarget, e.latlng.lat, e.latlng.lng);
      });
    }
    setTimeout(() => {
      mbState.map?.invalidateSize();
      if (mbState.pins.pickup && !mbState.pickupMarker) {
        mbState.pickupMarker = window.L.marker([mbState.pins.pickup.lat, mbState.pins.pickup.lng], { icon: makeMbPinIcon('#E3CC9A', 'PICKUP') }).addTo(mbState.map);
      }
      if (mbState.pins.dropoff && !mbState.dropoffMarker) {
        mbState.dropoffMarker = window.L.marker([mbState.pins.dropoff.lat, mbState.pins.dropoff.lng], { icon: makeMbPinIcon('#34D399', 'DROP-OFF') }).addTo(mbState.map);
      }
    }, 120);
  }

  function setupMbAutocomplete(inputId, listId, slotKey) {
    const input = $(inputId);
    const list = $(listId);
    if (!input || !list) return;
    let timer = null;
    input.addEventListener('input', () => {
      mbState.pins[slotKey] = null;
      updateMbPinBadges();
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 3) {
        list.classList.add('hidden');
        return;
      }
      timer = setTimeout(async () => {
        try {
          const res = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=36.1627&lon=-86.7816&limit=5`);
          if (!res.ok) return;
          const data = await res.json();
          const feats = (data.features || []).filter((f) => f.properties?.countrycode === 'US');
          if (!feats.length) {
            list.classList.add('hidden');
            return;
          }
          list.innerHTML = feats
            .map((f) => {
              const p = f.properties || {};
              const title = p.name || [p.housenumber, p.street].filter(Boolean).join(' ') || p.city || 'Location';
              const sub = [p.street && p.name ? `${p.housenumber || ''} ${p.street}`.trim() : null, p.city, p.state].filter(Boolean).join(', ');
              const full = [title, p.city && !title.includes(p.city) ? p.city : null, p.state].filter(Boolean).join(', ');
              const [lng, lat] = f.geometry.coordinates;
              return `<button type="button" data-lat="${lat}" data-lng="${lng}" data-full="${esc(full)}" class="w-full px-3.5 py-2.5 text-left hover:bg-white/[0.06] transition block">
                <span class="block font-semibold text-white leading-snug break-words">${esc(title)}</span>
                ${sub ? `<span class="block text-[11px] text-slate-400 leading-snug break-words mt-0.5">${esc(sub)}</span>` : ''}
              </button>`;
            })
            .join('');
          list.classList.remove('hidden');
          list.querySelectorAll('button').forEach((btn) => {
            btn.addEventListener('click', () => {
              input.value = btn.dataset.full;
              list.classList.add('hidden');
              placeMbPin(slotKey, Number(btn.dataset.lat), Number(btn.dataset.lng), btn.dataset.full);
            });
          });
        } catch {}
      }, 240);
    });
    document.addEventListener('click', (ev) => {
      if (!input.contains(ev.target) && !list.contains(ev.target)) list.classList.add('hidden');
    });
  }

  setupMbAutocomplete('mbPickup', 'mbPickupSuggest', 'pickup');
  setupMbAutocomplete('mbDropoff', 'mbDropoffSuggest', 'dropoff');

  async function openManualBookingModal(opts = {}) {
    await ensureManualBookingData();
    $('manualBookingForm')?.reset();
    mbState.pins = { pickup: null, dropoff: null };
    mbState.distanceMiles = null;
    mbState.userEditedFare = false;
    if (mbState.pickupMarker && mbState.map) { mbState.map.removeLayer(mbState.pickupMarker); mbState.pickupMarker = null; }
    if (mbState.dropoffMarker && mbState.map) { mbState.map.removeLayer(mbState.dropoffMarker); mbState.dropoffMarker = null; }
    if (mbState.routeLine && mbState.map) { mbState.map.removeLayer(mbState.routeLine); mbState.routeLine = null; }
    $('mbMapWrap')?.classList.add('hidden');
    $('mbToggleMapBtn')?.setAttribute('aria-expanded', 'false');
    $('mbMorePanel')?.classList.add('hidden');
    $('mbMoreToggleBtn')?.setAttribute('aria-expanded', 'false');
    $('mbMoreChevron')?.classList.remove('rotate-180');
    $('mbErrorAlert')?.classList.add('hidden');

    const pad = (n) => String(n).padStart(2, '0');
    const b = opts.cloneFrom || null;

    const defDt = new Date(Date.now() + 24 * 3600 * 1000);
    const tomorrowWall = window.BlackSlateUI?.isoToNashvilleWall(defDt) || '';
    const tomorrowYmd = tomorrowWall ? tomorrowWall.slice(0, 10) : `${defDt.getFullYear()}-${pad(defDt.getMonth() + 1)}-${pad(defDt.getDate())}`;
    let initTime = '09:00';
    if (b?.pickup_datetime && !Number.isNaN(new Date(b.pickup_datetime).getTime())) {
      const origWall = window.BlackSlateUI?.isoToNashvilleWall(b.pickup_datetime) || '';
      const mOrig = origWall.match(/T(\d{2}):(\d{2})/);
      if (mOrig) {
        initTime = `${mOrig[1]}:${pad(Math.floor(Number(mOrig[2]) / 15) * 15)}`;
      }
    }
    if ($('mbDate')) $('mbDate').value = tomorrowYmd;
    if ($('mbTime')) $('mbTime').value = initTime;
    syncMbDatetimeDisplay();
    refreshAdminBusySlots().then(() => syncMbDatetimeDisplay());

    if (b) {
      if ($('mbName')) $('mbName').value = b.customer_name || '';
      if ($('mbPhone')) $('mbPhone').value = b.customer_phone || '';
      if ($('mbEmail')) $('mbEmail').value = b.customer_email || '';
      if ($('mbPickup')) $('mbPickup').value = b.pickup_address || '';
      if ($('mbDropoff')) $('mbDropoff').value = b.dropoff_address || '';
      if ($('mbService')) $('mbService').value = b.service_type || 'airport_transfer';
      if ($('mbTotal')) $('mbTotal').value = String(Math.round(Number(b.estimated_total || 60)));
      if ($('mbPassengers')) $('mbPassengers').value = String(b.passengers || 2);
      if ($('mbLuggage')) $('mbLuggage').value = String(b.luggage || 2);
      if ($('mbFlight')) $('mbFlight').value = b.flight_number || '';
      if ($('mbNotes')) $('mbNotes').value = b.admin_notes || `Repeat booking (from ${b.reference_code})`;
      if (b.pickup_lat != null && b.pickup_lng != null) mbState.pins.pickup = { lat: Number(b.pickup_lat), lng: Number(b.pickup_lng) };
      if (b.dropoff_lat != null && b.dropoff_lng != null) mbState.pins.dropoff = { lat: Number(b.dropoff_lat), lng: Number(b.dropoff_lng) };
      mbState.userEditedFare = true;
    }

    updateMbPinBadges();
    syncMbServiceUi(!b);
    window.BlackSlateUI?.syncSelects();
    updateMbDefaultsSummary();
    $('manualBookingModal')?.classList.remove('hidden');
  }

  function updateMbDefaultsSummary() {
    const el = $('mbDefaultsSummary');
    if (!el) return;
    const pax = $('mbPassengers')?.value || '2';
    const drvText = ($('mbDriver')?.selectedOptions?.[0]?.textContent || 'Kyle').split(' ')[0];
    const vehText = ($('mbVehicle')?.selectedOptions?.[0]?.textContent || 'Suburban').replace(/\s*\(.*?\)/, '').split(' ').slice(-1)[0] || 'Suburban';
    const statusText = $('mbStatus')?.value === 'pending' ? 'Pending' : 'Confirmed';
    const flight = ($('mbFlight')?.value || '').trim();
    el.textContent = [
      `${pax} pax`,
      drvText,
      vehText,
      statusText,
      flight ? `Flight ${flight}` : null,
    ].filter(Boolean).join(' · ');
  }

  $('mbMoreToggleBtn')?.addEventListener('click', () => {
    const panel = $('mbMorePanel');
    if (!panel) return;
    const willOpen = panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !willOpen);
    $('mbMoreToggleBtn')?.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    $('mbMoreChevron')?.classList.toggle('rotate-180', willOpen);
  });

  ['mbPassengers', 'mbLuggage', 'mbDriver', 'mbVehicle', 'mbStatus', 'mbFlight'].forEach((id) => {
    $(id)?.addEventListener('change', updateMbDefaultsSummary);
    $(id)?.addEventListener('input', updateMbDefaultsSummary);
  });

  $('mbService')?.addEventListener('change', () => {
    mbState.userEditedFare = false;
    syncMbServiceUi(true);
    syncMbDatetimeDisplay();
  });
  $('mbHours')?.addEventListener('change', () => {
    mbState.userEditedFare = false;
    syncMbServiceUi(true);
    syncMbDatetimeDisplay();
  });
  $('mbDatetimeBtn')?.addEventListener('click', () => {
    const svc = $('mbService')?.value || 'airport_transfer';
    const durMs = svc === 'hourly_charter' ? Number($('mbHours')?.value || 2) * 3600 * 1000 : 2 * 3600 * 1000;
    openAdminDtPicker({
      title: 'Select Pickup Date & Time',
      dateYmd: $('mbDate')?.value || '',
      timeHHMM: $('mbTime')?.value || '09:00',
      durationMs: durMs,
      onConfirm: (dateYmd, timeHHMM) => {
        if ($('mbDate')) $('mbDate').value = dateYmd;
        if ($('mbTime')) $('mbTime').value = timeHHMM;
        syncMbDatetimeDisplay();
      },
    });
  });
  $('mbSwapRouteBtn')?.addEventListener('click', () => {
    const pIn = $('mbPickup');
    const dIn = $('mbDropoff');
    if (!pIn || !dIn) return;
    const tmpText = pIn.value;
    pIn.value = dIn.value;
    dIn.value = tmpText;

    const tmpPin = mbState.pins.pickup;
    mbState.pins.pickup = mbState.pins.dropoff;
    mbState.pins.dropoff = tmpPin;

    if (mbState.map && window.L) {
      if (mbState.pickupMarker) { mbState.map.removeLayer(mbState.pickupMarker); mbState.pickupMarker = null; }
      if (mbState.dropoffMarker) { mbState.map.removeLayer(mbState.dropoffMarker); mbState.dropoffMarker = null; }
      if (mbState.pins.pickup) {
        mbState.pickupMarker = window.L.marker([mbState.pins.pickup.lat, mbState.pins.pickup.lng], { icon: makeMbPinIcon('#E3CC9A', 'PICKUP') }).addTo(mbState.map);
      }
      if (mbState.pins.dropoff) {
        mbState.dropoffMarker = window.L.marker([mbState.pins.dropoff.lat, mbState.pins.dropoff.lng], { icon: makeMbPinIcon('#34D399', 'DROP-OFF') }).addTo(mbState.map);
      }
    }
    const icon = $('mbSwapRouteBtn')?.querySelector('svg');
    if (icon) {
      icon.classList.remove('bs-swap-spin');
      void icon.offsetWidth;
      icon.classList.add('bs-swap-spin');
    }
    updateMbPinBadges();
    updateMbRouteCalculation();
  });
  $('mbZoneSelect')?.addEventListener('change', () => {
    const opt = $('mbZoneSelect')?.selectedOptions?.[0];
    if (opt?.value) {
      mbState.userEditedFare = false;
      const zName = opt.dataset.name || '';
      if ($('mbPickup') && !$('mbPickup').value.trim()) $('mbPickup').value = 'Nashville International Airport (BNA)';
      if ($('mbDropoff') && !$('mbDropoff').value.trim() && zName) $('mbDropoff').value = zName;
    }
    syncMbServiceUi(true);
  });
  $('mbTotal')?.addEventListener('input', () => { mbState.userEditedFare = true; });

  $('mbToggleMapBtn')?.addEventListener('click', () => {
    const wrap = $('mbMapWrap');
    if (!wrap) return;
    const willOpen = wrap.classList.contains('hidden');
    wrap.classList.toggle('hidden', !willOpen);
    $('mbToggleMapBtn')?.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    if (willOpen) {
      setMbMapTarget(mbState.pins.pickup ? 'dropoff' : 'pickup');
      initMbMap();
    }
  });
  $('mbMapTargetPickup')?.addEventListener('click', () => setMbMapTarget('pickup'));
  $('mbMapTargetDropoff')?.addEventListener('click', () => setMbMapTarget('dropoff'));
  $('mbMapClearBtn')?.addEventListener('click', () => {
    mbState.pins = { pickup: null, dropoff: null };
    mbState.distanceMiles = null;
    if (mbState.pickupMarker && mbState.map) { mbState.map.removeLayer(mbState.pickupMarker); mbState.pickupMarker = null; }
    if (mbState.dropoffMarker && mbState.map) { mbState.map.removeLayer(mbState.dropoffMarker); mbState.dropoffMarker = null; }
    if (mbState.routeLine && mbState.map) { mbState.map.removeLayer(mbState.routeLine); mbState.routeLine = null; }
    updateMbPinBadges();
    if ($('mbRouteText')) $('mbRouteText').textContent = 'Type or pin addresses to calculate miles';
    setMbMapTarget('pickup');
  });
  document.querySelectorAll('.mb-map-jump').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [latStr, lngStr, ...labelParts] = btn.dataset.mbJump.split(',');
      const lat = Number(latStr);
      const lng = Number(lngStr);
      const label = labelParts.join(',');
      mbState.map?.setView([lat, lng], 13);
      placeMbPin(mbState.mapTarget, lat, lng, label);
    });
  });

  $('openManualBookingBtn')?.addEventListener('click', () => openManualBookingModal());
  $('closeManualBookingBtn')?.addEventListener('click', () => $('manualBookingModal')?.classList.add('hidden'));
  $('cancelManualBookingBtn')?.addEventListener('click', () => $('manualBookingModal')?.classList.add('hidden'));

  async function submitManualBooking(overrideStatus = null) {
    const dateVal = $('mbDate')?.value;
    const timeVal = $('mbTime')?.value;
    if (!dateVal || !timeVal) {
      toast('Please choose a pickup date and time.', true);
      return;
    }
    const wallVal = `${dateVal}T${timeVal}`;
    const pickupIso = window.BlackSlateUI?.nashvilleToIso
      ? window.BlackSlateUI.nashvilleToIso(wallVal)
      : new Date(wallVal).toISOString();
    if (!overrideStatus && new Date(pickupIso).getTime() < Date.now() - 15 * 60 * 1000) {
      if (!confirm('The selected pickup date & time is in the past (Nashville CT). Log this backdated ride anyway?')) {
        return;
      }
    }
    const svc = $('mbService')?.value || 'airport_transfer';
    const status = overrideStatus || $('mbStatus')?.value || 'confirmed';
    const submitBtn = $('mbSubmitBtn');
    const submitLabel = submitBtn?.querySelector('span') || submitBtn;
    if (submitBtn) {
      submitBtn.disabled = true;
      if (submitLabel) submitLabel.textContent = 'Saving...';
    }
    try {
      const res = await api('/api/admin/bookings', {
        method: 'POST',
        body: JSON.stringify({
          customer_name: $('mbName').value.trim(),
          customer_phone: $('mbPhone').value.trim(),
          customer_email: $('mbEmail').value.trim(),
          pickup_datetime: pickupIso,
          pickup_address: $('mbPickup').value.trim(),
          dropoff_address: $('mbDropoff').value.trim() || null,
          pickup_lat: mbState.pins.pickup?.lat ?? null,
          pickup_lng: mbState.pins.pickup?.lng ?? null,
          dropoff_lat: mbState.pins.dropoff?.lat ?? null,
          dropoff_lng: mbState.pins.dropoff?.lng ?? null,
          service_type: svc,
          duration_hours: svc === 'hourly_charter' ? Number($('mbHours')?.value || 2) : null,
          distance_miles: mbState.distanceMiles,
          passengers: Math.max(1, Number($('mbPassengers')?.value || 2)),
          luggage: Math.max(0, Number($('mbLuggage')?.value || 2)),
          driver_id: $('mbDriver')?.value ? Number($('mbDriver').value) : null,
          vehicle_id: $('mbVehicle')?.value ? Number($('mbVehicle').value) : null,
          status,
          estimated_total: Number($('mbTotal').value || 0),
          flight_number: $('mbFlight').value.trim() || null,
          admin_notes: $('mbNotes').value.trim() || null,
          send_confirmation: $('mbSendConf').checked,
        }),
      });
      if (!res.ok) {
        const errBox = $('mbErrorAlert');
        if (errBox) {
          errBox.innerHTML = `<p>${esc(res.error || 'Could not log booking')}</p>${
            status === 'confirmed'
              ? `<button type="button" id="mbSavePendingFallbackBtn" class="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 font-semibold text-[11px] transition">Save as Pending Inquiry Instead</button>`
              : ''
          }`;
          errBox.classList.remove('hidden');
          $('mbSavePendingFallbackBtn')?.addEventListener('click', () => submitManualBooking('pending'));
        }
        toast(res.error || 'Could not log booking', true);
        return;
      }
      $('mbErrorAlert')?.classList.add('hidden');
      $('manualBookingForm')?.reset();
      $('manualBookingModal')?.classList.add('hidden');
      toast(`Logged ${status === 'pending' ? 'pending inquiry' : 'phone booking'} ${res.booking.reference_code}`);
      switchTab(activeTab);
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        if (submitLabel) submitLabel.textContent = 'Save & Add to Calendar';
      }
    }
  }

  $('manualBookingForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await submitManualBooking();
  });

  function collapseDrawer(panelId) {
    $(panelId)?.classList.add('hidden');
    document.querySelectorAll(`[data-collapse-toggle="${panelId}"]`).forEach((b) => {
      b.setAttribute('aria-expanded', 'false');
    });
  }

  async function withSubmitLock(form, fn) {
    const btn = form?.querySelector('button[type="submit"]');
    if (btn?.disabled) return;
    if (btn) btn.disabled = true;
    try {
      await fn();
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  $('addBlackoutForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const s = $('blackoutStart').value;
    const en = $('blackoutEnd').value;
    if (!s || !en) return;
    await withSubmitLock(e.target, async () => {
      const sIso = window.BlackSlateUI?.nashvilleToIso ? window.BlackSlateUI.nashvilleToIso(s) : new Date(s).toISOString();
      const eIso = window.BlackSlateUI?.nashvilleToIso ? window.BlackSlateUI.nashvilleToIso(en) : new Date(en).toISOString();
      const res = await api('/api/admin/blackouts', {
        method: 'POST',
        body: JSON.stringify({
          start_datetime: sIso,
          end_datetime: eIso,
          reason: $('blackoutReason').value.trim() || 'Chauffeur Unavailable',
        }),
      });
      if (!res.ok) {
        toast(res.error || 'Could not block time window', true);
        return;
      }
      e.target.reset();
      collapseDrawer('addBlackoutForm');
      toast('Time window blocked');
      loadCalendar();
    });
  });

  $('addFleetForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await withSubmitLock(e.target, async () => {
      const res = await api('/api/admin/fleet', {
        method: 'POST',
        body: JSON.stringify({
          name: $('newFleetName').value.trim(),
          year: Number($('newFleetYear').value),
          color: $('newFleetColor').value.trim(),
          max_passengers: Number($('newFleetPax').value),
          max_luggage: Number($('newFleetLuggage').value),
          image_url: $('newFleetImage').value.trim(),
          description: $('newFleetDesc').value.trim(),
        }),
      });
      if (!res.ok) {
        toast(res.error || 'Could not add vehicle', true);
        return;
      }
      e.target.reset();
      if ($('newFleetPreview')) $('newFleetPreview').src = '/assets/suburban-hero.jpg?v=20261221bench';
      if ($('newFleetUploadStatus')) {
        $('newFleetUploadStatus').className = 'text-[11px] text-slate-400';
        $('newFleetUploadStatus').textContent = 'JPG, PNG, or WebP · Auto-optimized';
      }
      collapseDrawer('addFleetWrap');
      toast('Vehicle added to fleet');
      loadFleet();
    });
  });

  $('pricingForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await withSubmitLock(e.target, async () => {
      const res = await api('/api/admin/pricing', {
        method: 'PUT',
        body: JSON.stringify({
          p2p_base_fare: Number($('cfgBase').value),
          p2p_per_mile: Number($('cfgMile').value),
          p2p_min_fare: Number($('cfgMinFare').value),
          hourly_rate: Number($('cfgHourly').value),
          hourly_min_hours: Number($('cfgHourlyMin').value),
          min_advance_notice_hours: Number($('cfgNotice').value),
          operational_buffer_minutes: Number($('cfgOpBuffer')?.value ?? 15),
          traffic_safety_multiplier: Number($('cfgSafetyMult')?.value ?? 1.15),
        }),
      });
      if (!res.ok) {
        toast(res.error || 'Could not save fare rules', true);
        return;
      }
      toast('Fare rules saved');
    });
  });

  $('addZoneForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await withSubmitLock(e.target, async () => {
      const res = await api('/api/admin/zones', {
        method: 'POST',
        body: JSON.stringify({
          name: $('newZoneName').value.trim(),
          origin_label: $('newZoneName').value.trim(),
          flat_rate: Number($('newZoneRate').value),
        }),
      });
      if (!res.ok) {
        toast(res.error || 'Could not add flat zone', true);
        return;
      }
      e.target.reset();
      collapseDrawer('addZoneForm');
      toast('Flat zone added');
      loadRatesAndZones();
    });
  });

  $('genRandomCodeBtn').addEventListener('click', () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = 'BS-';
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
    $('vCode').value = code;
  });

  // =========================================================================
  // 1-TAP BUSINESS CARD CODE GENERATOR (Pen-Friendly, 1-Use Only)
  // =========================================================================
  const cardCodeState = { type: 'percent', value: 10, isCustom: false, qty: 1 };

  function makePenFriendlyCode() {
    // Excludes ambiguous handwriting characters: 0, O, 1, I, L
    const chars = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
    let suffix = '';
    for (let i = 0; i < 4; i++) {
      suffix += chars[Math.floor(Math.random() * chars.length)];
    }
    return `BS-${suffix}`;
  }

  $('cardCodePanel')?.addEventListener('click', (e) => {
    const presetBtn = e.target.closest('.card-preset-btn');
    if (presetBtn) {
      const t = presetBtn.dataset.cardType;
      const v = presetBtn.dataset.cardVal;
      cardCodeState.isCustom = t === 'custom';
      if (!cardCodeState.isCustom) {
        cardCodeState.type = t;
        cardCodeState.value = Number(v);
      }
      document.querySelectorAll('.card-preset-btn').forEach((b) => {
        const active = b === presetBtn;
        b.className = `card-preset-btn min-h-[40px] px-2.5 py-2 rounded-xl transition ${
          active
            ? 'bg-gold text-obsidian font-bold'
            : 'bg-graphite border border-white/15 text-slate-200 hover:border-gold/50 font-medium'
        }`;
      });
      $('cardCodeCustomRow')?.classList.toggle('hidden', !cardCodeState.isCustom);
      if (cardCodeState.isCustom) {
        $('cardCustomVal')?.focus();
      }
      return;
    }

    const qtyBtn = e.target.closest('.card-qty-btn');
    if (qtyBtn) {
      cardCodeState.qty = Number(qtyBtn.dataset.cardQty) || 1;
      document.querySelectorAll('.card-qty-btn').forEach((b) => {
        const active = b === qtyBtn;
        b.className = `card-qty-btn py-1.5 rounded-lg text-[11px] transition ${
          active ? 'bg-gold text-obsidian font-bold' : 'text-slate-300 hover:text-white font-medium'
        }`;
      });
    }
  });

  ['cardCodeNote', 'cardCustomVal'].forEach((id) => {
    $(id)?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        $('generateCardCodeBtn')?.click();
      }
    });
  });

  $('generateCardCodeBtn')?.addEventListener('click', async () => {
    const btn = $('generateCardCodeBtn');
    const resultBox = $('cardCodeResult');
    const discType = cardCodeState.isCustom ? $('cardCustomType')?.value || 'percent' : cardCodeState.type;
    const discVal = cardCodeState.isCustom ? Number($('cardCustomVal')?.value || 10) : cardCodeState.value;

    if (!Number.isFinite(discVal) || discVal <= 0 || (discType === 'percent' && discVal > 100)) {
      toast(discType === 'percent' ? 'Percent must be between 1 and 100' : 'Amount must be greater than 0');
      return;
    }

    const note = ($('cardCodeNote')?.value || '').trim();
    const qty = Math.min(10, Math.max(1, cardCodeState.qty));
    const descBase = note ? `Card: ${note}` : 'Business Card 1-Use Courtesy';

    btn.disabled = true;
    btn.textContent = 'Generating...';
    const created = [];
    let lastErr = '';

    try {
      for (let i = 0; i < qty; i++) {
        let code = makePenFriendlyCode();
        let res = await api('/api/admin/vouchers', {
          method: 'POST',
          body: JSON.stringify({
            code,
            description: qty > 1 ? `${descBase} (#${i + 1})` : descBase,
            discount_type: discType,
            discount_value: discVal,
            min_fare: 0,
            max_uses: 1,
            active: true,
          }),
        });
        if (!res.ok) {
          // Retry once on rare random collision
          code = makePenFriendlyCode();
          res = await api('/api/admin/vouchers', {
            method: 'POST',
            body: JSON.stringify({
              code,
              description: qty > 1 ? `${descBase} (#${i + 1})` : descBase,
              discount_type: discType,
              discount_value: discVal,
              min_fare: 0,
              max_uses: 1,
              active: true,
            }),
          });
        }
        if (res.ok) created.push(res.code || code);
        else lastErr = res.error || 'Could not create promo code';
      }

      if (created.length && resultBox) {
        const discountLabel = discType === 'percent' ? `${discVal}% Off` : `$${discVal} Off`;
        const allText = created.join('\n');
        resultBox.innerHTML = `
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p class="text-[10px] font-semibold uppercase tracking-[0.2em] text-emerald-300">Ready to Write on Business Card · 1-Use Only (${esc(discountLabel)})</p>
              ${created.length === 1
                ? `<p class="font-mono text-3xl sm:text-4xl font-bold tracking-[0.18em] text-gold-light mt-1.5 select-all">${esc(created[0])}</p>`
                : `<div class="mt-2 grid grid-cols-2 sm:grid-cols-5 gap-2">${created.map((c) => `<span class="px-3 py-2 rounded-xl bg-obsidian border border-gold/35 font-mono text-sm font-bold text-gold-light text-center tracking-wider select-all">${esc(c)}</span>`).join('')}</div>`}
            </div>
            <button type="button" id="copyCardCodesBtn" class="px-3.5 py-2 rounded-xl bg-obsidian border border-gold/40 hover:bg-gold/15 text-gold-light font-semibold text-xs transition shrink-0">
              Copy ${created.length > 1 ? 'All' : 'Code'}
            </button>
          </div>`;
        resultBox.classList.remove('hidden');
        $('copyCardCodesBtn')?.addEventListener('click', async () => {
          try {
            await navigator.clipboard?.writeText(allText);
            $('copyCardCodesBtn').textContent = 'Copied ✓';
            setTimeout(() => { if ($('copyCardCodesBtn')) $('copyCardCodesBtn').textContent = created.length > 1 ? 'Copy All' : 'Copy Code'; }, 2000);
          } catch {}
        });
        toast(created.length === 1 ? `Generated 1-use card code ${created[0]}` : `Generated ${created.length} one-time card codes`);
        loadVouchers();
      } else {
        toast(lastErr || 'Could not generate card code. Please refresh and try again.');
      }
    } catch (err) {
      if (err?.message !== 'Unauthorized') {
        toast('Network error while generating card code.');
      }
    } finally {
      btn.disabled = false;
      btn.textContent = 'Generate Code';
    }
  });

  function resetVoucherFormMode() {
    editingVoucherId = null;
    $('addVoucherForm')?.reset();
    if ($('voucherFormTitle')) $('voucherFormTitle').textContent = 'New Promo Code';
    if ($('voucherFormSubmitBtn')) $('voucherFormSubmitBtn').textContent = 'Save Promo';
    window.BlackSlateUI?.syncSelects();
  }

  $('cancelVoucherFormBtn')?.addEventListener('click', resetVoucherFormMode);

  $('addVoucherForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await withSubmitLock(e.target, async () => {
      const payload = {
        code: $('vCode').value.trim().toUpperCase(),
        description: $('vDesc').value.trim(),
        discount_type: $('vType').value,
        discount_value: Number($('vValue').value),
        min_fare: Number($('vMinFare').value || 0),
        max_uses: $('vMaxUses').value ? Number($('vMaxUses').value) : null,
      };
      const isEdit = Boolean(editingVoucherId);
      const res = await api(isEdit ? `/api/admin/vouchers/${editingVoucherId}` : '/api/admin/vouchers', {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        toast(res.error || (isEdit ? 'Error updating voucher' : 'Error creating voucher'), true);
        return;
      }
      resetVoucherFormMode();
      collapseDrawer('addVoucherForm');
      toast(isEdit ? `Updated promo code ${res.code || payload.code}` : `Created promo code ${res.code}`);
      loadVouchers();
    });
  });

  $('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await withSubmitLock(e.target, async () => {
      const res = await api('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          public_phone: $('setPublicPhone').value.trim(),
          public_email: $('setPublicEmail').value.trim(),
          dispatch_email: $('setDispatchEmail').value.trim(),
          dispatch_phone: $('setDispatchPhone').value.trim(),
          sms_enabled: $('setSmsEnabled').checked ? 1 : 0,
          email_enabled: $('setEmailEnabled').checked ? 1 : 0,
          executive_bio: $('setBio').value.trim(),
          cancellation_policy: $('setCancel').value.trim(),
          wait_time_policy: $('setWait').value.trim(),
        }),
      });
      if (!res.ok) {
        toast(res.error || 'Could not save settings', true);
        return;
      }
      toast('Dispatch & site settings saved');
    });
  });

  // Mobile Bottom Bar + More Sheet Controls
  $('mobileNewBookingBtn')?.addEventListener('click', () => {
    $('openManualBookingBtn')?.click();
  });
  $('adminMobileMoreBtn')?.addEventListener('click', () => {
    $('adminMobileMoreSheet')?.classList.remove('hidden');
  });
  $('closeAdminMoreSheetBtn')?.addEventListener('click', () => {
    $('adminMobileMoreSheet')?.classList.add('hidden');
  });
  $('adminMobileMoreSheet')?.addEventListener('click', (e) => {
    if (e.target === $('adminMobileMoreSheet')) {
      $('adminMobileMoreSheet').classList.add('hidden');
    }
  });

  $('addDriverForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await withSubmitLock(e.target, async () => {
      const res = await api('/api/admin/drivers', {
        method: 'POST',
        body: JSON.stringify({
          name: $('newDriverName').value.trim(),
          phone: $('newDriverPhone').value.trim(),
          email: $('newDriverEmail').value.trim(),
        }),
      });
      if (!res.ok) {
        toast(res.error || 'Could not add driver', true);
        return;
      }
      e.target.reset();
      collapseDrawer('addDriverForm');
      toast('Driver added to roster');
      loadFleet();
    });
  });

  // =========================================================================
  // SMART DISPATCH & SCHEDULING VALIDATION MODAL
  // =========================================================================
  function toDatetimeLocalVal(iso) {
    if (!iso) return '';
    if (window.BlackSlateUI?.isoToNashvilleWall) {
      return window.BlackSlateUI.isoToNashvilleWall(iso);
    }
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function renderSchedulingEvaluationBox(ev) {
    const box = $('dmEvalBox');
    if (!box || !ev) return;

    const badgeTone =
      ev.outcome === 'AVAILABLE'
        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40'
        : ev.outcome === 'ALTERNATIVE_AVAILABLE'
          ? 'bg-gold/15 text-gold-light border-gold/40'
          : ev.outcome === 'ESTIMATION_UNAVAILABLE' || ev.outcome === 'MANUAL_REVIEW'
            ? 'bg-amber-500/15 text-amber-300 border-amber-400/40'
            : 'bg-red-500/15 text-red-300 border-red-400/40';

    const conflictsHtml = (ev.conflicts || [])
      .map(
        (c) => `
        <div class="p-3 rounded-xl bg-graphite border border-white/10 space-y-1.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-semibold text-white uppercase tracking-wider text-[10px]">${esc(c.conflict_kind.replace(/_/g, ' '))} · ${esc(c.resource_type)} (${esc(c.resource_name)})</span>
            ${c.earliest_realistic_availability ? `<span class="text-[11px] text-gold-light">Earliest Avail: ${esc(fmtDate(c.earliest_realistic_availability))}</span>` : ''}
          </div>
          <p class="text-slate-300 leading-relaxed">${esc(c.reason)}</p>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px] text-slate-400">
            <div>Prev: <strong class="text-slate-200">${esc(c.previous_booking_ref || 'Window')}</strong> (${esc(fmtDate(c.previous_start_datetime))} → ${esc(fmtDate(c.previous_end_datetime))})</div>
            <div>Next Pickup: <strong class="text-slate-200">${esc(fmtDate(c.next_pickup_datetime))}</strong></div>
            ${c.previous_dropoff_location ? `<div>Prev Drop-off: <span class="text-slate-200">${esc(c.previous_dropoff_location)}</span></div>` : ''}
            ${c.next_pickup_location ? `<div>Next Pickup Loc: <span class="text-slate-200">${esc(c.next_pickup_location)}</span></div>` : ''}
            ${c.route_duration_minutes !== null ? `<div>Road Travel: <strong class="text-white">${c.route_distance_miles ?? '—'} mi · ${c.route_duration_minutes}m</strong> (adj ${c.adjusted_travel_minutes}m + ${c.operational_buffer_minutes}m buffer)</div>` : ''}
          </div>
        </div>`
      )
      .join('');

    const altsHtml = (ev.alternatives || []).length
      ? `<div class="space-y-2 pt-2 border-t border-white/10">
          <p class="text-[10px] font-semibold uppercase tracking-wider text-gold-light">Suggested Available Alternatives</p>
          <div class="flex flex-wrap gap-2">
            ${ev.alternatives
              .slice(0, 4)
              .map(
                (a) => `<button type="button" data-apply-alt-driver="${a.driver_id}" data-apply-alt-vehicle="${a.vehicle_id}" class="apply-alt-btn px-3 py-1.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/40 text-gold-light text-[11px] font-semibold transition">Use ${esc(a.driver_name)} + ${esc(a.vehicle_name)}</button>`
              )
              .join('')}
          </div>
        </div>`
      : '';

    box.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="px-2.5 py-1 rounded-full border text-[10px] font-bold uppercase tracking-wider ${badgeTone}">${esc(ev.outcome.replace(/_/g, ' '))}</span>
        <span class="text-[11px] text-slate-400">Est. End: <strong class="text-white">${esc(fmtDate(ev.estimated_end_datetime))}</strong> · Buffer: ${ev.operational_buffer_minutes}m</span>
      </div>
      <p class="text-slate-200 leading-relaxed">${esc(ev.summary)}</p>
      ${conflictsHtml}
      ${altsHtml}
    `;

    const confirmBtn = $('dmConfirmBtn');
    if (confirmBtn) {
      confirmBtn.disabled = !ev.can_confirm;
      confirmBtn.classList.toggle('opacity-50', !ev.can_confirm);
      confirmBtn.classList.toggle('cursor-not-allowed', !ev.can_confirm);
    }

    box.querySelectorAll('.apply-alt-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        $('dmDriver').value = btn.dataset.applyAltDriver;
        $('dmVehicle').value = btn.dataset.applyAltVehicle;
        window.BlackSlateUI?.syncSelects($('dispatchModal'));
        runDispatchValidation();
      });
    });
  }

  let dmValidationSeq = 0;
  let dmDebounceTimer = null;

  function syncDmDatetimeDisplay() {
    if ($('dmDatetimeDisplay')) {
      $('dmDatetimeDisplay').textContent = formatAdminDatetimeLabel($('dmDate')?.value || '', $('dmTime')?.value || '');
    }
  }

  function getDispatchSelectedIso() {
    const dateVal = $('dmDate')?.value;
    const timeVal = $('dmTime')?.value;
    if (!dateVal || !timeVal) return undefined;
    const wall = `${dateVal}T${timeVal}`;
    const iso = window.BlackSlateUI?.nashvilleToIso
      ? window.BlackSlateUI.nashvilleToIso(wall)
      : (() => {
          const d = new Date(wall);
          return Number.isNaN(d.getTime()) ? '' : d.toISOString();
        })();
    return iso || undefined;
  }

  function setDispatchConfirmLock(locked) {
    const btn = $('dmConfirmBtn');
    if (!btn) return;
    btn.disabled = locked;
    btn.classList.toggle('opacity-50', locked);
    btn.classList.toggle('cursor-not-allowed', locked);
  }

  function scheduleDispatchValidation(immediate = false) {
    clearTimeout(dmDebounceTimer);
    setDispatchConfirmLock(true);
    $('dmEvalBox').innerHTML =
      '<div class="flex items-center gap-2 text-slate-400"><span class="w-2 h-2 rounded-full bg-gold animate-pulse"></span><span>Auto-validating driver, vehicle, road travel &amp; buffer...</span></div>';
    if (immediate) {
      runDispatchValidation();
    } else {
      dmDebounceTimer = setTimeout(runDispatchValidation, 450);
    }
  }

  async function openDispatchModal(booking, preloadedEval) {
    if (!fleetCache.length || !driversCache.length) {
      const [fData, dData] = await Promise.all([api('/api/admin/fleet'), api('/api/admin/drivers')]);
      fleetCache = fData.fleet || [];
      driversCache = dData.drivers || [];
    }

    $('dmBookingId').value = booking.id;
    $('dmTitle').textContent = `Dispatch ${booking.reference_code} · ${booking.customer_name}`;
    $('dmDriver').innerHTML = driversCache
      .filter((d) => Number(d.active) === 1 || d.id === booking.driver_id)
      .map((d) => `<option value="${d.id}">${esc(d.name)}${d.active ? '' : ' (Inactive)'}</option>`)
      .join('');
    $('dmVehicle').innerHTML = fleetCache
      .filter((v) => Number(v.active) === 1 || v.id === booking.vehicle_id)
      .map((v) => `<option value="${v.id}">${esc(v.name)} (${v.max_passengers} pax)</option>`)
      .join('');

    if (booking.driver_id) $('dmDriver').value = String(booking.driver_id);
    if (booking.vehicle_id) $('dmVehicle').value = String(booking.vehicle_id);

    const localStr = toDatetimeLocalVal(booking.pickup_datetime);
    const [dPart, tPart] = localStr ? localStr.split('T') : ['', '09:00'];
    $('dmDate').value = dPart || '';
    $('dmTime').value = tPart || '09:00';
    syncDmDatetimeDisplay();

    $('dmPickup').value = booking.pickup_address || '';
    $('dmDropoff').value = booking.dropoff_address || '';
    $('dmConfirmBtn').textContent = booking.status === 'confirmed' ? 'Save & Confirm' : 'Confirm & Dispatch';
    window.BlackSlateUI?.syncSelects($('dispatchModal'));

    $('dispatchModal').classList.remove('hidden');
    if (preloadedEval) {
      renderSchedulingEvaluationBox(preloadedEval);
    } else {
      scheduleDispatchValidation(true);
    }
  }

  async function runDispatchValidation() {
    const id = $('dmBookingId').value;
    if (!id) return;
    const seq = ++dmValidationSeq;
    setDispatchConfirmLock(true);
    const res = await api(`/api/admin/bookings/${id}/validate`, {
      method: 'POST',
      body: JSON.stringify({
        driver_id: Number($('dmDriver').value) || null,
        vehicle_id: Number($('dmVehicle').value) || null,
        pickup_datetime: getDispatchSelectedIso(),
        pickup_address: $('dmPickup').value.trim(),
        dropoff_address: $('dmDropoff').value.trim() || null,
      }),
    });
    if (seq !== dmValidationSeq) return; // Ignore stale out-of-order response
    if (res.ok && res.scheduling) {
      renderSchedulingEvaluationBox(res.scheduling);
    } else {
      setDispatchConfirmLock(true);
      $('dmEvalBox').innerHTML = `<p class="text-red-300">${esc(res.error || 'Validation failed')}</p>`;
    }
  }

  async function saveDispatchChanges(targetStatus) {
    const id = $('dmBookingId').value;
    if (!id) return;
    const res = await api(`/api/admin/bookings/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: targetStatus,
        driver_id: Number($('dmDriver').value) || null,
        vehicle_id: Number($('dmVehicle').value) || null,
        pickup_datetime: getDispatchSelectedIso(),
        pickup_address: $('dmPickup').value.trim(),
        dropoff_address: $('dmDropoff').value.trim() || null,
        notify_client_sms: $('notifySmsOnStatus')?.checked || false,
      }),
    });
    if (!res.ok) {
      toast(res.error || 'Scheduling conflict prevented confirmation', true);
      if (res.scheduling) renderSchedulingEvaluationBox(res.scheduling);
      return;
    }
    $('dispatchModal').classList.add('hidden');
    toast(targetStatus === 'confirmed' ? 'Booking validated & confirmed' : 'Saved as pending manual review');
    loadBookings();
    loadOverview();
  }

  $('closeDispatchModalBtn')?.addEventListener('click', () => $('dispatchModal').classList.add('hidden'));
  $('cancelDispatchModalBtn')?.addEventListener('click', () => $('dispatchModal').classList.add('hidden'));
  $('dispatchModal')?.addEventListener('click', (e) => {
    if (e.target === $('dispatchModal')) $('dispatchModal').classList.add('hidden');
  });
  $('dmSavePendingBtn')?.addEventListener('click', () => saveDispatchChanges('pending'));
  $('dmConfirmBtn')?.addEventListener('click', () => saveDispatchChanges('confirmed'));
  $('dmDatetimeBtn')?.addEventListener('click', () => {
    openAdminDtPicker({
      title: 'Reschedule Pickup Date & Time',
      dateYmd: $('dmDate')?.value || '',
      timeHHMM: $('dmTime')?.value || '09:00',
      durationMs: 2 * 3600 * 1000,
      onConfirm: (dateYmd, timeHHMM) => {
        if ($('dmDate')) $('dmDate').value = dateYmd;
        if ($('dmTime')) $('dmTime').value = timeHHMM;
        syncDmDatetimeDisplay();
        scheduleDispatchValidation(true);
      },
    });
  });
  ['dmDriver', 'dmVehicle'].forEach((id) => {
    $(id)?.addEventListener('change', () => scheduleDispatchValidation(true));
  });
  ['dmPickup', 'dmDropoff'].forEach((id) => {
    $(id)?.addEventListener('input', () => scheduleDispatchValidation(false));
  });

  // =========================================================================
  // CHAUFFEUR TRIP BRIEF & LIVE INTERACTIVE ROUTE MAP MODAL
  // =========================================================================
  let tbMap = null;
  let tbLayerGroup = null;
  let tbPreviewLayerGroup = null;
  let tbPinClickCallback = null;
  const tbGeoCache = new Map();

  async function geocodeForBrief(address) {
    const q = (address || '').trim();
    if (!q) return null;
    const key = q.toLowerCase();
    if (tbGeoCache.has(key)) return tbGeoCache.get(key);
    if (/\b(bna|nashville international airport)\b/i.test(key)) {
      const pt = { lat: 36.1263, lng: -86.6774 };
      tbGeoCache.set(key, pt);
      return pt;
    }
    if (/\b(gaylord opryland|2800 opryland)\b/i.test(key)) {
      const pt = { lat: 36.2116, lng: -86.6941 };
      tbGeoCache.set(key, pt);
      return pt;
    }
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`
      );
      if (res.ok) {
        const arr = await res.json();
        if (arr?.[0]?.lat && arr?.[0]?.lon) {
          const pt = { lat: Number(arr[0].lat), lng: Number(arr[0].lon) };
          if (Number.isFinite(pt.lat) && Number.isFinite(pt.lng)) {
            tbGeoCache.set(key, pt);
            return pt;
          }
        }
      }
    } catch {}
    tbGeoCache.set(key, null);
    return null;
  }

  function makePinIcon(label, bgColor, textColor) {
    return window.L.divIcon({
      className: '',
      html: `<div style="width:28px;height:28px;border-radius:9999px;background:${bgColor};color:${textColor};border:2px solid #090B10;font-weight:700;font-size:12px;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 16px rgba(0,0,0,0.55);">${label}</div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });
  }

  function getPreferredNavApp() {
    try {
      const saved = localStorage.getItem('bs_nav_app');
      if (saved === 'apple' || saved === 'google') return saved;
    } catch {}
    return /iPhone|iPad|iPod|Macintosh/i.test(navigator.userAgent || '') ? 'apple' : 'google';
  }

  function buildStopNavUrl(app, destinationQuery) {
    const q = encodeURIComponent(destinationQuery || '');
    return app === 'apple'
      ? `https://maps.apple.com/?daddr=${q}&dirflg=d`
      : `https://www.google.com/maps/dir/?api=1&destination=${q}&travelmode=driving`;
  }

  function buildFullRouteNavUrl(app, originQuery, destinationQuery) {
    if (!destinationQuery) return buildStopNavUrl(app, originQuery);
    const o = encodeURIComponent(originQuery || '');
    const d = encodeURIComponent(destinationQuery || '');
    return app === 'apple'
      ? `https://maps.apple.com/?saddr=${o}&daddr=${d}&dirflg=d`
      : `https://www.google.com/maps/dir/?api=1&origin=${o}&destination=${d}&travelmode=driving`;
  }

  function driverInitials(name) {
    const parts = String(name || 'VIP').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'V';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  async function openTripBriefModal(b) {
    $('tbRef').textContent = b.reference_code;
    const stBadge = $('tbStatusBadge');
    stBadge.textContent = b.status;
    stBadge.className = `px-2.5 py-0.5 rounded-full border text-[10px] uppercase tracking-wider font-semibold ${statusBadgeCls(b.status)}`;
    $('tbServiceBadge').textContent = (b.service_type || '').replace(/_/g, ' ');
    $('tbTitle').textContent = fmtDate(b.pickup_datetime);
    const endEl = $('tbEndTime');
    if (b.estimated_end_datetime) {
      const endShort =
        window.BlackSlateUI?.formatNashville(b.estimated_end_datetime, { hour: 'numeric', minute: '2-digit' }) ||
        fmtDate(b.estimated_end_datetime);
      endEl.textContent = `→ ${endShort}${b.duration_hours ? ` (${b.duration_hours}h)` : ''}`;
      endEl.classList.remove('hidden');
    } else {
      endEl.classList.add('hidden');
    }

    // Live countdown pill for active upcoming trips
    const cdEl = $('tbCountdownBadge');
    const diffMin = Math.round((new Date(b.pickup_datetime).getTime() - Date.now()) / 60000);
    if (b.status !== 'completed' && b.status !== 'cancelled' && Number.isFinite(diffMin)) {
      cdEl.textContent =
        diffMin <= 0
          ? 'Now / Active'
          : diffMin < 60
            ? `In ${diffMin}m`
            : diffMin < 24 * 60
              ? `In ${Math.floor(diffMin / 60)}h ${diffMin % 60}m`
              : `In ${Math.round(diffMin / (24 * 60))}d`;
      cdEl.classList.remove('hidden');
    } else {
      cdEl.classList.add('hidden');
    }

    $('tbTotal').textContent = money(b.estimated_total);
    $('tbPayNote').textContent = b.status === 'completed' ? 'Settled In-Person' : 'Pay In-Person';

    const pickupQuery =
      b.pickup_lat != null && b.pickup_lng != null ? `${b.pickup_lat},${b.pickup_lng}` : b.pickup_address || '';
    const dropoffQuery =
      b.dropoff_lat != null && b.dropoff_lng != null ? `${b.dropoff_lat},${b.dropoff_lng}` : b.dropoff_address || '';
    const receiptUrl = `/api/bookings/${encodeURIComponent(b.reference_code)}/receipt`;
    const icsUrl = `/api/bookings/${encodeURIComponent(b.reference_code)}/ics`;
    let navApp = getPreferredNavApp();

    const copyBtnSvg = `<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>`;
    const checkSvg = `<svg class="w-3.5 h-3.5 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
    const navArrowSvg = `<svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="3 11 22 2 13 21 11 13 3 11"/></svg>`;

    const updateNavAppLinks = () => {
      const pLink = $('tbGoPickupBtn');
      const dLink = $('tbGoDropoffBtn');
      const fullLink = $('tbFullRouteLink');
      if (pLink) pLink.href = buildStopNavUrl(navApp, pickupQuery);
      if (dLink && dropoffQuery) dLink.href = buildStopNavUrl(navApp, dropoffQuery);
      if (fullLink) fullLink.href = buildFullRouteNavUrl(navApp, pickupQuery, dropoffQuery);
      document.querySelectorAll('.tb-nav-provider').forEach((btn) => {
        const active = btn.dataset.navApp === navApp;
        btn.className = active
          ? 'tb-nav-provider px-2.5 py-1 rounded-full bg-gold/20 text-gold-light font-semibold transition'
          : 'tb-nav-provider px-2.5 py-1 rounded-full text-slate-400 hover:text-white font-medium transition';
      });
    };

    // 1. HERO ROUTE CARD — Addresses immediately visible at the top (Grab / Uber style)
    $('tbRouteCard').innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/[0.07]">
        <div class="flex items-center gap-2 min-w-0">
          <span class="text-[10px] font-semibold uppercase tracking-[0.2em] text-gold">Trip Route</span>
          <span id="tbRouteMeta" class="text-[11px] text-slate-400 tabular-nums">Resolving route...</span>
        </div>
        <div class="inline-flex items-center p-0.5 rounded-full bg-graphite border border-white/10 text-[10px]">
          <button type="button" data-nav-app="apple" class="tb-nav-provider">Apple Maps</button>
          <button type="button" data-nav-app="google" class="tb-nav-provider">Google Maps</button>
        </div>
      </div>

      <div class="space-y-3.5">
        <!-- STOP A: PICKUP -->
        <div class="flex items-start gap-3">
          <div class="flex flex-col items-center pt-1 shrink-0 self-stretch">
            <span class="w-6 h-6 rounded-full bg-gold text-obsidian text-[11px] font-bold flex items-center justify-center">A</span>
            <span class="w-0.5 flex-1 min-h-[22px] my-1 bg-gradient-to-b from-gold/70 via-white/20 to-emerald-400/70 rounded-full"></span>
          </div>
          <div class="min-w-0 flex-1 flex items-start justify-between gap-2.5">
            <div class="min-w-0">
              <p class="text-[10px] font-semibold uppercase tracking-[0.16em] text-gold-light">Pickup</p>
              <p class="text-sm sm:text-base font-semibold text-white leading-snug mt-0.5 break-words">${esc(b.pickup_address)}</p>
            </div>
            <div class="flex items-center gap-1.5 shrink-0 pt-0.5">
              <button type="button" id="tbCopyPickupBtn" title="Copy Pickup Address" aria-label="Copy Pickup Address" class="w-9 h-9 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 text-slate-300 hover:text-white flex items-center justify-center transition">
                ${copyBtnSvg}
              </button>
              <a id="tbGoPickupBtn" href="${esc(buildStopNavUrl(navApp, pickupQuery))}" target="_blank" rel="noopener" class="min-h-[36px] px-3.5 py-1.5 rounded-full bg-gradient-to-r from-gold-light via-gold to-gold-dark text-obsidian font-semibold text-xs inline-flex items-center gap-1.5 shadow-md shadow-gold/20 active:scale-95 transition">
                ${navArrowSvg}
                <span>Go</span>
              </a>
            </div>
          </div>
        </div>

        <!-- STOP B: DROP-OFF -->
        <div class="flex items-start gap-3">
          <div class="flex flex-col items-center pt-0.5 shrink-0">
            <span class="w-6 h-6 rounded-full bg-emerald-400 text-obsidian text-[11px] font-bold flex items-center justify-center">B</span>
          </div>
          <div class="min-w-0 flex-1 flex items-start justify-between gap-2.5">
            <div class="min-w-0">
              <p class="text-[10px] font-semibold uppercase tracking-[0.16em] text-emerald-300">Drop-off</p>
              <p class="text-sm sm:text-base font-semibold ${b.dropoff_address ? 'text-slate-100' : 'text-slate-400 italic'} leading-snug mt-0.5 break-words">${esc(b.dropoff_address || 'As-directed / Hourly standby')}</p>
            </div>
            ${
              dropoffQuery
                ? `<div class="flex items-center gap-1.5 shrink-0 pt-0.5">
                    <button type="button" id="tbCopyDropoffBtn" title="Copy Drop-off Address" aria-label="Copy Drop-off Address" class="w-9 h-9 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 text-slate-300 hover:text-white flex items-center justify-center transition">
                      ${copyBtnSvg}
                    </button>
                    <a id="tbGoDropoffBtn" href="${esc(buildStopNavUrl(navApp, dropoffQuery))}" target="_blank" rel="noopener" class="min-h-[36px] px-3.5 py-1.5 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 text-emerald-200 font-semibold text-xs inline-flex items-center gap-1.5 active:scale-95 transition">
                      ${navArrowSvg}
                      <span>Go</span>
                    </a>
                  </div>`
                : ''
            }
          </div>
        </div>
      </div>

      ${
        b.status !== 'cancelled'
          ? (() => {
              const isHourly = b.pricing_mode === 'hourly';
              const hrRate = Number(mbPricingCache?.hourly_rate || 65);
              const fmtChipPrice = (mins) => {
                const v = Math.round((mins / 60) * hrRate * 100) / 100;
                return Number.isInteger(v) ? `+$${v}` : `+$${v.toFixed(2)}`;
              };
              const timeOpts = isHourly
                ? [
                    { m: 15, lbl: '+15 min' },
                    { m: 30, lbl: '+30 min' },
                    { m: 60, lbl: '+1 hour' },
                    { m: 120, lbl: '+2 hours' },
                  ]
                : [
                    { m: 15, lbl: '+15 min' },
                    { m: 30, lbl: '+30 min' },
                    { m: 60, lbl: '+1 hour' },
                  ];

              const timeSectionHtml = `
                <div class="space-y-1.5">
                  <div class="flex items-center justify-between gap-2">
                    <p class="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">${isHourly ? 'Extend Charter Time' : 'Extra Wait Time <span class="text-slate-500 normal-case font-normal">(After free wait)</span>'}</p>
                    <span class="text-[10px] text-slate-500">Tap again to clear</span>
                  </div>
                  <div class="grid ${isHourly ? 'grid-cols-4' : 'grid-cols-3'} gap-2">
                    ${timeOpts
                      .map(
                        (opt) =>
                          `<button type="button" data-extra-min="${opt.m}" class="tb-adj-min-btn py-2 px-2 rounded-xl border bg-obsidian border-white/10 hover:border-gold/40 text-center transition">
                            <span class="block text-xs font-semibold text-white leading-tight">${opt.lbl}</span>
                            <span class="block text-[10px] text-gold-light/85 tabular-nums mt-0.5">${fmtChipPrice(opt.m)}</span>
                          </button>`
                      )
                      .join('')}
                  </div>
                </div>`;

              const routeSectionHtml = `
                <div class="space-y-2">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <label for="tbAdjDropoff" class="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                      Change Drop-off / Add Stop
                    </label>
                    <div class="inline-flex items-center p-0.5 rounded-full bg-obsidian border border-white/10 text-[10px]">
                      <button type="button" data-reroute-mode="replace" class="tb-reroute-mode-btn px-2.5 py-0.5 rounded-full bg-gold/20 text-gold-light font-semibold transition">Replace</button>
                      <button type="button" data-reroute-mode="extra_stop" class="tb-reroute-mode-btn px-2.5 py-0.5 rounded-full text-slate-400 hover:text-white font-medium transition">Add Stop</button>
                    </div>
                  </div>
                  <div class="relative">
                    <input type="text" id="tbAdjDropoff" autocomplete="off" placeholder="Search new address or tap Pin on Map..." class="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-obsidian border border-white/15 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-gold" />
                    <div id="tbAdjDropoffList" class="hidden absolute z-30 left-0 right-0 mt-1 rounded-xl bg-graphite border border-gold/35 shadow-2xl divide-y divide-white/5 overflow-hidden text-xs"></div>
                  </div>
                  <div class="flex flex-wrap items-center gap-2">
                    <button type="button" id="tbAdjPinMapBtn" class="px-3 py-1.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 text-[11px] font-semibold inline-flex items-center gap-1.5 transition">
                      <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
                      <span>Pin on Map</span>
                    </button>
                    <button type="button" id="tbAdjUseGpsBtn" title="Measure mid-ride reroute from your current GPS location" class="px-3 py-1.5 rounded-full bg-white/[0.05] hover:bg-sky-500/15 border border-white/15 hover:border-sky-400/40 text-slate-300 hover:text-sky-200 text-[11px] font-medium inline-flex items-center gap-1.5 transition">
                      <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M12 2v3"/><path d="M12 19v3"/><path d="M2 12h3"/><path d="M19 12h3"/></svg>
                      <span>From My GPS</span>
                    </button>
                    <span id="tbAdjPinHint" class="hidden text-[11px] text-emerald-300"></span>
                  </div>
                </div>`;

              return `<div class="pt-3 border-t border-white/[0.07]">
              <button type="button" id="tbAdjustToggleBtn" aria-expanded="false" class="w-full py-2 px-3 rounded-xl bg-white/[0.04] hover:bg-gold/10 border border-white/10 hover:border-gold/35 flex items-center justify-between gap-2 text-left transition">
                <span class="inline-flex items-center gap-2 text-xs font-semibold text-gold-light">
                  <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                  <span>${isHourly ? 'Extend Charter / Update Drop-off' : 'Change Drop-off / Add Wait Time'}</span>
                </span>
                <svg id="tbAdjustChevron" class="w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
              </button>

              <div id="tbAdjustPanel" class="hidden mt-3 p-3.5 rounded-2xl bg-graphite/90 border border-gold/25 space-y-3.5">
                ${isHourly ? `${timeSectionHtml}${routeSectionHtml}` : `${routeSectionHtml}${timeSectionHtml}`}

                <!-- Optional Custom Fee / Comp / Note (Collapsed by Default, Clean Unclipped Layout) -->
                <div class="space-y-2">
                  <button type="button" id="tbAdjCustomToggle" aria-expanded="false" class="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400 hover:text-gold-light transition">
                    <svg id="tbAdjCustomChev" class="w-3.5 h-3.5 transition-transform duration-200" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                    <span>Customize price, comp ($0), or add note</span>
                  </button>
                  <div id="tbAdjCustomPanel" class="hidden p-3 rounded-xl bg-obsidian/70 border border-white/[0.08] space-y-2.5">
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div class="space-y-1">
                        <label for="tbAdjFee" class="block text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Custom Added Fee ($)</label>
                        <div class="flex items-center gap-1.5">
                          <input type="number" id="tbAdjFee" step="0.5" placeholder="Auto" class="min-w-0 flex-1 px-3 py-2 rounded-xl bg-obsidian border border-gold/40 text-gold-light font-semibold text-xs tabular-nums focus:outline-none focus:border-gold" />
                          <button type="button" id="tbAdjCompBtn" title="Waive extra fee for VIP" class="px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-emerald-500/20 border border-white/10 hover:border-emerald-400/40 text-[11px] font-semibold text-slate-300 hover:text-emerald-200 shrink-0 transition">Comp $0</button>
                        </div>
                      </div>
                      <div class="space-y-1">
                        <label for="tbAdjMiles" class="block text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Manual Extra Miles</label>
                        <input type="number" id="tbAdjMiles" min="0" max="480" step="0.5" placeholder="Auto" class="w-full px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-white text-xs placeholder-slate-500 tabular-nums focus:outline-none focus:border-gold" />
                      </div>
                    </div>
                    <div class="space-y-1">
                      <label for="tbAdjNote" class="block text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Receipt Note (Optional)</label>
                      <input type="text" id="tbAdjNote" maxlength="200" placeholder="e.g., Added stop at The Gulch" class="w-full px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-gold" />
                    </div>
                  </div>
                </div>

                <!-- Automatic Live Total & Next-Pickup Safety Check -->
                <div id="tbAdjPreview" class="hidden rounded-xl p-3 border text-xs space-y-1.5"></div>
                <p id="tbAdjError" class="hidden text-xs text-red-300 bg-red-500/10 border border-red-400/35 rounded-xl px-3 py-2"></p>

                <!-- Single Clean Action Bar -->
                <div class="flex items-center justify-end gap-2 pt-0.5">
                  <button type="button" id="tbAdjApplyBtn" disabled class="btn-gold-sheen w-full sm:w-auto min-h-[42px] px-5 py-2 rounded-full bg-gradient-to-r from-gold-light via-gold to-gold-dark text-[#090B10] font-bold text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98] transition">
                    <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                    <span>Save Trip Update</span>
                  </button>
                </div>
              </div>
              <div id="tbAdjSavedBanner" class="hidden mt-2.5 px-3.5 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs"></div>
            </div>`;
            })()
          : ''
      }
    `;

    $('tbMapOverlayLink').innerHTML = `
      <a id="tbFullRouteLink" href="${esc(buildFullRouteNavUrl(navApp, pickupQuery, dropoffQuery))}" target="_blank" rel="noopener" class="px-3 py-1 rounded-full bg-obsidian/90 hover:bg-obsidian border border-gold/40 text-gold-light text-[10px] font-semibold inline-flex items-center gap-1 shadow-lg transition">
        ${navArrowSvg}
        <span>Full Route</span>
      </a>
    `;

    updateNavAppLinks();
    document.querySelectorAll('.tb-nav-provider').forEach((btn) => {
      btn.addEventListener('click', () => {
        navApp = btn.dataset.navApp;
        try {
          localStorage.setItem('bs_nav_app', navApp);
        } catch {}
        updateNavAppLinks();
      });
    });

    const wireCopyBtn = (btnId, text, label) => {
      $(btnId)?.addEventListener('click', async () => {
        try {
          await navigator.clipboard?.writeText(text);
          const el = $(btnId);
          if (el) {
            el.innerHTML = checkSvg;
            setTimeout(() => {
              el.innerHTML = copyBtnSvg;
            }, 1500);
          }
          toast(`${label} address copied`);
        } catch {}
      });
    };
    wireCopyBtn('tbCopyPickupBtn', b.pickup_address || '', 'Pickup');
    if (b.dropoff_address) wireCopyBtn('tbCopyDropoffBtn', b.dropoff_address, 'Drop-off');

    // Wire Live In-Trip Extension & Reroute Drawer (Service-Aware + Pin on Map + Driver GPS + Race-Safe)
    tbPinClickCallback = null;
    if (b.status !== 'cancelled') {
      let adjExtraMin = 0;
      let adjRerouteMode = 'replace';
      let adjDropoffLat = null;
      let adjDropoffLng = null;
      let adjDriverLat = null;
      let adjDriverLng = null;
      let adjPinMode = false;
      let adjReqSeq = 0;
      let adjDropoffTimer = null;
      let adjPreviewTimer = null;

      const renderAdjMapOverlays = () => {
        if (!window.L || !tbPreviewLayerGroup) return;
        tbPreviewLayerGroup.clearLayers();
        if (adjDriverLat != null && adjDriverLng != null) {
          window.L.marker([adjDriverLat, adjDriverLng], { icon: makePinIcon('●', '#38BDF8', '#090B10') })
            .bindPopup('<strong>Your Current Location (GPS)</strong>')
            .addTo(tbPreviewLayerGroup);
        }
        if (adjDropoffLat != null && adjDropoffLng != null) {
          window.L.marker([adjDropoffLat, adjDropoffLng], { icon: makePinIcon('B2', '#34D399', '#090B10') })
            .bindPopup(`<strong>New Drop-off</strong><br/>${esc(($('tbAdjDropoff')?.value || '').trim() || 'Pinned destination')}`)
            .addTo(tbPreviewLayerGroup);
        }
      };

      let prevMapStatsHtml = '';
      const setPinMode = (enabled) => {
        adjPinMode = enabled;
        const mapBox = $('tbMapCanvas')?.parentElement;
        const pinBtn = $('tbAdjPinMapBtn');
        const statsEl = $('tbMapStats');
        if (mapBox) {
          mapBox.classList.toggle('ring-2', enabled);
          mapBox.classList.toggle('ring-emerald-400', enabled);
        }
        if (pinBtn) {
          pinBtn.className = enabled
            ? 'px-3 py-1.5 rounded-full bg-emerald-400 text-obsidian text-[11px] font-bold inline-flex items-center gap-1.5 shadow-md transition'
            : 'px-3 py-1.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 text-[11px] font-semibold inline-flex items-center gap-1.5 transition';
          const sp = pinBtn.querySelector('span');
          if (sp) sp.textContent = enabled ? 'Tap Map Below to Drop Pin...' : 'Pin on Map';
        }
        if (enabled) {
          if (statsEl) {
            if (!statsEl.dataset.pinPromptActive) {
              prevMapStatsHtml = statsEl.innerHTML;
              statsEl.dataset.pinPromptActive = '1';
            }
            statsEl.innerHTML = '<strong class="text-emerald-300">Tap anywhere on map</strong> to set new Drop-off';
          }
          $('tbMapCanvas')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else if (statsEl && statsEl.dataset.pinPromptActive) {
          delete statsEl.dataset.pinPromptActive;
          statsEl.innerHTML =
            adjDropoffLat != null && adjDropoffLng != null
              ? '<strong class="text-emerald-300">New drop-off pinned (B2)</strong> ✓'
              : prevMapStatsHtml || 'Live route map';
        }
      };

      tbPinClickCallback = async (latlng) => {
        if (!adjPinMode) return;
        const lat = Number(latlng.lat.toFixed(6));
        const lng = Number(latlng.lng.toFixed(6));
        adjDropoffLat = lat;
        adjDropoffLng = lng;
        setPinMode(false);
        const dropInput = $('tbAdjDropoff');
        if (dropInput) dropInput.value = 'Resolving pinned address...';
        renderAdjMapOverlays();
        let addrLabel = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
        try {
          const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`);
          if (r.ok) {
            const d = await r.json();
            if (d?.display_name) {
              addrLabel = d.display_name.split(',').slice(0, 3).join(',').trim();
            }
          }
        } catch {}
        if (dropInput) dropInput.value = addrLabel;
        if ($('tbAdjPinHint')) {
          $('tbAdjPinHint').textContent = 'Pinned on map ✓';
          $('tbAdjPinHint').classList.remove('hidden');
        }
        renderAdjMapOverlays();
        $('tbAdjustPanel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        runAdjPreview();
      };

      $('tbAdjPinMapBtn')?.addEventListener('click', () => {
        setPinMode(!adjPinMode);
      });

      $('tbAdjUseGpsBtn')?.addEventListener('click', () => {
        const gpsBtn = $('tbAdjUseGpsBtn');
        if (adjDriverLat != null && adjDriverLng != null) {
          adjDriverLat = null;
          adjDriverLng = null;
          if (gpsBtn) {
            gpsBtn.className = 'px-3 py-1.5 rounded-full bg-white/[0.05] hover:bg-sky-500/15 border border-white/15 hover:border-sky-400/40 text-slate-300 hover:text-sky-200 text-[11px] font-medium inline-flex items-center gap-1.5 transition';
            const sp = gpsBtn.querySelector('span');
            if (sp) sp.textContent = 'From My GPS';
          }
          renderAdjMapOverlays();
          runAdjPreview();
          return;
        }
        if (!navigator.geolocation) {
          toast('GPS is not supported on this device', true);
          return;
        }
        const sp = gpsBtn?.querySelector('span');
        if (sp) sp.textContent = 'Locating...';
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            adjDriverLat = Number(pos.coords.latitude.toFixed(6));
            adjDriverLng = Number(pos.coords.longitude.toFixed(6));
            if (gpsBtn) {
              gpsBtn.className = 'px-3 py-1.5 rounded-full bg-sky-500/20 border border-sky-400/50 text-sky-200 text-[11px] font-semibold inline-flex items-center gap-1.5 transition';
              if (sp) sp.textContent = 'Using My GPS ✓';
            }
            renderAdjMapOverlays();
            if (tbMap) tbMap.panTo([adjDriverLat, adjDriverLng]);
            toast('Current driver GPS captured for reroute math');
            runAdjPreview();
          },
          () => {
            if (sp) sp.textContent = 'From My GPS';
            toast('Location permission declined — calculating from original pickup instead', true);
          },
          { enableHighAccuracy: true, timeout: 8000 }
        );
      });

      document.querySelectorAll('.tb-reroute-mode-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          adjRerouteMode = btn.dataset.rerouteMode === 'extra_stop' ? 'extra_stop' : 'replace';
          document.querySelectorAll('.tb-reroute-mode-btn').forEach((x) => {
            const active = x.dataset.rerouteMode === adjRerouteMode;
            x.className = active
              ? 'tb-reroute-mode-btn px-2.5 py-0.5 rounded-full bg-gold/20 text-gold-light font-semibold transition'
              : 'tb-reroute-mode-btn px-2.5 py-0.5 rounded-full text-slate-400 hover:text-white font-medium transition';
          });
          runAdjPreview();
        });
      });

      $('tbAdjustToggleBtn')?.addEventListener('click', () => {
        const panel = $('tbAdjustPanel');
        const chev = $('tbAdjustChevron');
        const open = panel.classList.toggle('hidden') === false;
        $('tbAdjustToggleBtn')?.setAttribute('aria-expanded', open ? 'true' : 'false');
        chev?.classList.toggle('rotate-180', open);
        if (!open) setPinMode(false);
      });

      $('tbAdjCustomToggle')?.addEventListener('click', () => {
        const panel = $('tbAdjCustomPanel');
        const chev = $('tbAdjCustomChev');
        const open = panel.classList.toggle('hidden') === false;
        $('tbAdjCustomToggle')?.setAttribute('aria-expanded', open ? 'true' : 'false');
        chev?.classList.toggle('rotate-90', open);
      });

      $('tbAdjCompBtn')?.addEventListener('click', () => {
        if ($('tbAdjFee')) $('tbAdjFee').value = '0';
        runAdjPreview();
      });

      const buildAdjPayload = (dryRun) => {
        const dropVal = ($('tbAdjDropoff')?.value || '').trim();
        const milesVal = ($('tbAdjMiles')?.value || '').trim();
        const feeVal = ($('tbAdjFee')?.value || '').trim();
        const noteVal = ($('tbAdjNote')?.value || '').trim();
        return {
          dry_run: dryRun,
          extra_minutes: adjExtraMin,
          reroute_mode: adjRerouteMode,
          new_dropoff_address: dropVal || null,
          new_dropoff_lat: dropVal ? adjDropoffLat : null,
          new_dropoff_lng: dropVal ? adjDropoffLng : null,
          driver_lat: adjDriverLat,
          driver_lng: adjDriverLng,
          extra_miles: milesVal !== '' ? Number(milesVal) : null,
          fee_override: feeVal !== '' ? Number(feeVal) : null,
          note: noteVal || null,
        };
      };

      const runAdjPreview = async () => {
        const reqId = ++adjReqSeq;
        const payload = buildAdjPayload(true);
        const errEl = $('tbAdjError');
        const prevEl = $('tbAdjPreview');
        const applyBtn = $('tbAdjApplyBtn');
        const feeInput = $('tbAdjFee');
        if (errEl) errEl.classList.add('hidden');
        const hasChange =
          payload.extra_minutes > 0 ||
          Boolean(payload.new_dropoff_address) ||
          Boolean(payload.extra_miles && payload.extra_miles > 0) ||
          payload.fee_override !== null;
        if (applyBtn) applyBtn.disabled = !hasChange;
        if (!hasChange) {
          if (feeInput) feeInput.placeholder = 'Auto';
          prevEl?.classList.add('hidden');
          return;
        }
        if (prevEl) {
          prevEl.className = 'rounded-xl p-3 border border-white/10 bg-obsidian/80 text-slate-300 text-xs';
          prevEl.textContent = 'Calculating new total & checking your next pickup...';
          prevEl.classList.remove('hidden');
        }
        const res = await api(`/api/admin/bookings/${b.id}/adjust`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        // Discard stale in-flight preview responses (prevents race condition when unselecting chips!)
        if (reqId !== adjReqSeq) return;
        if (!res.ok) {
          prevEl?.classList.add('hidden');
          if (errEl) {
            errEl.textContent = res.error || 'Could not calculate update.';
            errEl.classList.remove('hidden');
          }
          return;
        }
        const p = res.preview;
        if (feeInput && feeInput.value.trim() === '') {
          feeInput.placeholder = p.suggested_amount > 0 ? `+$${p.suggested_amount.toFixed(2)}` : '$0.00';
        }
        if (p.route_warning && $('tbAdjCustomPanel')?.classList.contains('hidden')) {
          $('tbAdjCustomPanel').classList.remove('hidden');
          $('tbAdjCustomChev')?.classList.add('rotate-90');
        }
        const newEndShort =
          window.BlackSlateUI?.formatNashville(p.new_end_datetime, { hour: 'numeric', minute: '2-digit' }) ||
          fmtDate(p.new_end_datetime);
        const metaNote =
          p.extra_miles > 0
            ? ` · <span class="text-gold-light">+${p.extra_miles} mi${p.used_driver_gps ? ' (via GPS)' : ''}</span>`
            : payload.new_dropoff_address
              ? ' · <span class="text-slate-300">No extra miles</span>'
              : '';
        const conflictBox = p.has_conflict
          ? `<div class="mt-1.5 px-2.5 py-2 rounded-lg bg-amber-500/15 border border-amber-400/45 text-amber-200 leading-snug">
              <strong class="text-amber-300">Next Pickup Heads-Up:</strong> ${esc(p.conflict_summary)}
            </div>`
          : `<div class="mt-1 flex items-center gap-1.5 text-emerald-300 font-medium">
              <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg>
              <span>No conflict with your next pickup</span>
            </div>`;
        if (prevEl) {
          prevEl.className = `rounded-xl p-3 border text-xs space-y-1 ${
            p.has_conflict
              ? 'bg-amber-500/5 border-amber-400/40 text-slate-200'
              : 'bg-emerald-500/5 border-emerald-400/30 text-slate-200'
          }`;
          prevEl.innerHTML = `
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span>Ends <strong class="text-white tabular-nums">${esc(newEndShort)} CT</strong>${metaNote}</span>
              <span class="tabular-nums"><strong class="text-gold-light">${p.applied_amount < 0 ? '-' : '+'}$${Math.abs(p.applied_amount).toFixed(2)}</strong> → <strong class="text-white text-sm">New Total $${p.new_total.toFixed(2)}</strong></span>
            </div>
            ${p.route_warning ? `<p class="text-[11px] text-amber-300">${esc(p.route_warning)}</p>` : ''}
            ${conflictBox}
          `;
        }
      };

      const scheduleAdjPreview = () => {
        clearTimeout(adjPreviewTimer);
        adjPreviewTimer = setTimeout(runAdjPreview, 320);
      };

      document.querySelectorAll('.tb-adj-min-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const mins = Number(btn.dataset.extraMin || 0);
          adjExtraMin = adjExtraMin === mins ? 0 : mins;
          document.querySelectorAll('.tb-adj-min-btn').forEach((x) => {
            const active = Number(x.dataset.extraMin || 0) === adjExtraMin;
            x.className = `tb-adj-min-btn py-2 px-2 rounded-xl border text-center transition ${
              active
                ? 'bg-gold/20 border-gold/60 shadow-[0_0_14px_rgba(200,169,106,0.22)]'
                : 'bg-obsidian border-white/10 hover:border-gold/40'
            }`;
          });
          runAdjPreview();
        });
      });

      const dropInput = $('tbAdjDropoff');
      const dropList = $('tbAdjDropoffList');
      dropInput?.addEventListener('input', () => {
        adjDropoffLat = null;
        adjDropoffLng = null;
        clearTimeout(adjDropoffTimer);
        const q = dropInput.value.trim();
        if (q.length < 3) {
          dropList?.classList.add('hidden');
          scheduleAdjPreview();
          return;
        }
        adjDropoffTimer = setTimeout(async () => {
          try {
            const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=36.1627&lon=-86.7816&limit=4`);
            if (!r.ok) return;
            const d = await r.json();
            const feats = (d.features || []).filter((f) => f.properties?.countrycode === 'US');
            if (!feats.length || !dropList) {
              dropList?.classList.add('hidden');
              return;
            }
            dropList.innerHTML = feats
              .map((f) => {
                const p = f.properties || {};
                const title = p.name || [p.housenumber, p.street].filter(Boolean).join(' ') || p.city || 'Location';
                const full = [title, p.city && !title.includes(p.city) ? p.city : null, p.state].filter(Boolean).join(', ');
                const [lng, lat] = f.geometry.coordinates;
                return `<button type="button" data-lat="${lat}" data-lng="${lng}" data-full="${esc(full)}" class="w-full px-3 py-2 text-left hover:bg-white/[0.06] transition block">
                  <span class="block font-semibold text-white">${esc(title)}</span>
                  <span class="block text-[10px] text-slate-400">${esc(full)}</span>
                </button>`;
              })
              .join('');
            dropList.classList.remove('hidden');
            dropList.querySelectorAll('button').forEach((optBtn) => {
              optBtn.addEventListener('click', () => {
                dropInput.value = optBtn.dataset.full;
                adjDropoffLat = Number(optBtn.dataset.lat);
                adjDropoffLng = Number(optBtn.dataset.lng);
                dropList.classList.add('hidden');
                renderAdjMapOverlays();
                runAdjPreview();
              });
            });
          } catch {}
        }, 250);
      });

      $('tbAdjMiles')?.addEventListener('input', scheduleAdjPreview);
      $('tbAdjFee')?.addEventListener('input', scheduleAdjPreview);

      $('tbAdjApplyBtn')?.addEventListener('click', async () => {
        const applyBtn = $('tbAdjApplyBtn');
        const errEl = $('tbAdjError');
        if (!applyBtn || applyBtn.disabled) return;
        errEl?.classList.add('hidden');
        applyBtn.disabled = true;
        try {
          const res = await api(`/api/admin/bookings/${b.id}/adjust`, {
            method: 'POST',
            body: JSON.stringify(buildAdjPayload(false)),
          });
          if (!res.ok) {
            if (errEl) {
              errEl.textContent = res.error || 'Could not apply trip update.';
              errEl.classList.remove('hidden');
            }
            return;
          }
          const updated = res.booking;
          const adj = res.adjustment;
          toast(`Trip updated — New Total ${money(updated.estimated_total)}`);
          if (activeTab === 'bookings') loadBookings();
          if (activeTab === 'calendar') loadCalendar();
          loadOverview();
          await openTripBriefModal(updated);
          // Show 1-tap $0 native SMS banner so driver can send updated fare & drop-off to client immediately
          const banner = $('tbAdjSavedBanner');
          const cleanP = (updated.customer_phone || '').replace(/\D/g, '');
          if (banner) {
            const smsTxt = `Hello ${updated.customer_name}, quick BlackSlate update for ${updated.reference_code}: ${adj.note}. Updated total is $${Number(updated.estimated_total).toFixed(2)} (Pay In-Person).`;
            banner.innerHTML = `
              <span>Trip updated to <strong class="text-white">${money(updated.estimated_total)}</strong>${res.preview?.has_conflict ? ' · <strong class="text-amber-300">Check next pickup!</strong>' : ''}</span>
              ${
                cleanP.length >= 7
                  ? `<a href="${esc(buildQuickSmsHref(updated.customer_phone, smsTxt))}" class="px-3 py-1 rounded-full bg-emerald-500/25 hover:bg-emerald-500/35 border border-emerald-400/50 text-white font-semibold inline-flex items-center gap-1 transition">Text Client Updated Fare</a>`
                  : ''
              }
            `;
            banner.classList.remove('hidden');
          }
        } finally {
          applyBtn.disabled = false;
        }
      });
    }

    // 2. PASSENGER & 1-TAP DRIVER CONTACT CARD (Grab / Uber Rider Row)
    const phoneClean = (b.customer_phone || '').replace(/\D/g, '');
    const hasPhone = phoneClean.length >= 7;
    const hasEmail = Boolean((b.customer_email || '').trim());
    const enRouteSms = hasPhone
      ? buildQuickSmsHref(
          b.customer_phone,
          `Hello ${b.customer_name}, this is Kyle with BlackSlate Transportation. I am en route in the 2025 Black Chevrolet Suburban for your pickup (${b.reference_code}).`
        )
      : '';
    const arrivedSms = hasPhone
      ? buildQuickSmsHref(
          b.customer_phone,
          `Hello ${b.customer_name}, this is Kyle with BlackSlate Transportation. I have arrived at your pickup location (${b.reference_code}).`
        )
      : '';

    $('tbPassengerCard').innerHTML = `
      <div class="flex items-center justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-11 h-11 rounded-full bg-gold/15 border border-gold/40 text-gold-light font-semibold text-sm flex items-center justify-center shrink-0">
            ${esc(driverInitials(b.customer_name))}
          </div>
          <div class="min-w-0">
            <p class="text-sm sm:text-base font-semibold text-white truncate">${esc(b.customer_name)}</p>
            <div class="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-400 mt-0.5">
              <span class="tabular-nums">${esc(b.customer_phone || 'No phone')}</span>
              <span class="text-white/15">·</span>
              <span class="inline-flex items-center gap-1 text-slate-300 tabular-nums">
                <svg class="w-3 h-3 text-gold/80" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>
                ${b.passengers} pax
              </span>
              <span class="inline-flex items-center gap-1 text-slate-300 tabular-nums">
                <svg class="w-3 h-3 text-gold/80" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="20" height="14" x="2" y="7" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>
                ${b.luggage} ${Number(b.luggage) === 1 ? 'bag' : 'bags'}
              </span>
              ${
                b.flight_number
                  ? `<span class="inline-flex items-center gap-1 text-gold-light font-semibold">
                      <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>
                      ${esc(b.flight_number)}
                    </span>`
                  : ''
              }
            </div>
          </div>
        </div>
        ${
          hasPhone
            ? `<a href="tel:${esc(phoneClean)}" title="Call Passenger" class="min-h-[40px] px-4 py-2 rounded-full bg-white/[0.06] hover:bg-gold/20 border border-white/15 hover:border-gold/50 text-white hover:text-gold-light font-semibold text-xs inline-flex items-center gap-1.5 shrink-0 transition">
                <svg class="w-4 h-4 text-gold-light" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
                <span>Call</span>
              </a>`
            : ''
        }
      </div>

      ${
        hasPhone
          ? `<div class="grid grid-cols-2 gap-2 pt-2.5 border-t border-white/[0.06]">
              <a href="${esc(enRouteSms)}" class="min-h-[38px] px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-gold/15 border border-white/10 hover:border-gold/40 text-gold-light font-medium text-xs inline-flex items-center justify-center gap-1.5 transition">
                <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg>
                <span>Text: On My Way</span>
              </a>
              <a href="${esc(arrivedSms)}" class="min-h-[38px] px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-emerald-500/15 border border-white/10 hover:border-emerald-400/40 text-emerald-300 font-medium text-xs inline-flex items-center justify-center gap-1.5 transition">
                <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                <span>Text: I've Arrived</span>
              </a>
            </div>`
          : ''
      }
    `;

    // 3. VIP / SPECIAL REQUESTS ALERT
    if (b.special_requests && b.special_requests.trim()) {
      $('tbSpecialText').textContent = b.special_requests;
      $('tbSpecialWrap').classList.remove('hidden');
    } else {
      $('tbSpecialWrap').classList.add('hidden');
    }

    // 4. COLLAPSIBLE TRIP & DISPATCH DETAILS (Collapsed by Default)
    const schedLabel = (b.scheduling_status || 'UNVERIFIED').replace(/_/g, ' ');
    const schedTone =
      b.scheduling_status === 'AVAILABLE'
        ? 'text-emerald-300'
        : b.scheduling_status === 'ALTERNATIVE_AVAILABLE'
          ? 'text-gold-light'
          : 'text-amber-300';

    let adjHistory = [];
    if (b.adjustments_json) {
      try {
        const parsedAdj = JSON.parse(b.adjustments_json);
        if (Array.isArray(parsedAdj)) adjHistory = parsedAdj;
      } catch {}
    }
    const adjSummaryHtml =
      adjHistory.length > 0
        ? `<div class="pt-2 border-t border-white/[0.06] space-y-1">
            <span class="uppercase tracking-wider text-[10px] text-gold-light block font-semibold">In-Trip Adjustments (${adjHistory.length})</span>
            ${adjHistory
              .map(
                (a) =>
                  `<div class="flex items-center justify-between gap-2 text-[11px] text-slate-300">
                    <span class="truncate">${esc(a.note)}</span>
                    <span class="font-semibold tabular-nums shrink-0 ${Number(a.amount) < 0 ? 'text-emerald-300' : 'text-gold-light'}">${Number(a.amount) < 0 ? '-' : '+'}$${Math.abs(Number(a.amount || 0)).toFixed(2)}</span>
                  </div>`
              )
              .join('')}
          </div>`
        : '';

    $('tbDetailsWrap').innerHTML = `
      <button type="button" id="tbDetailsToggleBtn" aria-expanded="false" class="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-white/[0.03] transition">
        <div class="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span class="text-xs font-semibold text-slate-200">Trip Details &amp; Docs</span>
          <span class="text-[11px] text-slate-400 truncate">${esc(b.driver_name || 'Unassigned')} · ${esc(b.vehicle_name)} · <span class="${schedTone}">${esc(schedLabel)}</span>${Number(b.adjustment_amount || 0) !== 0 ? ` · <span class="text-gold-light">${Number(b.adjustment_amount) < 0 ? '-' : '+'}$${Math.abs(Number(b.adjustment_amount)).toFixed(2)} adj</span>` : ''}</span>
        </div>
        <svg id="tbDetailsChevron" class="w-4 h-4 text-gold-light shrink-0 transition-transform duration-200" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
      </button>
      <div id="tbDetailsPanel" class="hidden px-4 pb-4 pt-2.5 border-t border-white/[0.07] space-y-3 text-xs">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-slate-300">
          <div><span class="text-[10px] uppercase tracking-wider text-slate-500 block">Chauffeur</span><span class="font-medium text-white">${esc(b.driver_name || 'Unassigned')}</span></div>
          <div><span class="text-[10px] uppercase tracking-wider text-slate-500 block">Vehicle</span><span class="font-medium text-white">${esc(b.vehicle_name)}</span></div>
          <div><span class="text-[10px] uppercase tracking-wider text-slate-500 block">Client Email</span>${hasEmail ? `<a href="mailto:${esc(b.customer_email)}" class="text-gold-light hover:underline break-all">${esc(b.customer_email)}</a>` : '<span class="text-slate-500">Not provided</span>'}</div>
          <div><span class="text-[10px] uppercase tracking-wider text-slate-500 block">Schedule Check</span><span class="font-medium ${schedTone}">${esc(schedLabel)}</span></div>
        </div>
        ${adjSummaryHtml}
        ${
          b.admin_notes
            ? `<div class="pt-2 border-t border-white/[0.06] text-[11px] text-slate-400"><span class="uppercase tracking-wider text-[10px] text-slate-500 mr-1.5">Admin Note:</span>${esc(b.admin_notes)}</div>`
            : ''
        }
        <div class="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06]">
          <a href="${esc(receiptUrl)}" target="_blank" class="px-3.5 py-2 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-slate-200 font-medium inline-flex items-center gap-1.5 transition">
            <svg class="w-3.5 h-3.5 text-gold-light" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M14 8H8"/><path d="M16 12H8"/><path d="M13 16H8"/></svg>
            <span>Receipt</span>
          </a>
          <a href="${esc(icsUrl)}" class="px-3.5 py-2 rounded-full bg-white/[0.05] hover:bg-gold/15 border border-gold/35 text-gold-light font-medium inline-flex items-center gap-1.5 transition">
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect width="18" height="18" x="3" y="4" rx="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/></svg>
            <span>Calendar (.ics)</span>
          </a>
        </div>
      </div>
    `;

    $('tbDetailsToggleBtn')?.addEventListener('click', () => {
      const panel = $('tbDetailsPanel');
      const chev = $('tbDetailsChevron');
      const open = panel.classList.toggle('hidden') === false;
      $('tbDetailsToggleBtn').setAttribute('aria-expanded', open ? 'true' : 'false');
      chev?.classList.toggle('rotate-180', open);
    });

    // 5. STICKY BOTTOM ACTION BAR (Clean 2-Button Grab / Uber Hierarchy)
    const primaryCta =
      b.status === 'confirmed'
        ? `<button type="button" id="tbCompleteRideBtn" class="flex-1 sm:flex-none min-h-[44px] px-6 py-2.5 rounded-full bg-emerald-400 hover:bg-emerald-300 text-[#090B10] font-bold text-xs inline-flex items-center justify-center gap-2 active:scale-[0.98] transition">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            <span>Complete Ride</span>
          </button>`
        : b.status === 'pending'
          ? `<button type="button" id="tbPrimaryDispatchBtn" class="btn-gold-sheen flex-1 sm:flex-none min-h-[44px] px-6 py-2.5 rounded-full bg-gradient-to-r from-gold-light via-gold to-gold-dark text-[#090B10] font-bold text-xs inline-flex items-center justify-center gap-2 active:scale-[0.98] transition">
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
              <span>Validate &amp; Confirm</span>
            </button>`
          : `<button type="button" id="tbPrimaryDispatchBtn" class="btn-gold-sheen flex-1 sm:flex-none min-h-[44px] px-6 py-2.5 rounded-full bg-gradient-to-r from-gold-light via-gold to-gold-dark text-[#090B10] font-bold text-xs inline-flex items-center justify-center gap-2 active:scale-[0.98] transition">
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
              <span>Reopen / Edit</span>
            </button>`;

    $('tbQuickActions').innerHTML = `
      ${
        b.status === 'confirmed'
          ? `<button type="button" id="tbOpenDispatchBtn" class="min-h-[44px] px-4 py-2.5 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-slate-200 font-medium text-xs inline-flex items-center gap-1.5 transition">
              <svg class="w-3.5 h-3.5 text-gold-light" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/></svg>
              <span>Edit / Dispatch</span>
            </button>`
          : `<a href="${esc(receiptUrl)}" target="_blank" class="min-h-[44px] px-4 py-2.5 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-slate-200 font-medium text-xs inline-flex items-center gap-1.5 transition">
              <svg class="w-3.5 h-3.5 text-gold-light" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M14 8H8"/><path d="M16 12H8"/><path d="M13 16H8"/></svg>
              <span>Receipt</span>
            </a>`
      }
      ${primaryCta}
    `;

    $('tbCompleteRideBtn')?.addEventListener('click', () => {
      openCompleteTripModal(b);
    });

    const openDispatchFromBrief = () => {
      $('tripBriefModal').classList.add('hidden');
      openDispatchModal(b);
    };
    $('tbOpenDispatchBtn')?.addEventListener('click', openDispatchFromBrief);
    $('tbPrimaryDispatchBtn')?.addEventListener('click', openDispatchFromBrief);

    $('tripBriefModal').classList.remove('hidden');
    $('tbMapStats').textContent = 'Resolving live route...';

    // Initialize or reset Leaflet map
    if (window.L) {
      if (!tbMap) {
        tbMap = window.L.map('tbMapCanvas', { zoomControl: true }).setView([36.1627, -86.7816], 11);
        window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '&copy; OpenStreetMap',
        }).addTo(tbMap);
        tbLayerGroup = window.L.layerGroup().addTo(tbMap);
        tbPreviewLayerGroup = window.L.layerGroup().addTo(tbMap);
        tbMap.on('click', (e) => {
          if (tbPinClickCallback) tbPinClickCallback(e.latlng);
        });
      }
      tbLayerGroup.clearLayers();
      tbPreviewLayerGroup?.clearLayers();
      setTimeout(() => tbMap.invalidateSize(), 120);

      const pPt =
        b.pickup_lat != null && b.pickup_lng != null
          ? { lat: Number(b.pickup_lat), lng: Number(b.pickup_lng) }
          : await geocodeForBrief(b.pickup_address);
      const dPt =
        b.dropoff_lat != null && b.dropoff_lng != null
          ? { lat: Number(b.dropoff_lat), lng: Number(b.dropoff_lng) }
          : b.dropoff_address
            ? await geocodeForBrief(b.dropoff_address)
            : null;

      const boundsPts = [];
      if (pPt) {
        window.L.marker([pPt.lat, pPt.lng], { icon: makePinIcon('A', '#C8A96A', '#090B10') })
          .bindPopup(`<strong>Pickup (A)</strong><br/>${esc(b.pickup_address)}`)
          .addTo(tbLayerGroup);
        boundsPts.push([pPt.lat, pPt.lng]);
      }
      if (dPt) {
        window.L.marker([dPt.lat, dPt.lng], { icon: makePinIcon('B', '#34D399', '#090B10') })
          .bindPopup(`<strong>Drop-off (B)</strong><br/>${esc(b.dropoff_address || 'Destination')}`)
          .addTo(tbLayerGroup);
        boundsPts.push([dPt.lat, dPt.lng]);
      }

      if (pPt && dPt) {
        let routeDrawn = false;
        try {
          const r = await fetch(
            `https://router.project-osrm.org/route/v1/driving/${pPt.lng},${pPt.lat};${dPt.lng},${dPt.lat}?overview=full&geometries=geojson`
          );
          if (r.ok) {
            const rData = await r.json();
            const rt = rData.routes?.[0];
            if (rt?.geometry?.coordinates?.length) {
              const latLngs = rt.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
              const line = window.L.polyline(latLngs, {
                color: '#C8A96A',
                weight: 4,
                opacity: 0.92,
              }).addTo(tbLayerGroup);
              tbMap.invalidateSize();
              tbMap.fitBounds(line.getBounds(), { padding: [32, 32] });
              const miles = (rt.distance / 1609.344).toFixed(1);
              const mins = Math.round(rt.duration / 60);
              const routeSummaryHtml = `<strong class="text-gold-light tabular-nums">${miles} mi</strong> · <strong class="text-white tabular-nums">~${mins} min</strong>`;
              $('tbMapStats').innerHTML = `${routeSummaryHtml} drive`;
              if ($('tbRouteMeta')) $('tbRouteMeta').innerHTML = `· ${routeSummaryHtml}`;
              routeDrawn = true;
            }
          }
        } catch {}
        if (!routeDrawn) {
          tbMap.fitBounds(boundsPts, { padding: [40, 40] });
          $('tbMapStats').textContent = 'Pins plotted · Tap Go for turn-by-turn GPS';
          if ($('tbRouteMeta')) $('tbRouteMeta').textContent = '· Direct pins';
        }
      } else if (pPt) {
        tbMap.setView([pPt.lat, pPt.lng], 13);
        $('tbMapStats').textContent = 'Pickup pinned · As-directed';
        if ($('tbRouteMeta')) $('tbRouteMeta').textContent = '· As-directed';
      } else {
        tbMap.setView([36.1627, -86.7816], 11);
        $('tbMapStats').textContent = 'Tap Go above for GPS navigation';
        if ($('tbRouteMeta')) $('tbRouteMeta').textContent = '';
      }
    }
  }

  $('closeTripBriefBtn')?.addEventListener('click', () => $('tripBriefModal').classList.add('hidden'));
  $('tripBriefModal')?.addEventListener('click', (e) => {
    if (e.target === $('tripBriefModal')) $('tripBriefModal').classList.add('hidden');
  });

  // =========================================================================
  // GRAB / UBER PAYMENT COLLECTION & COMPLETE TRIP SUMMARY MODAL
  // =========================================================================
  let ctActiveBooking = null;
  let ctSelectedPayMethod = (() => {
    try {
      return localStorage.getItem('bs_pay_method') || 'Card Reader';
    } catch {
      return 'Card Reader';
    }
  })();

  function renderCtPayButtons() {
    document.querySelectorAll('.ct-pay-btn').forEach((btn) => {
      const active = btn.dataset.payMethod === ctSelectedPayMethod;
      btn.className = `ct-pay-btn min-h-[38px] px-3 py-2 rounded-xl border text-xs inline-flex items-center justify-center gap-1.5 transition ${
        active
          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200 font-semibold'
          : 'bg-obsidian border-white/10 text-slate-300 hover:border-gold/40 hover:text-white font-medium'
      }`;
    });
  }

  document.querySelectorAll('.ct-pay-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctSelectedPayMethod = btn.dataset.payMethod || 'Card Reader';
      try {
        localStorage.setItem('bs_pay_method', ctSelectedPayMethod);
      } catch {}
      renderCtPayButtons();
    });
  });

  function openCompleteTripModal(b) {
    ctActiveBooking = b;
    $('ctTotalAmount').textContent = money(b.estimated_total);
    $('ctBreakdownTotal').textContent = money(b.estimated_total);
    $('ctRefCode').textContent = b.reference_code;
    $('ctRiderSummary').textContent = `${b.customer_name}${b.customer_phone ? ' · ' + b.customer_phone : ''}`;
    $('ctRouteSummary').textContent = `${b.pickup_address}${b.dropoff_address ? ' → ' + b.dropoff_address : ' (As-directed)'}`;

    const svcLabel = (b.service_type || 'chauffeur_service')
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());

    const rows = [
      `<div class="flex items-center justify-between gap-2 text-slate-200">
        <span class="truncate">${esc(svcLabel)}${b.flat_zone_name ? ' · ' + esc(b.flat_zone_name) : b.duration_hours ? ' · ' + b.duration_hours + 'h' : ''}</span>
        <span class="tabular-nums shrink-0">${money(b.subtotal)}</span>
      </div>`,
    ];

    if (Number(b.discount_amount || 0) > 0) {
      rows.push(
        `<div class="flex items-center justify-between gap-2 text-emerald-300">
          <span class="truncate">Promo Courtesy${b.voucher_code ? ' (' + esc(b.voucher_code) + ')' : ''}</span>
          <span class="tabular-nums shrink-0">-${money(b.discount_amount)}</span>
        </div>`
      );
    }

    let adjs = [];
    if (b.adjustments_json) {
      try {
        const parsed = JSON.parse(b.adjustments_json);
        if (Array.isArray(parsed)) adjs = parsed;
      } catch {}
    }
    if (adjs.length > 0) {
      adjs.forEach((a) => {
        const amt = Number(a.amount || 0);
        rows.push(
          `<div class="flex items-center justify-between gap-2 ${amt < 0 ? 'text-emerald-300' : 'text-gold-light'}">
            <span class="truncate">In-Trip: ${esc(a.note)}</span>
            <span class="tabular-nums font-medium shrink-0">${amt < 0 ? '-' : '+'}${money(Math.abs(amt))}</span>
          </div>`
        );
      });
    } else if (Number(b.adjustment_amount || 0) !== 0) {
      const amt = Number(b.adjustment_amount);
      rows.push(
        `<div class="flex items-center justify-between gap-2 ${amt < 0 ? 'text-emerald-300' : 'text-gold-light'}">
          <span>In-Trip Time / Route Adjustment</span>
          <span class="tabular-nums font-medium shrink-0">${amt < 0 ? '-' : '+'}${money(Math.abs(amt))}</span>
        </div>`
      );
    }

    $('ctLineItems').innerHTML = rows.join('');

    const hasEmail = Boolean((b.customer_email || '').trim() && b.customer_email.includes('@'));
    $('ctReceiptNote').textContent = hasEmail
      ? `Completing frees your vehicle immediately and emails the settled Corporate PDF Receipt to ${b.customer_email}.`
      : 'Completing frees your vehicle immediately and updates your revenue & CSV accounting.';

    renderCtPayButtons();
    $('completeTripModal').classList.remove('hidden');
  }

  function closeCompleteTripModal() {
    $('completeTripModal')?.classList.add('hidden');
    ctActiveBooking = null;
  }

  $('closeCompleteModalBtn')?.addEventListener('click', closeCompleteTripModal);
  $('cancelCompleteModalBtn')?.addEventListener('click', closeCompleteTripModal);
  $('completeTripModal')?.addEventListener('click', (e) => {
    if (e.target === $('completeTripModal')) closeCompleteTripModal();
  });

  // Jump straight to the Extend Time / Change Drop-off drawer if driver forgot to add overtime or a stop
  $('ctAdjustFirstBtn')?.addEventListener('click', async () => {
    const bk = ctActiveBooking;
    closeCompleteTripModal();
    if (!bk) return;
    await openTripBriefModal(bk);
    const panel = $('tbAdjustPanel');
    const chev = $('tbAdjustChevron');
    if (panel && panel.classList.contains('hidden')) {
      panel.classList.remove('hidden');
      $('tbAdjustToggleBtn')?.setAttribute('aria-expanded', 'true');
      chev?.classList.add('rotate-180');
      panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  });

  $('confirmCompleteTripBtn')?.addEventListener('click', async () => {
    const bk = ctActiveBooking;
    const btn = $('confirmCompleteTripBtn');
    if (!bk || !btn || btn.disabled) return;
    btn.disabled = true;
    try {
      const baseNotes = (bk.admin_notes || '').replace(/\s*\[Settled via [^\]]+\]/gi, '').trim();
      const settledTag = `[Settled via ${ctSelectedPayMethod}]`;
      const nextNotes = baseNotes ? `${baseNotes} ${settledTag}` : settledTag;

      const res = await api(`/api/admin/bookings/${bk.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'completed',
          admin_notes: nextNotes,
        }),
      });
      if (!res.ok) {
        toast(res.error || 'Could not complete ride', true);
        return;
      }
      closeCompleteTripModal();
      $('tripBriefModal')?.classList.add('hidden');
      toast(`${bk.reference_code} completed (${money(bk.estimated_total)} · ${ctSelectedPayMethod})`);
      if (activeTab === 'bookings') loadBookings();
      if (activeTab === 'calendar') loadCalendar();
      loadOverview();
    } finally {
      btn.disabled = false;
    }
  });

  // Global outside-click & Escape keyboard accessibility for menus & modals
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.bk-action-menu') && !e.target.closest('.bk-menu-toggle')) {
      document.querySelectorAll('.bk-action-menu').forEach((m) => m.classList.add('hidden'));
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    document.querySelectorAll('.bk-action-menu').forEach((m) => m.classList.add('hidden'));
    const completeModal = $('completeTripModal');
    if (completeModal && !completeModal.classList.contains('hidden')) {
      closeCompleteTripModal();
      return;
    }
    const adminDt = $('adminDtModal');
    if (adminDt && !adminDt.classList.contains('hidden')) {
      adminDt.classList.add('hidden');
      return;
    }
    ['tripBriefModal', 'dispatchModal', 'manualBookingModal', 'adminMobileMoreSheet'].forEach((id) => {
      $(id)?.classList.add('hidden');
    });
  });

  // Collapsible add/create forms across all Admin Portal tabs (collapsed by default)
  document.querySelectorAll('[data-collapse-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.collapseToggle;
      const panel = $(targetId);
      if (!panel) return;
      const willOpen = panel.classList.contains('hidden');
      // Keep Card Code Generator and Event/Custom Promo Form mutually exclusive
      if (willOpen && targetId === 'cardCodePanel') {
        $('addVoucherForm')?.classList.add('hidden');
        document.querySelectorAll('[data-collapse-toggle="addVoucherForm"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
      } else if (willOpen && targetId === 'addVoucherForm') {
        $('cardCodePanel')?.classList.add('hidden');
        document.querySelectorAll('[data-collapse-toggle="cardCodePanel"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
      }
      panel.classList.toggle('hidden', !willOpen);
      document.querySelectorAll(`[data-collapse-toggle="${targetId}"]`).forEach((b) => {
        b.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      });
      if (willOpen) {
        panel.querySelector('input, select, textarea')?.focus();
      }
    });
  });

  // Drawers now auto-collapse strictly inside each form's success handler (res.ok)

  // Boot shared BlackSlate Executive UI components (Spotlight + Custom Dropdowns)
  window.BlackSlateUI?.initSpotlight();
  window.BlackSlateUI?.enhanceSelects(document, { compact: true });

  // Boot
  (async () => {
    const me = await fetch('/api/admin/me').then((r) => r.json());
    if (me.authenticated) {
      if ($('adminPassword')) $('adminPassword').value = '';
      showApp();
      switchTab('overview');
    } else {
      showLogin();
    }
  })();
})();
