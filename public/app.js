(() => {
  const state = {
    config: null,
    serviceType: 'airport_transfer',
    pricingMode: 'flat_zone',
    flatZoneId: null,
    voucherCode: '',
    lastEstimate: null,
  };

  const $ = (id) => document.getElementById(id);

  function fmtMoney(n) {
    return '$' + Number(n || 0).toFixed(2);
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
    // Round up to nearest 15 minutes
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

    const grid = $('flatZoneGrid');
    grid.innerHTML = zones
      .map((z) => {
        const selected = Number(state.flatZoneId) === Number(z.id);
        return `
          <button type="button" data-zone-id="${z.id}"
            class="zone-btn p-3.5 rounded-xl border text-left transition ${
              selected
                ? 'border-gold bg-gold/15'
                : 'border-white/15 bg-obsidian hover:border-gold/50'
            }">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-semibold ${selected ? 'text-gold-light' : 'text-white'}">${escapeHtml(z.name)}</span>
              <span class="text-sm font-bold text-gold">${fmtMoney(z.flat_rate)}</span>
            </div>
            <p class="text-[11px] text-gray-400 mt-1">${escapeHtml(z.origin_label)} · ${escapeHtml(z.direction)}</p>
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

    // Rates table
    $('ratesZonesTable').innerHTML = zones
      .map(
        (z) => `
      <div class="py-3 flex items-center justify-between gap-3">
        <div>
          <p class="font-medium text-white">${escapeHtml(z.name)}</p>
          <p class="text-xs text-gray-400">${escapeHtml(z.origin_label)} ↔ ${escapeHtml(z.destination_label)}</p>
        </div>
        <span class="text-base font-bold text-gold shrink-0">${fmtMoney(z.flat_rate)}</span>
      </div>`
      )
      .join('');
  }

  function renderFleet() {
    const fleet = state.config?.fleet || [];
    const container = $('fleetContainer');
    container.innerHTML = fleet
      .map(
        (v) => `
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 bg-charcoal border border-white/10 rounded-2xl overflow-hidden">
        <div class="lg:col-span-6 relative min-h-[260px]">
          <img src="${escapeHtml(v.image_url)}" alt="${escapeHtml(v.name)}" class="w-full h-full object-cover" />
          <div class="absolute top-4 left-4 px-3 py-1 rounded-full bg-obsidian/85 border border-gold/40 text-[11px] font-semibold text-gold-light">
            ${escapeHtml(String(v.year))} Flagship SUV
          </div>
        </div>
        <div class="lg:col-span-6 p-6 sm:p-8 flex flex-col justify-between space-y-5">
          <div class="space-y-3">
            <h3 class="font-serif text-2xl font-semibold text-white">${escapeHtml(v.name)}</h3>
            <p class="text-sm text-gray-300 leading-relaxed">${escapeHtml(v.description)}</p>
            <div class="flex flex-wrap gap-3 pt-1 text-xs">
              <span class="px-3 py-1.5 rounded-lg bg-obsidian border border-white/15 text-gray-200 font-medium">Up to ${v.max_passengers} Passengers</span>
              <span class="px-3 py-1.5 rounded-lg bg-obsidian border border-white/15 text-gray-200 font-medium">Up to ${v.max_luggage} Luggage</span>
              <span class="px-3 py-1.5 rounded-lg bg-obsidian border border-white/15 text-gray-200 font-medium">${escapeHtml(v.color)}</span>
            </div>
            <ul class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 text-xs text-gray-300">
              ${(v.amenities || [])
                .map(
                  (a) =>
                    `<li class="flex items-center gap-2"><span class="w-1.5 h-1.5 rounded-full bg-gold shrink-0"></span><span>${escapeHtml(a)}</span></li>`
                )
                .join('')}
            </ul>
          </div>
          <div>
            <a href="#reserve" class="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-gold hover:bg-gold-light text-obsidian font-semibold text-xs uppercase tracking-wider transition">
              Reserve This Vehicle
            </a>
          </div>
        </div>
      </div>`
      )
      .join('');

    if (fleet[0]) {
      $('summaryVehicle').textContent = fleet[0].name;
    }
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
          ? 'border-gold bg-gold/15 text-gold-light font-semibold'
          : 'border-white/15 bg-obsidian text-gray-300 hover:border-gold/50 font-medium'
      }`;
    });

    document.querySelectorAll('.mode-btn').forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.className = `mode-btn p-3 rounded-xl border text-left transition ${
        active
          ? 'border-gold bg-gold/15'
          : 'border-white/15 bg-obsidian hover:border-gold/50'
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
        $('estimateLineItems').innerHTML = `<p class="text-amber-400">${escapeHtml(data.error || 'Enter trip details for estimate.')}</p>`;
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
      // Ignore transient network errors during typing
    }
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function init() {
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
    $('rateMileVal').textContent = `${fmtMoney(p.p2p_per_mile)} / mi`;
    $('rateMinVal').textContent = fmtMoney(p.p2p_min_fare);
    $('rateHourlyVal').textContent = `${fmtMoney(p.hourly_rate)} / hr (${p.hourly_min_hours}-hr min)`;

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

  // Event Listeners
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
        <div class="p-3.5 rounded-xl bg-obsidian border border-white/10">
          <p class="text-[11px] uppercase text-gray-400">Pickup Time</p>
          <p class="font-semibold text-white mt-0.5">${escapeHtml(new Date(b.pickup_datetime).toLocaleString())}</p>
        </div>
        <div class="p-3.5 rounded-xl bg-obsidian border border-white/10">
          <p class="text-[11px] uppercase text-gray-400">Estimated Total</p>
          <p class="font-bold text-gold text-base mt-0.5">${fmtMoney(b.estimated_total)} <span class="text-xs font-normal text-gray-400">(Pay In-Person)</span></p>
        </div>
        <div class="p-3.5 rounded-xl bg-obsidian border border-white/10">
          <p class="text-[11px] uppercase text-gray-400">Vehicle</p>
          <p class="font-medium text-white mt-0.5">${escapeHtml(b.vehicle_name)}</p>
        </div>
        <div class="p-3.5 rounded-xl bg-obsidian border border-white/10">
          <p class="text-[11px] uppercase text-gray-400">Dispatch Status</p>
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
