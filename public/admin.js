(() => {
  const $ = (id) => document.getElementById(id);
  let revenueChart = null;
  let serviceChart = null;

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
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
    $('tab-' + tab)?.classList.remove('hidden');
    document.querySelectorAll('.tab-btn').forEach((b) => {
      const active = b.dataset.tab === tab;
      b.className = `tab-btn px-3.5 py-2 rounded-lg whitespace-nowrap ${
        active ? 'bg-gold text-obsidian font-semibold' : 'text-gray-300 hover:bg-charcoal'
      }`;
    });

    if (tab === 'overview') loadOverview();
    if (tab === 'bookings') loadBookings();
    if (tab === 'fleet') loadFleet();
    if (tab === 'rates') loadRatesAndZones();
    if (tab === 'vouchers') loadVouchers();
    if (tab === 'settings') loadSettings();
  }

  async function loadOverview() {
    const data = await api('/api/admin/overview');
    const s = data.summary || {};
    $('kpiTotal').textContent = s.total_bookings || 0;
    $('kpiPending').textContent = s.pending_bookings || 0;
    $('kpiRevenue').textContent = money(s.projected_revenue || 0);
    $('kpiVouchers').textContent = `${data.voucher_stats?.active_vouchers || 0} / ${data.voucher_stats?.total_redemptions || 0}`;

    const badge = (label, ok) =>
      `<span class="px-3 py-1 rounded-full border ${
        ok
          ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
          : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
      }">${label}: ${ok ? 'Live' : 'Dry-Run (Set Secrets)'}</span>`;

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
            backgroundColor: 'rgba(200, 169, 106, 0.75)',
            borderColor: '#C8A96A',
            borderWidth: 1,
            borderRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: '#D1D5DB' } } },
        scales: {
          x: { ticks: { color: '#9CA3AF' }, grid: { color: 'rgba(255,255,255,0.06)' } },
          y: { ticks: { color: '#9CA3AF' }, grid: { color: 'rgba(255,255,255,0.06)' } },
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
            borderColor: '#14181F',
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom', labels: { color: '#D1D5DB', font: { size: 11 } } } },
      },
    });

    // Recent Dispatch Logs
    const logs = data.recent_logs || [];
    $('recentLogsBody').innerHTML = logs.length
      ? logs
          .map(
            (l) => `
        <tr>
          <td class="py-2 pr-3 whitespace-nowrap text-gray-400">${esc(l.created_at)}</td>
          <td class="py-2 pr-3 font-mono text-gold">${esc(l.booking_ref)}</td>
          <td class="py-2 pr-3 uppercase">${esc(l.channel)}</td>
          <td class="py-2 pr-3">${esc(l.recipient)}</td>
          <td class="py-2 pr-3"><span class="px-2 py-0.5 rounded bg-obsidian border border-white/15">${esc(l.status)}</span></td>
          <td class="py-2 text-gray-400">${esc(l.detail)}</td>
        </tr>`
          )
          .join('')
      : '<tr><td colspan="6" class="py-4 text-center text-gray-500">No dispatch events recorded yet.</td></tr>';
  }

  async function loadBookings() {
    const status = $('bookingStatusFilter').value;
    const q = $('bookingSearch').value.trim();
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (q) params.set('q', q);

    const data = await api('/api/admin/bookings?' + params.toString());
    const list = data.bookings || [];
    const container = $('bookingsList');
    if (!list.length) {
      container.innerHTML = '<div class="p-8 text-center text-xs text-gray-500 bg-charcoal rounded-2xl border border-white/10">No bookings match your filters.</div>';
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
        <div class="p-5 rounded-2xl bg-charcoal border border-white/10 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2.5">
              <span class="font-mono text-sm font-bold text-gold">${esc(b.reference_code)}</span>
              <span class="px-2.5 py-0.5 rounded-full border text-[11px] uppercase font-semibold ${statusColor}">${esc(b.status)}</span>
              <span class="text-xs text-gray-400">${esc(b.service_type.replace(/_/g, ' '))}</span>
            </div>
            <div class="flex items-center gap-3">
              <span class="text-base font-bold text-white">${money(b.estimated_total)}</span>
              <a href="/api/bookings/${encodeURIComponent(b.reference_code)}/ics" class="px-2.5 py-1 rounded-lg bg-obsidian border border-white/15 hover:border-gold/50 text-[11px] text-gold-light">.ics</a>
            </div>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-gray-300">
            <div>
              <p class="text-gray-400">Client</p>
              <p class="font-medium text-white">${esc(b.customer_name)}</p>
              <p>${esc(b.customer_phone)} · ${esc(b.customer_email)}</p>
            </div>
            <div>
              <p class="text-gray-400">Schedule &amp; Route</p>
              <p class="font-medium text-white">${esc(new Date(b.pickup_datetime).toLocaleString())}</p>
              <p>From: ${esc(b.pickup_address)}${
                b.pickup_lat != null && b.pickup_lng != null
                  ? ` <a href="https://maps.google.com/?q=${b.pickup_lat},${b.pickup_lng}" target="_blank" class="text-gold-light underline ml-1">[GPS Pin]</a>`
                  : ''
              }</p>
              ${
                b.dropoff_address
                  ? `<p>To: ${esc(b.dropoff_address)}${
                      b.dropoff_lat != null && b.dropoff_lng != null
                        ? ` <a href="https://maps.google.com/?q=${b.dropoff_lat},${b.dropoff_lng}" target="_blank" class="text-emerald-300 underline ml-1">[GPS Pin]</a>`
                        : ''
                    }</p>`
                  : ''
              }
              ${b.flat_zone_name ? `<p class="text-gold-light">Zone: ${esc(b.flat_zone_name)}</p>` : ''}
            </div>
            <div>
              <p class="text-gray-400">Trip Specs</p>
              <p>${b.passengers} pax · ${b.luggage} bags · ${esc(b.vehicle_name)}</p>
              ${b.flight_number ? `<p>Flight: ${esc(b.flight_number)} (${esc(b.airport_pickup_style || 'curbside')})</p>` : ''}
              ${b.voucher_code ? `<p class="text-emerald-400">Promo: ${esc(b.voucher_code)} (-${money(b.discount_amount)})</p>` : ''}
              ${b.special_requests ? `<p class="text-amber-200 mt-1">Note: ${esc(b.special_requests)}</p>` : ''}
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10 text-xs">
            <button data-id="${b.id}" data-status="confirmed" class="status-action px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-300 font-medium">Confirm</button>
            <button data-id="${b.id}" data-status="completed" class="status-action px-3 py-1.5 rounded-lg bg-blue-500/20 hover:bg-blue-500/30 border border-blue-400/40 text-blue-300 font-medium">Mark Completed</button>
            <button data-id="${b.id}" data-status="cancelled" class="status-action px-3 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-400/40 text-red-300 font-medium">Cancel</button>
            <span class="ml-auto text-[11px] text-gray-500">Email: ${esc(b.email_dispatch_status)} · SMS: ${esc(b.sms_dispatch_status)}</span>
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
        toast(`Booking marked ${btn.dataset.status}`);
        loadBookings();
      });
    });
  }

  async function loadFleet() {
    const data = await api('/api/admin/fleet');
    const fleet = data.fleet || [];
    $('fleetAdminList').innerHTML = fleet
      .map(
        (v) => `
      <form data-fleet-id="${v.id}" class="fleet-edit-form p-5 rounded-2xl bg-charcoal border border-white/10 space-y-3 text-xs">
        <div class="flex items-center justify-between gap-2">
          <p class="font-semibold text-white text-sm">${esc(v.name)}</p>
          <span class="px-2 py-0.5 rounded-full ${v.active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-gray-700 text-gray-400'}">${v.active ? 'Active' : 'Hidden'}</span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input name="name" value="${esc(v.name)}" class="sm:col-span-2 px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-white" />
          <input name="max_passengers" type="number" value="${v.max_passengers}" placeholder="Max Pax" class="px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-white" />
          <input name="max_luggage" type="number" value="${v.max_luggage}" placeholder="Max Luggage" class="px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-white" />
          <input name="image_url" value="${esc(v.image_url)}" class="sm:col-span-2 px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-white" />
          <input name="color" value="${esc(v.color)}" class="px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-white" />
          <input name="year" type="number" value="${v.year}" class="px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-white" />
          <textarea name="description" rows="2" class="sm:col-span-4 px-3 py-2 rounded-xl bg-obsidian border border-white/15 text-white">${esc(v.description)}</textarea>
        </div>
        <div class="flex items-center justify-between">
          <label class="inline-flex items-center gap-2 text-gray-300">
            <input name="active" type="checkbox" ${v.active ? 'checked' : ''} class="accent-[#C8A96A]" /> Visible on website
          </label>
          <button type="submit" class="px-4 py-2 rounded-xl bg-gold text-obsidian font-semibold">Save Vehicle</button>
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
        toast('Vehicle updated');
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
      <div class="p-3.5 rounded-xl bg-obsidian border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div>
          <p class="font-semibold text-white">${esc(z.name)}</p>
          <p class="text-gray-400">${esc(z.origin_label)} · ${esc(z.direction)}</p>
        </div>
        <div class="flex items-center gap-2">
          <input type="number" step="1" value="${z.flat_rate}" data-zone-rate="${z.id}" class="w-24 px-2.5 py-1.5 rounded-lg bg-charcoal border border-white/15 text-white text-right font-semibold" />
          <button data-save-zone="${z.id}" class="px-3 py-1.5 rounded-lg bg-gold text-obsidian font-semibold">Save</button>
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
        toast('Zone rate updated');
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
        <div class="p-3.5 rounded-xl bg-obsidian border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <p class="font-mono font-bold text-gold">${esc(v.code)} <span class="font-sans font-normal text-gray-300">(${
              v.discount_type === 'percent' ? v.discount_value + '% off' : money(v.discount_value) + ' off'
            })</span></p>
            <p class="text-gray-400">${esc(v.description || 'Promo code')} · Min ${money(v.min_fare)} · Used ${v.uses_count}${v.max_uses ? '/' + v.max_uses : ''}</p>
          </div>
          <div class="flex items-center gap-2">
            <button data-toggle-v="${v.id}" data-active="${v.active}" class="px-3 py-1.5 rounded-lg border ${
              v.active ? 'border-emerald-400/40 text-emerald-300 bg-emerald-500/10' : 'border-white/15 text-gray-400'
            }">${v.active ? 'Active' : 'Paused'}</button>
            <button data-del-v="${v.id}" class="px-2.5 py-1.5 rounded-lg bg-red-500/15 text-red-300 border border-red-400/30">Delete</button>
          </div>
        </div>`
          )
          .join('')
      : '<p class="text-xs text-gray-500">No vouchers created yet.</p>';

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

  // Wire up forms & controls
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
      $('loginError').textContent = data.error || 'Login failed';
      $('loginError').classList.remove('hidden');
      return;
    }
    showApp();
    switchTab('overview');
  });

  $('logoutBtn').addEventListener('click', async () => {
    await fetch('/api/admin/logout', { method: 'POST' });
    showLogin();
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  $('refreshBookingsBtn').addEventListener('click', loadBookings);
  $('bookingStatusFilter').addEventListener('change', loadBookings);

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
    toast('Pricing saved');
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
