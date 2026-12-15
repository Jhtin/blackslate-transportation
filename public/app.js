(() => {
  const state = {
    config: null,
    serviceType: 'airport_transfer',
    pricingMode: 'flat_zone',
    flatZoneId: null,
    voucherCode: '',
    lastEstimate: null,
  };

  const REGIONAL_DESTINATIONS = [
    { label: 'Nashville ↔ Franklin / Brentwood', pickup: 'Downtown Nashville, TN', dropoff: 'Franklin / Brentwood, TN', miles: 21 },
    { label: 'Nashville ↔ Hendersonville', pickup: 'Downtown Nashville, TN', dropoff: 'Hendersonville, TN', miles: 18 },
    { label: 'Nashville ↔ Murfreesboro', pickup: 'Downtown Nashville, TN', dropoff: 'Murfreesboro, TN', miles: 34 },
    { label: 'Nashville ↔ Clarksville', pickup: 'Downtown Nashville, TN', dropoff: 'Clarksville, TN', miles: 48 },
    { label: 'Nashville ↔ Huntsville, AL', pickup: 'Nashville, TN', dropoff: 'Huntsville, AL', miles: 110 },
    { label: 'Nashville ↔ Chattanooga, TN', pickup: 'Nashville, TN', dropoff: 'Chattanooga, TN', miles: 135 },
    { label: 'Nashville ↔ Louisville, KY', pickup: 'Nashville, TN', dropoff: 'Louisville, KY', miles: 175 },
    { label: 'Nashville ↔ Knoxville, TN', pickup: 'Nashville, TN', dropoff: 'Knoxville, TN', miles: 180 },
    { label: 'Nashville ↔ Memphis, TN', pickup: 'Nashville, TN', dropoff: 'Memphis, TN', miles: 212 },
    { label: 'Nashville ↔ Atlanta, GA', pickup: 'Nashville, TN', dropoff: 'Atlanta, GA', miles: 250 },
    { label: 'Nashville ↔ Bowling Green, KY', pickup: 'Nashville, TN', dropoff: 'Bowling Green, KY', miles: 65 },
    { label: 'Nashville ↔ Gatlinburg / Pigeon Forge', pickup: 'Nashville, TN', dropoff: 'Gatlinburg, TN', miles: 220 },
  ];

  const $ = (id) => document.getElementById(id);

  function fmtMoney(n) {
    return '$' + Number(n || 0).toFixed(2);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function toLocalDatetimeInputValue(date) {
    const pad = (v) => String(v).padStart(2, '0');
    return (
      date.getFullYear() +
      '-' +
      pad(date.getMonth() + 1) +
      '-' +
      pad(date.getDate()) +
      'T' +
      pad(date.getHours()) +
      ':' +
      pad(date.getMinutes())
    );
  }

  function setDefaultPickupTime(minHours) {
    const minDate = new Date(Date.now() + (minHours * 60 + 15) * 60 * 1000);
    const mins = minDate.getMinutes();
    minDate.setMinutes(Math.ceil(mins / 15) * 15, 0, 0);
    const input = $('pickupDatetime');
    input.min = toLocalDatetimeInputValue(new Date(Date.now() + minHours * 60 * 60 * 1000));
    if (!input.value) {
      input.value = toLocalDatetimeInputValue(minDate);
    }
  }

  function checkNoticeGuardrail() {
    const minHours = state.config?.pricing?.min_advance_notice_hours ?? 2;
    const val = $('pickupDatetime').value;
    const warn = $('noticeWarning');
    if (!val) {
      warn.classList.add('hidden');
      return true;
    }
    const chosen = new Date(val).getTime();
    const minAllowed = Date.now() + minHours * 60 * 60 * 1000 - 2 * 60 * 1000;
    if (chosen < minAllowed) {
      warn.textContent = `Requires at least ${minHours}h notice. For urgent rides, call ${state.config?.settings?.public_phone || '(615) 440-6254'}.`;
      warn.classList.remove('hidden');
      return false;
    }
    warn.classList.add('hidden');
    return true;
  }

  function renderFlatZones() {
    const zones = state.config?.flat_zones || [];
    if (!state.flatZoneId && zones.length > 0) {
      state.flatZoneId = zones[0].id;
    }

    // Booking form grid
    const grid = $('flatZoneGrid');
    grid.innerHTML = zones
      .map((z) => {
        const selected = Number(state.flatZoneId) === Number(z.id);
        return `
          <button type="button" data-zone-id="${z.id}"
            class="zone-btn p-3.5 rounded-xl border text-left transition ${
              selected
                ? 'border-obsidian bg-obsidian text-white shadow-md'
                : 'border-slate-200 bg-white text-slate-900 hover:border-gold-dark'
            }">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-bold">${escapeHtml(z.name)}</span>
              <span class="text-sm font-bold ${selected ? 'text-gold-light' : 'text-gold-dark'}">${fmtMoney(z.flat_rate)}</span>
            </div>
            <p class="text-[11px] ${selected ? 'text-slate-300' : 'text-slate-500'} mt-1">${escapeHtml(z.origin_label)} · ${escapeHtml(z.direction)}</p>
          </button>`;
      })
      .join('');

    grid.querySelectorAll('.zone-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.flatZoneId = Number(btn.dataset.zoneId);
        renderFlatZones();
        refreshEstimate();
      });
    });

    // Reference-style clickable route pills in #bna-routes
    $('ratesZonesTable').innerHTML = zones
      .map(
        (z) => `
      <button type="button" data-pick-zone="${z.id}" class="pick-zone-pill w-full px-4 py-3.5 rounded-2xl bg-white border border-slate-200/90 hover:border-gold-dark shadow-sm flex items-center justify-between gap-3 text-left transition group">
        <div>
          <p class="text-sm font-bold text-slate-900">${escapeHtml(z.name)}</p>
          <p class="text-[11px] text-slate-500">${escapeHtml(z.origin_label)} · ${escapeHtml(z.direction)}</p>
        </div>
        <div class="flex items-center gap-3 shrink-0">
          <span class="text-sm font-extrabold text-gold-dark">${fmtMoney(z.flat_rate)}</span>
          <span class="w-8 h-8 rounded-full bg-obsidian group-hover:bg-gold text-gold-light group-hover:text-obsidian flex items-center justify-center transition">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6"/></svg>
          </span>
        </div>
      </button>`
      )
      .join('');

    document.querySelectorAll('.pick-zone-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const zId = Number(btn.dataset.pickZone);
        const z = zones.find((x) => Number(x.id) === zId);
        state.serviceType = 'airport_transfer';
        state.pricingMode = 'flat_zone';
        state.flatZoneId = zId;
        if (z) {
          $('pickupAddress').value = z.origin_label;
          $('dropoffAddress').value = z.destination_label;
        }
        renderFlatZones();
        syncModeVisibility();
        refreshEstimate();
        $('reserve').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  }

  function renderFleet() {
    const fleet = state.config?.fleet || [];
    const v = fleet[0];
    if (!v) return;

    $('summaryVehicle').textContent = v.name;
    $('fleetContainer').innerHTML = `
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        <div class="lg:col-span-6 space-y-3">
          <div class="relative rounded-3xl overflow-hidden bg-obsidian border border-slate-200 shadow-xl">
            <img id="fleetMainImg" src="${escapeHtml(v.image_url)}" alt="${escapeHtml(v.name)} Exterior" class="w-full h-64 sm:h-80 object-cover transition duration-300" />
            <div class="absolute bottom-3 left-3 right-3 flex flex-wrap gap-2">
              <span class="px-3 py-1 rounded-full bg-obsidian/85 border border-gold/40 text-xs font-semibold text-gold-light backdrop-blur-sm">Up to ${v.max_passengers} Passengers</span>
              <span class="px-3 py-1 rounded-full bg-obsidian/85 border border-white/20 text-xs font-medium text-white backdrop-blur-sm">Up to ${v.max_luggage} Luggage</span>
              <span class="px-3 py-1 rounded-full bg-obsidian/85 border border-white/20 text-xs font-medium text-white backdrop-blur-sm">${escapeHtml(v.color)}</span>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <button type="button" data-fleet-src="${escapeHtml(v.image_url)}" class="fleet-thumb group relative rounded-2xl overflow-hidden border-2 border-obsidian shadow-sm text-left">
              <img src="${escapeHtml(v.image_url)}" alt="2025 Suburban Exterior" class="w-full h-24 object-cover group-hover:scale-105 transition" />
              <span class="absolute bottom-1.5 left-2 px-2 py-0.5 rounded bg-obsidian/80 text-[10px] font-semibold text-white">Exterior · Nashville</span>
            </button>
            <button type="button" data-fleet-src="/assets/suburban-interior.jpg" class="fleet-thumb group relative rounded-2xl overflow-hidden border-2 border-transparent hover:border-gold-dark shadow-sm text-left">
              <img src="/assets/suburban-interior.jpg" alt="2025 Suburban Executive Interior Cabin" class="w-full h-24 object-cover group-hover:scale-105 transition" />
              <span class="absolute bottom-1.5 left-2 px-2 py-0.5 rounded bg-obsidian/80 text-[10px] font-semibold text-gold-light">Executive Cabin Interior</span>
            </button>
          </div>
        </div>
        <div class="lg:col-span-6 space-y-6">
          <div class="space-y-2">
            <p class="text-xs font-bold uppercase tracking-[0.18em] text-gold-dark">Flagship Executive Fleet</p>
            <h2 class="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Your Private <span class="text-gold-dark">${escapeHtml(v.name)}</span>
            </h2>
            <p class="text-sm text-slate-500 leading-relaxed">${escapeHtml(v.description)}</p>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div class="p-4 rounded-2xl bg-ice border border-slate-200/80 space-y-1.5">
              <p class="text-xs font-bold text-slate-900">Three-Row Cabin &amp; Cargo</p>
              <p class="text-xs text-slate-500 leading-relaxed">Room for up to ${v.max_passengers} passengers and ${v.max_luggage} full-size suitcases with legroom to spare.</p>
            </div>
            <div class="p-4 rounded-2xl bg-ice border border-slate-200/80 space-y-1.5">
              <p class="text-xs font-bold text-slate-900">Executive Cabin Amenities</p>
              <p class="text-xs text-slate-500 leading-relaxed">Perforated leather seating, privacy tint, high-speed charging ports &amp; chilled bottled water.</p>
            </div>
          </div>

          <a href="#reserve" class="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-obsidian hover:bg-charcoal text-gold-light text-xs font-semibold transition shadow-md">
            Reserve This Vehicle →
          </a>
        </div>
      </div>`;

    document.querySelectorAll('.fleet-thumb').forEach((btn) => {
      btn.addEventListener('click', () => {
        $('fleetMainImg').src = btn.dataset.fleetSrc;
        document.querySelectorAll('.fleet-thumb').forEach((b) => {
          b.classList.remove('border-obsidian');
          b.classList.add('border-transparent');
        });
        btn.classList.remove('border-transparent');
        btn.classList.add('border-obsidian');
      });
    });
  }

  function renderRegionalDestinations() {
    const grid = $('regionalDestinationsGrid');
    grid.innerHTML = REGIONAL_DESTINATIONS.map(
      (d, idx) => `
      <button type="button" data-dest-idx="${idx}" class="dest-pill px-4 py-3.5 rounded-2xl bg-white border border-slate-200/90 hover:border-gold-dark shadow-sm flex items-center justify-between gap-3 text-left transition group">
        <span class="text-xs sm:text-sm font-semibold text-slate-800">${escapeHtml(d.label)}</span>
        <span class="w-7 h-7 rounded-full bg-obsidian group-hover:bg-gold text-gold-light group-hover:text-obsidian flex items-center justify-center shrink-0 transition">
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="9 18 15 12 9 6"/></svg>
        </span>
      </button>`
    ).join('');

    grid.querySelectorAll('.dest-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = REGIONAL_DESTINATIONS[Number(btn.dataset.destIdx)];
        if (d.flatZoneIndex !== undefined && state.config?.flat_zones?.[d.flatZoneIndex]) {
          const z = state.config.flat_zones[d.flatZoneIndex];
          state.serviceType = 'airport_transfer';
          state.pricingMode = 'flat_zone';
          state.flatZoneId = z.id;
          $('pickupAddress').value = z.origin_label;
          $('dropoffAddress').value = z.destination_label;
          renderFlatZones();
        } else if (d.hourly) {
          state.serviceType = 'hourly_charter';
          state.pricingMode = 'hourly';
          $('durationHours').value = d.hourly;
        } else {
          state.serviceType = 'point_to_point';
          state.pricingMode = 'distance';
          $('pickupAddress').value = d.pickup;
          $('dropoffAddress').value = d.dropoff;
          $('distanceMiles').value = d.miles;
        }
        syncModeVisibility();
        refreshEstimate();
        $('reserve').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  }

  function initAccordion() {
    const items = document.querySelectorAll('.acc-item');
    items.forEach((item) => {
      const btn = item.querySelector('.acc-trigger');
      btn.addEventListener('click', () => {
        const body = item.querySelector('.acc-body');
        const isOpen = !body.classList.contains('hidden');
        items.forEach((other) => {
          other.querySelector('.acc-body').classList.add('hidden');
          other.classList.remove('bg-white', 'shadow-sm');
          other.classList.add('bg-white/70');
          const ic = other.querySelector('.acc-icon');
          ic.textContent = '+';
          ic.className = 'acc-icon w-6 h-6 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center text-xs shrink-0';
        });
        if (!isOpen) {
          body.classList.remove('hidden');
          item.classList.remove('bg-white/70');
          item.classList.add('bg-white', 'shadow-sm');
          const ic = item.querySelector('.acc-icon');
          ic.textContent = '−';
          ic.className = 'acc-icon w-6 h-6 rounded-full bg-obsidian text-gold-light flex items-center justify-center text-xs shrink-0';
        }
      });
    });
  }

  function syncModeVisibility() {
    const mode = state.pricingMode;
    $('flatZoneSection').classList.toggle('hidden', mode !== 'flat_zone');
    $('distanceSection').classList.toggle('hidden', mode !== 'distance');
    $('hourlySection').classList.toggle('hidden', mode !== 'hourly');

    const isAirport = state.serviceType === 'airport_transfer' || mode === 'flat_zone';
    $('airportFields').classList.toggle('hidden', !isAirport);
    $('dropoffReqStar').classList.toggle('hidden', mode === 'hourly');

    document.querySelectorAll('.svc-btn').forEach((btn) => {
      const active = btn.dataset.service === state.serviceType;
      btn.className = `svc-btn px-3 py-2.5 rounded-xl border text-xs text-center transition ${
        active
          ? 'border-obsidian bg-obsidian text-gold-light font-semibold shadow-sm'
          : 'border-slate-200 bg-white text-slate-700 hover:border-gold-dark font-medium'
      }`;
    });

    document.querySelectorAll('.mode-btn').forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.className = `mode-btn p-3 rounded-xl border text-left transition ${
        active
          ? 'border-obsidian bg-obsidian text-white shadow-sm'
          : 'border-slate-200 bg-white text-slate-800 hover:border-gold-dark'
      }`;
    });
  }

  async function refreshEstimate() {
    const payload = {
      service_type: state.serviceType,
      pricing_mode: state.pricingMode,
      flat_zone_id: state.pricingMode === 'flat_zone' ? state.flatZoneId : null,
      distance_miles: state.pricingMode === 'distance' ? Number($('distanceMiles').value) : null,
      duration_hours: state.pricingMode === 'hourly' ? Number($('durationHours').value) : null,
      voucher_code: state.voucherCode || null,
    };

    try {
      const res = await fetch('/api/estimate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.ok) {
        $('estimateLineItems').innerHTML = `<p class="text-amber-300">${escapeHtml(data.error || 'Enter trip details for estimate.')}</p>`;
        return;
      }

      state.lastEstimate = data.estimate;
      $('estimateLineItems').innerHTML = data.estimate.line_items
        .map(
          (item) => `
        <div class="flex items-start justify-between gap-2">
          <span>${escapeHtml(item.label)}</span>
          <span class="font-medium ${item.amount < 0 ? 'text-emerald-400' : 'text-white'} whitespace-nowrap">${
            item.amount < 0 ? '-' + fmtMoney(Math.abs(item.amount)) : fmtMoney(item.amount)
          }</span>
        </div>`
        )
        .join('');
      $('estimateTotalDisplay').textContent = fmtMoney(data.estimate.estimated_total);

      const fb = $('voucherFeedback');
      if (state.voucherCode) {
        fb.classList.remove('hidden');
        if (data.estimate.voucher_error) {
          fb.className = 'text-[11px] text-red-400';
          fb.textContent = data.estimate.voucher_error;
        } else if (data.estimate.voucher_applied) {
          fb.className = 'text-[11px] text-emerald-400';
          fb.textContent = `Applied ${data.estimate.voucher_applied.code}: -${fmtMoney(data.estimate.discount_amount)}`;
        }
      } else {
        fb.classList.add('hidden');
      }
    } catch {
      // ignore transient errors
    }
  }

  async function init() {
    initAccordion();
    renderRegionalDestinations();

    const res = await fetch('/api/config');
    const data = await res.json();
    state.config = data;

    const s = data.settings;
    const p = data.pricing;

    $('navPhoneText').textContent = s.public_phone;
    $('navPhoneLink').href = 'tel:' + s.public_phone.replace(/\D/g, '');
    $('aboutPhoneLink').textContent = s.public_phone;
    $('aboutPhoneLink').href = 'tel:' + s.public_phone.replace(/\D/g, '');
    $('aboutEmailLink').textContent = s.public_email;
    $('aboutEmailLink').href = 'mailto:' + s.public_email;
    $('heroHoursBadge').textContent = `${s.operating_hours} · Nashville & 6-Hour Radius`;
    $('serviceAreaSummary').textContent = `${s.service_area} — ${s.operating_hours}.`;
    $('executiveBioText').textContent = s.executive_bio;

    $('advanceNoticeText').textContent = `${p.min_advance_notice_hours} hours`;
    $('modeP2PSub').textContent = `${fmtMoney(p.p2p_base_fare)} base + ${fmtMoney(p.p2p_per_mile)}/mi (${fmtMoney(p.p2p_min_fare)} min)`;
    $('modeHourlySub').textContent = `${fmtMoney(p.hourly_rate)}/hr (${p.hourly_min_hours}-hour min)`;
    $('hourlyMinLabel').textContent = String(p.hourly_min_hours);
    $('durationHours').min = String(p.hourly_min_hours);

    $('rateBaseVal').textContent = fmtMoney(p.p2p_base_fare);
    $('rateMileVal').textContent = `${fmtMoney(p.p2p_per_mile)}/mi`;
    $('rateMinVal').textContent = fmtMoney(p.p2p_min_fare);
    $('rateHourlyVal').textContent = `${fmtMoney(p.hourly_rate)}/hr (${p.hourly_min_hours}-hr min)`;

    $('policyCancelText').textContent = s.cancellation_policy;
    $('policyWaitText').textContent = s.wait_time_policy;
    $('policyPayText').textContent = s.payment_policy;
    $('summaryCancelPolicy').textContent = '• ' + s.cancellation_policy;
    $('summaryWaitPolicy').textContent = '• ' + s.wait_time_policy;
    $('summaryPaymentPolicy').textContent = '• ' + s.payment_policy;

    if (data.features?.google_maps_enabled) {
      $('googleMapsLookupWrap').classList.remove('hidden');
    }

    setDefaultPickupTime(p.min_advance_notice_hours);
    renderFlatZones();
    renderFleet();
    syncModeVisibility();
    await refreshEstimate();
  }

  // Hero Floating Quick-Booking Bar -> syncs into #reserve
  $('heroQuickForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const mode = $('quickMode').value;
    state.pricingMode = mode;
    if (mode === 'flat_zone') state.serviceType = 'airport_transfer';
    else if (mode === 'distance') state.serviceType = 'point_to_point';
    else if (mode === 'hourly') state.serviceType = 'hourly_charter';

    const pickup = $('quickPickup').value.trim();
    const dropoff = $('quickDropoff').value.trim();
    if (pickup) $('pickupAddress').value = pickup;
    if (dropoff) $('dropoffAddress').value = dropoff;

    syncModeVisibility();
    refreshEstimate();
    $('reserve').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  document.querySelectorAll('.svc-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.serviceType = btn.dataset.service;
      if (state.serviceType === 'airport_transfer') state.pricingMode = 'flat_zone';
      else if (state.serviceType === 'point_to_point') state.pricingMode = 'distance';
      else if (state.serviceType === 'hourly_charter') state.pricingMode = 'hourly';
      syncModeVisibility();
      refreshEstimate();
    });
  });

  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.pricingMode = btn.dataset.mode;
      syncModeVisibility();
      refreshEstimate();
    });
  });

  document.querySelectorAll('.preset-miles').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('distanceMiles').value = btn.dataset.miles;
      refreshEstimate();
    });
  });

  document.querySelectorAll('.preset-hours').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('durationHours').value = btn.dataset.hours;
      refreshEstimate();
    });
  });

  $('distanceMiles').addEventListener('input', refreshEstimate);
  $('durationHours').addEventListener('input', refreshEstimate);
  $('pickupDatetime').addEventListener('change', checkNoticeGuardrail);

  $('applyVoucherBtn').addEventListener('click', () => {
    state.voucherCode = $('voucherCode').value.trim().toUpperCase();
    refreshEstimate();
  });

  $('calcDistanceBtn')?.addEventListener('click', async () => {
    const origin = $('pickupAddress').value.trim();
    const destination = $('dropoffAddress').value.trim();
    if (!origin || !destination) {
      alert('Please enter both Pickup and Drop-off addresses first.');
      return;
    }
    const btn = $('calcDistanceBtn');
    btn.disabled = true;
    btn.textContent = 'Calculating...';
    try {
      const res = await fetch('/api/distance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ origin, destination }),
      });
      const data = await res.json();
      if (data.ok) {
        $('distanceMiles').value = data.miles;
        refreshEstimate();
      } else {
        alert(data.error || 'Could not calculate distance.');
      }
    } finally {
      btn.disabled = false;
      btn.textContent = 'Auto-Calculate Miles from Addresses';
    }
  });

  $('bookingForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('bookingError');
    errEl.classList.add('hidden');

    if (!checkNoticeGuardrail()) {
      errEl.textContent = $('noticeWarning').textContent;
      errEl.classList.remove('hidden');
      return;
    }

    const pickupVal = $('pickupDatetime').value;
    const pickupIso = pickupVal ? new Date(pickupVal).toISOString() : '';

    const payload = {
      service_type: state.serviceType,
      pricing_mode: state.pricingMode,
      flat_zone_id: state.pricingMode === 'flat_zone' ? state.flatZoneId : null,
      pickup_address: $('pickupAddress').value.trim(),
      dropoff_address: $('dropoffAddress').value.trim() || null,
      distance_miles: state.pricingMode === 'distance' ? Number($('distanceMiles').value) : null,
      duration_hours: state.pricingMode === 'hourly' ? Number($('durationHours').value) : null,
      pickup_datetime: pickupIso,
      flight_number: $('flightNumber').value.trim() || null,
      airport_pickup_style:
        state.serviceType === 'airport_transfer' || state.pricingMode === 'flat_zone'
          ? $('airportPickupStyle').value
          : null,
      vehicle_id: state.config?.fleet?.[0]?.id || null,
      passengers: Number($('passengers').value),
      luggage: Number($('luggage').value),
      customer_name: $('customerName').value.trim(),
      customer_email: $('customerEmail').value.trim(),
      customer_phone: $('customerPhone').value.trim(),
      special_requests: $('specialRequests').value.trim() || null,
      voucher_code: $('voucherCode').value.trim().toUpperCase() || null,
    };

    const btn = $('submitBookingBtn');
    btn.disabled = true;
    btn.textContent = 'Sending Dispatch Request...';

    try {
      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.ok) {
        errEl.textContent = data.error || 'Please check your reservation details.';
        errEl.classList.remove('hidden');
        return;
      }

      const b = data.booking;
      $('confRef').textContent = b.reference_code;
      $('confIcsLink').href = b.ics_url;
      $('confDetails').innerHTML = `
        <div class="p-3.5 rounded-xl bg-charcoal border border-white/10">
          <p class="text-[11px] uppercase text-slate-400">Pickup Time</p>
          <p class="font-semibold text-white mt-0.5">${escapeHtml(new Date(b.pickup_datetime).toLocaleString())}</p>
        </div>
        <div class="p-3.5 rounded-xl bg-charcoal border border-white/10">
          <p class="text-[11px] uppercase text-slate-400">Estimated Total</p>
          <p class="font-bold text-gold text-base mt-0.5">${fmtMoney(b.estimated_total)} <span class="text-xs font-normal text-slate-400">(Pay In-Person)</span></p>
        </div>
        <div class="p-3.5 rounded-xl bg-charcoal border border-white/10">
          <p class="text-[11px] uppercase text-slate-400">Vehicle</p>
          <p class="font-medium text-white mt-0.5">${escapeHtml(b.vehicle_name)}</p>
        </div>
        <div class="p-3.5 rounded-xl bg-charcoal border border-white/10">
          <p class="text-[11px] uppercase text-slate-400">Dispatch Status</p>
          <p class="font-medium text-emerald-400 mt-0.5">Email/.ics: ${escapeHtml(b.dispatch.emailStatus)} · SMS: ${escapeHtml(b.dispatch.smsStatus)}</p>
        </div>`;

      $('bookingForm').classList.add('hidden');
      $('bookingConfirmation').classList.remove('hidden');
      $('bookingConfirmation').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch {
      errEl.textContent = 'Network error submitting booking. Please call (615) 440-6254.';
      errEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Request Reservation · Pay Later';
    }
  });

  $('bookAnotherBtn').addEventListener('click', () => {
    $('bookingForm').reset();
    state.voucherCode = '';
    setDefaultPickupTime(state.config?.pricing?.min_advance_notice_hours ?? 2);
    $('bookingConfirmation').classList.add('hidden');
    $('bookingForm').classList.remove('hidden');
    refreshEstimate();
  });

  init();
})();
