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

  function buildQuickSmsHref(phone, message) {
    const digits = String(phone || '').replace(/\D/g, '');
    const normalized = digits.length === 10 ? `+1${digits}` : digits ? `+${digits}` : '';
    return `sms:${normalized}?&body=${encodeURIComponent(message)}`;
  }

  function toLocalDateKey(d) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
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

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.add('hidden'), 3200);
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
    return await res.json();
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

    // Render Next Upcoming Ride Chauffeur Card
    const nextCard = $('nextRideCard');
    const nr = data.next_upcoming;
    if (nextCard) {
      if (nr) {
        const dtStr = new Date(nr.pickup_datetime).toLocaleString([], {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        });
        nextCard.innerHTML = `
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p class="text-[10px] font-semibold uppercase tracking-[0.22em] text-gold">Next Upcoming Pickup</p>
              <h2 class="font-serif text-2xl font-semibold text-white mt-0.5">${esc(dtStr)} · ${esc(nr.customer_name)}</h2>
              <p class="text-xs text-slate-300 mt-1">${esc(nr.pickup_address)}${nr.dropoff_address ? ' → ' + esc(nr.dropoff_address) : ''} · <span class="font-mono text-gold-light">${esc(nr.reference_code)}</span> (${money(nr.estimated_total)})</p>
            </div>
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <a href="tel:${esc(nr.customer_phone.replace(/\D/g, ''))}" class="px-3.5 py-2 rounded-xl bg-obsidian border border-white/15 hover:border-gold/50 text-white font-semibold">Call</a>
              ${
                nr.pickup_lat != null && nr.pickup_lng != null
                  ? `<a href="https://maps.google.com/?q=${nr.pickup_lat},${nr.pickup_lng}" target="_blank" class="px-3.5 py-2 rounded-xl bg-obsidian border border-gold/40 text-gold-light font-semibold">Open GPS</a>`
                  : ''
              }
              <a href="${esc(buildQuickSmsHref(nr.customer_phone, `Hello ${nr.customer_name}, this is Kyle with BlackSlate Transportation. I am en route in the 2025 Black Chevrolet Suburban for your pickup (${nr.reference_code}).`))}" class="px-3.5 py-2 rounded-xl bg-obsidian border border-gold/40 text-gold-light font-semibold">Text: En Route</a>
              <a href="${esc(buildQuickSmsHref(nr.customer_phone, `Hello ${nr.customer_name}, this is Kyle with BlackSlate Transportation. I have arrived at your pickup location in the 2025 Black Chevrolet Suburban (${nr.reference_code}).`))}" class="px-3.5 py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-semibold">Text: Arrived</a>
              <button type="button" id="completeNextRideBtn" data-id="${nr.id}" class="px-3.5 py-2 rounded-xl bg-blue-500/20 border border-blue-400/40 text-blue-300 font-semibold">Complete</button>
            </div>
          </div>`;
        nextCard.classList.remove('hidden');
        $('completeNextRideBtn')?.addEventListener('click', async () => {
          await api(`/api/admin/bookings/${nr.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'completed' }),
          });
          toast('Pickup marked completed');
          loadOverview();
        });
      } else {
        nextCard.classList.add('hidden');
      }
    }

    const badge = (label, ok) =>
      `<span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border ${
        ok
          ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
          : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
      }"><span class="w-1.5 h-1.5 rounded-full ${ok ? 'bg-emerald-400' : 'bg-amber-400'}"></span>${label}: ${ok ? 'Live' : 'Dry-Run'}</span>`;

    $('integrationBadges').innerHTML = [
      badge('Resend Email/.ics', data.integrations?.resend_configured),
      badge('Twilio SMS', data.integrations?.twilio_configured),
      badge('Google Maps', data.integrations?.google_maps_configured),
    ].join('');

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

    const logs = data.recent_logs || [];
    $('recentLogsBody').innerHTML = logs.length
      ? logs
          .map(
            (l) => `
        <tr>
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
    const list = data.bookings || [];
    const container = $('bookingsList');
    if (!list.length) {
      container.innerHTML =
        '<div class="p-10 text-center text-xs text-slate-400 bg-graphite rounded-2xl border border-white/10">No reservations match this filter.</div>';
      return;
    }

    container.innerHTML = list
      .map((b) => {
        const statusColor =
          b.status === 'confirmed'
            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40'
            : b.status === 'completed'
            ? 'bg-blue-500/15 text-blue-300 border-blue-400/40'
            : b.status === 'cancelled'
            ? 'bg-red-500/15 text-red-300 border-red-400/40'
            : 'bg-amber-500/15 text-amber-300 border-amber-400/40';

        return `
        <div class="p-5 sm:p-6 rounded-2xl bg-graphite border border-white/10 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
            <div class="flex flex-wrap items-center gap-2.5">
              <span class="font-mono text-sm font-bold text-gold-light">${esc(b.reference_code)}</span>
              <span class="px-2.5 py-0.5 rounded-full border text-[10px] uppercase tracking-wider font-semibold ${statusColor}">${esc(b.status)}</span>
              <span class="px-2.5 py-0.5 rounded-full bg-obsidian border border-white/10 text-[11px] text-slate-300 capitalize">${esc(b.service_type.replace(/_/g, ' '))}</span>
            </div>
            <div class="flex items-center gap-2">
              <span class="font-serif text-2xl font-semibold text-white tabular-nums mr-1">${money(b.estimated_total)}</span>
              <a href="/api/bookings/${encodeURIComponent(b.reference_code)}/receipt" target="_blank" class="px-2.5 py-1.5 rounded-lg bg-obsidian border border-white/15 hover:border-gold/50 text-[11px] font-medium text-slate-200 hover:text-gold-light transition">Receipt</a>
              <a href="/api/bookings/${encodeURIComponent(b.reference_code)}/ics" class="px-2.5 py-1.5 rounded-lg bg-obsidian border border-gold/40 hover:bg-gold/15 text-[11px] font-semibold text-gold-light transition">↓ .ics</a>
            </div>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-300">
            <div class="space-y-1">
              <p class="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Passenger</p>
              <p class="font-semibold text-white text-sm">${esc(b.customer_name)}</p>
              <p><a href="tel:${esc(b.customer_phone.replace(/\D/g, ''))}" class="text-gold-light hover:underline tabular-nums">${esc(b.customer_phone)}</a></p>
              <p><a href="mailto:${esc(b.customer_email)}" class="text-slate-400 hover:text-white">${esc(b.customer_email)}</a></p>
            </div>
            <div class="space-y-1">
              <p class="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Schedule &amp; Route</p>
              <p class="font-semibold text-white">${esc(new Date(b.pickup_datetime).toLocaleString())}</p>
              <p><span class="text-slate-500">From:</span> ${esc(b.pickup_address)}${
                b.pickup_lat != null && b.pickup_lng != null
                  ? ` <a href="https://maps.google.com/?q=${b.pickup_lat},${b.pickup_lng}" target="_blank" class="text-gold-light underline ml-1">[GPS Pin]</a>`
                  : ''
              }</p>
              ${
                b.dropoff_address
                  ? `<p><span class="text-slate-500">To:</span> ${esc(b.dropoff_address)}${
                      b.dropoff_lat != null && b.dropoff_lng != null
                        ? ` <a href="https://maps.google.com/?q=${b.dropoff_lat},${b.dropoff_lng}" target="_blank" class="text-emerald-300 underline ml-1">[GPS Pin]</a>`
                        : ''
                    }</p>`
                  : ''
              }
              ${b.flat_zone_name ? `<p class="text-gold-light">Zone: ${esc(b.flat_zone_name)}</p>` : ''}
            </div>
            <div class="space-y-1">
              <p class="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Trip Specs</p>
              <p>${b.passengers} pax · ${b.luggage} bags · ${esc(b.vehicle_name)}</p>
              ${b.flight_number ? `<p>Flight: <strong class="text-white">${esc(b.flight_number)}</strong> (${esc(b.airport_pickup_style || 'curbside')})</p>` : ''}
              ${b.voucher_code ? `<p class="text-emerald-400">Promo: ${esc(b.voucher_code)} (-${money(b.discount_amount)})</p>` : ''}
              ${b.special_requests ? `<p class="text-amber-200 mt-1">Client note: ${esc(b.special_requests)}</p>` : ''}
            </div>
          </div>

          <!-- Inline Notes + Actions + One-Tap Chauffeur Quick-Text -->
          <div class="pt-3.5 border-t border-white/10 space-y-3">
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <button data-id="${b.id}" data-status="confirmed" class="status-action px-3.5 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-300 font-semibold transition">Confirm Ride</button>
              <button data-id="${b.id}" data-status="completed" class="status-action px-3.5 py-2 rounded-xl bg-blue-500/20 hover:bg-blue-500/30 border border-blue-400/40 text-blue-300 font-semibold transition">Complete</button>
              <button data-id="${b.id}" data-status="cancelled" class="status-action px-3.5 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-400/40 text-red-300 font-medium transition">Cancel</button>
              <span class="hidden sm:inline text-white/15 mx-1">|</span>
              <a href="${esc(buildQuickSmsHref(b.customer_phone, `Hello ${b.customer_name}, this is Kyle with BlackSlate Transportation. I am en route in the 2025 Black Chevrolet Suburban for your pickup (${b.reference_code}).`))}" class="px-3 py-2 rounded-xl bg-obsidian border border-gold/35 hover:bg-gold/15 text-gold-light font-medium transition">Text: En Route</a>
              <a href="${esc(buildQuickSmsHref(b.customer_phone, `Hello ${b.customer_name}, this is Kyle with BlackSlate Transportation. I have arrived at your pickup location in the 2025 Black Chevrolet Suburban (${b.reference_code}).`))}" class="px-3 py-2 rounded-xl bg-obsidian border border-emerald-400/35 hover:bg-emerald-500/15 text-emerald-300 font-medium transition">Text: Arrived</a>
            </div>
            <div class="flex items-center gap-2 max-w-md">
              <input type="text" data-note-input="${b.id}" value="${esc(b.admin_notes || '')}" placeholder="Internal chauffeur note..." class="flex-1 min-w-0 px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-gold" />
              <button data-save-note="${b.id}" class="px-3 py-2 rounded-xl bg-obsidian border border-white/15 hover:border-gold/50 text-xs text-gold-light font-medium transition shrink-0">Save Note</button>
            </div>
          </div>
        </div>`;
      })
      .join('');

    container.querySelectorAll('.status-action').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/admin/bookings/${btn.dataset.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: btn.dataset.status,
            notify_client_sms: $('notifySmsOnStatus').checked,
          }),
        });
        toast(`Reservation marked ${btn.dataset.status}`);
        loadBookings();
        loadOverview();
      });
    });

    container.querySelectorAll('[data-save-note]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.saveNote;
        const note = document.querySelector(`[data-note-input="${id}"]`).value;
        await api(`/api/admin/bookings/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ admin_notes: note }),
        });
        toast('Chauffeur note saved');
      });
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
    if (!el) return;
    if (!calBlackoutsCache.length) {
      el.innerHTML = '<p class="text-[11px] text-slate-500">No unavailable windows blocked.</p>';
      return;
    }
    el.innerHTML = calBlackoutsCache
      .map(
        (slot) => `
      <div class="p-2.5 rounded-xl bg-obsidian border border-red-400/25 flex items-center justify-between gap-2 text-[11px]">
        <div class="min-w-0">
          <p class="font-semibold text-red-200 truncate">${esc(slot.reason)}</p>
          <p class="text-slate-400">${esc(new Date(slot.start_datetime).toLocaleString())} → ${esc(new Date(slot.end_datetime).toLocaleString())}</p>
        </div>
        <button type="button" data-del-blackout="${slot.id}" class="px-2 py-1 rounded-lg bg-red-500/15 text-red-300 hover:bg-red-500/30 shrink-0">Remove</button>
      </div>`
      )
      .join('');

    el.querySelectorAll('[data-del-blackout]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/admin/blackouts/${btn.dataset.delBlackout}`, { method: 'DELETE' });
        toast('Blackout removed');
        loadCalendar();
      });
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

      const firstTime = items[0]
        ? new Date(items[0].pickup_datetime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
        : '';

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
        renderCalendar();
      });
    });

    // Render Selected Day Agenda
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
      return;
    }

    $('calDayAgenda').innerHTML = dayItems
      .map((b) => {
        const t = new Date(b.pickup_datetime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        const badge =
          b.status === 'confirmed'
            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40'
            : b.status === 'completed'
            ? 'bg-blue-500/15 text-blue-300 border-blue-400/40'
            : b.status === 'cancelled'
            ? 'bg-red-500/15 text-red-300 border-red-400/40'
            : 'bg-amber-500/15 text-amber-300 border-amber-400/40';
        return `
        <div class="p-4 rounded-xl bg-obsidian border border-white/10 space-y-2.5 text-xs">
          <div class="flex items-center justify-between gap-2">
            <span class="font-semibold text-gold-light tabular-nums">${esc(t)} · <span class="font-mono">${esc(b.reference_code)}</span></span>
            <span class="px-2 py-0.5 rounded-full border text-[10px] uppercase font-semibold ${badge}">${esc(b.status)}</span>
          </div>
          <div>
            <p class="font-semibold text-white">${esc(b.customer_name)} <a href="tel:${esc(b.customer_phone.replace(/\D/g, ''))}" class="font-normal text-gold-light hover:underline ml-1">${esc(b.customer_phone)}</a></p>
            <p class="text-slate-400 mt-0.5">${esc(b.pickup_address)}${
              b.pickup_lat != null && b.pickup_lng != null
                ? ` <a href="https://maps.google.com/?q=${b.pickup_lat},${b.pickup_lng}" target="_blank" class="text-gold-light underline">[GPS]</a>`
                : ''
            }</p>
            ${b.dropoff_address ? `<p class="text-slate-500">→ ${esc(b.dropoff_address)}</p>` : ''}
            ${b.flight_number ? `<p class="text-slate-300 mt-0.5">Flight: ${esc(b.flight_number)}</p>` : ''}
          </div>
          <div class="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
            <span class="font-semibold text-white tabular-nums">${money(b.estimated_total)}</span>
            <div class="flex items-center gap-1.5">
              ${
                b.status === 'pending'
                  ? `<button data-cal-status="${b.id}" data-next="confirmed" class="cal-quick-btn px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-semibold">Confirm</button>`
                  : ''
              }
              <a href="/api/bookings/${encodeURIComponent(b.reference_code)}/receipt" target="_blank" class="px-2 py-1 rounded-lg bg-graphite border border-white/15 text-slate-200">Receipt</a>
              <a href="/api/bookings/${encodeURIComponent(b.reference_code)}/ics" class="px-2 py-1 rounded-lg bg-graphite border border-white/15 text-gold-light">.ics</a>
            </div>
          </div>
        </div>`;
      })
      .join('');

    document.querySelectorAll('.cal-quick-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/admin/bookings/${btn.dataset.calStatus}`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: btn.dataset.next,
            notify_client_sms: $('notifySmsOnStatus')?.checked ?? true,
          }),
        });
        toast('Reservation confirmed');
        loadCalendar();
        loadOverview();
      });
    });
  }

  async function loadFleet() {
    const data = await api('/api/admin/fleet');
    const fleet = data.fleet || [];
    $('fleetAdminList').innerHTML = fleet
      .map(
        (v) => `
      <form data-fleet-id="${v.id}" class="fleet-edit-form p-6 rounded-2xl bg-graphite border border-white/10 grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs">
        <div class="lg:col-span-4 space-y-2">
          <img src="${esc(v.image_url)}" alt="${esc(v.name)}" class="w-full h-44 object-cover rounded-xl border border-white/10" />
          <div class="flex items-center justify-between">
            <span class="px-2.5 py-0.5 rounded-full text-[11px] ${v.active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-700 text-slate-400'}">${v.active ? 'Visible on site' : 'Hidden'}</span>
            <span class="text-slate-400">${v.max_passengers} pax · ${v.max_luggage} bags</span>
          </div>
        </div>
        <div class="lg:col-span-8 space-y-3">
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
            <label class="sm:col-span-2 space-y-1">
              <span class="text-slate-400">Photo URL</span>
              <input name="image_url" value="${esc(v.image_url)}" class="w-full px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-white" />
            </label>
            <label class="space-y-1">
              <span class="text-slate-400">Color</span>
              <input name="color" value="${esc(v.color)}" class="w-full px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-white" />
            </label>
            <label class="space-y-1">
              <span class="text-slate-400">Year</span>
              <input name="year" type="number" value="${v.year}" class="w-full px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-white" />
            </label>
            <label class="sm:col-span-4 space-y-1">
              <span class="text-slate-400">Description</span>
              <textarea name="description" rows="4" class="w-full px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-white">${esc(v.description)}</textarea>
            </label>
          </div>
          <div class="flex items-center justify-between pt-1">
            <label class="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
              <input name="active" type="checkbox" ${v.active ? 'checked' : ''} class="accent-[#C8A96A]" /> Active on public website
            </label>
            <button type="submit" class="px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-obsidian font-semibold">Save Vehicle</button>
          </div>
        </div>
      </form>`
      )
      .join('');

    document.querySelectorAll('.fleet-edit-form').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        const orig = fleet.find((x) => x.id === Number(form.dataset.fleetId));
        await api(`/api/admin/fleet/${form.dataset.fleetId}`, {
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
        toast('Vehicle saved');
        loadFleet();
      });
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

    const zones = zRes.zones || [];
    $('zonesAdminList').innerHTML = zones
      .map(
        (z) => `
      <div class="p-3.5 rounded-xl bg-obsidian border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
        <div class="min-w-0 flex-1">
          <p class="font-semibold text-white truncate">${esc(z.name)}</p>
          <p class="text-slate-400 truncate">${esc(z.origin_label)} · ${esc(z.direction)}</p>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <span class="text-slate-500">$</span>
          <input type="number" step="1" value="${z.flat_rate}" data-zone-rate="${z.id}" class="w-24 px-2.5 py-1.5 rounded-lg bg-graphite border border-white/15 text-white text-right font-semibold tabular-nums" />
          <button data-save-zone="${z.id}" class="px-3.5 py-1.5 rounded-lg bg-gold text-obsidian font-semibold">Save</button>
          <button data-del-zone="${z.id}" class="px-2.5 py-1.5 rounded-lg bg-red-500/15 text-red-300 border border-red-400/30">Delete</button>
        </div>
      </div>`
      )
      .join('');

    document.querySelectorAll('[data-save-zone]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.saveZone);
        const z = zones.find((x) => x.id === id);
        const rate = Number(document.querySelector(`[data-zone-rate="${id}"]`).value);
        await api(`/api/admin/zones/${id}`, {
          method: 'PUT',
          body: JSON.stringify({ ...z, flat_rate: rate }),
        });
        toast('Flat zone rate updated');
        loadRatesAndZones();
      });
    });

    document.querySelectorAll('[data-del-zone]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this flat zone?')) return;
        await api(`/api/admin/zones/${btn.dataset.delZone}`, { method: 'DELETE' });
        toast('Zone deleted');
        loadRatesAndZones();
      });
    });
  }

  async function loadVouchers() {
    const data = await api('/api/admin/vouchers');
    const list = data.vouchers || [];
    $('vouchersAdminList').innerHTML = list.length
      ? list
          .map(
            (v) => `
        <div class="p-4 rounded-xl bg-obsidian border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <p class="font-mono font-bold text-gold-light">${esc(v.code)} <span class="font-sans font-normal text-slate-300">(${
              v.discount_type === 'percent' ? v.discount_value + '% off' : money(v.discount_value) + ' off'
            })</span></p>
            <p class="text-slate-400 mt-0.5">${esc(v.description || 'Promo code')} · Min ${money(v.min_fare)} · Used ${v.uses_count}${v.max_uses ? '/' + v.max_uses : ''}</p>
          </div>
          <div class="flex items-center gap-2">
            <button data-toggle-v="${v.id}" data-active="${v.active}" class="px-3 py-1.5 rounded-lg border ${
              v.active ? 'border-emerald-400/40 text-emerald-300 bg-emerald-500/10' : 'border-white/15 text-slate-400'
            }">${v.active ? 'Active' : 'Paused'}</button>
            <button data-del-v="${v.id}" class="px-2.5 py-1.5 rounded-lg bg-red-500/15 text-red-300 border border-red-400/30">Delete</button>
          </div>
        </div>`
          )
          .join('')
      : '<p class="text-xs text-slate-500">No vouchers created yet.</p>';

    document.querySelectorAll('[data-toggle-v]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/admin/vouchers/${btn.dataset.toggleV}`, {
          method: 'PUT',
          body: JSON.stringify({ active: btn.dataset.active !== '1' }),
        });
        toast('Voucher updated');
        loadVouchers();
      });
    });

    document.querySelectorAll('[data-del-v]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this promo code?')) return;
        await api(`/api/admin/vouchers/${btn.dataset.delV}`, { method: 'DELETE' });
        toast('Voucher deleted');
        loadVouchers();
      });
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
    $('loginError').classList.add('hidden');
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: $('adminPassword').value }),
    });
    const data = await res.json();
    if (!data.ok) {
      $('loginError').textContent = data.error || 'Invalid password';
      $('loginError').classList.remove('hidden');
      return;
    }
    showApp();
    switchTab('overview');
  });

  const handleLogout = async () => {
    await fetch('/api/admin/logout', { method: 'POST' });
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

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll('.status-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeStatusFilter = btn.dataset.status;
      updateStatusPills();
      loadBookings();
    });
  });

  $('bookingSearch')?.addEventListener('input', () => {
    clearTimeout($('bookingSearch')._t);
    $('bookingSearch')._t = setTimeout(loadBookings, 220);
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

  $('openManualBookingBtn')?.addEventListener('click', () => {
    $('manualBookingModal').classList.remove('hidden');
  });
  $('closeManualBookingBtn')?.addEventListener('click', () => {
    $('manualBookingModal').classList.add('hidden');
  });
  $('cancelManualBookingBtn')?.addEventListener('click', () => {
    $('manualBookingModal').classList.add('hidden');
  });

  $('manualBookingForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await api('/api/admin/bookings', {
      method: 'POST',
      body: JSON.stringify({
        customer_name: $('mbName').value.trim(),
        customer_phone: $('mbPhone').value.trim(),
        customer_email: $('mbEmail').value.trim(),
        pickup_datetime: new Date($('mbDatetime').value).toISOString(),
        pickup_address: $('mbPickup').value.trim(),
        dropoff_address: $('mbDropoff').value.trim() || null,
        service_type: $('mbService').value,
        estimated_total: Number($('mbTotal').value || 0),
        flight_number: $('mbFlight').value.trim() || null,
        admin_notes: $('mbNotes').value.trim() || null,
        send_confirmation: $('mbSendConf').checked,
      }),
    });
    if (!res.ok) {
      toast(res.error || 'Could not log booking');
      return;
    }
    e.target.reset();
    $('manualBookingModal').classList.add('hidden');
    toast(`Logged phone booking ${res.booking.reference_code}`);
    switchTab(activeTab);
  });

  $('addBlackoutForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const s = $('blackoutStart').value;
    const en = $('blackoutEnd').value;
    if (!s || !en) return;
    const res = await api('/api/admin/blackouts', {
      method: 'POST',
      body: JSON.stringify({
        start_datetime: new Date(s).toISOString(),
        end_datetime: new Date(en).toISOString(),
        reason: $('blackoutReason').value.trim() || 'Chauffeur Unavailable',
      }),
    });
    if (!res.ok) {
      toast(res.error || 'Could not block time window');
      return;
    }
    e.target.reset();
    toast('Time window blocked');
    loadCalendar();
  });

  $('addFleetForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await api('/api/admin/fleet', {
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
    e.target.reset();
    toast('Vehicle added to fleet');
    loadFleet();
  });

  $('pricingForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await api('/api/admin/pricing', {
      method: 'PUT',
      body: JSON.stringify({
        p2p_base_fare: Number($('cfgBase').value),
        p2p_per_mile: Number($('cfgMile').value),
        p2p_min_fare: Number($('cfgMinFare').value),
        hourly_rate: Number($('cfgHourly').value),
        hourly_min_hours: Number($('cfgHourlyMin').value),
        min_advance_notice_hours: Number($('cfgNotice').value),
      }),
    });
    toast('Fare rules saved');
  });

  $('addZoneForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await api('/api/admin/zones', {
      method: 'POST',
      body: JSON.stringify({
        name: $('newZoneName').value.trim(),
        origin_label: $('newZoneName').value.trim(),
        flat_rate: Number($('newZoneRate').value),
      }),
    });
    e.target.reset();
    toast('Flat zone added');
    loadRatesAndZones();
  });

  $('genRandomCodeBtn').addEventListener('click', () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = 'BS-';
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
    $('vCode').value = code;
  });

  $('addVoucherForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await api('/api/admin/vouchers', {
      method: 'POST',
      body: JSON.stringify({
        code: $('vCode').value.trim().toUpperCase(),
        description: $('vDesc').value.trim(),
        discount_type: $('vType').value,
        discount_value: Number($('vValue').value),
        min_fare: Number($('vMinFare').value || 0),
        max_uses: $('vMaxUses').value ? Number($('vMaxUses').value) : null,
      }),
    });
    if (!res.ok) {
      toast(res.error || 'Error creating voucher');
      return;
    }
    e.target.reset();
    toast(`Created promo code ${res.code}`);
    loadVouchers();
  });

  $('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await api('/api/admin/settings', {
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
    toast('Dispatch & site settings saved');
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

  // Boot shared BlackSlate Executive UI components (Spotlight + Custom Dropdowns)
  window.BlackSlateUI?.initSpotlight();
  window.BlackSlateUI?.enhanceSelects(document, { compact: true });

  // Boot
  (async () => {
    const me = await fetch('/api/admin/me').then((r) => r.json());
    if (me.authenticated) {
      showApp();
      switchTab('overview');
    } else {
      showLogin();
    }
  })();
})();
