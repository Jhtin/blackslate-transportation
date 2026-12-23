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
    if (window.BlackSlateUI?.isoToNashvilleWall) {
      return window.BlackSlateUI.isoToNashvilleWall(date);
    }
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

  function wallToMs(wallStr) {
    if (window.BlackSlateUI?.nashvilleToMs) return window.BlackSlateUI.nashvilleToMs(wallStr);
    return new Date(wallStr).getTime();
  }

  function wallToIso(wallStr) {
    if (window.BlackSlateUI?.nashvilleToIso) return window.BlackSlateUI.nashvilleToIso(wallStr);
    const d = new Date(wallStr);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  }

  function formatDatetimeDisplay(val) {
    if (!val) return '';
    const ms = wallToMs(val);
    if (!Number.isFinite(ms)) return '';
    const d = new Date(ms);
    const nowYear = Number(window.BlackSlateUI?.formatNashville(new Date(), { year: 'numeric' }) || new Date().getFullYear());
    const dYear = Number(window.BlackSlateUI?.formatNashville(d, { year: 'numeric' }) || d.getFullYear());
    const sameYear = dYear === nowYear;
    const datePart = window.BlackSlateUI?.formatNashville(d, sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' }) || d.toLocaleDateString();
    const timePart = window.BlackSlateUI?.formatNashville(d, { hour: 'numeric', minute: '2-digit' }) || d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return `${datePart} · ${timePart} CT`;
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
    const fmt = (dt, opts) => window.BlackSlateUI?.formatNashville(dt, opts) || dt.toLocaleString([], opts);
    const sameDay = fmt(s, { year: 'numeric', month: '2-digit', day: '2-digit' }) === fmt(e, { year: 'numeric', month: '2-digit', day: '2-digit' });
    const tOpts = { hour: 'numeric', minute: '2-digit' };
    if (sameDay) {
      return `${fmt(s, tOpts)} – ${fmt(e, tOpts)} CT`;
    }
    const dtOpts = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
    return `${fmt(s, dtOpts)} – ${fmt(e, dtOpts)} CT`;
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
    const chosenMs = wallToMs(val);
    const chosenDate = new Date(chosenMs);
    if (!Number.isFinite(chosenMs)) {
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

    const pickupBtn = $('pickupDatetimeBtn');
    const wasHidden = panel.classList.contains('hidden');

    if (!isBlocked) {
      // Keep the form uncluttered when the selected slot is open (modal already shows full schedule)
      panel.classList.add('hidden');
      if (pickupBtn) {
        pickupBtn.classList.remove('border-rose-400/75', 'bg-rose-950/25', 'border-amber-400/75', 'bg-amber-950/20');
        pickupBtn.classList.add('border-white/15', 'bg-[#0B0E15]');
      }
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
      if (tooSoon) {
        // High-contrast Amber warning for 2-hour notice guardrail
        panel.className =
          'relative overflow-hidden rounded-2xl bg-amber-950/55 text-white border border-amber-500/60 border-l-4 border-l-amber-400 px-4 py-3.5 text-xs shadow-[0_12px_32px_rgba(245,158,11,0.16)] transition-all duration-300';
        if (pickupBtn) {
          pickupBtn.classList.remove('border-white/15', 'bg-[#0B0E15]', 'border-rose-400/75', 'bg-rose-950/25');
          pickupBtn.classList.add('border-amber-400/75', 'bg-amber-950/20');
        }
        badge.innerHTML = `<span class="w-7 h-7 rounded-lg bg-amber-500/20 border border-amber-400/45 text-amber-300 flex items-center justify-center shrink-0"><svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg></span><span class="text-white text-[13px] font-semibold tracking-wide">${minHours}-Hour Advance Notice Required</span>`;
        if (fleetNote) {
          fleetNote.textContent = 'Notice Required';
          fleetNote.className = 'px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/45 text-[10px] uppercase tracking-[0.14em] font-bold text-amber-200';
        }
        if (detailEl) {
          detailEl.innerHTML = `Online reservations require at least <span class="text-white font-semibold">${minHours} hours notice</span>. Pick a later time or call <a href="${phoneHref}" class="text-amber-200 font-semibold underline decoration-amber-400/70 underline-offset-2 hover:text-white">${escapeHtml(phone)}</a> for immediate dispatch.`;
          detailEl.className = 'mt-2 text-xs leading-relaxed text-amber-100/90';
        }
      } else {
        // High-contrast Crimson / Rose alert for reserved or blackout conflicts
        const rangeStr = formatTimeWindow(conflict.start_datetime, conflict.end_datetime);
        const heading = conflict.kind === 'blackout' ? 'Selected Window Unavailable' : 'Selected Window Reserved';
        panel.className =
          'relative overflow-hidden rounded-2xl bg-rose-950/60 text-white border border-rose-500/65 border-l-4 border-l-rose-400 px-4 py-3.5 text-xs shadow-[0_12px_32px_rgba(244,63,94,0.2)] transition-all duration-300';
        if (pickupBtn) {
          pickupBtn.classList.remove('border-white/15', 'bg-[#0B0E15]', 'border-amber-400/75', 'bg-amber-950/20');
          pickupBtn.classList.add('border-rose-400/75', 'bg-rose-950/25');
        }
        badge.innerHTML = `<span class="w-7 h-7 rounded-lg bg-rose-500/20 border border-rose-400/45 text-rose-300 flex items-center justify-center shrink-0"><svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg></span><span class="text-white text-[13px] font-semibold tracking-wide">${heading}</span>`;
        if (fleetNote) {
          fleetNote.textContent = 'Select an Open Time';
          fleetNote.className = 'px-2.5 py-1 rounded-full bg-rose-500/20 border border-rose-400/50 text-[10px] uppercase tracking-[0.14em] font-bold text-rose-200';
        }
        if (detailEl) {
          detailEl.innerHTML = `Our chauffeur is committed during <span class="text-white font-semibold tabular-nums">${escapeHtml(rangeStr)}</span>. Please choose an open pickup time or call <a href="${phoneHref}" class="text-rose-200 font-semibold underline decoration-rose-400/70 underline-offset-2 hover:text-white">${escapeHtml(phone)}</a>.`;
          detailEl.className = 'mt-2 text-xs leading-relaxed text-rose-100/90';
        }
      }

      if (wasHidden && window.gsap && !prefersReducedMotion()) {
        window.gsap.fromTo(panel, { opacity: 0, y: -6 }, { opacity: 1, y: 0, duration: 0.3, ease: 'power2.out', clearProps: 'transform,opacity' });
      }

      // Show anonymous busy windows on the same calendar day + 1-tap Choose Open Time shortcut
      const dayStart = new Date(chosenDate.getFullYear(), chosenDate.getMonth(), chosenDate.getDate(), 0, 0, 0, 0).getTime();
      const dayEnd = dayStart + 24 * 60 * 60 * 1000;
      const dayBusy = (state.config?.busy_slots || []).filter((slot) => {
        const s = new Date(slot.start_datetime).getTime();
        const e = new Date(slot.end_datetime).getTime();
        return Number.isFinite(s) && Number.isFinite(e) && s < dayEnd && e > dayStart;
      });
      if (daySlotsEl) {
        const toneBorder = tooSoon ? 'border-amber-400/20' : 'border-rose-400/25';
        const pillCls = tooSoon
          ? 'bg-amber-500/20 border-amber-400/45 text-amber-100'
          : 'bg-rose-500/20 border-rose-400/45 text-rose-100';
        const btnCls = tooSoon
          ? 'bg-amber-400 hover:bg-amber-300 text-obsidian'
          : 'bg-rose-500 hover:bg-rose-400 text-white';
        const dayStr = chosenDate.toLocaleDateString([], { month: 'short', day: 'numeric' });
        const pills = dayBusy
          .map(
            (slot) =>
              `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full border ${pillCls} font-semibold tabular-nums">${escapeHtml(
                formatTimeWindow(slot.start_datetime, slot.end_datetime)
              )}</span>`
          )
          .join('');
        daySlotsEl.className = `mt-2.5 pt-2.5 border-t ${toneBorder} flex flex-wrap items-center justify-between gap-2 text-[11px]`;
        daySlotsEl.innerHTML = `<div class="flex flex-wrap items-center gap-1.5">${
          dayBusy.length > 0
            ? `<span class="${tooSoon ? 'text-amber-200/80' : 'text-rose-200/80'} font-medium">Reserved on ${escapeHtml(dayStr)}:</span>${pills}`
            : `<span class="${tooSoon ? 'text-amber-200/80' : 'text-rose-200/80'} font-medium">Pick another open time slot</span>`
        }</div><button type="button" id="availabilityPickOpenBtn" class="px-3 py-1 rounded-full ${btnCls} font-bold text-[10px] uppercase tracking-[0.12em] transition shrink-0 cursor-pointer">Pick Open Time</button>`;
        $('availabilityPickOpenBtn')?.addEventListener('click', () => openDtPicker('pickup'));
      }
    }

    // Return leg live availability hint
    const retHint = $('returnAvailabilityHint');
    const retBtn = $('returnDatetimeBtn');
    if (retHint && $('roundTripCheck')?.checked && state.pricingMode !== 'hourly') {
      const retVal = $('returnDatetime')?.value || '';
      const retMs = retVal ? wallToMs(retVal) : Number.NaN;
      if (Number.isFinite(retMs)) {
        const retConflict = findBusyConflict(retMs, durMs);
        if (retConflict) {
          retHint.textContent = `⚠ Return window reserved (${formatTimeWindow(retConflict.start_datetime, retConflict.end_datetime)}). Pick another time.`;
          retHint.className = 'mt-1.5 px-2.5 py-1.5 rounded-lg bg-rose-950/60 border border-rose-500/60 text-[11px] font-semibold text-rose-100';
          retHint.classList.remove('hidden');
          if (retBtn) {
            retBtn.classList.remove('border-white/15', 'bg-[#0B0E15]');
            retBtn.classList.add('border-rose-400/75', 'bg-rose-950/25');
          }
        } else {
          retHint.textContent = '✓ Return window available';
          retHint.className = 'mt-1 text-[11px] font-semibold text-emerald-300';
          retHint.classList.remove('hidden');
          if (retBtn) {
            retBtn.classList.remove('border-rose-400/75', 'bg-rose-950/25');
            retBtn.classList.add('border-white/15', 'bg-[#0B0E15]');
          }
        }
      } else {
        retHint.classList.add('hidden');
        if (retBtn) {
          retBtn.classList.remove('border-rose-400/75', 'bg-rose-950/25');
          retBtn.classList.add('border-white/15', 'bg-[#0B0E15]');
        }
      }
    } else if (retHint) {
      retHint.classList.add('hidden');
      if (retBtn) {
        retBtn.classList.remove('border-rose-400/75', 'bg-rose-950/25');
        retBtn.classList.add('border-white/15', 'bg-[#0B0E15]');
      }
    }
  }

  function checkNoticeGuardrail() {
    const minHours = state.config?.pricing?.min_advance_notice_hours ?? 2;
    const val = $('pickupDatetime').value;
    renderAvailabilityIndicator();

    if (!val) return true;
    const chosen = wallToMs(val);
    const minAllowed = Date.now() + minHours * 60 * 60 * 1000 - 2 * 60 * 1000;
    if (chosen < minAllowed) return false;

    const conflict = findBusyConflict(chosen, getEstimatedTripDurationMs());
    if (conflict) return false;

    return true;
  }

  const prefersReducedMotion = () =>
    Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function animateFareDisplay(el, targetAmount) {
    if (!el) return;
    const to = Number(targetAmount);
    if (window.gsap && !prefersReducedMotion() && Number.isFinite(to)) {
      const from = Number(el.dataset.bsNumVal ?? String(el.textContent || '').replace(/[^0-9.-]/g, ''));
      const start = Number.isFinite(from) ? from : to;
      el.dataset.bsNumVal = String(to);
      if (Math.abs(to - start) < 0.01) {
        el.textContent = fmtMoney(to);
        return;
      }
      const proxy = { val: start };
      window.gsap.killTweensOf(el);
      window.gsap.to(proxy, {
        val: to,
        duration: 0.48,
        ease: 'power2.out',
        onUpdate: () => {
          el.textContent = fmtMoney(proxy.val);
        },
        onComplete: () => {
          el.textContent = fmtMoney(to);
        },
      });
      window.gsap.fromTo(
        el,
        { scale: 1.045 },
        { scale: 1, duration: 0.36, ease: 'power3.out', clearProps: 'transform' }
      );
      return;
    }
    if (window.BlackSlateUI) {
      window.BlackSlateUI.animateNumber(el, targetAmount, fmtMoney);
    } else {
      el.textContent = fmtMoney(targetAmount);
    }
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
      if (window.gsap && !prefersReducedMotion()) {
        const dir = step > prevStep ? 24 : -24;
        window.gsap.fromTo(
          activePanel,
          { x: dir, opacity: 0 },
          { x: 0, opacity: 1, duration: 0.42, ease: 'power3.out', clearProps: 'transform,opacity' }
        );
      } else {
        activePanel.classList.remove('bs-step-enter');
        void activePanel.offsetWidth;
        activePanel.classList.add('bs-step-enter');
      }
    }

    const p1 = $('stepPill1');
    const p2 = $('stepPill2');
    const connector = $('stepConnectorFill');
    if (step === 1) {
      if (connector) connector.style.width = '0%';
      p1.className = 'flex items-center gap-2 text-xs font-bold text-white transition';
      p1.querySelector('span').textContent = '1';
      p1.querySelector('span').className = 'w-6 h-6 rounded-full bg-gold text-obsidian font-bold flex items-center justify-center text-[11px] transition-all';
      p2.className = 'flex items-center gap-2 text-xs font-medium text-slate-400 transition';
      p2.querySelector('span').className = 'w-6 h-6 rounded-full bg-white/10 text-slate-400 flex items-center justify-center text-[11px] transition-all';
    } else {
      if (connector) connector.style.width = '100%';
      p1.className = 'flex items-center gap-2 text-xs font-medium text-emerald-400 transition';
      p1.querySelector('span').textContent = '✓';
      p1.querySelector('span').className = 'w-6 h-6 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-bold flex items-center justify-center text-[11px] transition-all';
      p2.className = 'flex items-center gap-2 text-xs font-bold text-white transition';
      p2.querySelector('span').className = 'w-6 h-6 rounded-full bg-gold text-obsidian font-bold flex items-center justify-center text-[11px] transition-all';

      const dt = $('pickupDatetime').value ? formatDatetimeDisplay($('pickupDatetime').value) : '';
      const modeLabel =
        state.pricingMode === 'flat_zone'
          ? 'BNA Airport'
          : state.pricingMode === 'hourly'
          ? `Hourly (${$('durationHours').value} hrs)`
          : `Point-to-Point (${$('distanceMiles').value} mi)`;
      const pAddr = $('pickupAddress').value.trim();
      const dAddr = $('dropoffAddress').value.trim();
      const routeStr = dAddr ? `${pAddr} → ${dAddr}` : pAddr;
      $('step2TripRecap').textContent = `${modeLabel} · ${routeStr} · ${dt}`;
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
        const ringCls = panel.className.includes('amber') ? 'ring-amber-400' : 'ring-rose-400';
        panel.classList.add('ring-2', ringCls);
        setTimeout(() => panel.classList.remove('ring-2', ringCls), 1400);
        if (window.gsap && !prefersReducedMotion()) {
          window.gsap.fromTo(
            panel,
            { x: -5 },
            { x: 0, duration: 0.42, ease: 'elastic.out(1.2, 0.35)', clearProps: 'transform' }
          );
        }
      }
      $('pickupDatetimeBtn')?.focus();
      return false;
    }
    if ($('roundTripCheck')?.checked && state.pricingMode !== 'hourly') {
      const outMs = wallToMs($('pickupDatetime').value);
      const retVal = $('returnDatetime')?.value || '';
      const retMs = retVal ? wallToMs(retVal) : Number.NaN;
      const bufMin = Math.max(0, Number(state.config?.pricing?.operational_buffer_minutes ?? 15));
      const minRetMs = outMs + getEstimatedTripDurationMs() + bufMin * 60 * 1000;
      if (!retVal || Number.isNaN(retMs) || retMs <= outMs) {
        err.textContent = 'Please select a return pickup date & time after your outbound pickup.';
        err.classList.remove('hidden');
        $('returnDatetimeBtn')?.focus();
        return false;
      }
      if (retMs < minRetMs) {
        const earliestStr =
          window.BlackSlateUI?.formatNashville(new Date(minRetMs), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) ||
          new Date(minRetMs).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        err.textContent = `Return pickup overlaps your outbound trip or ${bufMin}-min turnaround buffer. Earliest return pickup is ${earliestStr} CT.`;
        err.classList.remove('hidden');
        $('returnDatetimeBtn')?.focus();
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

  let publicZonesPage = 1;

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

    // Keep enhanced custom Obsidian dropdown synced whenever zone changes programmatically
    const syncFlatZoneSelectUI = () => {
      if (sel && state.flatZoneId) sel.value = String(state.flatZoneId);
      window.BlackSlateUI?.syncSelects?.();
    };
    window.__syncFlatZoneCards = syncFlatZoneSelectUI;
    syncFlatZoneSelectUI();

    // Clickable route pills in #bna-routes (auto-paginates cleanly when >5 zones exist)
    const ui = window.BlackSlateUI;
    const paged = ui ? ui.paginateItems(zones, publicZonesPage, 5) : { slice: zones, totalItems: zones.length, page: 1 };
    publicZonesPage = paged.page;

    $('ratesZonesTable').innerHTML = paged.slice
      .map(
        (z) => `
      <button type="button" data-pick-zone="${z.id}" class="pick-zone-pill w-full px-4 py-4 md:px-5 md:py-4 bg-transparent hover:bg-white/[0.03] active:bg-white/[0.05] flex items-center justify-between gap-3 text-left transition group">
        <div class="min-w-0">
          <p class="text-[13px] md:text-sm font-semibold text-white group-hover:text-gold-light leading-snug truncate transition">${escapeHtml(z.name)}</p>
          <p class="text-[11px] text-slate-400 mt-1 truncate">${escapeHtml(z.origin_label)}</p>
        </div>
        <div class="flex items-center gap-2.5 shrink-0">
          <span class="font-serif text-lg sm:text-xl font-semibold text-gold-light tabular-nums">${fmtMoney(z.flat_rate)}</span>
          <span class="text-slate-500 group-hover:text-gold-light flex items-center justify-center transition">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>
          </span>
        </div>
      </button>`
      )
      .join('');

    ui?.renderPagination($('publicZonesPager'), {
      totalItems: paged.totalItems,
      page: paged.page,
      pageSize: 5,
      pageSizes: [],
      hideWhenSinglePage: true,
      onChange: ({ page }) => {
        publicZonesPage = page;
        renderFlatZones();
      },
    });

    document.querySelectorAll('.pick-zone-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const zId = Number(btn.dataset.pickZone);
        const z = zones.find((x) => Number(x.id) === zId);
        state.pricingMode = 'flat_zone';
        state.flatZoneId = zId;
        sel.value = String(zId);
        window.BlackSlateUI?.syncSelects?.();
        if (z) {
          if (state.bnaDirection === 'arriving') {
            $('dropoffAddress').value = z.origin_label;
          } else {
            $('pickupAddress').value = z.origin_label;
          }
        }
        setStep(1);
        syncModeVisibility();
        syncBnaAddressLocks();
        window.__syncFlatZoneCards?.();
        refreshEstimate();
        window.__setMobileAppTab?.('book');
        if (window.innerWidth >= 768) {
          $('reserve').scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });
  }

  function renderFleet() {
    const fleet = state.config?.fleet || [];
    const v = fleet[0];
    if (!v) return;

    $('summaryVehicle').textContent = v.name;
    $('fleetContainer').innerHTML = `
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-12 items-center">
        <div class="lg:col-span-6 -mx-5 md:mx-0">
          <div class="relative rounded-none md:rounded-2xl overflow-hidden bg-[#12151C] md:border md:border-white/[0.08]">
            <img id="fleetMainImg" src="${escapeHtml(v.image_url)}" alt="${escapeHtml(v.name)} Exterior" loading="lazy" decoding="async" class="w-full h-64 sm:h-[360px] object-cover transition duration-300" />
            <div class="md:hidden absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-[#080A0F]/75 to-transparent pointer-events-none"></div>
            <div class="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#080A0F]/90 via-[#080A0F]/40 to-transparent pointer-events-none"></div>
            <!-- Unified Floating Liquid Glass Angle Switcher (Centered on Phone, Left on Desktop) -->
            <div class="absolute bottom-4 left-1/2 -translate-x-1/2 md:left-4 md:translate-x-0 z-10 bs-liquid-pill p-1 rounded-full inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap">
              <button type="button" data-fleet-src="${escapeHtml(v.image_url)}" class="fleet-thumb px-4 py-1.5 rounded-full bg-gold text-[#090B10] font-semibold border border-transparent transition">Exterior</button>
              <button type="button" data-fleet-src="/assets/suburban-interior.jpg?v=20261221bench" class="fleet-thumb px-4 py-1.5 rounded-full text-slate-200 hover:text-white border border-transparent transition">8-Seat Bench</button>
            </div>
          </div>
        </div>
        <div class="lg:col-span-6 space-y-5 sm:space-y-6">
          <div class="space-y-1.5 md:space-y-2.5">
            <p class="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold">Flagship Vehicle</p>
            <h2 class="font-serif text-[28px] sm:text-4xl font-semibold tracking-tight text-white leading-tight">
              ${escapeHtml(v.name)}
            </h2>
            <p id="fleetDescText" class="hidden md:block text-sm text-slate-400 leading-relaxed">${escapeHtml(v.description)}</p>
          </div>

          <div class="rounded-2xl bg-[#12151C] border border-white/[0.08] divide-y divide-white/[0.07] text-[13px] md:text-xs overflow-hidden">
            <div class="px-4 py-3.5 flex items-center justify-between gap-3">
              <p class="text-xs text-slate-400">Capacity</p>
              <p class="font-semibold text-white">${v.max_passengers} Guests · ${v.max_luggage} Bags</p>
            </div>
            <div class="px-4 py-3.5 flex items-center justify-between gap-3">
              <p class="text-xs text-slate-400">Seating</p>
              <p class="font-semibold text-white">3-Across Middle Bench · Leather</p>
            </div>
            <div class="px-4 py-3.5 flex items-center justify-between gap-3">
              <p class="text-xs text-slate-400">Amenities</p>
              <p class="font-semibold text-white">Chilled Water · USB-C</p>
            </div>
            <div class="px-4 py-3.5 flex items-center justify-between gap-3">
              <p class="text-xs text-slate-400">Service</p>
              <p class="font-semibold text-white">24/7 by Reservation</p>
            </div>
          </div>

          <a href="#reserve" class="btn-gold-sheen w-full md:w-auto min-h-[50px] inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-[14px] md:rounded-[12px] bg-gradient-to-r from-gold-light via-gold to-gold-dark text-[#090B10] text-xs font-bold tracking-[0.06em] uppercase active:scale-[0.99] transition">
            Reserve This Vehicle →
          </a>
        </div>
      </div>`;

    $('toggleFleetDescBtn')?.addEventListener('click', () => {
      const desc = $('fleetDescText');
      const btn = $('toggleFleetDescBtn');
      if (!desc || !btn) return;
      const expanded = !desc.classList.contains('line-clamp-2');
      desc.classList.toggle('line-clamp-2', expanded);
      btn.textContent = expanded ? 'Read details ↓' : 'Show less ↑';
    });

    document.querySelectorAll('.fleet-thumb').forEach((btn) => {
      btn.addEventListener('click', () => {
        const img = $('fleetMainImg');
        if (img.src.endsWith(btn.dataset.fleetSrc)) return;
        if (window.gsap && !prefersReducedMotion()) {
          window.gsap.to(img, {
            opacity: 0.15,
            scale: 1.02,
            duration: 0.18,
            ease: 'power2.in',
            onComplete: () => {
              img.src = btn.dataset.fleetSrc;
              window.gsap.to(img, { opacity: 1, scale: 1, duration: 0.36, ease: 'power3.out', clearProps: 'transform' });
            },
          });
        } else {
          img.style.opacity = '0.2';
          setTimeout(() => {
            img.src = btn.dataset.fleetSrc;
            img.style.opacity = '1';
          }, 160);
        }
        document.querySelectorAll('.fleet-thumb').forEach((b) => {
          const isMatch = b.dataset.fleetSrc === btn.dataset.fleetSrc;
          if (b.classList.contains('rounded-full')) {
            b.classList.toggle('bg-gold', isMatch);
            b.classList.toggle('text-[#090B10]', isMatch);
            b.classList.toggle('font-semibold', isMatch);
            b.classList.toggle('text-slate-200', !isMatch);
          } else {
            b.classList.toggle('border-gold', isMatch);
            b.classList.toggle('border-white/10', !isMatch);
          }
        });
      });
    });

    if (window.gsap && window.ScrollTrigger && !prefersReducedMotion() && window.matchMedia?.('(min-width: 768px)').matches) {
      const cols = $('fleetContainer')?.querySelectorAll(':scope > div > div');
      if (cols?.length) {
        window.gsap.fromTo(
          cols,
          { y: 24, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.78,
            stagger: 0.12,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
            scrollTrigger: { trigger: '#fleetContainer', start: 'top 86%', once: true },
          }
        );
      }
      // Desktop-only subtle cinematic zoom-settle on the 2025 Suburban frame (disabled on mobile for locked 60fps)
      const mainImg = $('fleetMainImg');
      if (mainImg) {
        window.gsap.fromTo(
          mainImg,
          { scale: 1.09 },
          {
            scale: 1,
            ease: 'none',
            force3D: true,
            scrollTrigger: {
              trigger: '#fleetContainer',
              start: 'top 92%',
              end: 'center center',
              scrub: 0.6,
            },
          }
        );
      }
    }
  }

  function renderRegionalDestinations() {
    const grid = $('regionalDestinationsGrid');
    grid.innerHTML = REGIONAL_DESTINATIONS.map(
      (d, idx) => {
        const shortCity = String(d.label || '').replace(/^Nashville\s*↔\s*/i, '').trim() || d.label;
        return `
      <button type="button" data-dest-idx="${idx}" class="dest-pill md:bs-elev-pill shrink-0 w-auto min-w-[162px] md:w-auto snap-start px-4 py-3.5 sm:px-5 sm:py-3.5 rounded-2xl bg-[#12151C] md:bg-obsidian/55 border border-white/[0.08] md:border-white/[0.07] hover:border-gold/45 flex items-center justify-between gap-3 text-left active:scale-[0.98] transition group">
        <div class="min-w-0">
          <span class="block md:hidden text-[13px] font-semibold text-white whitespace-nowrap">${escapeHtml(shortCity)}</span>
          <span class="hidden md:block text-sm font-semibold text-white truncate">${escapeHtml(d.label)}</span>
          <span class="block text-[11px] text-slate-400 tabular-nums mt-0.5">~${d.miles} mi</span>
        </div>
        <span class="w-6 h-6 sm:w-8 sm:h-8 rounded-full bg-white/[0.05] md:bg-graphite border border-white/10 group-hover:border-gold/40 group-hover:bg-gold text-slate-300 md:text-gold-light group-hover:text-obsidian flex items-center justify-center shrink-0 transition">
          <svg class="w-3 h-3 sm:w-3.5 sm:h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6"/></svg>
        </span>
      </button>`;
      }
    ).join('');

    grid.querySelectorAll('.dest-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = REGIONAL_DESTINATIONS[Number(btn.dataset.destIdx)];
        state.pricingMode = 'distance';
        state.pins.pickup = null;
        state.pins.dropoff = null;
        syncBnaAddressLocks();
        $('pickupAddress').value = d.pickup;
        $('dropoffAddress').value = d.dropoff;
        $('distanceMiles').value = d.miles;
        updatePinBadges();
        setStep(1);
        syncModeVisibility();
        window.__syncFlatZoneCards?.();
        refreshEstimate();
        window.__setMobileAppTab?.('book');
        if (window.innerWidth >= 768) {
          $('reserve').scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });
  }

  function initAccordion() {
    const items = document.querySelectorAll('.acc-item');
    items.forEach((item) => {
      const btn = item.querySelector('.acc-trigger');
      if (!btn) return;
      btn.setAttribute('aria-expanded', 'false');
      btn.addEventListener('click', () => {
        const body = item.querySelector('.acc-body');
        const isOpen = !body.classList.contains('hidden');
        items.forEach((other) => {
          const otherBtn = other.querySelector('.acc-trigger');
          const otherBody = other.querySelector('.acc-body');
          const otherTitle = other.querySelector('.acc-title');
          const ic = other.querySelector('.acc-icon');
          otherBody?.classList.add('hidden');
          otherBtn?.setAttribute('aria-expanded', 'false');
          otherTitle?.classList.remove('text-gold-light');
          otherTitle?.classList.add('text-white');
          if (ic) {
            ic.textContent = '+';
            ic.className = 'acc-icon w-6 h-6 rounded-full bg-white/[0.06] text-slate-300 flex items-center justify-center text-xs shrink-0 transition';
          }
        });
        if (!isOpen) {
          body.classList.remove('hidden');
          if (window.gsap && !prefersReducedMotion()) {
            window.gsap.fromTo(
              body,
              { height: 0, opacity: 0, overflow: 'hidden' },
              {
                height: 'auto',
                opacity: 1,
                duration: 0.34,
                ease: 'power2.out',
                clearProps: 'height,overflow,opacity',
              }
            );
          }
          btn.setAttribute('aria-expanded', 'true');
          const title = item.querySelector('.acc-title');
          title?.classList.remove('text-white');
          title?.classList.add('text-gold-light');
          const ic = item.querySelector('.acc-icon');
          if (ic) {
            ic.textContent = '−';
            ic.className = 'acc-icon w-6 h-6 rounded-full bg-gold text-obsidian font-bold flex items-center justify-center text-xs shrink-0 transition';
          }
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

    const modeIndex = mode === 'flat_zone' ? 0 : mode === 'distance' ? 1 : 2;
    const slider = $('pricingModeSlider');
    if (slider) {
      if (window.gsap && !prefersReducedMotion()) {
        window.gsap.to(slider, { xPercent: modeIndex * 100, duration: 0.38, ease: 'power3.out' });
      } else {
        slider.style.transform = `translateX(${modeIndex * 100}%)`;
      }
    }
    const activeModeEl =
      mode === 'flat_zone' ? $('flatZoneSection') : mode === 'distance' ? $('distanceSection') : $('hourlySection');
    if (activeModeEl && window.gsap && !prefersReducedMotion()) {
      window.gsap.fromTo(
        activeModeEl,
        { y: 8, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.32, ease: 'power2.out', clearProps: 'transform,opacity' }
      );
    }
    const swapBtn = $('swapAddressesBtn');
    if (swapBtn) {
      swapBtn.classList.toggle('hidden', mode === 'hourly');
    }

    document.querySelectorAll('.mode-btn').forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.className = `mode-btn relative z-10 min-h-[44px] py-2 px-1.5 sm:px-3 rounded-xl text-[11px] sm:text-xs font-semibold tracking-wide text-center leading-tight inline-flex items-center justify-center gap-1.5 transition ${
        active
          ? 'text-obsidian'
          : 'text-slate-400 hover:text-white'
      }`;
    });
    syncLiveItineraryPreview();
  }

  function syncLiveItineraryPreview() {
    const pEl = $('liveItinPickup');
    const dEl = $('liveItinDropoff');
    const wEl = $('liveItinWhen');
    const partyEl = $('liveItinParty');
    if (!pEl || !dEl || !wEl || !partyEl) return;

    const pVal = ($('pickupAddress')?.value || '').trim();
    const dVal = ($('dropoffAddress')?.value || '').trim();
    pEl.textContent = pVal || 'Enter pickup address';
    pEl.className = pVal ? 'text-white font-medium truncate' : 'text-slate-500 truncate';

    if (state.pricingMode === 'hourly') {
      const hrs = $('durationHours')?.value || '3';
      dEl.textContent = dVal || `As-directed · ${hrs}-hr charter`;
    } else {
      dEl.textContent = dVal || 'Enter drop-off destination';
    }
    dEl.className = dVal || state.pricingMode === 'hourly' ? 'text-slate-300 truncate' : 'text-slate-500 truncate';

    const dtVal = $('pickupDatetime')?.value;
    if (dtVal) {
      const formatted = formatDatetimeDisplay(dtVal);
      if (formatted) {
        const rtTag = $('roundTripCheck')?.checked && state.pricingMode !== 'hourly' ? ' · Round-Trip' : '';
        wEl.textContent = `${formatted}${rtTag}`;
      }
    }
    const pax = $('passengers')?.value || '2';
    const bags = $('luggage')?.value || '2';
    partyEl.textContent = `${pax} pax · ${bags} ${Number(bags) === 1 ? 'bag' : 'bags'}`;
  }

  async function refreshEstimate() {
    syncAllExecutiveSelects();
    const rawDist = String($('distanceMiles')?.value ?? '').trim();
    const parsedDist = rawDist === '' ? Number.NaN : Number(rawDist);

    // Avoid firing HTTP 400 /api/estimate on empty/cleared Point-to-Point miles; show clean upfront P2P preview immediately
    if (state.pricingMode === 'distance' && (!Number.isFinite(parsedDist) || parsedDist <= 0)) {
      const p = state.config?.pricing || { p2p_base_fare: 25, p2p_per_mile: 3, p2p_min_fare: 50 };
      const minFare = Number(p.p2p_min_fare || 50);
      state.lastEstimate = null;
      $('estimateLineItems').innerHTML = `
        <div class="flex items-start justify-between gap-2">
          <span>Point-to-Point Rate</span>
          <span class="font-medium text-white whitespace-nowrap">${fmtMoney(p.p2p_base_fare)} + ${fmtMoney(p.p2p_per_mile)}/mi</span>
        </div>
        <div class="flex items-start justify-between gap-2 text-slate-400">
          <span>Minimum Chauffeur Fare</span>
          <span class="font-medium text-gold-light whitespace-nowrap">${fmtMoney(minFare)}</span>
        </div>
        <p class="text-[11px] text-slate-400 pt-1">Enter pickup &amp; drop-off addresses (or estimated miles) for your exact fare.</p>`;
      if ($('estimateTotalDisplay')) $('estimateTotalDisplay').textContent = `From ${fmtMoney(minFare)}`;
      if ($('mobileBarFareVal')) $('mobileBarFareVal').textContent = fmtMoney(minFare);
      if ($('mobileCtaFare')) $('mobileCtaFare').textContent = `From ${fmtMoney(minFare)}`;
      syncLiveItineraryPreview();
      return;
    }

    const payload = {
      service_type: getEffectiveServiceType(),
      pricing_mode: state.pricingMode,
      flat_zone_id: state.pricingMode === 'flat_zone' ? state.flatZoneId : null,
      distance_miles: state.pricingMode === 'distance' ? parsedDist : null,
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
      const fareEl = $('estimateTotalDisplay');
      animateFareDisplay(fareEl, data.estimate.estimated_total);
      if (fareEl) {
        fareEl.classList.remove('bs-fare-pulse');
        void fareEl.offsetWidth;
        fareEl.classList.add('bs-fare-pulse');
      }
      animateFareDisplay($('mobileBarFareVal'), data.estimate.estimated_total);
      if ($('mobileCtaFare')) $('mobileCtaFare').textContent = fmtMoney(data.estimate.estimated_total);
      syncLiveItineraryPreview();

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

  function initGsapMotion() {
    const gsap = window.gsap;
    const ST = window.ScrollTrigger;
    const preloader = $('bsPreloader');
    const reduceMotion = prefersReducedMotion();

    const dismissPreloaderAndEnterHero = () => {
      if (gsap && !reduceMotion) {
        document.documentElement.classList.add('gsap-ready');
        const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
        if (preloader) {
          tl.to(preloader, {
            y: -14,
            autoAlpha: 0,
            duration: 0.5,
            ease: 'power3.inOut',
            onComplete: () => preloader.classList.add('is-done'),
          });
        }
        tl.fromTo(
          '#siteHeader',
          { y: -12, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.55, clearProps: 'transform,opacity' },
          '-=0.22'
        );
        const heroEls = document.querySelectorAll('.hero-enter');
        if (heroEls.length) {
          tl.fromTo(
            heroEls,
            { y: 22, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.72, stagger: 0.085, clearProps: 'transform,opacity' },
            '-=0.38'
          );
        }
      } else if (preloader) {
        setTimeout(() => preloader.classList.add('is-done'), 200);
      }
    };

    setTimeout(dismissPreloaderAndEnterHero, 180);

    // Register GSAP ScrollTrigger choreography (60fps GPU-only transform & opacity + mobile-aware matchMedia)
    if (gsap && ST && !reduceMotion) {
      gsap.registerPlugin(ST);
      // Prevent iOS Safari collapsing address bar from triggering ScrollTrigger jumps
      ST.config({ ignoreMobileResize: true });
      document.documentElement.classList.add('gsap-ready');

      // Pure GPU scaleX Scroll Progress Hairline
      const bar = $('scrollProgressBar');
      if (bar) {
        gsap.to(bar, {
          scaleX: 1,
          ease: 'none',
          force3D: true,
          scrollTrigger: {
            trigger: document.documentElement,
            start: 'top top',
            end: 'bottom bottom',
            scrub: 0.2,
          },
        });
      }

      const mm = gsap.matchMedia();

      // Responsive scroll choreography (desktop full scrub, mobile 60fps-optimized)
      mm.add(
        {
          isDesktop: '(min-width: 768px)',
          isMobile: '(max-width: 767px)',
        },
        (ctx) => {
          const { isDesktop } = ctx.conditions;

          // Hero editorial depth fade (pure opacity + gentle scale on desktop; light opacity-only on mobile)
          const heroBg = $('heroParallaxBg');
          const heroHead = $('heroHeadlineWrap');
          if (heroBg) {
            const heroBgImg = heroBg.querySelector('img');
            gsap.to(heroBg, {
              opacity: 0.24,
              ease: 'none',
              scrollTrigger: {
                trigger: heroBg.parentElement,
                start: 'top top',
                end: 'bottom top',
                scrub: true,
              },
            });
            if (isDesktop && heroBgImg) {
              gsap.fromTo(
                heroBgImg,
                { scale: 1.08 },
                {
                  scale: 1,
                  ease: 'none',
                  force3D: true,
                  scrollTrigger: {
                    trigger: heroBg.parentElement,
                    start: 'top top',
                    end: 'bottom top',
                    scrub: 0.6,
                  },
                }
              );
            }
          }
          if (heroHead) {
            gsap.to(heroHead, {
              opacity: 0,
              y: isDesktop ? -24 : -12,
              ease: 'none',
              force3D: true,
              scrollTrigger: {
                trigger: heroHead.parentElement,
                start: 'top top',
                end: '65% top',
                scrub: true,
              },
            });
          }

          // Desktop Scrubbed Journey Progress Line (01 -> 02 -> 03)
          const journeyLine = $('journeyLineFill');
          const journeyWrap = $('journeyStepsWrap');
          if (isDesktop && journeyLine && journeyWrap) {
            gsap.to(journeyLine, {
              scaleX: 1,
              ease: 'none',
              force3D: true,
              scrollTrigger: {
                trigger: journeyWrap,
                start: 'top 80%',
                end: 'bottom 52%',
                scrub: 0.6,
              },
            });
          }

          // Signature Scroll-Scrubbed BlackSlate Compass Crest Rotation (#about)
          const compassCrest = $('aboutCompassCrest');
          if (compassCrest) {
            gsap.fromTo(
              compassCrest,
              { rotation: isDesktop ? -26 : -14 },
              {
                rotation: isDesktop ? 26 : 14,
                ease: 'none',
                force3D: true,
                scrollTrigger: {
                  trigger: '#about',
                  start: 'top 92%',
                  end: 'bottom 15%',
                  scrub: 0.5,
                },
              }
            );
          }
        }
      );

      // Staggered Editorial Reveal Batching across all sections (one-shot GPU transforms)
      const revealEls = gsap.utils.toArray('.reveal');
      if (revealEls.length) {
        gsap.set(revealEls, { y: 22, opacity: 0 });
        ST.batch(revealEls, {
          start: 'top 89%',
          once: true,
          onEnter: (batch) => {
            gsap.to(batch, {
              y: 0,
              opacity: 1,
              duration: 0.72,
              ease: 'power3.out',
              stagger: 0.075,
              force3D: true,
              clearProps: 'transform,opacity',
              onStart: () => batch.forEach((el) => el.classList.add('is-visible')),
            });
          },
        });
      }

      // Signature Gold Rule draw animation
      gsap.utils.toArray('.gold-rule').forEach((rule) => {
        gsap.fromTo(
          rule,
          { scaleX: 0 },
          {
            scaleX: 1,
            duration: 0.85,
            ease: 'power3.inOut',
            force3D: true,
            scrollTrigger: { trigger: rule, start: 'top 90%', once: true },
          }
        );
      });
    } else {
      // Lightweight fallback when reduced-motion is enabled or GSAP CDN is offline
      const els = document.querySelectorAll('.reveal');
      if ('IntersectionObserver' in window && !reduceMotion) {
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
  }

  function initPolish() {
    initGsapMotion();

    // Scroll-reactive frosted obsidian navbar (+ fallback progress bar if GSAP unavailable)
    const header = $('siteHeader');
    const bar = $('scrollProgressBar');
    let rafPending = false;
    const onScroll = () => {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        const y = window.scrollY;
        if (header) header.classList.toggle('nav-scrolled', y > 36);
        if (bar && (!window.gsap || !window.ScrollTrigger || prefersReducedMotion())) {
          const docH = document.documentElement.scrollHeight - window.innerHeight;
          const pct = docH > 0 ? Math.min(1, Math.max(0, y / docH)) : 0;
          bar.style.transform = `scaleX(${pct.toFixed(4)})`;
        }
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    window.BlackSlateUI?.initSpotlight();

    // Native iOS App-Shell Tab Controller (Phone < 768px only; Desktop unaffected)
    const setMobileAppTab = (tabName, scrollTop = true) => {
      const valid = ['book', 'rates', 'info'].includes(tabName) ? tabName : 'book';
      const alreadyActive = document.body.classList.contains(`bs-m-tab-${valid}`);
      document.body.classList.remove('bs-m-tab-book', 'bs-m-tab-rates', 'bs-m-tab-info');
      document.body.classList.add(`bs-m-tab-${valid}`, 'bs-m-tab-switching');
      setTimeout(() => document.body.classList.remove('bs-m-tab-switching'), 260);

      document.querySelectorAll('[data-m-tab-btn]').forEach((btn) => {
        const active = btn.dataset.mTabBtn === valid;
        btn.classList.toggle('is-active', active);
        btn.classList.toggle('text-white', active);
        btn.classList.toggle('text-slate-400', !active);
        if (active) btn.setAttribute('aria-current', 'page');
        else btn.removeAttribute('aria-current');
      });

      if (!alreadyActive) {
        window.BlackSlateMotion?.animateMobileTab?.(valid);
      }

      if (scrollTop && window.innerWidth < 768) {
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
    };
    window.__setMobileAppTab = setMobileAppTab;

    document.querySelectorAll('[data-m-tab-btn]').forEach((btn) => {
      btn.addEventListener('click', () => setMobileAppTab(btn.dataset.mTabBtn, true));
    });
    document.querySelectorAll('[data-m-tab-jump]').forEach((btn) => {
      btn.addEventListener('click', () => setMobileAppTab(btn.dataset.mTabJump, true));
    });

    // Ensure hash anchor clicks (e.g. "Reserve This Suburban", "Customize Itinerary") jump to the right mobile tab
    document.addEventListener('click', (e) => {
      if (window.innerWidth >= 768) return;
      const a = e.target.closest('a[href^="#"]');
      if (!a) return;
      const h = a.getAttribute('href');
      if (h === '#reserve') {
        e.preventDefault();
        setMobileAppTab('book', true);
      } else if (h === '#fleet' || h === '#bna-routes') {
        e.preventDefault();
        setMobileAppTab('rates', true);
      } else if (h === '#policies' || h === '#destinations' || h === '#about' || h === '#faq' || h === '#how-it-works') {
        e.preventDefault();
        setMobileAppTab('info', true);
      }
    });

    // Phone Top Bar Live Estimate Pill -> switch to Book tab & scroll smoothly to Fare / Promo card
    $('mobileTopFarePill')?.addEventListener('click', () => {
      setMobileAppTab('book', false);
      setTimeout(() => {
        $('fareSummaryAside')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 40);
    });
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
    if ($('mobileInfoCallLink')) $('mobileInfoCallLink').href = telHref;
    if ($('mobileInfoEmailLink')) $('mobileInfoEmailLink').href = 'mailto:' + s.public_email;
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
    if ($('mRateP2pVal')) $('mRateP2pVal').textContent = `${fmtMoney(p.p2p_base_fare)} + ${fmtMoney(p.p2p_per_mile)}/mi`;
    if ($('mRateP2pMinVal')) $('mRateP2pMinVal').textContent = `${fmtMoney(p.p2p_min_fare)} min`;
    if ($('mRateHourlyVal')) $('mRateHourlyVal').textContent = `${fmtMoney(p.hourly_rate)}/hr`;
    if ($('mRateHourlyMinVal')) $('mRateHourlyMinVal').textContent = `${p.hourly_min_hours}-hr min`;

    // Unified Luxury Hourly Duration Slider + Compact -/+ Stepper (synced to #durationHours)
    const minHrs = Math.max(2, Number(p.hourly_min_hours || 2));
    const maxHrs = 12;
    const hrRate = Number(p.hourly_rate || 65);
    const hoursSlider = $('hoursSlider');
    if (hoursSlider) {
      hoursSlider.min = String(minHrs);
      hoursSlider.max = String(maxHrs);
    }
    const renderHourlyDurationUI = (pop = false) => {
      const sel = $('durationHours');
      const cur = Math.min(maxHrs, Math.max(minHrs, Number(sel?.value || 3)));
      if (sel) sel.value = String(cur);
      if (hoursSlider) {
        hoursSlider.value = String(cur);
        const pct = maxHrs > minHrs ? ((cur - minHrs) / (maxHrs - minHrs)) * 100 : 0;
        hoursSlider.style.background = `linear-gradient(90deg, #C8A96A 0%, #E3CC9A ${pct}%, rgba(255,255,255,0.12) ${pct}%, rgba(255,255,255,0.12) 100%)`;
      }
      const valEl = $('hoursStepperVal');
      if (valEl) {
        const prevHrs = Number(valEl.dataset.prevHrs || cur);
        valEl.dataset.prevHrs = String(cur);
        valEl.textContent = `${cur} ${cur === 1 ? 'Hour' : 'Hours'}`;
        if (pop) {
          if (window.BlackSlateMotion?.animateDigitRoll) {
            window.BlackSlateMotion.animateDigitRoll(valEl, cur >= prevHrs ? 1 : -1);
          } else if (window.gsap && !prefersReducedMotion()) {
            window.gsap.fromTo(valEl, { scale: 1.12 }, { scale: 1, duration: 0.2, ease: 'back.out(2)', clearProps: 'transform' });
          }
        }
      }
      const priceEl = $('hoursLivePrice');
      if (priceEl) priceEl.textContent = fmtMoney(cur * hrRate);
      if ($('hoursMinusBtn')) $('hoursMinusBtn').disabled = cur <= minHrs;
      if ($('hoursPlusBtn')) $('hoursPlusBtn').disabled = cur >= maxHrs;
    };
    const applyHourlyHours = (nextHrs, pop = false) => {
      const sel = $('durationHours');
      if (!sel) return;
      const clamped = Math.min(maxHrs, Math.max(minHrs, Number(nextHrs) || minHrs));
      sel.value = String(clamped);
      renderHourlyDurationUI(pop);
      refreshEstimate();
      renderAvailabilityIndicator();
    };
    hoursSlider?.addEventListener('input', () => applyHourlyHours(Number(hoursSlider.value), false));
    $('hoursMinusBtn')?.addEventListener('click', () => applyHourlyHours(Number($('durationHours')?.value || 3) - 1, true));
    $('hoursPlusBtn')?.addEventListener('click', () => applyHourlyHours(Number($('durationHours')?.value || 3) + 1, true));
    window.__syncHourlyDurationUI = renderHourlyDurationUI;
    renderHourlyDurationUI(false);

    $('policyCancelText').textContent = s.cancellation_policy;
    $('policyWaitText').textContent = s.wait_time_policy;
    $('policyPayText').textContent = s.payment_policy;
    if ($('hourlyPolicyRate')) $('hourlyPolicyRate').textContent = fmtMoney(p.hourly_rate);
    if ($('hourlyRerouteRate')) $('hourlyRerouteRate').textContent = fmtMoney(p.p2p_per_mile);
    if ($('policyOvertimeRate')) $('policyOvertimeRate').textContent = `${fmtMoney(p.hourly_rate)}/hr`;
    if ($('policyRerouteRate')) $('policyRerouteRate').textContent = `${fmtMoney(p.p2p_per_mile)}/mi`;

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
      syncPartySteppers(maxPax, maxLug);
    };

    let currentMaxPax = 7;
    let currentMaxLug = 6;
    function syncPartySteppers(maxP = currentMaxPax, maxL = currentMaxLug) {
      currentMaxPax = maxP;
      currentMaxLug = maxL;
      const pVal = Math.min(maxP, Math.max(1, Number($('passengers')?.value || 2)));
      const lVal = Math.min(maxL, Math.max(0, Number($('luggage')?.value || 2)));
      if ($('passengers')) $('passengers').value = String(pVal);
      if ($('luggage')) $('luggage').value = String(lVal);
      if ($('paxStepperVal')) $('paxStepperVal').textContent = String(pVal);
      if ($('lugStepperVal')) $('lugStepperVal').textContent = String(lVal);
      if ($('paxMinusBtn')) $('paxMinusBtn').disabled = pVal <= 1;
      if ($('paxPlusBtn')) $('paxPlusBtn').disabled = pVal >= maxP;
      if ($('lugMinusBtn')) $('lugMinusBtn').disabled = lVal <= 0;
      if ($('lugPlusBtn')) $('lugPlusBtn').disabled = lVal >= maxL;
      syncLiveItineraryPreview();
    }
    window.__syncPartySteppers = syncPartySteppers;

    const bumpStepper = (selId, delta, min, getMax) => {
      const el = $(selId);
      if (!el) return;
      const next = Math.min(getMax(), Math.max(min, Number(el.value || min) + delta));
      el.value = String(next);
      syncPartySteppers();
      const valEl = $(selId === 'passengers' ? 'paxStepperVal' : 'lugStepperVal');
      if (valEl) {
        if (window.BlackSlateMotion?.animateDigitRoll) {
          window.BlackSlateMotion.animateDigitRoll(valEl, delta);
        } else if (window.gsap && !prefersReducedMotion()) {
          window.gsap.fromTo(valEl, { scale: 1.22 }, { scale: 1, duration: 0.24, ease: 'back.out(2.2)', clearProps: 'transform' });
        }
      }
    };
    $('paxMinusBtn')?.addEventListener('click', () => bumpStepper('passengers', -1, 1, () => currentMaxPax));
    $('paxPlusBtn')?.addEventListener('click', () => bumpStepper('passengers', 1, 1, () => currentMaxPax));
    $('lugMinusBtn')?.addEventListener('click', () => bumpStepper('luggage', -1, 0, () => currentMaxLug));
    $('lugPlusBtn')?.addEventListener('click', () => bumpStepper('luggage', 1, 0, () => currentMaxLug));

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
    if (window.ScrollTrigger && !prefersReducedMotion()) {
      window.ScrollTrigger.refresh();
    }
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
                <span class="block font-semibold text-white leading-snug break-words">${escapeHtml(title)}</span>
                ${sub ? `<span class="block text-[11px] text-slate-400 leading-snug break-words mt-0.5">${escapeHtml(sub)}</span>` : ''}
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

  // Inline Nashville-Biased Live Autocomplete directly inside Step 1 (#pickupAddress & #dropoffAddress)
  function attachFormAddressAutocomplete(inputId, listId, pinSlot) {
    const input = $(inputId);
    const list = $(listId);
    if (!input || !list) return;
    let timer = null;

    input.addEventListener('input', () => {
      if (input.readOnly) {
        list.classList.add('hidden');
        return;
      }
      clearTimeout(timer);
      const q = input.value.trim();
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
            .map((f) => {
              const p = f.properties || {};
              const title = p.name || [p.housenumber, p.street].filter(Boolean).join(' ') || p.city || 'Location';
              const sub = [p.street && p.name ? `${p.housenumber || ''} ${p.street}`.trim() : null, p.city, p.state]
                .filter(Boolean)
                .join(', ');
              const full = [title, p.city && !title.includes(p.city) ? p.city : null, p.state].filter(Boolean).join(', ');
              const county = p.county || '';
              const [lng, lat] = f.geometry.coordinates;
              return `<button type="button" data-lat="${lat}" data-lng="${lng}" data-full="${escapeHtml(full)}" data-county="${escapeHtml(county)}" class="w-full px-3.5 py-2.5 text-left hover:bg-white/[0.06] transition block">
                <span class="block font-semibold text-white leading-snug break-words">${escapeHtml(title)}</span>
                ${sub ? `<span class="block text-[11px] text-slate-400 leading-snug break-words mt-0.5">${escapeHtml(sub)}</span>` : ''}
              </button>`;
            })
            .join('');
          list.classList.remove('hidden');

          list.querySelectorAll('button').forEach((btn) => {
            btn.addEventListener('click', async () => {
              const lat = Number(btn.dataset.lat);
              const lng = Number(btn.dataset.lng);
              input.value = btn.dataset.full;
              state.pins[pinSlot] = { lat, lng };
              list.classList.add('hidden');
              updatePinBadges();
              syncLiveItineraryPreview();
              if (state.pricingMode === 'flat_zone') {
                await reconcileBnaFlatZoneFromLocation({
                  address: btn.dataset.full,
                  county: btn.dataset.county || '',
                  lat,
                  lng,
                });
              }
              if (state.pricingMode === 'distance' && $('pickupAddress').value.trim() && $('dropoffAddress').value.trim()) {
                await autoSyncP2PDistanceOnTabSwitch();
              } else {
                refreshEstimate();
              }
            });
          });
        } catch {}
      }, 240);
    });

    document.addEventListener('click', (ev) => {
      if (!input.contains(ev.target) && !list.contains(ev.target)) {
        list.classList.add('hidden');
      }
    });
  }

  attachFormAddressAutocomplete('pickupAddress', 'pickupAddressList', 'pickup');
  attachFormAddressAutocomplete('dropoffAddress', 'dropoffAddressList', 'dropoff');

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
        window.__syncFlatZoneCards?.();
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
        clearBnaAutofillIfLeavingFlatZone();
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
        clearBnaAutofillIfLeavingFlatZone();
        const pickup = $('quickPickup').value.trim();
        const hrs = $('quickHours').value;
        if (pickup) $('pickupAddress').value = pickup;
        $('durationHours').value = hrs;
        window.__syncHourlyDurationUI?.(false);
        detailText = `${hrs}-hour private charter · 2025 Black Chevrolet Suburban`;
      }

      setStep(1);
      syncModeVisibility();
      syncBnaAddressLocks();
      await refreshEstimate();

      if (state.lastEstimate) {
        animateFareDisplay($('heroEstPrice'), state.lastEstimate.estimated_total);
        $('heroEstDetail').textContent = detailText;
        const estBar = $('heroEstimateResult');
        estBar.classList.remove('hidden');
        if (window.gsap && !prefersReducedMotion()) {
          window.gsap.fromTo(
            estBar,
            { y: 10, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.38, ease: 'power3.out', clearProps: 'transform,opacity' }
          );
        }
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

  function clearBnaAutofillIfLeavingFlatZone() {
    const BNA_LABEL = 'Nashville International Airport (BNA)';
    const GAYLORD_LABEL = 'Gaylord Opryland Resort, 2800 Opryland Dr, Nashville, TN';
    const isBnaPreset = (v) => v === BNA_LABEL || v === GAYLORD_LABEL;
    const isBnaPin = (p) =>
      p && Math.abs(p.lat - BNA_ANCHOR.lat) < 0.0002 && Math.abs(p.lng - BNA_ANCHOR.lng) < 0.0002;

    if (isBnaPreset($('pickupAddress').value.trim())) $('pickupAddress').value = '';
    if (isBnaPreset($('dropoffAddress').value.trim())) $('dropoffAddress').value = '';
    if (isBnaPin(state.pins.pickup)) state.pins.pickup = null;
    if (isBnaPin(state.pins.dropoff)) state.pins.dropoff = null;
    updatePinBadges();
  }

  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.pricingMode = btn.dataset.mode;
      if (state.pricingMode !== 'flat_zone') clearBnaAutofillIfLeavingFlatZone();
      syncModeVisibility();
      syncBnaAddressLocks();
      if (state.pricingMode === 'distance') {
        await refreshEstimate();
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
    const mapBtn = document.querySelector('.open-map-btn');
    const styleWrap = $('airportPickupStyleWrap') || $('airportPickupStyle')?.closest('.space-y-1\\.5');
    const zone = (state.config?.flat_zones || []).find((z) => Number(z.id) === Number(state.flatZoneId));

    // Reset lock styling first (keep the single Pin on Map button always visible!)
    [pickup, dropoff].forEach((el) => {
      el.readOnly = false;
      el.classList.remove('opacity-70', 'cursor-not-allowed', 'bg-obsidian/80');
    });
    if (mapBtn) {
      mapBtn.classList.remove('hidden');
      mapBtn.dataset.openMap = 'pickup';
    }

    if (!isFlat) {
      pickup.placeholder = 'e.g., 807 Clark Pl, Nashville or Hotel';
      dropoff.placeholder = 'e.g., Franklin, TN or Destination Address';
      syncRouteNodeIcons();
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
      // Smart target: open Map directly on Drop-off since Pickup is locked to BNA
      if (mapBtn) mapBtn.dataset.openMap = 'dropoff';

      dropoff.placeholder = zoneHint;
      if (dropoff.value === BNA_LABEL) dropoff.value = '';
      if (isGaylord && !dropoff.value.trim()) dropoff.value = gaylordPreset;
      styleWrap?.classList.remove('hidden');
    } else {
      dropoff.value = BNA_LABEL;
      dropoff.readOnly = true;
      dropoff.classList.add('opacity-70', 'cursor-not-allowed', 'bg-obsidian/80');
      state.pins.dropoff = { lat: BNA_ANCHOR.lat, lng: BNA_ANCHOR.lng };
      // Smart target: open Map directly on Pickup since Drop-off is locked to BNA
      if (mapBtn) mapBtn.dataset.openMap = 'pickup';

      pickup.placeholder = zoneHint;
      if (pickup.value === BNA_LABEL) pickup.value = '';
      if (isGaylord && !pickup.value.trim()) pickup.value = gaylordPreset;
      styleWrap?.classList.add('hidden');
    }

    updatePinBadges();
    syncLiveItineraryPreview();

    const dirBadge = $('bnaDirectionBadge');
    if (dirBadge) {
      dirBadge.textContent =
        state.bnaDirection === 'arriving' ? 'BNA → Destination' : 'Destination → BNA';
    }
    syncRouteNodeIcons();

    // Keep Leaflet map lock state synced if map was already opened
    if (mapInstance) {
      syncMapBnaLockedState();
    }
  }

  const ROUTE_NODE_SVGS = {
    plane:
      '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>',
    origin:
      '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r="8" stroke-opacity="0.45"/></svg>',
    pin:
      '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>',
  };

  function syncRouteNodeIcons() {
    const originNode = $('routeOriginNode');
    const destNode = $('routeDestNode');
    const flowTag = $('routeFlowTag');
    const isFlat = state.pricingMode === 'flat_zone';

    if (originNode) {
      originNode.innerHTML = isFlat && state.bnaDirection === 'arriving' ? ROUTE_NODE_SVGS.plane : ROUTE_NODE_SVGS.origin;
    }
    if (destNode) {
      destNode.innerHTML = isFlat && state.bnaDirection === 'departing' ? ROUTE_NODE_SVGS.plane : ROUTE_NODE_SVGS.pin;
    }
    if (flowTag) {
      if (isFlat) {
        flowTag.textContent = state.bnaDirection === 'arriving' ? 'BNA → Dest' : 'Pickup → BNA';
      } else if (state.pricingMode === 'hourly') {
        flowTag.textContent = 'As-Directed';
      } else {
        flowTag.textContent = 'A → B';
      }
    }
  }

  function animateRouteSwap() {
    if (prefersReducedMotion()) return;
    const pField = $('routePickupField');
    const dField = $('routeDropoffField');
    const arrow = $('routeFlowArrow');
    const pulse = $('routeRailPulse');
    const oNode = $('routeOriginNode');
    const dNode = $('routeDestNode');

    if (window.gsap) {
      if (pField) {
        window.gsap.fromTo(
          pField,
          { y: 24, opacity: 0.35 },
          { y: 0, opacity: 1, duration: 0.38, ease: 'power3.out', clearProps: 'transform,opacity' }
        );
      }
      if (dField) {
        window.gsap.fromTo(
          dField,
          { y: -24, opacity: 0.35 },
          { y: 0, opacity: 1, duration: 0.38, ease: 'power3.out', clearProps: 'transform,opacity' }
        );
      }
    } else {
      [
        [pField, 'bs-route-slide-from-down'],
        [dField, 'bs-route-slide-from-up'],
      ].forEach(([el, cls]) => {
        if (!el) return;
        el.classList.remove(cls);
        void el.offsetWidth;
        el.classList.add(cls);
      });
    }

    [
      [arrow, 'bs-route-arrow-nudge'],
      [pulse, 'bs-route-pulse-run'],
      [oNode, 'bs-route-node-pop'],
      [dNode, 'bs-route-node-pop'],
    ].forEach(([el, cls]) => {
      if (!el) return;
      el.classList.remove(cls);
      void el.offsetWidth;
      el.classList.add(cls);
    });
  }

  function applyBnaDirectionAutofill() {
    syncBnaAddressLocks();
  }

  const GAYLORD_ANCHOR = { lat: 36.2116, lng: -86.6943 };

  function matchFlatZoneForLocation({ address = '', county = '', lat = null, lng = null }) {
    const zones = state.config?.flat_zones || [];
    if (!zones.length) return { zone: null, outsideFlatCounties: false };
    const t = `${address} ${county}`.toLowerCase();

    // 1. Check Gaylord Opryland Resort first (exact name or within 1.0 mi of resort)
    const nearGaylord =
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      airMilesBetween(GAYLORD_ANCHOR, { lat, lng }) <= 1.0;
    if (nearGaylord || /(gaylord|opryland|2800 opryland)/i.test(t)) {
      const gz = zones.find((z) => /gaylord|opryland/i.test(z.name + ' ' + z.origin_label));
      if (gz) return { zone: gz, outsideFlatCounties: false };
    }

    // 2. Check >75 air miles from BNA -> definitely outside flat airport zones (switch to P2P)
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      airMilesBetween(BNA_ANCHOR, { lat, lng }) > MAX_BNA_FLAT_MILES
    ) {
      return { zone: null, outsideFlatCounties: true };
    }

    // 3. Explicit county match (authoritative from Nominatim / Photon)
    const c = String(county || '').toLowerCase();
    if (c) {
      if (/williamson/.test(c)) {
        return {
          zone: zones.find((z) => /williamson/i.test(z.name + ' ' + z.origin_label)) || null,
          outsideFlatCounties: false,
        };
      }
      if (/sumner/.test(c)) {
        return {
          zone: zones.find((z) => /sumner/i.test(z.name + ' ' + z.origin_label)) || null,
          outsideFlatCounties: false,
        };
      }
      if (/davidson/.test(c)) {
        return {
          zone: zones.find((z) => /davidson/i.test(z.name + ' ' + z.origin_label)) || null,
          outsideFlatCounties: false,
        };
      }
      // County is explicitly known and NOT one of the 3 covered BNA counties (e.g., Rutherford, Wilson, Montgomery)
      return { zone: null, outsideFlatCounties: true };
    }

    // 4. Fallback city/keyword match when county metadata is unavailable
    if (/(franklin|brentwood|spring hill|thompson.?s station|nolensville|fairview|williamson)/i.test(t)) {
      return {
        zone: zones.find((z) => /williamson/i.test(z.name + ' ' + z.origin_label)) || null,
        outsideFlatCounties: false,
      };
    }
    if (/(hendersonville|gallatin|goodlettsville|white house|portland|millersville|sumner)/i.test(t)) {
      return {
        zone: zones.find((z) => /sumner/i.test(z.name + ' ' + z.origin_label)) || null,
        outsideFlatCounties: false,
      };
    }
    if (/(murfreesboro|smyrna|la vergne|mt\.?\s*juliet|mount juliet|lebanon|clarksville|columbia|knoxville|chattanooga|memphis|bowling green|huntsville|rutherford|wilson county|montgomery county)/i.test(t)) {
      return { zone: null, outsideFlatCounties: true };
    }
    if (/(nashville|davidson|bellevue|hermitage|antioch|madison|donelson|inglewood|charlotte park|belle meade|berry hill|oak hill|forest hills|old hickory|joelton|germantown|east nashville|music row|gulch|broadway|midtown|vanderbilt|sobro)/i.test(t)) {
      return {
        zone: zones.find((z) => /davidson/i.test(z.name + ' ' + z.origin_label)) || null,
        outsideFlatCounties: false,
      };
    }

    // If current zone is Gaylord but user typed/pinned a non-Gaylord address, default up to Davidson County
    const current = zones.find((z) => Number(z.id) === Number(state.flatZoneId));
    if (current && /gaylord|opryland/i.test(current.name + ' ' + current.origin_label)) {
      return {
        zone: zones.find((z) => /davidson/i.test(z.name + ' ' + z.origin_label)) || null,
        outsideFlatCounties: false,
      };
    }
    return { zone: null, outsideFlatCounties: false };
  }

  function detectBnaZoneMismatch(addressText) {
    if (state.pricingMode !== 'flat_zone') return null;
    const zones = state.config?.flat_zones || [];
    const current = zones.find((z) => Number(z.id) === Number(state.flatZoneId));
    if (!current) return null;
    const { zone } = matchFlatZoneForLocation({ address: addressText });
    if (zone && Number(zone.id) !== Number(current.id)) {
      return zone;
    }
    return null;
  }

  async function reconcileBnaFlatZoneFromLocation({ address = '', county = '', lat = null, lng = null }) {
    if (state.pricingMode !== 'flat_zone') return { action: 'none' };
    const { zone, outsideFlatCounties } = matchFlatZoneForLocation({ address, county, lat, lng });

    // Outside the 4 flat BNA zones -> automatically switch to Point-to-Point so pricing is 100% accurate
    if (outsideFlatCounties) {
      state.pricingMode = 'distance';
      syncModeVisibility();
      syncBnaAddressLocks();
      if (mapInstance) syncMapBnaLockedState();
      await autoSyncP2PDistanceOnTabSwitch();
      return {
        action: 'switched_to_p2p',
        note: 'Outside flat BNA county zones — switched to Point-to-Point pricing',
      };
    }

    if (zone && Number(zone.id) !== Number(state.flatZoneId)) {
      state.flatZoneId = Number(zone.id);
      if ($('flatZoneSelect')) $('flatZoneSelect').value = String(zone.id);
      window.BlackSlateUI?.syncSelects?.();
      window.__syncFlatZoneCards?.();
      await refreshEstimate();
      return {
        action: 'updated_zone',
        zone,
        note: `Updated to ${zone.name} (${fmtMoney(zone.flat_rate)} flat)`,
      };
    }

    const currentZone = (state.config?.flat_zones || []).find((z) => Number(z.id) === Number(state.flatZoneId));
    if (zone && currentZone && Number(zone.id) === Number(currentZone.id)) {
      const zoneArea = String(currentZone.name || '').replace(/\s*↔\s*BNA/i, '').trim() || currentZone.origin_label;
      return {
        action: 'matched_zone',
        zone: currentZone,
        note: `✓ Inside ${zoneArea} — flat ${fmtMoney(currentZone.flat_rate)} rate applies`,
      };
    }
    return { action: 'none' };
  }

  $('flatZoneSelect').addEventListener('change', () => {
    const nextZoneId = Number($('flatZoneSelect').value);
    const nextZone = (state.config?.flat_zones || []).find((z) => Number(z.id) === nextZoneId);
    state.flatZoneId = nextZoneId;

    // Clear stale or mismatched non-BNA address/pin whenever switching flat BNA zone presets
    if (state.pricingMode === 'flat_zone' && nextZone) {
      const isArriving = state.bnaDirection === 'arriving';
      const nonBnaInput = $(isArriving ? 'dropoffAddress' : 'pickupAddress');
      const pinKey = isArriving ? 'dropoff' : 'pickup';
      const isNextGaylord = /gaylord|opryland/i.test(nextZone.name + ' ' + nextZone.origin_label);
      const gaylordPreset = 'Gaylord Opryland Resort, 2800 Opryland Dr, Nashville, TN';

      if (nonBnaInput) {
        if (isNextGaylord) {
          nonBnaInput.value = gaylordPreset;
          state.pins[pinKey] = { lat: GAYLORD_ANCHOR.lat, lng: GAYLORD_ANCHOR.lng };
        } else {
          const curVal = nonBnaInput.value.trim();
          const curPin = state.pins[pinKey];
          const isOldGaylord = /gaylord|opryland|2800 opryland/i.test(curVal);
          const match = curVal ? matchFlatZoneForLocation({ address: curVal, lat: curPin?.lat ?? null, lng: curPin?.lng ?? null }) : null;
          if (isOldGaylord || (match?.zone && Number(match.zone.id) !== nextZoneId) || match?.outsideFlatCounties) {
            nonBnaInput.value = '';
            state.pins[pinKey] = null;
          }
        }
      }
      if (mapInstance) {
        if (pickupMarker) { mapInstance.removeLayer(pickupMarker); pickupMarker = null; }
        if (dropoffMarker) { mapInstance.removeLayer(dropoffMarker); dropoffMarker = null; }
        if (routePolyline) { mapInstance.removeLayer(routePolyline); routePolyline = null; }
      }
    }

    window.__syncFlatZoneCards?.();
    syncBnaAddressLocks();
    updatePinBadges();
    syncLiveItineraryPreview();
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
      const outMs = wallToMs($('pickupDatetime').value);
      if (Number.isFinite(outMs)) {
        const ret = findNextOpenSlot(new Date(outMs + 24 * 60 * 60 * 1000), getEstimatedTripDurationMs());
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

    // Check BNA flat zone county mismatch or outside-county P2P handoff first
    if (state.pricingMode === 'flat_zone') {
      const nonBnaAddr = state.bnaDirection === 'arriving' ? dText : pText;
      const nonBnaPin = state.bnaDirection === 'arriving' ? state.pins.dropoff : state.pins.pickup;
      const rec = await reconcileBnaFlatZoneFromLocation({
        address: nonBnaAddr,
        lat: nonBnaPin?.lat ?? null,
        lng: nonBnaPin?.lng ?? null,
      });
      if (rec?.action === 'switched_to_p2p') {
        err.textContent = `"${nonBnaAddr}" is outside our flat BNA airport county zones — switched automatically to Point-to-Point pricing. Review your updated fare and click Continue again to confirm.`;
        err.classList.remove('hidden');
        return false;
      }
      if (rec?.action === 'updated_zone' && rec.zone) {
        err.textContent = `Updated your flat airport zone to ${rec.zone.name} (${fmtMoney(rec.zone.flat_rate)}) to match "${nonBnaAddr}". Click Continue again to confirm.`;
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
            window.__syncHourlyDurationUI?.(true);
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
    const errEl = $('step1Error');
    if (errEl) errEl.classList.add('hidden');
    if (!origin || !destination) {
      if (errEl) {
        errEl.textContent = 'Please enter both Pickup and Drop-off addresses first.';
        errEl.classList.remove('hidden');
      }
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
      } else if (errEl) {
        errEl.textContent = data.error || 'Could not calculate road distance automatically.';
        errEl.classList.remove('hidden');
      }
    } catch {
      if (errEl) {
        errEl.textContent = 'Could not reach the distance service. Please try again or enter estimated miles.';
        errEl.classList.remove('hidden');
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
      focusInvalidField($('customerEmail'));
      return;
    }
    if (cPhone.replace(/\D/g, '').length < 10) {
      errEl.textContent = 'Please enter a valid 10-digit mobile number for SMS dispatch alerts.';
      errEl.classList.remove('hidden');
      focusInvalidField($('customerPhone'));
      return;
    }

    const pickupVal = $('pickupDatetime').value;
    const pickupIso = pickupVal ? wallToIso(pickupVal) : '';
    const isRoundTrip = Boolean($('roundTripCheck')?.checked && state.pricingMode !== 'hourly');
    const returnVal = $('returnDatetime')?.value || '';
    const returnIso = isRoundTrip && returnVal ? wallToIso(returnVal) : null;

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
      if ($('confTrackLink')) {
        $('confTrackLink').href = `/track?ref=${encodeURIComponent(b.reference_code)}`;
      }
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
      if ($('confReturnReceiptLink')) {
        if (b.return_leg?.receipt_url) {
          $('confReturnReceiptLink').href = b.return_leg.receipt_url;
          $('confReturnReceiptLink').classList.remove('hidden');
        } else {
          $('confReturnReceiptLink').classList.add('hidden');
        }
      }

      const fmtConfCt = (iso) =>
        (window.BlackSlateUI?.formatNashville(iso, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        }) || new Date(iso).toLocaleString()) + ' CT';
      const outCtStr = fmtConfCt(b.pickup_datetime);
      const retCtStr = b.return_leg ? fmtConfCt(b.return_leg.pickup_datetime) : null;
      const pubPhone = state.config?.settings?.public_phone || '(615) 440-6254';

      const shareText = [
        `BlackSlate Transportation Reservation (${b.reference_code})`,
        `Pickup: ${outCtStr}`,
        b.return_leg ? `Return (${b.return_leg.reference_code}): ${retCtStr}` : null,
        `Vehicle: ${b.vehicle_name}`,
        `Est. Total: ${fmtMoney(b.estimated_total)} (Pay In-Person)`,
        `Dispatch: ${pubPhone}`,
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
          <p class="text-[11px] uppercase text-slate-400">Outbound Pickup (Nashville CT)</p>
          <p class="font-semibold text-white mt-0.5">${escapeHtml(outCtStr)}</p>
          ${b.return_leg ? `<p class="text-xs text-gold-light mt-1">Return: ${escapeHtml(retCtStr)}</p>` : ''}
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
          <p class="font-medium text-emerald-400 mt-0.5">Email/.ics: ${escapeHtml(b.dispatch.emailStatus)} · Driver SMS: ${escapeHtml(b.dispatch.smsStatus)}</p>
        </div>`;

      saveRiderProfile(cName, cEmail, cPhone);
      $('bookingForm').classList.add('hidden');
      const confCard = $('bookingConfirmation');
      confCard.classList.remove('hidden');
      confCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (window.gsap && !prefersReducedMotion()) {
        window.gsap.fromTo(
          confCard,
          { y: 20, opacity: 0, scale: 0.985 },
          { y: 0, opacity: 1, scale: 1, duration: 0.55, ease: 'power3.out', clearProps: 'transform,opacity' }
        );
        window.gsap.fromTo(
          confCard.querySelectorAll('#confDetails > div'),
          { y: 12, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.45, stagger: 0.06, delay: 0.12, ease: 'power2.out', clearProps: 'transform,opacity' }
        );
      }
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
    window.__syncFlatZoneCards?.();
    window.__syncHourlyDurationUI?.(false);
    window.__syncPartySteppers?.();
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

  function getLockedBnaPinSlot() {
    if (state.pricingMode !== 'flat_zone') return null;
    return state.bnaDirection === 'arriving' ? 'pickup' : 'dropoff';
  }

  function syncMapBnaLockedState() {
    const lockedSlot = getLockedBnaPinSlot();
    const pBtn = $('mapTargetPickup');
    const dBtn = $('mapTargetDropoff');
    const pSpan = pBtn?.querySelector('span');
    const dSpan = dBtn?.querySelector('span');

    if (pBtn) pBtn.disabled = lockedSlot === 'pickup';
    if (dBtn) dBtn.disabled = lockedSlot === 'dropoff';
    if (pSpan) pSpan.textContent = lockedSlot === 'pickup' ? 'BNA (Locked)' : 'Pickup';
    if (dSpan) dSpan.textContent = lockedSlot === 'dropoff' ? 'BNA (Locked)' : 'Drop-off';

    // Ensure Leaflet markers reflect locked/draggable state cleanly
    if (mapInstance) {
      if (pickupMarker) {
        if (lockedSlot === 'pickup') {
          pickupMarker.setLatLng([BNA_ANCHOR.lat, BNA_ANCHOR.lng]);
          pickupMarker.dragging?.disable();
          pickupMarker.setIcon(makePinIcon('#C8A96A', 'BNA (LOCKED)'));
        } else {
          pickupMarker.dragging?.enable();
          pickupMarker.setIcon(makePinIcon('#C8A96A', 'PICKUP'));
        }
      }
      if (dropoffMarker) {
        if (lockedSlot === 'dropoff') {
          dropoffMarker.setLatLng([BNA_ANCHOR.lat, BNA_ANCHOR.lng]);
          dropoffMarker.dragging?.disable();
          dropoffMarker.setIcon(makePinIcon('#34D399', 'BNA (LOCKED)'));
        } else {
          dropoffMarker.dragging?.enable();
          dropoffMarker.setIcon(makePinIcon('#34D399', 'DROP-OFF'));
        }
      }
    }

    if (lockedSlot === 'pickup' && activePinTarget === 'pickup') {
      setMapTarget('dropoff');
    } else if (lockedSlot === 'dropoff' && activePinTarget === 'dropoff') {
      setMapTarget('pickup');
    } else {
      setMapTarget(activePinTarget);
    }
  }

  function setMapTarget(target) {
    const lockedSlot = getLockedBnaPinSlot();
    const effectiveTarget = lockedSlot && target === lockedSlot
      ? (lockedSlot === 'pickup' ? 'dropoff' : 'pickup')
      : target;
    activePinTarget = effectiveTarget;
    const pBtn = $('mapTargetPickup');
    const dBtn = $('mapTargetDropoff');
    const pLocked = lockedSlot === 'pickup';
    const dLocked = lockedSlot === 'dropoff';

    if (pBtn) pBtn.disabled = pLocked;
    if (dBtn) dBtn.disabled = dLocked;

    if (effectiveTarget === 'pickup') {
      pBtn.className = 'px-3.5 sm:px-4 py-1.5 rounded-full bg-gold text-[#090B10] font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap';
      dBtn.className = dLocked
        ? 'px-3.5 sm:px-4 py-1.5 rounded-full text-slate-500 opacity-65 cursor-not-allowed font-medium inline-flex items-center gap-1.5 whitespace-nowrap'
        : 'px-3.5 sm:px-4 py-1.5 rounded-full text-slate-300 hover:text-white font-medium inline-flex items-center gap-1.5 transition whitespace-nowrap';
      $('mapStatusPill').textContent = dLocked
        ? 'BNA Drop-off is locked · Tap map to pin your Pickup address'
        : 'Tap anywhere on the map to drop your Pickup pin';
    } else {
      dBtn.className = 'px-3.5 sm:px-4 py-1.5 rounded-full bg-emerald-400 text-[#090B10] font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap';
      pBtn.className = pLocked
        ? 'px-3.5 sm:px-4 py-1.5 rounded-full text-slate-500 opacity-65 cursor-not-allowed font-medium inline-flex items-center gap-1.5 whitespace-nowrap'
        : 'px-3.5 sm:px-4 py-1.5 rounded-full text-slate-300 hover:text-white font-medium inline-flex items-center gap-1.5 transition whitespace-nowrap';
      $('mapStatusPill').textContent = pLocked
        ? 'BNA Pickup is locked · Tap map to pin your Drop-off address'
        : 'Tap anywhere on the map to drop your Drop-off pin';
    }
  }

  async function reverseGeocodeDetails(lat, lng) {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`,
        { headers: { Accept: 'application/json' } }
      );
      if (!res.ok) return { label: `${lat.toFixed(5)}, ${lng.toFixed(5)}`, county: '', city: '', state: '' };
      const data = await res.json();
      const addrObj = data.address || {};
      const city = addrObj.city || addrObj.town || addrObj.village || addrObj.suburb || '';
      const county = addrObj.county || '';
      const stateName = addrObj.state || '';
      const stateCode = /tennessee/i.test(stateName)
        ? 'TN'
        : /kentucky/i.test(stateName)
        ? 'KY'
        : /alabama/i.test(stateName)
        ? 'AL'
        : /georgia/i.test(stateName)
        ? 'GA'
        : /indiana/i.test(stateName)
        ? 'IN'
        : '';

      // Build clean street + city label so riders can immediately verify which city/county they pinned
      const parts = data.display_name ? data.display_name.split(',').map((s) => s.trim()).filter(Boolean) : [];
      const streetParts = [];
      if (addrObj.house_number && addrObj.road) {
        streetParts.push(`${addrObj.house_number} ${addrObj.road}`);
      } else if (parts.length) {
        streetParts.push(...parts.slice(0, 2));
      }
      if (city && !streetParts.some((s) => s.toLowerCase().includes(city.toLowerCase()))) {
        streetParts.push(city);
      }
      if (stateCode && !streetParts.some((s) => s === stateCode || s.toLowerCase().includes(stateName.toLowerCase()))) {
        streetParts.push(stateCode);
      }
      const label = streetParts.length
        ? streetParts.join(', ')
        : parts.slice(0, 3).join(', ') || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      return {
        label,
        county,
        city,
        state: stateName,
      };
    } catch {
      return { label: `${lat.toFixed(5)}, ${lng.toFixed(5)}`, county: '', city: '', state: '' };
    }
  }

  async function reverseGeocode(lat, lng) {
    const info = await reverseGeocodeDetails(lat, lng);
    return info.label;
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
    const dist = airMilesBetween(NASHVILLE_ANCHOR, pin);
    if (dist > MAX_SERVICE_MILES) {
      return `${label} pin is outside our Nashville 6-hour service area (~${MAX_SERVICE_MILES} miles). Please pin a location within our service region.`;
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

  async function placePin(target, lat, lng, knownAddress, opts = {}) {
    const lockedSlot = getLockedBnaPinSlot();
    if (lockedSlot && target === lockedSlot && !opts.allowLockedSync) {
      // Never allow overwriting the locked BNA airport endpoint inside BNA Airport mode
      const editableTarget = lockedSlot === 'pickup' ? 'dropoff' : 'pickup';
      setMapTarget(editableTarget);
      if ($('mapStatusPill')) {
        $('mapStatusPill').textContent = `BNA ${lockedSlot === 'pickup' ? 'Pickup' : 'Drop-off'} is locked · Tap Swap in Trip Route to flip`;
      }
      return;
    }

    const areaErr = checkPinServiceArea({ lat, lng }, target === 'pickup' ? 'Pickup' : 'Drop-off');
    if (areaErr) {
      $('mapStatusPill').textContent = 'Outside Nashville 6-hour service area';
      $('mapRouteSummary').innerHTML = `<p class="text-red-300 font-medium">${escapeHtml(areaErr)}</p>`;
      return;
    }

    state.pins[target] = { lat, lng };
    const isPickup = target === 'pickup';
    const isThisLocked = lockedSlot === target;
    const markerLabel = isThisLocked ? 'BNA (LOCKED)' : isPickup ? 'PICKUP' : 'DROP-OFF';
    const existing = isPickup ? pickupMarker : dropoffMarker;
    if (existing) {
      existing.setLatLng([lat, lng]);
      existing.setIcon(makePinIcon(isPickup ? '#C8A96A' : '#34D399', markerLabel));
      if (isThisLocked) existing.dragging?.disable();
      else existing.dragging?.enable();
    } else {
      const m = L.marker([lat, lng], {
        draggable: !isThisLocked,
        icon: makePinIcon(isPickup ? '#C8A96A' : '#34D399', markerLabel),
      }).addTo(mapInstance);
      m.on('dragend', async () => {
        if (getLockedBnaPinSlot() === target) {
          m.setLatLng([BNA_ANCHOR.lat, BNA_ANCHOR.lng]);
          return;
        }
        const pos = m.getLatLng();
        await placePin(target, pos.lat, pos.lng, null, { autoAdvance: false });
      });
      if (isPickup) pickupMarker = m;
      else dropoffMarker = m;
    }

    // Auto-advance from Pickup -> Drop-off immediately when Drop-off is not locked to BNA
    const canAdvanceToDropoff =
      isPickup &&
      opts.autoAdvance !== false &&
      lockedSlot !== 'dropoff' &&
      !isThisLocked;
    if (canAdvanceToDropoff) {
      setMapTarget('dropoff');
      if ($('mapStatusPill')) {
        $('mapStatusPill').textContent = state.pins.dropoff
          ? 'Both pins set ✓ — Drag pins to adjust or tap Confirm'
          : 'Pickup pinned ✓ — Now tap map to drop your Drop-off pin';
      }
      if ($('mapSearchInput')) $('mapSearchInput').value = '';
    } else if (state.pins.pickup && state.pins.dropoff && $('mapStatusPill')) {
      $('mapStatusPill').textContent = 'Both pins set ✓ — Drag pins to adjust or tap Confirm';
    }

    updatePinBadges();
    let geoInfo = { label: knownAddress || '', county: opts.county || '' };
    if (!isThisLocked) {
      if (!knownAddress || (state.pricingMode === 'flat_zone' && !opts.county)) {
        const rev = await reverseGeocodeDetails(lat, lng);
        geoInfo = {
          label: knownAddress || rev.label,
          county: opts.county || rev.county || '',
        };
      }
      if (geoInfo.label) {
        if (isPickup) $('pickupAddress').value = geoInfo.label;
        else $('dropoffAddress').value = geoInfo.label;
      }
    }
    syncModalAddressReadouts();
    syncLiveItineraryPreview();

    let zoneNotice = '';
    if (!isThisLocked && state.pricingMode === 'flat_zone') {
      const rec = await reconcileBnaFlatZoneFromLocation({
        address: geoInfo.label,
        county: geoInfo.county,
        lat,
        lng,
      });
      if (rec?.note) {
        zoneNotice = rec.note;
        if ($('mapStatusPill')) $('mapStatusPill').textContent = zoneNotice;
        const badgeEl = $(isPickup ? 'pickupPinBadge' : 'dropoffPinBadge');
        if (badgeEl && !badgeEl.classList.contains('hidden')) {
          badgeEl.textContent = `${rec.note} (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
        }
      }
    }

    await updatePinnedRoute();
    if (zoneNotice && $('mapRouteSummary')) {
      $('mapRouteSummary').innerHTML += `<p class="text-[11px] text-emerald-300 mt-0.5">${escapeHtml(zoneNotice)}</p>`;
    }
  }

  function openMapModal(target) {
    $('mapModal').classList.remove('hidden');
    const lockedSlot = getLockedBnaPinSlot();
    const initialTarget =
      lockedSlot === 'pickup'
        ? 'dropoff'
        : lockedSlot === 'dropoff'
        ? 'pickup'
        : state.pins.pickup && !state.pins.dropoff
        ? 'dropoff'
        : target || 'pickup';
    syncMapBnaLockedState();
    setMapTarget(initialTarget);
    if (state.pins.pickup && state.pins.dropoff && $('mapStatusPill')) {
      $('mapStatusPill').textContent = lockedSlot
        ? `BNA ${lockedSlot === 'pickup' ? 'Pickup' : 'Drop-off'} locked · Drag pin or tap map to adjust`
        : 'Both pins set ✓ — Drag pins to adjust or tap Confirm';
    }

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
      if (state.pins.pickup) {
        await placePin('pickup', state.pins.pickup.lat, state.pins.pickup.lng, $('pickupAddress').value.trim(), {
          autoAdvance: false,
          allowLockedSync: true,
        });
      }
      if (state.pins.dropoff) {
        await placePin('dropoff', state.pins.dropoff.lat, state.pins.dropoff.lng, $('dropoffAddress').value.trim(), {
          autoAdvance: false,
          allowLockedSync: true,
        });
      }
      syncMapBnaLockedState();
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
            const county = p.county || '';
            const [lng, lat] = f.geometry.coordinates;
            return `<button type="button" data-lat="${lat}" data-lng="${lng}" data-full="${escapeHtml(full)}" data-county="${escapeHtml(county)}" class="w-full px-3.5 py-2.5 text-left hover:bg-white/10 transition block">
              <span class="block font-semibold text-white leading-snug break-words">${escapeHtml(title)}</span>
              <span class="block text-[11px] text-slate-400 leading-snug break-words mt-0.5">${escapeHtml(full)}</span>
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
              await placePin(activePinTarget, lat, lng, btn.dataset.full, { county: btn.dataset.county || '' });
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
    const lockedSlot = getLockedBnaPinSlot();
    if (lockedSlot !== 'pickup') {
      state.pins.pickup = null;
      if (pickupMarker) { mapInstance.removeLayer(pickupMarker); pickupMarker = null; }
    }
    if (lockedSlot !== 'dropoff') {
      state.pins.dropoff = null;
      if (dropoffMarker) { mapInstance.removeLayer(dropoffMarker); dropoffMarker = null; }
    }
    if (routePolyline) { mapInstance.removeLayer(routePolyline); routePolyline = null; }
    setMapTarget(lockedSlot === 'pickup' ? 'dropoff' : 'pickup');
    updatePinBadges();
    syncModalAddressReadouts();
    updatePinnedRoute();
  });

  document.querySelectorAll('.map-jump').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [lat, lng] = btn.dataset.jump.split(',').map(Number);
      mapInstance?.setView([lat, lng], 14);
      // In BNA Airport mode, BNA is already pinned to the locked slot; avoid dropping a duplicate BNA-to-BNA pin
      const isBnaJump = airMilesBetween(BNA_ANCHOR, { lat, lng }) < 0.5;
      if (getLockedBnaPinSlot() && isBnaJump) {
        if ($('mapStatusPill')) $('mapStatusPill').textContent = 'BNA Airport is already set — tap your destination on the map';
        return;
      }
      placePin(activePinTarget, lat, lng);
    });
  });

  $('useMyLocationBtn')?.addEventListener('click', () => {
    if (!navigator.geolocation) {
      if ($('mapStatusPill')) $('mapStatusPill').textContent = 'GPS unavailable on this device — tap map instead';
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
      () => {
        if ($('mapStatusPill')) $('mapStatusPill').textContent = 'Location permission declined — tap directly on map';
      }
    );
  });

  // =========================================================================
  // EXECUTIVE DATE & TIME PICKER MODAL (2-Tap Clock Grid: AM/PM + 1-12 + Min)
  // =========================================================================
  const dtState = {
    target: 'pickup', // 'pickup' | 'return'
    viewYear: new Date().getFullYear(),
    viewMonth: new Date().getMonth(),
    selectedDate: null, // Date (local midnight)
    selectedSlotIso: null, // 'YYYY-MM-DDTHH:MM'
    meridiem: 'AM', // 'AM' | 'PM'
    selectedHour12: 9, // 1..12
    selectedMinute: 0, // 0 | 15 | 30 | 45
  };

  function to24Hour(hour12, meridiem) {
    const h = Number(hour12) % 12;
    return meridiem === 'PM' ? h + 12 : h;
  }

  function from24Hour(h24) {
    return {
      meridiem: h24 >= 12 ? 'PM' : 'AM',
      hour12: h24 % 12 === 0 ? 12 : h24 % 12,
    };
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
    for (let idx = 0; idx < 96; idx++) {
      const h = Math.floor(idx / 4);
      const m = (idx % 4) * 15;
      const slotMs = window.BlackSlateUI?.nashvillePartsToMs
        ? window.BlackSlateUI.nashvillePartsToMs(year, month + 1, day, h, m)
        : new Date(year, month, day, h, m, 0, 0).getTime();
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
    const nowWall = toLocalDatetimeInputValue(new Date());
    const mNow = nowWall.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const todayStr = mNow ? `${Number(mNow[1])}-${Number(mNow[2]) - 1}-${Number(mNow[3])}` : '';
    const selStr = selectedDate
      ? `${selectedDate.getFullYear()}-${selectedDate.getMonth()}-${selectedDate.getDate()}`
      : '';

    let html = '';
    for (let i = 0; i < startDow; i++) {
      html += '<div></div>';
    }

    // Pure Apple iOS Frameless Calendar (Zero Day Boxes — Gold Circle on Selected Date)
    for (let day = 1; day <= daysInMonth; day++) {
      const { openCount, bookedCount } = getDayAvailabilitySummary(viewYear, viewMonth, day, minAllowedMs, durMs);
      const dayKey = `${viewYear}-${viewMonth}-${day}`;
      const isSelected = dayKey === selStr;
      const isToday = dayKey === todayStr;
      const isDisabled = openCount === 0;

      if (isDisabled) {
        html += `<div class="flex items-center justify-center h-9"><span title="${bookedCount > 0 ? 'Fully booked' : 'Unavailable'}" class="w-8 h-8 rounded-full text-slate-700 text-xs font-medium line-through flex items-center justify-center select-none">${day}</span></div>`;
      } else {
        const cls = isSelected
          ? 'bg-gold text-obsidian font-bold shadow-md shadow-gold/30'
          : isToday
          ? 'text-gold-light font-semibold hover:bg-white/[0.08]'
          : 'text-slate-200 hover:bg-white/[0.08] hover:text-white font-medium';
        const dot = bookedCount > 0
          ? `<span class="w-1 h-1 rounded-full ${isSelected ? 'bg-obsidian/70' : 'bg-gold/80'} -mt-0.5"></span>`
          : '';
        html += `<div class="flex items-center justify-center h-9"><button type="button" data-dt-day="${day}" class="dt-day-btn w-9 h-9 rounded-full text-xs tabular-nums transition flex flex-col items-center justify-center ${cls}"><span>${day}</span>${dot}</button></div>`;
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

  const WHEEL_ITEM_H = 44;
  const WHEEL_HOURS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const WHEEL_MINUTES = [0, 15, 30, 45];
  const WHEEL_MERIDIEMS = ['AM', 'PM'];
  let wheelSyncing = false;
  let wheelBound = false;

  function scrollWheelToIndex(el, idx, smooth = false) {
    if (!el) return;
    const targetTop = Math.max(0, idx) * WHEEL_ITEM_H;
    if (Math.abs(el.scrollTop - targetTop) < 2) return;
    wheelSyncing = true;
    try {
      el.scrollTo({ top: targetTop, behavior: smooth ? 'smooth' : 'auto' });
    } catch {
      el.scrollTop = targetTop;
    }
    clearTimeout(el._syncClear);
    el._syncClear = setTimeout(() => { wheelSyncing = false; }, smooth ? 260 : 80);
  }

  function bindIosWheelListeners() {
    if (wheelBound) return;
    wheelBound = true;

    const bindCol = (colId, values, getCurIdx, onIndexChange) => {
      const col = $(colId);
      if (!col) return;
      let settleTimer = null;
      col.addEventListener('scroll', () => {
        if (wheelSyncing || col.classList.contains('is-dragging')) return;
        clearTimeout(settleTimer);
        settleTimer = setTimeout(() => {
          const idx = Math.min(values.length - 1, Math.max(0, Math.round(col.scrollTop / WHEEL_ITEM_H)));
          onIndexChange(values[idx]);
        }, 90);
      }, { passive: true });

      window.BlackSlateUI?.bindWheelMouseControls?.(col, {
        itemHeight: WHEEL_ITEM_H,
        maxIndex: values.length - 1,
        getIndex: getCurIdx,
        setIndex: (idx) => {
          scrollWheelToIndex(col, idx, true);
          onIndexChange(values[idx]);
        },
      });
    };

    bindCol(
      'dtWheelHour',
      WHEEL_HOURS,
      () => Math.max(0, WHEEL_HOURS.indexOf(dtState.selectedHour12)),
      (h12) => {
        if (dtState.selectedHour12 !== h12) {
          dtState.selectedHour12 = h12;
          renderDtTimeSlots(false, false);
        }
      }
    );
    bindCol(
      'dtWheelMinute',
      WHEEL_MINUTES,
      () => Math.max(0, WHEEL_MINUTES.indexOf(dtState.selectedMinute)),
      (min) => {
        if (dtState.selectedMinute !== min) {
          dtState.selectedMinute = min;
          renderDtTimeSlots(false, false);
        }
      }
    );
    bindCol(
      'dtWheelMeridiem',
      WHEEL_MERIDIEMS,
      () => Math.max(0, WHEEL_MERIDIEMS.indexOf(dtState.meridiem)),
      (mer) => {
        if (dtState.meridiem !== mer) {
          dtState.meridiem = mer;
          renderDtTimeSlots(false, false);
        }
      }
    );
  }

  function renderDtTimeSlots(autoSnap = false, syncScroll = true) {
    bindIosWheelListeners();
    const hourCol = $('dtWheelHour');
    const minCol = $('dtWheelMinute');
    const merCol = $('dtWheelMeridiem');
    const dateLabel = $('dtSelectedDateLabel');
    const confirmBtn = $('confirmDtPickerBtn');
    if (!hourCol || !minCol || !merCol || !dtState.selectedDate) return;

    const d = dtState.selectedDate;
    const minAllowedMs = getDtMinAllowedMs(dtState.target);
    const durMs = getEstimatedTripDurationMs();

    if (dateLabel) {
      dateLabel.textContent = d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
    }

    // Evaluate all 96 15-minute slots across the day in Nashville Central Time
    const allSlots = [];
    const byHour24 = Array.from({ length: 24 }, () => []);
    let firstOpenSlot = null;
    let preferredDaytimeSlot = null;

    const pad2 = (n) => String(n).padStart(2, '0');
    for (let h = 0; h < 24; h++) {
      for (const m of WHEEL_MINUTES) {
        const iso = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(h)}:${pad2(m)}`;
        const slotMs = window.BlackSlateUI?.nashvillePartsToMs
          ? window.BlackSlateUI.nashvillePartsToMs(d.getFullYear(), d.getMonth() + 1, d.getDate(), h, m)
          : new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, 0).getTime();
        const h12 = h % 12 === 0 ? 12 : h % 12;
        const label = `${h12}:${pad2(m)} ${h >= 12 ? 'PM' : 'AM'}`;
        const isTooSoon = slotMs < minAllowedMs;
        const conflict = isTooSoon ? null : findBusyConflict(slotMs, durMs);
        const isDisabled = isTooSoon || Boolean(conflict);
        const item = { h, m, iso, label, isTooSoon, conflict, isDisabled };
        allSlots.push(item);
        byHour24[h].push(item);
        if (!isDisabled) {
          if (!firstOpenSlot) firstOpenSlot = item;
          if (!preferredDaytimeSlot && h >= 9 && h < 21) {
            preferredDaytimeSlot = item;
          }
        }
      }
    }

    const nowWall = toLocalDatetimeInputValue(new Date());
    const isSelectedToday = nowWall.startsWith(`${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`);

    if (autoSnap) {
      const existingValid = allSlots.find((s) => !s.isDisabled && s.iso === dtState.selectedSlotIso) || null;
      const chosen = existingValid || (isSelectedToday ? firstOpenSlot : preferredDaytimeSlot || firstOpenSlot);
      if (chosen) {
        const parts = from24Hour(chosen.h);
        dtState.meridiem = parts.meridiem;
        dtState.selectedHour12 = parts.hour12;
        dtState.selectedMinute = chosen.m;
        dtState.selectedSlotIso = chosen.iso;
      } else {
        dtState.selectedSlotIso = null;
      }
    }

    // Evaluate whichever Hour + Minute + AM/PM the 3 iOS wheels currently rest on
    const curH24 = to24Hour(dtState.selectedHour12, dtState.meridiem);
    const curSlot = byHour24[curH24]?.find((s) => s.m === dtState.selectedMinute) || null;
    const isCurValid = Boolean(curSlot && !curSlot.isDisabled);
    dtState.selectedSlotIso = isCurValid ? curSlot.iso : null;

    // Update subtle top caption
    const summaryEl = $('dtOpenSummary');
    if (summaryEl) {
      const totalOpen = allSlots.filter((s) => !s.isDisabled).length;
      summaryEl.textContent =
        totalOpen === 0
          ? 'Fully booked'
          : isSelectedToday && firstOpenSlot
          ? `Open from ${firstOpenSlot.label}`
          : 'Scroll or tap wheel';
    }

    // Render or update Hour Wheel (1..12) in-place to preserve scroll momentum
    const syncWheelCol = (colEl, values, getCls, getLabel, onClickIdx) => {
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

    syncWheelCol(
      hourCol,
      WHEEL_HOURS,
      (h12) => {
        const h24 = to24Hour(h12, dtState.meridiem);
        const hasOpen = byHour24[h24].some((s) => !s.isDisabled);
        const isSel = h12 === dtState.selectedHour12;
        return isSel
          ? hasOpen
            ? 'text-gold-light text-lg font-semibold scale-105'
            : 'text-rose-300/80 text-lg font-semibold line-through'
          : hasOpen
          ? 'text-slate-300 text-base font-normal hover:text-white'
          : 'text-slate-600/70 text-sm line-through';
      },
      (h12) => String(h12),
      (idx) => {
        dtState.selectedHour12 = WHEEL_HOURS[idx];
        scrollWheelToIndex(hourCol, idx, true);
        renderDtTimeSlots(false, false);
      }
    );

    // Render or update Minute Wheel (00, 15, 30, 45) in-place
    const curHourSlots = byHour24[curH24] || [];
    syncWheelCol(
      minCol,
      WHEEL_MINUTES,
      (m) => {
        const slot = curHourSlots.find((s) => s.m === m);
        const isOpen = slot && !slot.isDisabled;
        const isSel = m === dtState.selectedMinute;
        return isSel
          ? isOpen
            ? 'text-gold-light text-lg font-semibold scale-105'
            : 'text-rose-300/80 text-lg font-semibold line-through'
          : isOpen
          ? 'text-slate-300 text-base font-normal hover:text-white'
          : 'text-slate-600/70 text-sm line-through';
      },
      (m) => pad2(m),
      (idx) => {
        dtState.selectedMinute = WHEEL_MINUTES[idx];
        scrollWheelToIndex(minCol, idx, true);
        renderDtTimeSlots(false, false);
      }
    );

    // Render or update AM / PM Wheel in-place
    syncWheelCol(
      merCol,
      WHEEL_MERIDIEMS,
      (mer) => {
        const hasOpen = allSlots.some((s) => (mer === 'AM' ? s.h < 12 : s.h >= 12) && !s.isDisabled);
        const isSel = mer === dtState.meridiem;
        return isSel
          ? 'text-gold-light text-base font-semibold tracking-wider scale-105'
          : hasOpen
          ? 'text-slate-400 text-sm font-medium tracking-wider hover:text-white'
          : 'text-slate-600/70 text-sm tracking-wider';
      },
      (mer) => mer,
      (idx) => {
        dtState.meridiem = WHEEL_MERIDIEMS[idx];
        scrollWheelToIndex(merCol, idx, true);
        renderDtTimeSlots(false, false);
      }
    );

    if (syncScroll) {
      requestAnimationFrame(() => {
        scrollWheelToIndex(hourCol, WHEEL_HOURS.indexOf(dtState.selectedHour12), false);
        scrollWheelToIndex(minCol, WHEEL_MINUTES.indexOf(dtState.selectedMinute), false);
        scrollWheelToIndex(merCol, WHEEL_MERIDIEMS.indexOf(dtState.meridiem), false);
      });
    }

    // High-contrast Live Availability Status inside picker
    const statusText = $('dtStatusText');
    if (statusText) {
      if (isCurValid && curSlot) {
        statusText.innerHTML = `<span class="inline-flex items-center gap-2 text-emerald-300 font-medium"><span class="w-2 h-2 rounded-full bg-emerald-400 shrink-0"></span><span>${escapeHtml(curSlot.label)} is available</span></span>`;
      } else if (firstOpenSlot) {
        const isNotice = Boolean(curSlot?.isTooSoon);
        const reason = isNotice ? 'Requires 2h notice' : 'Window reserved';
        const wrapCls = isNotice
          ? 'bg-amber-950/60 border-amber-400/55 text-amber-100'
          : 'bg-rose-950/65 border-rose-400/60 text-rose-100';
        const dotCls = isNotice ? 'bg-amber-400' : 'bg-rose-400';
        const jumpCls = isNotice
          ? 'bg-amber-400 hover:bg-amber-300 text-obsidian'
          : 'bg-rose-500 hover:bg-rose-400 text-white';
        statusText.innerHTML = `<span class="w-full inline-flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border ${wrapCls} font-medium"><span class="inline-flex items-center gap-2"><span class="w-2 h-2 rounded-full ${dotCls} shrink-0"></span><span>${reason}</span></span><button type="button" id="dtJumpOpenBtn" class="px-2.5 py-0.5 rounded-full ${jumpCls} text-[11px] font-bold transition cursor-pointer">Jump to ${escapeHtml(firstOpenSlot.label)}</button></span>`;
        $('dtJumpOpenBtn')?.addEventListener('click', () => {
          const p = from24Hour(firstOpenSlot.h);
          dtState.meridiem = p.meridiem;
          dtState.selectedHour12 = p.hour12;
          dtState.selectedMinute = firstOpenSlot.m;
          dtState.selectedSlotIso = firstOpenSlot.iso;
          renderDtTimeSlots(false, true);
        });
      } else {
        statusText.innerHTML = `<span class="w-full inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-950/65 border border-rose-400/60 text-rose-100 font-medium"><span class="w-2 h-2 rounded-full bg-rose-400 shrink-0"></span><span>No open times on this date. Pick another day.</span></span>`;
      }
    }

    if (confirmBtn) confirmBtn.disabled = !dtState.selectedSlotIso;

    // Update clean footer preview
    const previewText = $('dtPreviewText');
    if (previewText) {
      const dayStr = d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
      const timeLabel = `${dtState.selectedHour12}:${pad2(dtState.selectedMinute)} ${dtState.meridiem}`;
      previewText.textContent = `${dayStr} · ${timeLabel}`;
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

    let initMs = curVal ? wallToMs(curVal) : Number.NaN;
    if (!Number.isFinite(initMs) || initMs < minAllowedMs) {
      initMs = findNextOpenSlot(new Date(minAllowedMs + 15 * 60 * 1000), durMs).getTime();
    }
    const initWall = toLocalDatetimeInputValue(new Date(initMs));
    const mInit = initWall.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    const yInit = mInit ? Number(mInit[1]) : new Date().getFullYear();
    const moInit = mInit ? Number(mInit[2]) - 1 : new Date().getMonth();
    const dInit = mInit ? Number(mInit[3]) : new Date().getDate();
    const hInit = mInit ? Number(mInit[4]) : 9;
    const minInit = mInit ? Math.floor(Number(mInit[5]) / 15) * 15 : 0;

    dtState.viewYear = yInit;
    dtState.viewMonth = moInit;
    dtState.selectedDate = new Date(yInit, moInit, dInit, 0, 0, 0, 0);
    const pad2 = (n) => String(n).padStart(2, '0');
    const snappedWall = `${yInit}-${pad2(moInit + 1)}-${pad2(dInit)}T${pad2(hInit)}:${pad2(minInit)}`;
    const snappedMs = wallToMs(snappedWall);
    const parts = from24Hour(hInit);
    dtState.meridiem = parts.meridiem;
    dtState.selectedHour12 = parts.hour12;
    dtState.selectedMinute = minInit;
    dtState.selectedSlotIso =
      snappedMs >= minAllowedMs && !findBusyConflict(snappedMs, durMs)
        ? snappedWall
        : null;

    $('dtPickerModal')?.classList.remove('hidden');
    renderDtCalendar();
    renderDtTimeSlots(true, true);

    // Refresh live availability in background so modal always reflects latest confirmed rides
    try {
      const r = await fetch('/api/availability');
      if (r.ok) {
        const fresh = await r.json();
        if (fresh?.ok && state.config) {
          state.config.busy_slots = fresh.busy_slots || [];
          state.config.active_fleet_count = fresh.active_fleet_count || 1;
          renderDtCalendar();
          renderDtTimeSlots(false, false);
        }
      }
    } catch {}
  }

  document.querySelectorAll('.dt-quick-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.dtQuick;
      const minAllowedMs = getDtMinAllowedMs(dtState.target);
      const durMs = getEstimatedTripDurationMs();
      let targetDate;
      if (mode === 'today') {
        targetDate = new Date();
      } else if (mode === 'tomorrow') {
        targetDate = new Date();
        targetDate.setDate(targetDate.getDate() + 1);
      } else {
        targetDate = findNextOpenSlot(new Date(minAllowedMs + 5 * 60 * 1000), durMs);
      }
      const wall = toLocalDatetimeInputValue(targetDate);
      const m = wall.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
      if (m) {
        dtState.viewYear = Number(m[1]);
        dtState.viewMonth = Number(m[2]) - 1;
        dtState.selectedDate = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
      } else {
        dtState.viewYear = targetDate.getFullYear();
        dtState.viewMonth = targetDate.getMonth();
        dtState.selectedDate = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), 0, 0, 0, 0);
      }
      dtState.selectedSlotIso = mode === 'next' ? wall : null;
      renderDtCalendar();
      renderDtTimeSlots(true, true);
    });
  });

  $('pickupDatetimeBtn')?.addEventListener('click', () => openDtPicker('pickup'));
  $('returnDatetimeBtn')?.addEventListener('click', () => openDtPicker('return'));
  $('closeDtPickerBtn')?.addEventListener('click', () => $('dtPickerModal')?.classList.add('hidden'));
  $('dtPickerModal')?.addEventListener('click', (e) => {
    if (e.target === $('dtPickerModal')) $('dtPickerModal').classList.add('hidden');
  });

  // WCAG 2.1 Keyboard Accessibility: Escape closes any open modal or mobile drawer
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    $('dtPickerModal')?.classList.add('hidden');
    $('mapModal')?.classList.add('hidden');
    $('mobileMenu')?.classList.add('hidden');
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

  ['pickupAddress', 'dropoffAddress', 'durationHours', 'passengers', 'luggage', 'roundTripCheck'].forEach((id) => {
    $(id)?.addEventListener('input', syncLiveItineraryPreview);
    $(id)?.addEventListener('change', syncLiveItineraryPreview);
  });

  $('swapAddressesBtn')?.addEventListener('click', () => {
    const pIn = $('pickupAddress');
    const dIn = $('dropoffAddress');
    if (!pIn || !dIn) return;

    if (state.pricingMode === 'flat_zone') {
      // Flip Arriving at BNA <-> Heading to BNA cleanly via Trip Route Swap!
      const prevNonBnaVal = state.bnaDirection === 'arriving' ? dIn.value : pIn.value;
      const prevNonBnaPin = state.bnaDirection === 'arriving' ? state.pins.dropoff : state.pins.pickup;
      state.bnaDirection = state.bnaDirection === 'arriving' ? 'departing' : 'arriving';

      if (state.bnaDirection === 'arriving') {
        dIn.value = prevNonBnaVal;
        state.pins.dropoff = prevNonBnaPin;
      } else {
        pIn.value = prevNonBnaVal;
        state.pins.pickup = prevNonBnaPin;
      }
      syncBnaAddressLocks();
      if (mapInstance) {
        if (pickupMarker) { mapInstance.removeLayer(pickupMarker); pickupMarker = null; }
        if (dropoffMarker) { mapInstance.removeLayer(dropoffMarker); dropoffMarker = null; }
        if (routePolyline) { mapInstance.removeLayer(routePolyline); routePolyline = null; }
      }
    } else {
      const tmpVal = pIn.value;
      pIn.value = dIn.value;
      dIn.value = tmpVal;

      const tmpPins = state.pins.pickup;
      state.pins.pickup = state.pins.dropoff;
      state.pins.dropoff = tmpPins;

      updatePinBadges();
    }

    const icon = $('swapAddressesBtn')?.querySelector('svg');
    if (icon) {
      icon.classList.remove('bs-swap-spin');
      void icon.offsetWidth;
      icon.classList.add('bs-swap-spin');
    }
    animateRouteSwap();
    syncLiveItineraryPreview();
    if (state.pricingMode === 'distance') {
      autoSyncP2PDistanceOnTabSwitch();
    } else {
      refreshEstimate();
    }
  });

  function focusInvalidField(el) {
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('ring-2', 'ring-rose-400/75', 'border-rose-400/70');
    setTimeout(() => {
      el.classList.remove('ring-2', 'ring-rose-400/75', 'border-rose-400/70');
    }, 2400);
    try { el.focus({ preventScroll: true }); } catch { el.focus(); }
  }

  function loadSavedRiderProfile() {
    try {
      const raw = localStorage.getItem('bs_rider_profile_v1');
      if (!raw) return;
      const p = JSON.parse(raw);
      if (!p || (!p.name && !p.email && !p.phone)) return;
      if ($('customerName') && !$('customerName').value && p.name) $('customerName').value = p.name;
      if ($('customerEmail') && !$('customerEmail').value && p.email) $('customerEmail').value = p.email;
      if ($('customerPhone') && !$('customerPhone').value && p.phone) $('customerPhone').value = p.phone;
      $('savedRiderBanner')?.classList.remove('hidden');
    } catch {}
  }

  function saveRiderProfile(name, email, phone) {
    try {
      localStorage.setItem('bs_rider_profile_v1', JSON.stringify({ name, email, phone }));
    } catch {}
  }

  $('clearSavedRiderBtn')?.addEventListener('click', () => {
    try { localStorage.removeItem('bs_rider_profile_v1'); } catch {}
    if ($('customerName')) $('customerName').value = '';
    if ($('customerEmail')) $('customerEmail').value = '';
    if ($('customerPhone')) $('customerPhone').value = '';
    $('savedRiderBanner')?.classList.add('hidden');
    $('customerName')?.focus();
  });

  loadSavedRiderProfile();

  $('toggleBioBtn')?.addEventListener('click', () => {
    const bio = $('executiveBioText');
    const btn = $('toggleBioBtn');
    if (!bio || !btn) return;
    const expanded = !bio.classList.contains('line-clamp-3');
    bio.classList.toggle('line-clamp-3', expanded);
    btn.textContent = expanded ? 'Read full bio ↓' : 'Show less ↑';
  });

  $('copyConfRefBtn')?.addEventListener('click', async () => {
    const code = ($('confRef')?.textContent || '').trim();
    if (!code) return;
    try {
      await navigator.clipboard?.writeText(code);
      const span = $('copyConfRefBtn')?.querySelector('span');
      if (span) {
        span.textContent = 'Copied ✓';
        setTimeout(() => { span.textContent = 'Copy'; }, 2000);
      }
    } catch {}
  });

  $('confirmDtPickerBtn')?.addEventListener('click', () => {
    if (!dtState.selectedSlotIso) return;
    const inputEl = $(dtState.target === 'return' ? 'returnDatetime' : 'pickupDatetime');
    if (inputEl) inputEl.value = dtState.selectedSlotIso;
    syncDatetimeDisplays();
    syncLiveItineraryPreview();
    checkNoticeGuardrail();
    $('dtPickerModal')?.classList.add('hidden');
  });

  // Shared Executive Custom Dropdowns (powered by /bs-ui.js)
  function syncAllExecutiveSelects() {
    window.BlackSlateUI?.syncSelects();
  }
  function enhanceExecutiveSelects() {
    window.BlackSlateUI?.enhanceSelects(document);
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      window.BlackSlateUI?.closeSelects();
      $('dtPickerModal')?.classList.add('hidden');
      $('mapModal')?.classList.add('hidden');
    }
  });

  init();
})();
