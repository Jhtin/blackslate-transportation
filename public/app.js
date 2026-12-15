(() => {
  const state = {
    config: null,
    pricingMode: 'flat_zone',
    bnaDirection: 'arriving', // 'arriving' | 'departing'
    flatZoneId: null,
    voucherCode: '',
    lastEstimate: null,
    step: 1,
    pins: {
      pickup: null, // { lat, lng }
      dropoff: null,
    },
  };

  const REGIONAL_DESTINATIONS = [
    { label: 'Nashville ↔ Franklin / Brentwood', pickup: 'Downtown Nashville, TN', dropoff: 'Franklin / Brentwood, TN', miles: 21 },
    { label: 'Nashville ↔ Hendersonville', pickup: 'Downtown Nashville, TN', dropoff: 'Hendersonville, TN', miles: 18 },
    { label: 'Nashville ↔ Chattanooga, TN', pickup: 'Nashville, TN', dropoff: 'Chattanooga, TN', miles: 135 },
    { label: 'Nashville ↔ Louisville, KY', pickup: 'Nashville, TN', dropoff: 'Louisville, KY', miles: 175 },
    { label: 'Nashville ↔ Knoxville, TN', pickup: 'Nashville, TN', dropoff: 'Knoxville, TN', miles: 180 },
    { label: 'Nashville ↔ Atlanta, GA', pickup: 'Nashville, TN', dropoff: 'Atlanta, GA', miles: 250 },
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

  function getEffectiveServiceType() {
    if (state.pricingMode === 'flat_zone') return 'airport_transfer';
    const occ = $('occasionSelect')?.value || 'default';
    if (occ === 'corporate' || occ === 'event') return occ;
    return state.pricingMode === 'hourly' ? 'hourly_charter' : 'point_to_point';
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

  function formatDatetimeDisplay(val) {
    if (!val) return '';
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return '';
    const datePart = d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
    const timePart = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return `${datePart} · ${timePart}`;
  }

  function syncDatetimeDisplays() {
    const pVal = $('pickupDatetime')?.value || '';
    const pDisp = $('pickupDatetimeDisplay');
    if (pDisp) pDisp.textContent = pVal ? formatDatetimeDisplay(pVal) : 'Select date & time';

    const rVal = $('returnDatetime')?.value || '';
    const rDisp = $('returnDatetimeDisplay');
    if (rDisp) rDisp.textContent = rVal ? formatDatetimeDisplay(rVal) : 'Select return date & time';
  }

  function findNextOpenSlot(startDate, durMs, maxDays = 14) {
    const d = new Date(startDate.getTime());
    const mins = d.getMinutes();
    if (mins === 0) {
      d.setSeconds(0, 0);
    } else if (mins <= 30) {
      d.setMinutes(30, 0, 0);
    } else {
      d.setHours(d.getHours() + 1, 0, 0, 0);
    }
    const maxSlots = maxDays * 48;
    for (let i = 0; i < maxSlots; i++) {
      const candidateMs = d.getTime();
      if (!findBusyConflict(candidateMs, durMs)) {
        return d;
      }
      d.setMinutes(d.getMinutes() + 30);
    }
    return d;
  }

  function setDefaultPickupTime(minHours) {
    const baseMin = new Date(Date.now() + (minHours * 60 + 15) * 60 * 1000);
    const input = $('pickupDatetime');
    if (!input.value) {
      const firstOpen = findNextOpenSlot(baseMin, getEstimatedTripDurationMs());
      input.value = toLocalDatetimeInputValue(firstOpen);
    }
    syncDatetimeDisplays();
  }

  function getEstimatedTripDurationMs() {
    if (state.pricingMode === 'hourly') {
      const hrs = Math.max(2, Math.min(24, Number($('durationHours')?.value) || 2));
      return hrs * 60 * 60 * 1000;
    }
    if (state.pricingMode === 'flat_zone') {
      return 90 * 60 * 1000;
    }
    const mi = Math.max(1, Number($('distanceMiles')?.value) || 15);
    const mins = Math.max(60, Math.min(420, Math.round((mi / 35) * 60)));
    return mins * 60 * 1000;
  }

  function findBusyConflict(startMs, durMs) {
    const endMs = startMs + durMs;
    const slots = state.config?.busy_slots || [];
    for (const slot of slots) {
      const s = new Date(slot.start_datetime).getTime();
      const e = new Date(slot.end_datetime).getTime();
      if (Number.isFinite(s) && Number.isFinite(e) && startMs < e && endMs > s) {
        return slot;
      }
    }
    return null;
  }

  function formatTimeWindow(startIso, endIso) {
    const s = new Date(startIso);
    const e = new Date(endIso);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return '';
    const sameDay = s.toDateString() === e.toDateString();
    const tOpts = { hour: 'numeric', minute: '2-digit' };
    if (sameDay) {
      return `${s.toLocaleTimeString([], tOpts)} – ${e.toLocaleTimeString([], tOpts)}`;
    }
    const dtOpts = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
    return `${s.toLocaleString([], dtOpts)} – ${e.toLocaleString([], dtOpts)}`;
  }

  function renderAvailabilityIndicator() {
    const panel = $('availabilityPanel');
    const badge = $('availabilityBadge');
    const fleetNote = $('availabilityFleetNote');
    const detailEl = $('availabilityDetail');
    const daySlotsEl = $('availabilityDaySlots');
    if (!panel || !badge) return;

    const val = $('pickupDatetime')?.value;
    if (!val) {
      panel.classList.add('hidden');
      return;
    }
    const chosenDate = new Date(val);
    const chosenMs = chosenDate.getTime();
    if (Number.isNaN(chosenMs)) {
      panel.classList.add('hidden');
      return;
    }

    const minHours = state.config?.pricing?.min_advance_notice_hours ?? 2;
    const minAllowed = Date.now() + minHours * 60 * 60 * 1000 - 2 * 60 * 1000;
    const tooSoon = chosenMs < minAllowed;
    const durMs = getEstimatedTripDurationMs();
    const conflict = tooSoon ? null : findBusyConflict(chosenMs, durMs);
    const isBlocked = tooSoon || Boolean(conflict);

    const fleetCount = state.config?.active_fleet_count || 1;
    const vehicleLabel = fleetCount === 1 ? '2025 Suburban' : `${fleetCount}-Vehicle Fleet`;
    const phone = state.config?.settings?.public_phone || '(615) 440-6254';
    const phoneHref = 'tel:' + phone.replace(/\D/g, '');

    if (!isBlocked) {
      // Keep the form uncluttered when the selected slot is open (modal already shows full schedule)
      panel.classList.add('hidden');
      if (detailEl) {
        detailEl.className = 'hidden';
        detailEl.textContent = '';
      }
      if (daySlotsEl) {
        daySlotsEl.className = 'hidden';
        daySlotsEl.innerHTML = '';
      }
    } else {
      panel.classList.remove('hidden');
      // Executive Obsidian + Brushed Gold concierge notice (only shown if a conflict occurs)
      panel.className =
        'relative overflow-hidden rounded-2xl bg-obsidian text-white border border-gold/40 border-l-4 border-l-gold px-4 py-3.5 text-xs shadow-[0_12px_32px_rgba(9,11,16,0.18)] transition-all duration-300';
      if (tooSoon) {
        badge.innerHTML = `<svg class="w-4 h-4 text-gold-light shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg><span class="text-white tracking-wide">${minHours}-Hour Advance Notice Required</span>`;
        if (fleetNote) {
          fleetNote.textContent = 'Concierge Dispatch';
          fleetNote.className = 'text-[10px] uppercase tracking-[0.16em] font-semibold text-gold-light';
        }
        if (detailEl) {
          detailEl.innerHTML = `Online reservations require at least ${minHours} hours notice. For immediate dispatch, call <a href="${phoneHref}" class="text-gold-light font-semibold underline decoration-gold/50 underline-offset-2 hover:text-white">${escapeHtml(phone)}</a>.`;
          detailEl.className = 'mt-1.5 text-[11px] leading-relaxed text-slate-300';
        }
      } else {
        const rangeStr = formatTimeWindow(conflict.start_datetime, conflict.end_datetime);
        const heading = conflict.kind === 'blackout' ? 'Selected Window Unavailable' : 'Selected Window Reserved';
        badge.innerHTML = `<svg class="w-4 h-4 text-gold-light shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="9" y1="14" x2="15" y2="20"/><line x1="15" y1="14" x2="9" y2="20"/></svg><span class="text-white tracking-wide">${heading}</span>`;
        if (fleetNote) {
          fleetNote.textContent = 'Select an Open Time';
          fleetNote.className = 'text-[10px] uppercase tracking-[0.16em] font-semibold text-gold-light';
        }
        if (detailEl) {
          detailEl.innerHTML = `Our chauffeur is committed during <span class="text-gold-light font-semibold tabular-nums">${escapeHtml(rangeStr)}</span>. Please choose an open pickup time or call <a href="${phoneHref}" class="text-gold-light font-semibold underline decoration-gold/50 underline-offset-2 hover:text-white">${escapeHtml(phone)}</a>.`;
          detailEl.className = 'mt-1.5 text-[11px] leading-relaxed text-slate-300';
        }
      }

      // Show anonymous busy windows on the same calendar day only when blocked
      const dayStart = new Date(chosenDate.getFullYear(), chosenDate.getMonth(), chosenDate.getDate(), 0, 0, 0, 0).getTime();
      const dayEnd = dayStart + 24 * 60 * 60 * 1000;
      const dayBusy = (state.config?.busy_slots || []).filter((slot) => {
        const s = new Date(slot.start_datetime).getTime();
        const e = new Date(slot.end_datetime).getTime();
        return Number.isFinite(s) && Number.isFinite(e) && s < dayEnd && e > dayStart;
      });
      if (daySlotsEl) {
        if (dayBusy.length > 0) {
          const dayStr = chosenDate.toLocaleDateString([], { month: 'short', day: 'numeric' });
          const pills = dayBusy
            .map(
              (slot) =>
                `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full bg-white/10 border border-gold/30 text-gold-light font-medium tabular-nums">${escapeHtml(
                  formatTimeWindow(slot.start_datetime, slot.end_datetime)
                )}</span>`
            )
            .join('');
          daySlotsEl.className = 'mt-2.5 pt-2.5 border-t border-white/10 flex flex-wrap items-center gap-1.5 text-[11px]';
          daySlotsEl.innerHTML = `<span class="text-slate-400 font-medium">Reserved on ${escapeHtml(dayStr)}:</span>${pills}`;
        } else {
          daySlotsEl.className = 'hidden';
          daySlotsEl.innerHTML = '';
        }
      }
    }

    // Return leg live availability hint
    const retHint = $('returnAvailabilityHint');
    if (retHint && $('roundTripCheck')?.checked && state.pricingMode !== 'hourly') {
      const retVal = $('returnDatetime')?.value || '';
      const retMs = retVal ? new Date(retVal).getTime() : Number.NaN;
      if (Number.isFinite(retMs)) {
        const retConflict = findBusyConflict(retMs, durMs);
        if (retConflict) {
          retHint.textContent = `Return window reserved (${formatTimeWindow(retConflict.start_datetime, retConflict.end_datetime)}).`;
          retHint.className = 'text-[11px] font-semibold text-gold-dark';
          retHint.classList.remove('hidden');
        } else {
          retHint.textContent = '✓ Return window available';
          retHint.className = 'text-[11px] font-medium text-emerald-700';
          retHint.classList.remove('hidden');
        }
      } else {
        retHint.classList.add('hidden');
      }
    } else if (retHint) {
      retHint.classList.add('hidden');
    }
  }

  function checkNoticeGuardrail() {
    const minHours = state.config?.pricing?.min_advance_notice_hours ?? 2;
    const val = $('pickupDatetime').value;
    renderAvailabilityIndicator();

    if (!val) return true;
    const chosen = new Date(val).getTime();
    const minAllowed = Date.now() + minHours * 60 * 60 * 1000 - 2 * 60 * 1000;
    if (chosen < minAllowed) return false;

    const conflict = findBusyConflict(chosen, getEstimatedTripDurationMs());
    if (conflict) return false;

    return true;
  }

  function animateFareDisplay(el, targetAmount) {
    if (!el) return;
    const end = Number(targetAmount || 0);
    const prev = Number(el.dataset.fareVal);
    el.dataset.fareVal = String(end);

    if (!Number.isFinite(prev) || prev === end || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.textContent = fmtMoney(end);
      return;
    }

    el.classList.remove('bs-fare-pulse');
    void el.offsetWidth;
    el.classList.add('bs-fare-pulse');

    const startTime = performance.now();
    const duration = 340;
    const step = (now) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = fmtMoney(prev + (end - prev) * eased);
      if (t < 1) requestAnimationFrame(step);
      else el.textContent = fmtMoney(end);
    };
    requestAnimationFrame(step);
  }

  function setStep(step) {
    const prevStep = state.step;
    state.step = step;
    const s1 = $('formStep1');
    const s2 = $('formStep2');
    s1.classList.toggle('hidden', step !== 1);
    s2.classList.toggle('hidden', step !== 2);
    if (prevStep !== step) {
      const activePanel = step === 1 ? s1 : s2;
      activePanel.classList.remove('bs-step-enter');
      void activePanel.offsetWidth;
      activePanel.classList.add('bs-step-enter');
    }

    const p1 = $('stepPill1');
    const p2 = $('stepPill2');
    if (step === 1) {
      p1.className = 'flex items-center gap-2 text-xs font-bold text-white';
      p1.querySelector('span').className = 'w-6 h-6 rounded-full bg-gold text-obsidian font-bold flex items-center justify-center text-[11px]';
      p2.className = 'flex items-center gap-2 text-xs font-medium text-slate-400';
      p2.querySelector('span').className = 'w-6 h-6 rounded-full bg-white/10 text-slate-400 flex items-center justify-center text-[11px]';
    } else {
      p1.className = 'flex items-center gap-2 text-xs font-medium text-emerald-400';
      p1.querySelector('span').className = 'w-6 h-6 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 flex items-center justify-center text-[11px]';
      p2.className = 'flex items-center gap-2 text-xs font-bold text-white';
      p2.querySelector('span').className = 'w-6 h-6 rounded-full bg-gold text-obsidian font-bold flex items-center justify-center text-[11px]';

      const dt = $('pickupDatetime').value ? new Date($('pickupDatetime').value).toLocaleString() : '';
      const modeLabel =
        state.pricingMode === 'flat_zone'
          ? 'BNA Airport'
          : state.pricingMode === 'hourly'
          ? `Hourly (${$('durationHours').value} hrs)`
          : `Point-to-Point (${$('distanceMiles').value} mi)`;
      $('step2TripRecap').textContent = `${modeLabel} · ${$('pickupAddress').value.trim()} · ${dt}`;
    }
  }

  function validateStep1() {
    const err = $('step1Error');
    err.classList.add('hidden');

    if (!$('pickupAddress').value.trim()) {
      err.textContent = 'Please enter a pickup address or terminal.';
      err.classList.remove('hidden');
      $('pickupAddress').focus();
      return false;
    }
    if ((state.pricingMode === 'distance' || state.pricingMode === 'flat_zone') && !$('dropoffAddress').value.trim()) {
      err.textContent = 'Please enter a drop-off address for your trip.';
      err.classList.remove('hidden');
      $('dropoffAddress').focus();
      return false;
    }
    if (state.pricingMode === 'distance') {
      const mi = Number($('distanceMiles').value);
      if (!Number.isFinite(mi) || mi <= 0) {
        err.textContent = 'Please enter a valid estimated distance in miles (or use Pin on Map).';
        err.classList.remove('hidden');
        $('distanceMiles').focus();
        return false;
      }
      if (mi > 480) {
        err.textContent = 'Online point-to-point bookings cover up to 480 miles (6-hour radius from Nashville). For longer charters, please call (615) 440-6254.';
        err.classList.remove('hidden');
        $('distanceMiles').focus();
        return false;
      }
    }
    const geoErr = checkPinServiceArea(state.pins.pickup, 'Pickup') || checkPinServiceArea(state.pins.dropoff, 'Drop-off');
    if (geoErr) {
      err.textContent = geoErr;
      err.classList.remove('hidden');
      return false;
    }
    if (!checkNoticeGuardrail()) {
      const panel = $('availabilityPanel');
      if (panel) {
        panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
        panel.classList.add('ring-2', 'ring-gold');
        setTimeout(() => panel.classList.remove('ring-2', 'ring-gold'), 1200);
      }
      $('pickupDatetimeBtn')?.focus();
      return false;
    }
    if ($('roundTripCheck')?.checked && state.pricingMode !== 'hourly') {
      const outMs = new Date($('pickupDatetime').value).getTime();
      const retVal = $('returnDatetime')?.value || '';
      const retMs = retVal ? new Date(retVal).getTime() : Number.NaN;
      if (!retVal || Number.isNaN(retMs) || retMs <= outMs) {
        err.textContent = 'Please select a return pickup date & time after your outbound pickup.';
        err.classList.remove('hidden');
        $('returnDatetime')?.focus();
        return false;
      }
      const retHit = findBusyConflict(retMs, getEstimatedTripDurationMs());
      if (retHit) {
        const rangeStr = formatTimeWindow(retHit.start_datetime, retHit.end_datetime);
        err.textContent = `Return pickup time conflicts with an existing reservation (${rangeStr}). Please choose another return time.`;
        err.classList.remove('hidden');
        return false;
      }
    }
    return true;
  }

  function renderFlatZones() {
    const zones = state.config?.flat_zones || [];
    if (!state.flatZoneId && zones.length > 0) {
      state.flatZoneId = zones[0].id;
    }

    // Clean single dropdown inside Step 1 AND Hero BNA Zone dropdown
    const sel = $('flatZoneSelect');
    const optsHtml = zones
      .map(
        (z) =>
          `<option value="${z.id}" ${Number(state.flatZoneId) === Number(z.id) ? 'selected' : ''}>${escapeHtml(z.name)} — ${fmtMoney(z.flat_rate)}</option>`
      )
      .join('');
    sel.innerHTML = optsHtml;
    if ($('quickBnaZone')) $('quickBnaZone').innerHTML = optsHtml;

    // Clickable route pills in #bna-routes
    $('ratesZonesTable').innerHTML = zones
      .map(
        (z) => `
      <button type="button" data-pick-zone="${z.id}" class="pick-zone-pill bs-elev-pill w-full px-5 py-4 rounded-2xl bg-graphite border border-white/10 hover:border-gold/55 flex items-center justify-between gap-3 text-left transition group">
        <div>
          <p class="text-sm font-semibold text-white">${escapeHtml(z.name)}</p>
          <p class="text-[11px] text-slate-400 mt-0.5">${escapeHtml(z.origin_label)} · ${escapeHtml(z.direction)}</p>
        </div>
        <div class="flex items-center gap-3 shrink-0">
          <span class="font-serif text-xl font-semibold text-gold-light tabular-nums">${fmtMoney(z.flat_rate)}</span>
          <span class="w-8 h-8 rounded-full bg-obsidian border border-gold/30 group-hover:bg-gold text-gold-light group-hover:text-obsidian flex items-center justify-center transition">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>
          </span>
        </div>
      </button>`
      )
      .join('');

    document.querySelectorAll('.pick-zone-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const zId = Number(btn.dataset.pickZone);
        const z = zones.find((x) => Number(x.id) === zId);
        state.pricingMode = 'flat_zone';
        state.flatZoneId = zId;
        sel.value = String(zId);
        if (z) {
          $('pickupAddress').value = z.origin_label;
          $('dropoffAddress').value = z.destination_label;
        }
        setStep(1);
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
          <div class="relative bs-elev-luxe rounded-3xl overflow-hidden bg-graphite border border-gold/30">
            <img id="fleetMainImg" src="${escapeHtml(v.image_url)}" alt="${escapeHtml(v.name)} Exterior" class="w-full h-64 sm:h-80 object-cover transition duration-300" />
            <div class="absolute bottom-3 left-3 right-3 flex flex-wrap gap-2">
              <span class="px-3 py-1 rounded-full bg-obsidian/85 border border-gold/40 text-xs font-semibold text-gold-light backdrop-blur-sm">Up to ${v.max_passengers} Passengers</span>
              <span class="px-3 py-1 rounded-full bg-obsidian/85 border border-white/20 text-xs font-medium text-white backdrop-blur-sm">Up to ${v.max_luggage} Luggage</span>
              <span class="px-3 py-1 rounded-full bg-obsidian/85 border border-white/20 text-xs font-medium text-white backdrop-blur-sm">${escapeHtml(v.color)}</span>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <button type="button" data-fleet-src="${escapeHtml(v.image_url)}" class="fleet-thumb group relative rounded-2xl overflow-hidden border-2 border-gold shadow-md text-left">
              <img src="${escapeHtml(v.image_url)}" alt="2025 Suburban Exterior" class="w-full h-24 object-cover group-hover:scale-105 transition" />
              <span class="absolute bottom-1.5 left-2 px-2 py-0.5 rounded bg-obsidian/85 text-[10px] font-semibold text-white">Exterior · Nashville</span>
            </button>
            <button type="button" data-fleet-src="/assets/suburban-interior.jpg" class="fleet-thumb group relative rounded-2xl overflow-hidden border-2 border-white/10 hover:border-gold/60 shadow-md text-left">
              <img src="/assets/suburban-interior.jpg" alt="2025 Suburban Executive Interior Cabin" class="w-full h-24 object-cover group-hover:scale-105 transition" />
              <span class="absolute bottom-1.5 left-2 px-2 py-0.5 rounded bg-obsidian/85 text-[10px] font-semibold text-gold-light">Executive Cabin Interior</span>
            </button>
          </div>
        </div>
        <div class="lg:col-span-6 space-y-6">
          <div class="space-y-2.5">
            <p class="text-[11px] font-semibold uppercase tracking-[0.26em] text-gold">Flagship Executive Fleet</p>
            <h2 class="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-white">
              Your Private <span class="italic text-gold-light">${escapeHtml(v.name)}</span>
            </h2>
            <p class="text-sm text-slate-300 leading-relaxed font-light">${escapeHtml(v.description)}</p>
          </div>

          <div class="grid grid-cols-2 gap-3 text-xs">
            <div class="bs-elev-card p-3.5 rounded-2xl bg-graphite border border-white/10">
              <p class="text-[10px] uppercase tracking-[0.16em] text-gold">Capacity</p>
              <p class="font-semibold text-white mt-0.5">${v.max_passengers} Guests · ${v.max_luggage} Bags</p>
            </div>
            <div class="bs-elev-card p-3.5 rounded-2xl bg-graphite border border-white/10">
              <p class="text-[10px] uppercase tracking-[0.16em] text-gold">Cabin</p>
              <p class="font-semibold text-white mt-0.5">Leather · Privacy Tint</p>
            </div>
            <div class="bs-elev-card p-3.5 rounded-2xl bg-graphite border border-white/10">
              <p class="text-[10px] uppercase tracking-[0.16em] text-gold">Amenities</p>
              <p class="font-semibold text-white mt-0.5">Chilled Water · USB-C</p>
            </div>
            <div class="bs-elev-card p-3.5 rounded-2xl bg-graphite border border-white/10">
              <p class="text-[10px] uppercase tracking-[0.16em] text-gold">Availability</p>
              <p class="font-semibold text-white mt-0.5">24/7 by Reservation</p>
            </div>
          </div>

          <a href="#reserve" class="btn-gold-sheen inline-flex items-center gap-2 px-6 py-3 rounded-full bg-gradient-to-r from-gold-light via-gold to-gold-dark text-obsidian text-xs font-bold tracking-[0.14em] uppercase transition shadow-lg shadow-gold/20">
            Reserve This Vehicle →
          </a>
        </div>
      </div>`;

    document.querySelectorAll('.fleet-thumb').forEach((btn) => {
      btn.addEventListener('click', () => {
        const img = $('fleetMainImg');
        if (img.src.endsWith(btn.dataset.fleetSrc)) return;
        img.style.opacity = '0.2';
        setTimeout(() => {
          img.src = btn.dataset.fleetSrc;
          img.style.opacity = '1';
        }, 160);
        document.querySelectorAll('.fleet-thumb').forEach((b) => {
          b.classList.remove('border-gold');
          b.classList.add('border-white/10');
        });
        btn.classList.remove('border-white/10');
        btn.classList.add('border-gold');
      });
    });
  }

  function renderRegionalDestinations() {
    const grid = $('regionalDestinationsGrid');
    grid.innerHTML = REGIONAL_DESTINATIONS.map(
      (d, idx) => `
      <button type="button" data-dest-idx="${idx}" class="dest-pill bs-elev-pill px-5 py-3.5 rounded-2xl bg-graphite border border-white/10 hover:border-gold/55 flex items-center justify-between gap-3 text-left transition group">
        <div class="min-w-0">
          <span class="block text-xs sm:text-sm font-semibold text-white truncate">${escapeHtml(d.label)}</span>
          <span class="block text-[11px] text-slate-400 tabular-nums mt-0.5">~${d.miles} mi</span>
        </div>
        <span class="w-8 h-8 rounded-full bg-obsidian border border-gold/30 group-hover:bg-gold text-gold-light group-hover:text-obsidian flex items-center justify-center shrink-0 transition">
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6"/></svg>
        </span>
      </button>`
    ).join('');

    grid.querySelectorAll('.dest-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = REGIONAL_DESTINATIONS[Number(btn.dataset.destIdx)];
        state.pricingMode = 'distance';
        $('pickupAddress').value = d.pickup;
        $('dropoffAddress').value = d.dropoff;
        $('distanceMiles').value = d.miles;
        setStep(1);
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
          other.classList.remove('bg-graphite', 'border-gold/30', 'shadow-lg');
          other.classList.add('bg-graphite/60', 'border-white/10');
          const ic = other.querySelector('.acc-icon');
          ic.textContent = '+';
          ic.className = 'acc-icon w-7 h-7 rounded-full bg-white/10 text-slate-300 flex items-center justify-center text-xs shrink-0 transition';
        });
        if (!isOpen) {
          body.classList.remove('hidden');
          item.classList.remove('bg-graphite/60', 'border-white/10');
          item.classList.add('bg-graphite', 'border-gold/30', 'shadow-lg');
          const ic = item.querySelector('.acc-icon');
          ic.textContent = '−';
          ic.className = 'acc-icon w-7 h-7 rounded-full bg-gold text-obsidian font-bold flex items-center justify-center text-xs shrink-0 transition';
        }
      });
    });
  }

  function syncModeVisibility() {
    const mode = state.pricingMode;
    $('flatZoneSection').classList.toggle('hidden', mode !== 'flat_zone');
    $('distanceSection').classList.toggle('hidden', mode !== 'distance');
    $('hourlySection').classList.toggle('hidden', mode !== 'hourly');

    $('airportFields').classList.toggle('hidden', mode !== 'flat_zone');
    $('occasionField').classList.toggle('hidden', mode === 'flat_zone');
    $('dropoffReqStar').classList.toggle('hidden', mode === 'hourly');
    $('roundTripWrap')?.classList.toggle('hidden', mode === 'hourly');
    if (mode === 'hourly' && $('roundTripCheck')) {
      $('roundTripCheck').checked = false;
      $('returnDatetimeWrap')?.classList.add('hidden');
    }

    document.querySelectorAll('.mode-btn').forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.className = `mode-btn min-h-[42px] py-2 px-1.5 sm:px-3 rounded-xl text-[11px] sm:text-sm font-semibold text-center leading-tight transition ${
        active
          ? 'bg-gold text-obsidian shadow-md shadow-gold/20'
          : 'text-slate-400 hover:text-white'
      }`;
    });
  }

  async function refreshEstimate() {
    syncAllExecutiveSelects();
    const payload = {
      service_type: getEffectiveServiceType(),
      pricing_mode: state.pricingMode,
      flat_zone_id: state.pricingMode === 'flat_zone' ? state.flatZoneId : null,
      distance_miles: state.pricingMode === 'distance' ? Number($('distanceMiles').value) : null,
      duration_hours: state.pricingMode === 'hourly' ? Number($('durationHours').value) : null,
      voucher_code: state.voucherCode || null,
      round_trip: Boolean($('roundTripCheck')?.checked && state.pricingMode !== 'hourly'),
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
      animateFareDisplay($('estimateTotalDisplay'), data.estimate.estimated_total);
      animateFareDisplay($('mobileBarFareVal'), data.estimate.estimated_total);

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

  function initPolish() {
    // Dismiss signature CSS Compass preloader smoothly once DOM & initial paint settle
    const preloader = $('bsPreloader');
    if (preloader) {
      setTimeout(() => preloader.classList.add('is-done'), 480);
    }

    // Scroll-reactive frosted obsidian navbar + gold progress hairline + subtle hero depth parallax
    const header = $('siteHeader');
    const bar = $('scrollProgressBar');
    const heroBg = $('heroParallaxBg');
    const heroHead = $('heroHeadlineWrap');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafPending = false;
    const onScroll = () => {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        const y = window.scrollY;
        if (header) header.classList.toggle('nav-scrolled', y > 36);
        if (bar) {
          const docH = document.documentElement.scrollHeight - window.innerHeight;
          const pct = docH > 0 ? Math.min(100, Math.max(0, (y / docH) * 100)) : 0;
          bar.style.width = pct.toFixed(2) + '%';
        }
        if (!reduceMotion && y < window.innerHeight * 1.15) {
          if (heroBg) heroBg.style.transform = `translate3d(0, ${(y * 0.22).toFixed(1)}px, 0)`;
          if (heroHead) {
            const fade = Math.max(0, 1 - y / 440);
            heroHead.style.opacity = fade.toFixed(3);
            heroHead.style.transform = `translate3d(0, ${(-y * 0.14).toFixed(1)}px, 0)`;
          }
        }
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    // Pointer-reactive Champagne-Gold Specular Spotlight on elevated dark cards (desktop pointer)
    if (!reduceMotion && window.matchMedia('(pointer: fine)').matches) {
      document.addEventListener('pointermove', (e) => {
        const card = e.target?.closest?.('.bs-elev-card, .bs-elev-luxe');
        if (!card) return;
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${(e.clientX - rect.left).toFixed(1)}px`);
        card.style.setProperty('--my', `${(e.clientY - rect.top).toFixed(1)}px`);
      }, { passive: true });
    }

    // Sticky Mobile Concierge Bottom Bar: switch cleanly between Browsing & Booking modes
    const reserveSection = $('reserve');
    const barBrowse = $('mobileBarBrowse');
    const barBooking = $('mobileBarBooking');
    if (reserveSection && barBrowse && barBooking && 'IntersectionObserver' in window) {
      const mobileBarObs = new IntersectionObserver(
        (entries) => {
          const inReserve = entries.some((e) => e.isIntersecting);
          barBrowse.classList.toggle('hidden', inReserve);
          barBooking.classList.toggle('hidden', !inReserve);
        },
        { threshold: 0.12 }
      );
      mobileBarObs.observe(reserveSection);
    }

    $('mobileBarFareDetailsBtn')?.addEventListener('click', () => {
      $('summaryVehicle')?.closest('aside')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });

    // Choreographed Staggered Scroll-Reveal Entrance (auto-cascades sibling cards in grids)
    const els = document.querySelectorAll('.reveal');
    if ('IntersectionObserver' in window) {
      const parentCounters = new WeakMap();
      els.forEach((el) => {
        const p = el.parentElement;
        if (p && (p.classList.contains('grid') || p.classList.contains('space-y-2.5'))) {
          const idx = parentCounters.get(p) || 0;
          parentCounters.set(p, idx + 1);
          el.style.transitionDelay = `${Math.min(idx * 75, 300)}ms`;
        }
      });
      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((e) => {
            if (e.isIntersecting) {
              e.target.classList.add('is-visible');
              io.unobserve(e.target);
            }
          });
        },
        { threshold: 0.1 }
      );
      els.forEach((el) => io.observe(el));
    } else {
      els.forEach((el) => el.classList.add('is-visible'));
    }
  }

  async function init() {
    initPolish();
    initAccordion();
    renderRegionalDestinations();

    const res = await fetch('/api/config');
    const data = await res.json();
    state.config = data;

    const s = data.settings;
    const p = data.pricing;

    $('navPhoneText').textContent = s.public_phone;
    const telHref = 'tel:' + s.public_phone.replace(/\D/g, '');
    $('navPhoneLink').href = telHref;
    if ($('mobileBarCallLink')) $('mobileBarCallLink').href = telHref;
    if ($('mobileBarCallLink2')) $('mobileBarCallLink2').href = telHref;
    $('aboutPhoneLink').textContent = s.public_phone;
    $('aboutPhoneLink').href = 'tel:' + s.public_phone.replace(/\D/g, '');
    $('aboutEmailLink').textContent = s.public_email;
    $('aboutEmailLink').href = 'mailto:' + s.public_email;
    $('heroHoursBadge').textContent = `${s.operating_hours} · Nashville & 6-Hour Radius`;
    $('serviceAreaSummary').textContent = `${s.service_area} — ${s.operating_hours}.`;
    $('executiveBioText').textContent = s.executive_bio;

    $('advanceNoticeText').textContent = `${p.min_advance_notice_hours} hours`;
    $('modeP2PSub').textContent = `${fmtMoney(p.p2p_base_fare)} base + ${fmtMoney(p.p2p_per_mile)}/mi (${fmtMoney(p.p2p_min_fare)} min)`;
    $('modeHourlySub').textContent = `${fmtMoney(p.hourly_rate)}/hr (${p.hourly_min_hours}-hr min)`;

    $('rateBaseVal').textContent = fmtMoney(p.p2p_base_fare);
    $('rateMileVal').textContent = `${fmtMoney(p.p2p_per_mile)}/mi`;
    $('rateMinVal').textContent = fmtMoney(p.p2p_min_fare);
    $('rateHourlyVal').textContent = `${fmtMoney(p.hourly_rate)}/hr (${p.hourly_min_hours}-hr min)`;

    $('policyCancelText').textContent = s.cancellation_policy;
    $('policyWaitText').textContent = s.wait_time_policy;
    $('policyPayText').textContent = s.payment_policy;

    if (data.features?.google_maps_enabled) {
      $('calcDistanceBtn').classList.remove('hidden');
    }

    // Sync vehicle selector (auto-appears only when 2+ active vehicles exist) + passenger/luggage capacity
    const fleetList = data.fleet || [];
    const applySelectedVehicle = (v) => {
      if (!v) return;
      state.vehicleId = v.id;
      if ($('summaryVehicle')) $('summaryVehicle').textContent = v.name;
      const prevPax = Number($('passengers')?.value) || 2;
      const prevLug = Number($('luggage')?.value) || 2;
      const maxPax = Math.max(1, Number(v.max_passengers) || 7);
      const maxLug = Math.max(0, Number(v.max_luggage) || 6);
      const selPax = Math.min(prevPax, maxPax);
      const selLug = Math.min(prevLug, maxLug);
      $('passengers').innerHTML = Array.from({ length: maxPax }, (_, i) => {
        const n = i + 1;
        return `<option value="${n}" ${n === selPax ? 'selected' : ''}>${n} ${n === 1 ? 'Passenger' : 'Passengers'}${n === maxPax ? ' (Max)' : ''}</option>`;
      }).join('');
      $('luggage').innerHTML = Array.from({ length: maxLug + 1 }, (_, i) => {
        return `<option value="${i}" ${i === selLug ? 'selected' : ''}>${i} ${i === 1 ? 'Bag' : 'Bags'}</option>`;
      }).join('');
    };

    const vehWrap = $('vehicleFieldWrap');
    const vehSel = $('vehicleSelect');
    if (fleetList.length >= 2 && vehWrap && vehSel) {
      vehSel.innerHTML = fleetList
        .map(
          (v) =>
            `<option value="${v.id}">${escapeHtml(v.name)} (Up to ${v.max_passengers} pax · ${v.max_luggage} bags)</option>`
        )
        .join('');
      vehWrap.classList.remove('hidden');
      vehSel.addEventListener('change', () => {
        const chosen = fleetList.find((v) => Number(v.id) === Number(vehSel.value));
        applySelectedVehicle(chosen);
      });
    } else if (vehWrap) {
      vehWrap.classList.add('hidden');
    }
    applySelectedVehicle(fleetList[0]);

    setDefaultPickupTime(p.min_advance_notice_hours);
    renderFlatZones();
    renderFleet();
    setStep(1);
    syncModeVisibility();
    syncQuickBarFields();
    applyBnaDirectionAutofill();
    renderAvailabilityIndicator();
    enhanceExecutiveSelects();
    await refreshEstimate();
  }

  // Mobile Menu Drawer Toggle
  $('mobileMenuBtn')?.addEventListener('click', () => {
    const menu = $('mobileMenu');
    const isHidden = menu.classList.toggle('hidden');
    $('mobileMenuBtn').setAttribute('aria-expanded', String(!isHidden));
  });
  document.querySelectorAll('.mobile-nav-link').forEach((link) => {
    link.addEventListener('click', () => {
      $('mobileMenu')?.classList.add('hidden');
      $('mobileMenuBtn')?.setAttribute('aria-expanded', 'false');
    });
  });

  const quickGeo = { pickup: null, dropoff: null };

  function syncQuickBarFields() {
    const mode = $('quickMode')?.value || 'flat_zone';
    $('quickBnaDirWrap')?.classList.toggle('hidden', mode !== 'flat_zone');
    $('quickBnaZoneWrap')?.classList.toggle('hidden', mode !== 'flat_zone');
    $('quickPickupWrap')?.classList.toggle('hidden', mode === 'flat_zone');
    $('quickDropoffWrap')?.classList.toggle('hidden', mode !== 'distance');
    $('quickHoursWrap')?.classList.toggle('hidden', mode !== 'hourly');
    $('heroEstimateResult')?.classList.add('hidden');
  }

  $('quickMode')?.addEventListener('change', syncQuickBarFields);

  // Free Nashville-biased live address autocomplete (OpenStreetMap Photon API, $0/mo)
  function attachAddressAutocomplete(inputId, listId, slotKey) {
    const input = $(inputId);
    const list = $(listId);
    if (!input || !list) return;
    let timer = null;

    input.addEventListener('input', () => {
      quickGeo[slotKey] = null;
      const q = input.value.trim();
      clearTimeout(timer);
      if (q.length < 3) {
        list.classList.add('hidden');
        return;
      }
      timer = setTimeout(async () => {
        try {
          const res = await fetch(
            `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=36.1627&lon=-86.7816&limit=5`
          );
          if (!res.ok) return;
          const data = await res.json();
          const feats = (data.features || []).filter((f) => f.properties?.countrycode === 'US');
          if (!feats.length) {
            list.classList.add('hidden');
            return;
          }
          list.innerHTML = feats
            .map((f, idx) => {
              const p = f.properties || {};
              const title = p.name || [p.housenumber, p.street].filter(Boolean).join(' ') || p.city || 'Location';
              const sub = [p.street && p.name ? `${p.housenumber || ''} ${p.street}`.trim() : null, p.city, p.state]
                .filter(Boolean)
                .join(', ');
              const full = [title, p.city && !title.includes(p.city) ? p.city : null, p.state]
                .filter(Boolean)
                .join(', ');
              const [lng, lat] = f.geometry.coordinates;
              return `<button type="button" data-ac-idx="${idx}" data-lat="${lat}" data-lng="${lng}" data-full="${escapeHtml(full)}" class="w-full px-3.5 py-2.5 text-left hover:bg-white/[0.06] transition block">
                <span class="block font-semibold text-white truncate">${escapeHtml(title)}</span>
                ${sub ? `<span class="block text-[11px] text-slate-400 truncate">${escapeHtml(sub)}</span>` : ''}
              </button>`;
            })
            .join('');
          list.classList.remove('hidden');

          list.querySelectorAll('button').forEach((btn) => {
            btn.addEventListener('click', () => {
              input.value = btn.dataset.full;
              quickGeo[slotKey] = {
                lat: Number(btn.dataset.lat),
                lng: Number(btn.dataset.lng),
                label: btn.dataset.full,
              };
              list.classList.add('hidden');
            });
          });
        } catch {}
      }, 260);
    });

    document.addEventListener('click', (ev) => {
      if (!input.contains(ev.target) && !list.contains(ev.target)) {
        list.classList.add('hidden');
      }
    });
  }

  attachAddressAutocomplete('quickPickup', 'quickPickupList', 'pickup');
  attachAddressAutocomplete('quickDropoff', 'quickDropoffList', 'dropoff');

  async function geocodePlace(query) {
    const q = query.trim();
    if (!q) return null;
    const biased = /,\s*[A-Za-z]{2}\b|tennessee|kentucky|alabama|georgia/i.test(q) ? q : `${q}, Nashville, TN`;
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us&q=${encodeURIComponent(biased)}`,
        { headers: { Accept: 'application/json' } }
      );
      if (!res.ok) return null;
      const arr = await res.json();
      if (arr?.[0]) {
        return { lat: Number(arr[0].lat), lng: Number(arr[0].lon), label: arr[0].display_name.split(',').slice(0, 2).join(', ') };
      }
    } catch {}
    return null;
  }

  // Hero Quick-Booking Bar -> Adaptive, 100% accurate live estimate
  $('heroQuickForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('quickEstimateBtn');
    const mode = $('quickMode').value;

    state.pricingMode = mode;
    btn.disabled = true;
    btn.querySelector('span').innerHTML =
      '<span class="bs-compass-loader bs-compass-loader--sm"><span class="bs-compass-ring"></span></span><span>Calculating...</span>';

    try {
      let detailText = '';
      if (mode === 'flat_zone') {
        const zId = Number($('quickBnaZone').value);
        const dir = $('quickBnaDir').value;
        const zone = (state.config?.flat_zones || []).find((z) => Number(z.id) === zId);
        state.flatZoneId = zId;
        state.bnaDirection = dir;
        $('flatZoneSelect').value = String(zId);
        if (zone) {
          if (dir === 'arriving') {
            $('pickupAddress').value = 'Nashville International Airport (BNA)';
            $('dropoffAddress').value = zone.origin_label;
          } else {
            $('pickupAddress').value = zone.origin_label;
            $('dropoffAddress').value = 'Nashville International Airport (BNA)';
          }
          detailText = `${dir === 'arriving' ? 'BNA → ' + zone.origin_label : zone.origin_label + ' → BNA'} · Flat Airport Rate`;
        }
      } else if (mode === 'distance') {
        const pickup = $('quickPickup').value.trim();
        const dropoff = $('quickDropoff').value.trim();
        if (pickup) $('pickupAddress').value = pickup;
        if (dropoff) $('dropoffAddress').value = dropoff;

        if (pickup && dropoff) {
          const pGeo = quickGeo.pickup || (await geocodePlace(pickup));
          const dGeo = quickGeo.dropoff || (await geocodePlace(dropoff));
          if (pGeo && dGeo) {
            state.pins.pickup = { lat: pGeo.lat, lng: pGeo.lng };
            state.pins.dropoff = { lat: dGeo.lat, lng: dGeo.lng };
            updatePinBadges();
            let miles = haversineMiles(pGeo, dGeo);
            let minsStr = '';
            try {
              const r = await fetch(
                `https://router.project-osrm.org/route/v1/driving/${pGeo.lng},${pGeo.lat};${dGeo.lng},${dGeo.lat}?overview=false`
              );
              if (r.ok) {
                const rData = await r.json();
                const rt = rData.routes?.[0];
                if (rt) {
                  miles = Math.round((rt.distance / 1609.344) * 10) / 10;
                  minsStr = ` · ~${Math.round(rt.duration / 60)} min`;
                }
              }
            } catch {}
            $('distanceMiles').value = Math.max(1, miles);
            detailText = `${pGeo.label} → ${dGeo.label} · ${miles} road miles${minsStr}`;
          } else {
            detailText = 'Could not locate one address — pick from suggestions or use Pin on Map below';
          }
        } else {
          detailText = 'Enter both Pickup & Destination for exact road mileage';
        }
      } else if (mode === 'hourly') {
        const pickup = $('quickPickup').value.trim();
        const hrs = $('quickHours').value;
        if (pickup) $('pickupAddress').value = pickup;
        $('durationHours').value = hrs;
        detailText = `${hrs}-hour private charter · 2025 Black Chevrolet Suburban`;
      }

      setStep(1);
      syncModeVisibility();
      if (mode === 'flat_zone') applyBnaDirectionAutofill();
      await refreshEstimate();

      if (state.lastEstimate) {
        animateFareDisplay($('heroEstPrice'), state.lastEstimate.estimated_total);
        $('heroEstDetail').textContent = detailText;
        $('heroEstimateResult').classList.remove('hidden');
      }
    } finally {
      btn.disabled = false;
      btn.querySelector('span').textContent = 'Get Estimate';
    }
  });

  $('heroProceedReserveBtn')?.addEventListener('click', () => {
    $('reserve').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  async function autoSyncP2PDistanceOnTabSwitch() {
    if (state.pricingMode !== 'distance') return;
    const pText = $('pickupAddress').value.trim();
    const dText = $('dropoffAddress').value.trim();
    if (!pText || !dText) return;

    const pGeo = state.pins.pickup || (await geocodePlace(pText));
    const dGeo = state.pins.dropoff || (await geocodePlace(dText));
    if (!pGeo || !dGeo) return;

    if (checkPinServiceArea(pGeo, 'Pickup') || checkPinServiceArea(dGeo, 'Drop-off')) return;
    state.pins.pickup = { lat: pGeo.lat, lng: pGeo.lng };
    state.pins.dropoff = { lat: dGeo.lat, lng: dGeo.lng };
    updatePinBadges();

    let roadMiles = haversineMiles(pGeo, dGeo);
    try {
      const r = await fetch(
        `https://router.project-osrm.org/route/v1/driving/${pGeo.lng},${pGeo.lat};${dGeo.lng},${dGeo.lat}?overview=false`
      );
      if (r.ok) {
        const rData = await r.json();
        if (rData.routes?.[0]) {
          roadMiles = Math.round((rData.routes[0].distance / 1609.344) * 10) / 10;
        }
      }
    } catch {}
    $('distanceMiles').value = Math.max(1, roadMiles);
    await refreshEstimate();
  }

  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.pricingMode = btn.dataset.mode;
      syncModeVisibility();
      syncBnaAddressLocks();
      if (state.pricingMode === 'distance') {
        await autoSyncP2PDistanceOnTabSwitch();
      } else {
        await refreshEstimate();
      }
      renderAvailabilityIndicator();
    });
  });

  function syncBnaAddressLocks() {
    const isFlat = state.pricingMode === 'flat_zone';
    const BNA_LABEL = 'Nashville International Airport (BNA)';
    const pickup = $('pickupAddress');
    const dropoff = $('dropoffAddress');
    const pickupMapBtn = document.querySelector('[data-open-map="pickup"]');
    const dropoffMapBtn = document.querySelector('[data-open-map="dropoff"]');
    const styleWrap = $('airportPickupStyle')?.closest('div');
    const zone = (state.config?.flat_zones || []).find((z) => Number(z.id) === Number(state.flatZoneId));

    // Reset lock styling first
    [pickup, dropoff].forEach((el) => {
      el.readOnly = false;
      el.classList.remove('opacity-70', 'cursor-not-allowed', 'bg-obsidian/80');
    });
    pickupMapBtn?.classList.remove('hidden');
    dropoffMapBtn?.classList.remove('hidden');

    if (!isFlat) {
      pickup.placeholder = 'e.g., 807 Clark Pl, Nashville or Hotel';
      dropoff.placeholder = 'e.g., Franklin, TN or Destination Address';
      return;
    }

    const zoneHint = zone ? `Exact address in ${zone.origin_label}` : 'Exact Nashville-area address';
    const isGaylord = zone && /gaylord|opryland/i.test(zone.name + ' ' + zone.origin_label);
    const gaylordPreset = 'Gaylord Opryland Resort, 2800 Opryland Dr, Nashville, TN';

    if (state.bnaDirection === 'arriving') {
      pickup.value = BNA_LABEL;
      pickup.readOnly = true;
      pickup.classList.add('opacity-70', 'cursor-not-allowed', 'bg-obsidian/80');
      state.pins.pickup = { lat: BNA_ANCHOR.lat, lng: BNA_ANCHOR.lng };
      pickupMapBtn?.classList.add('hidden');

      dropoff.placeholder = zoneHint;
      if (dropoff.value === BNA_LABEL) dropoff.value = '';
      if (isGaylord && !dropoff.value.trim()) dropoff.value = gaylordPreset;
      styleWrap?.classList.remove('hidden');
    } else {
      dropoff.value = BNA_LABEL;
      dropoff.readOnly = true;
      dropoff.classList.add('opacity-70', 'cursor-not-allowed', 'bg-obsidian/80');
      state.pins.dropoff = { lat: BNA_ANCHOR.lat, lng: BNA_ANCHOR.lng };
      dropoffMapBtn?.classList.add('hidden');

      pickup.placeholder = zoneHint;
      if (pickup.value === BNA_LABEL) pickup.value = '';
      if (isGaylord && !pickup.value.trim()) pickup.value = gaylordPreset;
      styleWrap?.classList.add('hidden');
    }

    updatePinBadges();

    document.querySelectorAll('.bna-dir-btn').forEach((btn) => {
      const active = btn.dataset.dir === state.bnaDirection;
      btn.className = `bna-dir-btn px-3 py-1 rounded-lg transition ${
        active
          ? 'bg-gold text-obsidian font-semibold'
          : 'text-slate-400 hover:text-white font-medium'
      }`;
    });
  }

  function applyBnaDirectionAutofill() {
    syncBnaAddressLocks();
  }

  function detectBnaZoneMismatch(addressText) {
    if (state.pricingMode !== 'flat_zone') return null;
    const zones = state.config?.flat_zones || [];
    const current = zones.find((z) => Number(z.id) === Number(state.flatZoneId));
    if (!current) return null;
    const t = addressText.toLowerCase();

    const isCurrentGaylord = /gaylord|opryland/i.test(current.name + ' ' + current.origin_label);
    const mentionsGaylord = /(gaylord|opryland|2800 opryland)/i.test(t);

    const target =
      /(franklin|brentwood|spring hill|thompson.?s station|nolensville|williamson)/i.test(t)
        ? zones.find((z) => /williamson/i.test(z.name + ' ' + z.origin_label))
        : /(hendersonville|gallatin|goodlettsville|white house|portland|sumner)/i.test(t)
        ? zones.find((z) => /sumner/i.test(z.name + ' ' + z.origin_label))
        : isCurrentGaylord && !mentionsGaylord
        ? zones.find((z) => /davidson/i.test(z.name + ' ' + z.origin_label))
        : null;

    if (target && Number(target.id) !== Number(current.id) && target.flat_rate > current.flat_rate) {
      return target;
    }
    return null;
  }

  document.querySelectorAll('.bna-dir-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.bnaDirection = btn.dataset.dir;
      applyBnaDirectionAutofill();
    });
  });

  $('flatZoneSelect').addEventListener('change', (e) => {
    state.flatZoneId = Number(e.target.value);
    syncBnaAddressLocks();
    refreshEstimate();
  });

  $('distanceMiles').addEventListener('input', () => {
    refreshEstimate();
    renderAvailabilityIndicator();
  });
  $('durationHours').addEventListener('change', () => {
    refreshEstimate();
    renderAvailabilityIndicator();
  });
  $('pickupDatetime').addEventListener('change', checkNoticeGuardrail);
  $('pickupDatetime').addEventListener('input', checkNoticeGuardrail);
  $('returnDatetime')?.addEventListener('change', renderAvailabilityIndicator);
  $('returnDatetime')?.addEventListener('input', renderAvailabilityIndicator);

  $('roundTripCheck')?.addEventListener('change', (e) => {
    const checked = e.target.checked;
    $('returnDatetimeWrap')?.classList.toggle('hidden', !checked);
    if (checked && !$('returnDatetime').value && $('pickupDatetime').value) {
      const out = new Date($('pickupDatetime').value);
      if (!Number.isNaN(out.getTime())) {
        const ret = findNextOpenSlot(new Date(out.getTime() + 24 * 60 * 60 * 1000), getEstimatedTripDurationMs());
        $('returnDatetime').value = toLocalDatetimeInputValue(ret);
        syncDatetimeDisplays();
      }
    }
    refreshEstimate();
    renderAvailabilityIndicator();
  });

  $('bookForOtherCheck')?.addEventListener('change', (e) => {
    $('otherPassengerWrap')?.classList.toggle('hidden', !e.target.checked);
  });

  async function verifyTypedAddressesGeofence() {
    const err = $('step1Error');
    const pText = $('pickupAddress').value.trim();
    const dText = $('dropoffAddress').value.trim();

    // Check BNA flat zone county mismatch first (e.g. Gaylord $40 selected but Franklin typed)
    if (state.pricingMode === 'flat_zone') {
      const nonBnaAddr = state.bnaDirection === 'arriving' ? dText : pText;
      const betterZone = detectBnaZoneMismatch(nonBnaAddr);
      if (betterZone) {
        state.flatZoneId = betterZone.id;
        $('flatZoneSelect').value = String(betterZone.id);
        await refreshEstimate();
        err.textContent = `Updated your flat airport zone to ${betterZone.name} (${fmtMoney(betterZone.flat_rate)}) to match "${nonBnaAddr}". Click Continue again to confirm.`;
        err.classList.remove('hidden');
        return false;
      }
    }

    // Geocode any typed address lacking a GPS pin to enforce 6-hr Nashville radius & hourly drive-time guardrail
    const needsP = pText && !state.pins.pickup;
    const needsD = dText && !state.pins.dropoff;
    if (needsP || needsD) {
      const btn = $('nextStepBtn');
      const prevHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="bs-compass-loader bs-compass-loader--sm"><span class="bs-compass-ring"></span></span><span>Verifying Route...</span>';
      try {
        const [pGeo, dGeo] = await Promise.all([
          needsP ? geocodePlaceStrict(pText) : Promise.resolve(null),
          needsD ? geocodePlaceStrict(dText) : Promise.resolve(null),
        ]);
        if (pGeo) {
          const pErr = checkPinServiceArea(pGeo, 'Pickup');
          if (pErr) {
            err.textContent = pErr;
            err.classList.remove('hidden');
            return false;
          }
          state.pins.pickup = { lat: pGeo.lat, lng: pGeo.lng };
        }
        if (dGeo) {
          const dErr = checkPinServiceArea(dGeo, 'Drop-off');
          if (dErr) {
            err.textContent = dErr;
            err.classList.remove('hidden');
            return false;
          }
          state.pins.dropoff = { lat: dGeo.lat, lng: dGeo.lng };
        }
        updatePinBadges();
      } finally {
        btn.disabled = false;
        btn.innerHTML = prevHtml;
      }
    }

    // Route-aware distance & Hourly Drive-Time Minimum Guardrail (runs whenever both pins exist)
    if (state.pins.pickup && state.pins.dropoff && (state.pricingMode === 'distance' || state.pricingMode === 'hourly')) {
      const p = state.pins.pickup;
      const d = state.pins.dropoff;
      let roadMiles = haversineMiles(p, d);
      let driveHours = roadMiles / 50;
      try {
        const r = await fetch(
          `https://router.project-osrm.org/route/v1/driving/${p.lng},${p.lat};${d.lng},${d.lat}?overview=false`
        );
        if (r.ok) {
          const rData = await r.json();
          if (rData.routes?.[0]) {
            roadMiles = Math.round((rData.routes[0].distance / 1609.344) * 10) / 10;
            driveHours = rData.routes[0].duration / 3600;
          }
        }
      } catch {}

      if (state.pricingMode === 'distance') {
        if (roadMiles > 480) {
          err.textContent = `That route is ${roadMiles} road miles (beyond our 480-mile / 6-hour online limit). Please call (615) 440-6254 for a custom charter.`;
          err.classList.remove('hidden');
          return false;
        }
        $('distanceMiles').value = Math.max(1, roadMiles);
        await refreshEstimate();
      } else if (state.pricingMode === 'hourly') {
        const selectedHours = Number($('durationHours').value || 2);
        const minNeeded = Math.ceil(driveHours);
        if (selectedHours < minNeeded) {
          const validOptions = [2, 3, 4, 5, 6, 8, 10, 12];
          const upgraded = validOptions.find((h) => h >= minNeeded);
          if (upgraded) {
            $('durationHours').value = String(upgraded);
            await refreshEstimate();
            err.textContent = `This route requires ~${driveHours.toFixed(1)} hrs of driving time (${roadMiles} mi). We've updated your Charter Duration to ${upgraded} Hours — click Continue again to confirm, or switch to Point-to-Point.`;
          } else {
            err.textContent = `This route requires ~${driveHours.toFixed(1)} hrs of driving time, exceeding our 12-hour online charter limit. Please switch to Point-to-Point or call (615) 440-6254.`;
          }
          err.classList.remove('hidden');
          return false;
        }
      }
    }
    return true;
  }

  async function geocodePlaceStrict(query) {
    const q = query.trim();
    if (!q) return null;
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`,
        { headers: { Accept: 'application/json' } }
      );
      if (!res.ok) return null;
      const arr = await res.json();
      if (arr?.[0]) {
        return { lat: Number(arr[0].lat), lng: Number(arr[0].lon), label: arr[0].display_name };
      }
    } catch {}
    return null;
  }

  $('nextStepBtn').addEventListener('click', async () => {
    if (!validateStep1()) return;
    if (await verifyTypedAddressesGeofence()) setStep(2);
  });
  $('backStepBtn').addEventListener('click', () => setStep(1));
  $('backStepBtn2').addEventListener('click', () => setStep(1));
  $('stepPill1').addEventListener('click', () => setStep(1));
  $('stepPill2').addEventListener('click', async () => {
    if (!validateStep1()) return;
    if (await verifyTypedAddressesGeofence()) setStep(2);
  });

  $('togglePromoBtn').addEventListener('click', () => {
    $('promoWrap').classList.toggle('hidden');
  });

  $('applyVoucherBtn').addEventListener('click', () => {
    state.voucherCode = $('voucherCode').value.trim().toUpperCase();
    refreshEstimate();
  });

  $('voucherCode')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      state.voucherCode = $('voucherCode').value.trim().toUpperCase();
      refreshEstimate();
    }
  });

  // Clear stale GPS pins if customer manually edits address text
  $('pickupAddress')?.addEventListener('input', () => {
    if (state.pins.pickup) {
      state.pins.pickup = null;
      updatePinBadges();
    }
  });
  $('dropoffAddress')?.addEventListener('input', () => {
    if (state.pins.dropoff) {
      state.pins.dropoff = null;
      updatePinBadges();
    }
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
    btn.textContent = '...';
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
      btn.textContent = 'Auto-Calc';
    }
  });

  $('bookingForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('bookingError');
    errEl.classList.add('hidden');

    if (!validateStep1()) {
      setStep(1);
      return;
    }

    // Step 2 contact validation (friendly inline feedback before API call)
    const cName = $('customerName').value.trim();
    const cEmail = $('customerEmail').value.trim();
    const cPhone = $('customerPhone').value.trim();
    if (!cName) {
      errEl.textContent = 'Please enter your full name.';
      errEl.classList.remove('hidden');
      $('customerName').focus();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cEmail)) {
      errEl.textContent = 'Please enter a valid email address so we can send your .ics calendar invite.';
      errEl.classList.remove('hidden');
      $('customerEmail').focus();
      return;
    }
    if (cPhone.replace(/\D/g, '').length < 10) {
      errEl.textContent = 'Please enter a valid 10-digit mobile number for SMS dispatch alerts.';
      errEl.classList.remove('hidden');
      $('customerPhone').focus();
      return;
    }

    const pickupVal = $('pickupDatetime').value;
    const pickupIso = pickupVal ? new Date(pickupVal).toISOString() : '';
    const isRoundTrip = Boolean($('roundTripCheck')?.checked && state.pricingMode !== 'hourly');
    const returnVal = $('returnDatetime')?.value || '';
    const returnIso = isRoundTrip && returnVal ? new Date(returnVal).toISOString() : null;

    if (isRoundTrip && (!returnIso || new Date(returnIso).getTime() <= new Date(pickupIso).getTime())) {
      errEl.textContent = 'Return pickup date & time must be after your outbound pickup.';
      errEl.classList.remove('hidden');
      setStep(1);
      return;
    }

    const vipName = $('bookForOtherCheck')?.checked ? $('vipPassengerName')?.value.trim() : '';
    const vipPhone = $('bookForOtherCheck')?.checked ? $('vipPassengerPhone')?.value.trim() : '';
    const rawNotes = $('specialRequests').value.trim();
    const combinedNotes = [
      vipName || vipPhone ? `[BOOKED FOR VIP PASSENGER: ${vipName || 'Guest'}${vipPhone ? ' | ' + vipPhone : ''}]` : null,
      rawNotes || null,
    ]
      .filter(Boolean)
      .join(' ');

    const payload = {
      service_type: getEffectiveServiceType(),
      pricing_mode: state.pricingMode,
      flat_zone_id: state.pricingMode === 'flat_zone' ? state.flatZoneId : null,
      pickup_address: $('pickupAddress').value.trim(),
      dropoff_address: $('dropoffAddress').value.trim() || null,
      pickup_lat: state.pins.pickup?.lat ?? null,
      pickup_lng: state.pins.pickup?.lng ?? null,
      dropoff_lat: state.pins.dropoff?.lat ?? null,
      dropoff_lng: state.pins.dropoff?.lng ?? null,
      distance_miles: state.pricingMode === 'distance' ? Number($('distanceMiles').value) : null,
      duration_hours: state.pricingMode === 'hourly' ? Number($('durationHours').value) : null,
      pickup_datetime: pickupIso,
      round_trip: isRoundTrip,
      return_datetime: returnIso,
      flight_number: $('flightNumber').value.trim() || null,
      airport_pickup_style:
        state.pricingMode === 'flat_zone' && state.bnaDirection === 'arriving'
          ? $('airportPickupStyle').value
          : null,
      vehicle_id: state.vehicleId || state.config?.fleet?.[0]?.id || null,
      passengers: Number($('passengers').value),
      luggage: Number($('luggage').value),
      customer_name: $('customerName').value.trim(),
      customer_email: $('customerEmail').value.trim(),
      customer_phone: $('customerPhone').value.trim(),
      special_requests: combinedNotes || null,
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
      $('confRef').textContent = b.return_leg ? `${b.reference_code} & ${b.return_leg.reference_code}` : b.reference_code;
      $('confIcsLink').href = b.ics_url;
      if ($('confReceiptLink') && b.receipt_url) {
        $('confReceiptLink').href = b.receipt_url;
      }
      if ($('confReturnIcsLink')) {
        if (b.return_leg) {
          $('confReturnIcsLink').href = b.return_leg.ics_url;
          $('confReturnIcsLink').classList.remove('hidden');
        } else {
          $('confReturnIcsLink').classList.add('hidden');
        }
      }

      const shareText = [
        `BlackSlate Transportation Reservation (${b.reference_code})`,
        `Pickup: ${new Date(b.pickup_datetime).toLocaleString()}`,
        b.return_leg ? `Return (${b.return_leg.reference_code}): ${new Date(b.return_leg.pickup_datetime).toLocaleString()}` : null,
        `Vehicle: ${b.vehicle_name}`,
        `Est. Total: ${fmtMoney(b.estimated_total)} (Pay In-Person)`,
        `Dispatch: (615) 440-6254`,
      ]
        .filter(Boolean)
        .join('\n');

      $('shareItineraryBtn').onclick = async () => {
        if (navigator.share) {
          try {
            await navigator.share({ title: `BlackSlate Reservation ${b.reference_code}`, text: shareText });
            return;
          } catch {}
        }
        await navigator.clipboard?.writeText(shareText);
        $('shareItineraryBtn').textContent = 'Copied!';
        setTimeout(() => ($('shareItineraryBtn').textContent = 'Share Itinerary'), 2200);
      };

      $('confDetails').innerHTML = `
        <div class="p-3.5 rounded-xl bg-charcoal border border-white/10">
          <p class="text-[11px] uppercase text-slate-400">Outbound Pickup</p>
          <p class="font-semibold text-white mt-0.5">${escapeHtml(new Date(b.pickup_datetime).toLocaleString())}</p>
          ${b.return_leg ? `<p class="text-xs text-gold-light mt-1">Return: ${escapeHtml(new Date(b.return_leg.pickup_datetime).toLocaleString())}</p>` : ''}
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
    state.pins.pickup = null;
    state.pins.dropoff = null;
    state.bnaDirection = 'arriving';
    $('pickupPinBadge')?.classList.add('hidden');
    $('dropoffPinBadge')?.classList.add('hidden');
    $('returnDatetimeWrap')?.classList.add('hidden');
    $('otherPassengerWrap')?.classList.add('hidden');
    $('voucherFeedback')?.classList.add('hidden');
    $('promoWrap')?.classList.add('hidden');
    setStep(1);
    setDefaultPickupTime(state.config?.pricing?.min_advance_notice_hours ?? 2);
    syncModeVisibility();
    applyBnaDirectionAutofill();
    $('bookingConfirmation').classList.add('hidden');
    $('bookingForm').classList.remove('hidden');
    refreshEstimate();
  });

  // =========================================================================
  // $0 INTERACTIVE LEAFLET PIN-ON-MAP MODAL (OpenStreetMap + OSRM Routing)
  // =========================================================================
  let mapInstance = null;
  let activePinTarget = 'pickup';
  let pickupMarker = null;
  let dropoffMarker = null;
  let routePolyline = null;

  function makePinIcon(colorHex, label) {
    return L.divIcon({
      className: 'bs-map-pin',
      html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
        <div style="background:${colorHex};color:#090B10;font-weight:700;font-size:10px;padding:3px 8px;border-radius:999px;border:2px solid #090B10;box-shadow:0 6px 16px rgba(0,0,0,0.45);white-space:nowrap;">${label}</div>
        <div style="width:10px;height:10px;background:${colorHex};border:2px solid #090B10;border-radius:999px;margin-top:2px;"></div>
      </div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });
  }

  function updatePinBadges() {
    const pb = $('pickupPinBadge');
    const db = $('dropoffPinBadge');
    if (state.pins.pickup) {
      pb.textContent = `✓ GPS Pin attached (${state.pins.pickup.lat.toFixed(5)}, ${state.pins.pickup.lng.toFixed(5)})`;
      pb.classList.remove('hidden');
    } else {
      pb.classList.add('hidden');
    }
    if (state.pins.dropoff) {
      db.textContent = `✓ GPS Pin attached (${state.pins.dropoff.lat.toFixed(5)}, ${state.pins.dropoff.lng.toFixed(5)})`;
      db.classList.remove('hidden');
    } else {
      db.classList.add('hidden');
    }
  }

  function setMapTarget(target) {
    activePinTarget = target;
    const pBtn = $('mapTargetPickup');
    const dBtn = $('mapTargetDropoff');
    if (target === 'pickup') {
      pBtn.className = 'px-3.5 py-1.5 rounded-lg bg-gold text-obsidian font-semibold inline-flex items-center gap-1.5 transition';
      dBtn.className = 'px-3.5 py-1.5 rounded-lg text-slate-300 hover:text-white font-medium inline-flex items-center gap-1.5 transition';
      $('mapStatusPill').textContent = 'Tap anywhere on the map to drop your Pickup pin';
    } else {
      dBtn.className = 'px-3.5 py-1.5 rounded-lg bg-emerald-400 text-obsidian font-semibold inline-flex items-center gap-1.5 transition';
      pBtn.className = 'px-3.5 py-1.5 rounded-lg text-slate-300 hover:text-white font-medium inline-flex items-center gap-1.5 transition';
      $('mapStatusPill').textContent = 'Tap anywhere on the map to drop your Drop-off pin';
    }
  }

  async function reverseGeocode(lat, lng) {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`,
        { headers: { Accept: 'application/json' } }
      );
      if (!res.ok) return null;
      const data = await res.json();
      if (data.display_name) {
        return data.display_name.split(',').slice(0, 3).join(',').trim();
      }
    } catch {
      // Fallback to coordinates
    }
    return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  }

  const NASHVILLE_ANCHOR = { lat: 36.1627, lng: -86.7816 };
  const BNA_ANCHOR = { lat: 36.1263, lng: -86.6774 };
  const MAX_SERVICE_MILES = 420;
  const MAX_BNA_FLAT_MILES = 75;

  function airMilesBetween(a, b) {
    const R = 3958.8;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const x =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
  }

  function checkPinServiceArea(pin, label) {
    if (!pin) return null;
    const isFlat = state.pricingMode === 'flat_zone';
    const maxR = isFlat ? MAX_BNA_FLAT_MILES : MAX_SERVICE_MILES;
    const dist = airMilesBetween(isFlat ? BNA_ANCHOR : NASHVILLE_ANCHOR, pin);
    if (dist > maxR) {
      return isFlat
        ? `${label} pin is ${Math.round(dist)} miles from BNA — flat airport rates apply only within Middle Tennessee (switch to Point-to-Point for regional trips).`
        : `${label} pin is outside our Nashville 6-hour service area (~${MAX_SERVICE_MILES} miles). Please pin a location within our service region.`;
    }
    return null;
  }

  function haversineMiles(a, b) {
    return Math.round(airMilesBetween(a, b) * 1.22 * 10) / 10;
  }

  async function updatePinnedRoute() {
    if (!mapInstance) return;
    if (routePolyline) {
      mapInstance.removeLayer(routePolyline);
      routePolyline = null;
    }
    const p = state.pins.pickup;
    const d = state.pins.dropoff;
    if (!p || !d) {
      $('mapRouteSummary').innerHTML = p
        ? `<p class="text-gold-light">Pickup pinned (${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}). Optional: switch to Drop-off pin to auto-calculate miles.</p>`
        : d
        ? `<p class="text-emerald-300">Drop-off pinned (${d.lat.toFixed(4)}, ${d.lng.toFixed(4)}).</p>`
        : `<p>Tap map to drop pin. Pins attach exact GPS navigation links for your chauffeur.</p>`;
      return;
    }

    let miles = haversineMiles(p, d);
    let minsText = '';
    try {
      const res = await fetch(
        `https://router.project-osrm.org/route/v1/driving/${p.lng},${p.lat};${d.lng},${d.lat}?overview=full&geometries=geojson`
      );
      if (res.ok) {
        const data = await res.json();
        const route = data.routes?.[0];
        if (route) {
          miles = Math.round((route.distance / 1609.344) * 10) / 10;
          const mins = Math.round(route.duration / 60);
          minsText = ` (~${mins} min drive)`;
          const coords = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
          routePolyline = L.polyline(coords, { color: '#C8A96A', weight: 4, opacity: 0.9 }).addTo(mapInstance);
          mapInstance.fitBounds(routePolyline.getBounds(), { padding: [36, 36] });
        }
      }
    } catch {
      // keep Haversine fallback
    }

    $('distanceMiles').value = Math.max(1, miles);
    await refreshEstimate();
    const estPrice = state.lastEstimate ? ` · Est. ${fmtMoney(state.lastEstimate.estimated_total)}` : '';
    $('mapRouteSummary').innerHTML = `<p class="text-gold-light font-semibold">Route: ${miles} road miles${minsText}${estPrice}</p>`;
  }

  function syncModalAddressReadouts() {
    if ($('mapPickupReadout')) {
      $('mapPickupReadout').textContent = state.pins.pickup
        ? $('pickupAddress').value.trim() || `${state.pins.pickup.lat.toFixed(4)}, ${state.pins.pickup.lng.toFixed(4)}`
        : 'Not pinned yet';
    }
    if ($('mapDropoffReadout')) {
      $('mapDropoffReadout').textContent = state.pins.dropoff
        ? $('dropoffAddress').value.trim() || `${state.pins.dropoff.lat.toFixed(4)}, ${state.pins.dropoff.lng.toFixed(4)}`
        : 'Not pinned yet';
    }
  }

  async function placePin(target, lat, lng, knownAddress) {
    const areaErr = checkPinServiceArea({ lat, lng }, target === 'pickup' ? 'Pickup' : 'Drop-off');
    if (areaErr) {
      $('mapStatusPill').textContent = 'Outside Nashville 6-hour service area';
      $('mapRouteSummary').innerHTML = `<p class="text-red-300 font-medium">${escapeHtml(areaErr)}</p>`;
      return;
    }

    state.pins[target] = { lat, lng };
    const isPickup = target === 'pickup';
    const existing = isPickup ? pickupMarker : dropoffMarker;
    if (existing) {
      existing.setLatLng([lat, lng]);
    } else {
      const m = L.marker([lat, lng], {
        draggable: true,
        icon: makePinIcon(isPickup ? '#C8A96A' : '#34D399', isPickup ? 'PICKUP' : 'DROP-OFF'),
      }).addTo(mapInstance);
      m.on('dragend', async () => {
        const pos = m.getLatLng();
        await placePin(target, pos.lat, pos.lng);
      });
      if (isPickup) pickupMarker = m;
      else dropoffMarker = m;
    }

    updatePinBadges();
    const addr = knownAddress || (await reverseGeocode(lat, lng));
    if (addr) {
      if (isPickup) $('pickupAddress').value = addr;
      else $('dropoffAddress').value = addr;
    }
    syncModalAddressReadouts();
    await updatePinnedRoute();
  }

  function openMapModal(target) {
    $('mapModal').classList.remove('hidden');
    setMapTarget(target || 'pickup');

    if (!mapInstance && typeof L !== 'undefined') {
      const serviceBounds = L.latLngBounds([30.0, -94.0], [42.5, -79.0]);
      mapInstance = L.map('leafletMap', {
        zoomControl: true,
        minZoom: 6,
        maxBounds: serviceBounds,
        maxBoundsViscosity: 0.85,
      }).setView([36.1627, -86.7816], 12);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(mapInstance);

      mapInstance.on('click', (e) => {
        placePin(activePinTarget, e.latlng.lat, e.latlng.lng);
      });
    }
    setTimeout(async () => {
      mapInstance?.invalidateSize();
      // Sync any pins already set from Hero Quick-Booking Bar
      if (state.pins.pickup && !pickupMarker) {
        await placePin('pickup', state.pins.pickup.lat, state.pins.pickup.lng, $('pickupAddress').value.trim());
      }
      if (state.pins.dropoff && !dropoffMarker) {
        await placePin('dropoff', state.pins.dropoff.lat, state.pins.dropoff.lng, $('dropoffAddress').value.trim());
      }
      syncModalAddressReadouts();
    }, 120);
  }

  // Dark / Light Map Icon Toggle + Escape & Backdrop Close + Built-in Venue Search
  $('toggleMapThemeBtn')?.addEventListener('click', () => {
    const wrap = $('mapCanvasWrap');
    const isDark = wrap.classList.toggle('bs-map-dark');
    $('mapThemeSunIcon')?.classList.toggle('hidden', !isDark);
    $('mapThemeMoonIcon')?.classList.toggle('hidden', isDark);
    $('toggleMapThemeBtn').title = isDark ? 'Switch to Light Map' : 'Switch to Dark Map';
  });

  $('mapModal')?.addEventListener('click', (e) => {
    if (e.target === $('mapModal')) $('mapModal').classList.add('hidden');
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('mapModal')?.classList.contains('hidden')) {
      $('mapModal').classList.add('hidden');
    }
  });

  // Live Venue/Address Search inside Map Modal (free Photon API biased to Nashville)
  (() => {
    const input = $('mapSearchInput');
    const list = $('mapSearchList');
    if (!input || !list) return;
    let t = null;
    input.addEventListener('input', () => {
      const q = input.value.trim();
      clearTimeout(t);
      if (q.length < 3) { list.classList.add('hidden'); return; }
      t = setTimeout(async () => {
        try {
          const res = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=36.1627&lon=-86.7816&limit=5`);
          if (!res.ok) return;
          const data = await res.json();
          const feats = (data.features || []).filter((f) => f.properties?.countrycode === 'US');
          if (!feats.length) { list.classList.add('hidden'); return; }
          list.innerHTML = feats.map((f) => {
            const p = f.properties || {};
            const title = p.name || [p.housenumber, p.street].filter(Boolean).join(' ') || p.city || 'Location';
            const full = [title, p.city && !title.includes(p.city) ? p.city : null, p.state].filter(Boolean).join(', ');
            const [lng, lat] = f.geometry.coordinates;
            return `<button type="button" data-lat="${lat}" data-lng="${lng}" data-full="${escapeHtml(full)}" class="w-full px-3.5 py-2.5 text-left hover:bg-white/10 transition block">
              <span class="block font-semibold text-white truncate">${escapeHtml(title)}</span>
              <span class="block text-[11px] text-slate-400 truncate">${escapeHtml(full)}</span>
            </button>`;
          }).join('');
          list.classList.remove('hidden');
          list.querySelectorAll('button').forEach((btn) => {
            btn.addEventListener('click', async () => {
              const lat = Number(btn.dataset.lat);
              const lng = Number(btn.dataset.lng);
              input.value = btn.dataset.full;
              list.classList.add('hidden');
              mapInstance?.setView([lat, lng], 15);
              await placePin(activePinTarget, lat, lng, btn.dataset.full);
            });
          });
        } catch {}
      }, 260);
    });
  })();

  document.querySelectorAll('.open-map-btn').forEach((btn) => {
    btn.addEventListener('click', () => openMapModal(btn.dataset.openMap));
  });

  $('closeMapModalBtn')?.addEventListener('click', () => $('mapModal').classList.add('hidden'));
  $('confirmMapPinsBtn')?.addEventListener('click', () => $('mapModal').classList.add('hidden'));
  $('mapTargetPickup')?.addEventListener('click', () => setMapTarget('pickup'));
  $('mapTargetDropoff')?.addEventListener('click', () => setMapTarget('dropoff'));

  $('clearPinsBtn')?.addEventListener('click', () => {
    state.pins.pickup = null;
    state.pins.dropoff = null;
    if (pickupMarker) { mapInstance.removeLayer(pickupMarker); pickupMarker = null; }
    if (dropoffMarker) { mapInstance.removeLayer(dropoffMarker); dropoffMarker = null; }
    if (routePolyline) { mapInstance.removeLayer(routePolyline); routePolyline = null; }
    updatePinBadges();
    syncModalAddressReadouts();
    updatePinnedRoute();
  });

  document.querySelectorAll('.map-jump').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [lat, lng] = btn.dataset.jump.split(',').map(Number);
      mapInstance?.setView([lat, lng], 14);
      placePin(activePinTarget, lat, lng);
    });
  });

  $('useMyLocationBtn')?.addEventListener('click', () => {
    if (!navigator.geolocation) {
      alert('Geolocation is not supported on this device.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        const areaErr = checkPinServiceArea({ lat: latitude, lng: longitude }, 'Your current GPS');
        if (areaErr) {
          $('mapStatusPill').textContent = 'Current GPS is outside Nashville service area';
          $('mapRouteSummary').innerHTML = `<p class="text-amber-300 font-medium">${escapeHtml(areaErr)} Use a Nashville landmark or search above instead.</p>`;
          return;
        }
        mapInstance?.setView([latitude, longitude], 15);
        placePin(activePinTarget, latitude, longitude);
      },
      () => alert('Could not access GPS location. Tap directly on the map instead.')
    );
  });

  // =========================================================================
  // EXECUTIVE DATE & TIME PICKER MODAL (Disables Past & Booked Dates/Times)
  // =========================================================================
  const dtState = {
    target: 'pickup', // 'pickup' | 'return'
    viewYear: new Date().getFullYear(),
    viewMonth: new Date().getMonth(),
    selectedDate: null, // Date (local midnight)
    selectedSlotIso: null, // 'YYYY-MM-DDTHH:MM'
    activePeriod: 'afternoon', // 'night' (0-5) | 'morning' (6-11) | 'afternoon' (12-17) | 'evening' (18-23)
  };

  const DT_PERIOD_RANGES = {
    morning: [10, 24],   // 5:00 AM – 11:30 AM (slot indices 10..23)
    afternoon: [24, 36], // 12:00 PM – 5:30 PM (slot indices 24..35)
    evening: [36, 48],   // 6:00 PM – 11:30 PM (slot indices 36..47)
    overnight: [0, 10],  // 12:00 AM – 4:30 AM (slot indices 0..9)
  };

  function periodForHour(h) {
    if (h < 5) return 'overnight';
    if (h < 12) return 'morning';
    if (h < 18) return 'afternoon';
    return 'evening';
  }

  function getDtMinAllowedMs(target) {
    const minHours = state.config?.pricing?.min_advance_notice_hours ?? 2;
    const noticeMin = Date.now() + minHours * 60 * 60 * 1000 - 2 * 60 * 1000;
    if (target === 'return') {
      const outVal = $('pickupDatetime')?.value;
      const outMs = outVal ? new Date(outVal).getTime() : Number.NaN;
      if (Number.isFinite(outMs)) {
        return Math.max(noticeMin, outMs + 60 * 60 * 1000);
      }
    }
    return noticeMin;
  }

  function getDayAvailabilitySummary(year, month, day, minAllowedMs, durMs) {
    let openCount = 0;
    let bookedCount = 0;
    for (let idx = 0; idx < 48; idx++) {
      const h = Math.floor(idx / 2);
      const m = (idx % 2) * 30;
      const slotMs = new Date(year, month, day, h, m, 0, 0).getTime();
      if (slotMs < minAllowedMs) continue;
      if (findBusyConflict(slotMs, durMs)) {
        bookedCount++;
      } else {
        openCount++;
      }
    }
    return { openCount, bookedCount };
  }

  function renderDtCalendar() {
    const grid = $('dtCalGrid');
    const monthLabel = $('dtCalMonthLabel');
    if (!grid || !monthLabel) return;

    const { viewYear, viewMonth, selectedDate, target } = dtState;
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    monthLabel.textContent = firstOfMonth.toLocaleDateString([], { month: 'long', year: 'numeric' });

    const startDow = firstOfMonth.getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const minAllowedMs = getDtMinAllowedMs(target);
    const durMs = getEstimatedTripDurationMs();
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${today.getMonth()}-${today.getDate()}`;
    const selStr = selectedDate
      ? `${selectedDate.getFullYear()}-${selectedDate.getMonth()}-${selectedDate.getDate()}`
      : '';

    let html = '';
    for (let i = 0; i < startDow; i++) {
      html += '<div></div>';
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const { openCount, bookedCount } = getDayAvailabilitySummary(viewYear, viewMonth, day, minAllowedMs, durMs);
      const dayKey = `${viewYear}-${viewMonth}-${day}`;
      const isSelected = dayKey === selStr;
      const isToday = dayKey === todayStr;
      const isDisabled = openCount === 0;

      if (isDisabled) {
        html += `<button type="button" disabled title="${bookedCount > 0 ? 'Fully booked' : 'Unavailable'}" class="h-10 rounded-xl bg-white/[0.02] text-slate-600/60 text-xs font-medium line-through cursor-not-allowed flex flex-col items-center justify-center">${day}</button>`;
      } else {
        const cls = isSelected
          ? 'bg-gold text-obsidian font-bold shadow-md shadow-gold/25 border border-gold'
          : isToday
          ? 'bg-white/[0.08] text-gold-light font-semibold border border-gold/40 hover:bg-gold/20'
          : 'bg-white/[0.04] text-slate-200 hover:bg-gold/20 hover:text-white border border-transparent hover:border-gold/40';
        const dot = bookedCount > 0
          ? `<span class="w-1 h-1 rounded-full mt-0.5 ${isSelected ? 'bg-obsidian/70' : 'bg-gold/80'}"></span>`
          : '';
        html += `<button type="button" data-dt-day="${day}" class="dt-day-btn h-10 rounded-xl text-xs transition flex flex-col items-center justify-center ${cls}"><span>${day}</span>${dot}</button>`;
      }
    }

    grid.innerHTML = html;
    grid.querySelectorAll('.dt-day-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = Number(btn.dataset.dtDay);
        dtState.selectedDate = new Date(dtState.viewYear, dtState.viewMonth, d, 0, 0, 0, 0);
        dtState.selectedSlotIso = null;
        renderDtCalendar();
        renderDtTimeSlots(true);
      });
    });
  }

  function renderDtTimeSlots(autoJumpPeriod = false) {
    const grid = $('dtTimeSlotsGrid');
    const dateLabel = $('dtSelectedDateLabel');
    const confirmBtn = $('confirmDtPickerBtn');
    if (!grid || !dtState.selectedDate) return;

    const d = dtState.selectedDate;
    const minAllowedMs = getDtMinAllowedMs(dtState.target);
    const durMs = getEstimatedTripDurationMs();

    if (dateLabel) {
      dateLabel.textContent = d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
    }

    // Evaluate all 48 half-hour slots for the day so we know per-period open counts
    const allSlots = [];
    const periodOpenCounts = { morning: 0, afternoon: 0, evening: 0, overnight: 0 };
    let firstOpenSlot = null;

    for (let idx = 0; idx < 48; idx++) {
      const h = Math.floor(idx / 2);
      const m = (idx % 2) * 30;
      const slotDate = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, 0);
      const slotMs = slotDate.getTime();
      const iso = toLocalDatetimeInputValue(slotDate);
      const label = slotDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      const isTooSoon = slotMs < minAllowedMs;
      const conflict = isTooSoon ? null : findBusyConflict(slotMs, durMs);
      const isDisabled = isTooSoon || Boolean(conflict);
      const period = periodForHour(h);

      const item = { idx, h, iso, label, isTooSoon, conflict, isDisabled, period };
      allSlots.push(item);

      if (!isDisabled) {
        periodOpenCounts[period]++;
        if (!firstOpenSlot) firstOpenSlot = item;
      }
    }

    // Auto-select first open slot if nothing valid is currently selected on this day
    const existingValid = allSlots.find((s) => !s.isDisabled && s.iso === dtState.selectedSlotIso);
    if (!existingValid && firstOpenSlot) {
      dtState.selectedSlotIso = firstOpenSlot.iso;
      dtState.activePeriod = firstOpenSlot.period;
    } else if (autoJumpPeriod && existingValid) {
      dtState.activePeriod = existingValid.period;
    }

    // Update open-window summary label
    const summaryEl = $('dtOpenSummary');
    if (summaryEl) {
      const totalOpen = allSlots.filter((s) => !s.isDisabled).length;
      if (totalOpen === 48) {
        summaryEl.textContent = 'Full day open';
      } else if (firstOpenSlot) {
        summaryEl.textContent = `Open from ${firstOpenSlot.label}`;
      } else {
        summaryEl.textContent = 'Fully booked';
      }
    }

    // Render visual 24-hour Concierge Timeline Rail (48 contiguous half-hour segments)
    const timelineEl = $('dtDayTimeline');
    if (timelineEl) {
      const segs = allSlots
        .map((s) => {
          const isSel = !s.isDisabled && dtState.selectedSlotIso === s.iso;
          const bg = isSel
            ? 'bg-gold shadow-[0_0_8px_rgba(200,169,106,0.95)] z-10'
            : s.isDisabled
            ? 'bg-slate-700/35'
            : 'bg-gold/30';
          return `<span title="${s.label} — ${s.isDisabled ? 'Unavailable' : 'Open'}" class="flex-1 h-full ${bg}"></span>`;
        })
        .join('');
      timelineEl.innerHTML = `<div class="flex w-full h-full gap-px">${segs}</div>`;
    }

    // Minimalist underline period tabs (frameless editorial style)
    document.querySelectorAll('.dt-period-btn').forEach((btn) => {
      const p = btn.dataset.dtPeriod;
      const isActive = p === dtState.activePeriod;
      const hasOpen = periodOpenCounts[p] > 0;
      btn.className = `dt-period-btn pb-2 px-1 -mb-px border-b-2 text-[11px] tracking-wide transition ${
        isActive
          ? 'border-gold text-gold-light font-semibold'
          : hasOpen
          ? 'border-transparent text-slate-300 hover:text-white font-medium'
          : 'border-transparent text-slate-600 hover:text-slate-400 font-medium'
      }`;
    });

    const [startIdx, endIdx] = DT_PERIOD_RANGES[dtState.activePeriod] || [24, 36];
    const visibleSlots = allSlots.slice(startIdx, endIdx);

    // Frameless Typographic Concierge Ledger (zero boxed buttons)
    grid.innerHTML = visibleSlots
      .map((s) => {
        const isSelected = !s.isDisabled && dtState.selectedSlotIso === s.iso;
        if (s.isDisabled) {
          const reasonTag = s.isTooSoon ? 'Notice' : s.conflict?.kind === 'blackout' ? 'Unavailable' : 'Reserved';
          return `<button type="button" disabled title="${s.isTooSoon ? '2-hour advance notice required' : 'Already reserved'}" class="w-full py-2.5 px-3 text-left flex items-center justify-between gap-3 cursor-not-allowed text-slate-600/80 select-none">
            <span class="text-xs font-medium tabular-nums line-through">${s.label}</span>
            <span class="text-[10px] uppercase tracking-[0.16em] text-slate-600">${reasonTag}</span>
          </button>`;
        }
        if (isSelected) {
          return `<button type="button" data-dt-slot="${s.iso}" class="dt-slot-btn w-full py-2.5 pl-3 pr-3 text-left flex items-center justify-between gap-3 bg-gold/[0.11] border-l-2 border-l-gold transition">
            <span class="text-xs font-semibold text-gold-light tabular-nums tracking-wide">${s.label}</span>
            <span class="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] font-semibold text-gold-light">
              <span>Selected</span>
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            </span>
          </button>`;
        }
        return `<button type="button" data-dt-slot="${s.iso}" class="dt-slot-btn group w-full py-2.5 px-3 text-left flex items-center justify-between gap-3 hover:bg-white/[0.04] border-l-2 border-l-transparent hover:border-l-gold/50 transition">
          <span class="text-xs font-medium text-slate-200 group-hover:text-white tabular-nums">${s.label}</span>
          <span class="text-[10px] uppercase tracking-[0.16em] text-slate-500 group-hover:text-gold-light transition">Available</span>
        </button>`;
      })
      .join('');

    if (confirmBtn) confirmBtn.disabled = !dtState.selectedSlotIso;

    grid.querySelectorAll('.dt-slot-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        dtState.selectedSlotIso = btn.dataset.dtSlot;
        renderDtTimeSlots(false);
      });
    });

    const activeRow = grid.querySelector(`[data-dt-slot="${dtState.selectedSlotIso}"]`);
    if (activeRow) {
      activeRow.scrollIntoView({ block: 'nearest' });
    }
  }

  async function openDtPicker(target) {
    dtState.target = target === 'return' ? 'return' : 'pickup';
    const titleEl = $('dtPickerTitle');
    if (titleEl) {
      titleEl.textContent = dtState.target === 'return' ? 'Select Return Date & Time' : 'Select Pickup Date & Time';
    }

    const inputEl = $(dtState.target === 'return' ? 'returnDatetime' : 'pickupDatetime');
    const curVal = inputEl?.value || '';
    const minAllowedMs = getDtMinAllowedMs(dtState.target);
    const durMs = getEstimatedTripDurationMs();

    let initDate = curVal ? new Date(curVal) : null;
    if (!initDate || Number.isNaN(initDate.getTime()) || initDate.getTime() < minAllowedMs) {
      initDate = findNextOpenSlot(new Date(minAllowedMs + 15 * 60 * 1000), durMs);
    }

    dtState.viewYear = initDate.getFullYear();
    dtState.viewMonth = initDate.getMonth();
    dtState.selectedDate = new Date(initDate.getFullYear(), initDate.getMonth(), initDate.getDate(), 0, 0, 0, 0);
    // Snap to 30-min slot if exact value isn't already on :00 or :30
    const snapped = new Date(initDate.getTime());
    snapped.setMinutes(snapped.getMinutes() < 30 ? 0 : 30, 0, 0);
    const snappedMs = snapped.getTime();
    dtState.selectedSlotIso =
      snappedMs >= minAllowedMs && !findBusyConflict(snappedMs, durMs)
        ? toLocalDatetimeInputValue(snapped)
        : null;
    dtState.activePeriod = periodForHour(snapped.getHours());

    $('dtPickerModal')?.classList.remove('hidden');
    renderDtCalendar();
    renderDtTimeSlots(true);

    // Refresh live availability in background so modal always reflects latest confirmed rides
    try {
      const r = await fetch('/api/availability');
      if (r.ok) {
        const fresh = await r.json();
        if (fresh?.ok && state.config) {
          state.config.busy_slots = fresh.busy_slots || [];
          state.config.active_fleet_count = fresh.active_fleet_count || 1;
          renderDtCalendar();
          renderDtTimeSlots(false);
        }
      }
    } catch {}
  }

  document.querySelectorAll('.dt-period-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      dtState.activePeriod = btn.dataset.dtPeriod;
      renderDtTimeSlots(false);
    });
  });

  $('pickupDatetimeBtn')?.addEventListener('click', () => openDtPicker('pickup'));
  $('returnDatetimeBtn')?.addEventListener('click', () => openDtPicker('return'));
  $('closeDtPickerBtn')?.addEventListener('click', () => $('dtPickerModal')?.classList.add('hidden'));
  $('dtPickerModal')?.addEventListener('click', (e) => {
    if (e.target === $('dtPickerModal')) $('dtPickerModal').classList.add('hidden');
  });

  $('dtCalPrevBtn')?.addEventListener('click', () => {
    const now = new Date();
    const prev = new Date(dtState.viewYear, dtState.viewMonth - 1, 1);
    if (prev.getFullYear() < now.getFullYear() || (prev.getFullYear() === now.getFullYear() && prev.getMonth() < now.getMonth())) {
      return;
    }
    dtState.viewYear = prev.getFullYear();
    dtState.viewMonth = prev.getMonth();
    renderDtCalendar();
  });

  $('dtCalNextBtn')?.addEventListener('click', () => {
    const next = new Date(dtState.viewYear, dtState.viewMonth + 1, 1);
    dtState.viewYear = next.getFullYear();
    dtState.viewMonth = next.getMonth();
    renderDtCalendar();
  });

  $('confirmDtPickerBtn')?.addEventListener('click', () => {
    if (!dtState.selectedSlotIso) return;
    const inputEl = $(dtState.target === 'return' ? 'returnDatetime' : 'pickupDatetime');
    if (inputEl) inputEl.value = dtState.selectedSlotIso;
    syncDatetimeDisplays();
    checkNoticeGuardrail();
    $('dtPickerModal')?.classList.add('hidden');
  });

  // =========================================================================
  // EXECUTIVE CUSTOM DROPDOWNS (Replaces native OS blue <select> popups)
  // =========================================================================
  const executiveSelectRegistry = [];

  function closeAllExecutiveSelects(exceptWrap = null) {
    executiveSelectRegistry.forEach((entry) => {
      if (entry.wrap !== exceptWrap) {
        entry.menu.classList.add('hidden');
        entry.trigger.setAttribute('aria-expanded', 'false');
        entry.chevron.classList.remove('rotate-180');
        entry.trigger.classList.remove('border-gold');
      }
    });
  }

  function renderExecutiveSelectState(entry) {
    const { select, labelEl, menu } = entry;
    const opts = Array.from(select.options);
    const selectedOpt = opts[select.selectedIndex] || opts[0];
    labelEl.textContent = selectedOpt ? selectedOpt.textContent : 'Select...';

    menu.innerHTML = opts
      .map((opt) => {
        const isSel = opt.value === select.value;
        const isDis = opt.disabled;
        if (isDis) {
          return `<button type="button" disabled class="w-full px-3.5 py-2.5 text-left text-xs sm:text-[13px] text-slate-600 cursor-not-allowed flex items-center justify-between gap-2">
            <span class="truncate">${escapeHtml(opt.textContent)}</span>
          </button>`;
        }
        if (isSel) {
          return `<button type="button" data-opt-val="${escapeHtml(opt.value)}" class="bs-opt-btn w-full px-3.5 py-2.5 text-left text-xs sm:text-[13px] bg-gold/[0.14] border-l-2 border-l-gold text-gold-light font-semibold flex items-center justify-between gap-2 transition">
            <span class="truncate">${escapeHtml(opt.textContent)}</span>
            <svg class="w-3.5 h-3.5 text-gold-light shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
          </button>`;
        }
        return `<button type="button" data-opt-val="${escapeHtml(opt.value)}" class="bs-opt-btn w-full px-3.5 py-2.5 text-left text-xs sm:text-[13px] text-slate-200 hover:bg-white/[0.06] hover:text-white border-l-2 border-l-transparent hover:border-l-gold/50 font-normal flex items-center justify-between gap-2 transition">
          <span class="truncate">${escapeHtml(opt.textContent)}</span>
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
        renderExecutiveSelectState(entry);
        closeAllExecutiveSelects();
      });
    });
  }

  function syncAllExecutiveSelects() {
    executiveSelectRegistry.forEach((entry) => renderExecutiveSelectState(entry));
  }

  function enhanceExecutiveSelects() {
    if (executiveSelectRegistry.length > 0) {
      syncAllExecutiveSelects();
      return;
    }

    document.querySelectorAll('select').forEach((select) => {
      if (select.dataset.bsEnhanced === '1') return;
      select.dataset.bsEnhanced = '1';

      const isHero = Boolean(select.closest('#heroQuickForm'));
      const wrap = document.createElement('div');
      wrap.className = 'bs-select-wrap w-full';
      select.parentNode.insertBefore(wrap, select);
      wrap.appendChild(select);

      // Keep real <select> accessible & wired to all existing listeners
      select.className = 'sr-only';
      select.tabIndex = -1;

      const trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.setAttribute('aria-haspopup', 'listbox');
      trigger.setAttribute('aria-expanded', 'false');
      trigger.dataset.bsSelectFor = select.id || '';
      trigger.className = isHero
        ? 'w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-graphite border border-white/15 hover:border-gold/60 text-sm font-medium text-white focus:outline-none focus:border-gold transition flex items-center justify-between gap-2 text-left'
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
        'bs-select-menu bs-dark-scroll hidden absolute left-0 right-0 z-[70] bg-obsidian text-white border border-gold/35 rounded-2xl shadow-[0_22px_55px_rgba(9,11,16,0.42)] py-1.5 max-h-64 overflow-y-auto divide-y divide-white/[0.06]';
      wrap.appendChild(menu);

      const entry = { select, wrap, trigger, labelEl, chevron, menu };
      executiveSelectRegistry.push(entry);

      trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = !menu.classList.contains('hidden');
        closeAllExecutiveSelects();
        if (!isOpen) {
          renderExecutiveSelectState(entry);
          // Auto-flip upward if near bottom of viewport so menu is never clipped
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

      select.addEventListener('change', () => renderExecutiveSelectState(entry));

      // Auto-refresh whenever options are dynamically re-populated (e.g., flat zones / fleet capacity)
      const mo = new MutationObserver(() => renderExecutiveSelectState(entry));
      mo.observe(select, { childList: true, subtree: true });

      renderExecutiveSelectState(entry);
    });

    document.addEventListener('click', () => closeAllExecutiveSelects());
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllExecutiveSelects();
      $('dtPickerModal')?.classList.add('hidden');
      $('mapModal')?.classList.add('hidden');
    }
  });

  init();
})();
