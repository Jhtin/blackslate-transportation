import type { EstimateBreakdown, EstimateRequest, FlatZone, PricingConfig, Voucher } from '../types';

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function validateAdvanceNotice(
  pickupDatetimeIso: string,
  minAdvanceHours: number,
  nowMs = Date.now()
): { valid: boolean; error?: string; parsedDate?: Date } {
  const parsed = new Date(pickupDatetimeIso);
  if (Number.isNaN(parsed.getTime())) {
    return { valid: false, error: 'Please select a valid pickup date and time.' };
  }

  const minMs = nowMs + minAdvanceHours * 60 * 60 * 1000;
  // Allow a 2-minute clock-skew grace window for edge submissions right on the boundary
  if (parsed.getTime() < minMs - 2 * 60 * 1000) {
    return {
      valid: false,
      error: `Online reservations require at least ${minAdvanceHours} hours advance notice. For immediate or urgent pickups, please call (615) 440-6254.`,
    };
  }

  return { valid: true, parsedDate: parsed };
}

export function calculateEstimate(
  req: EstimateRequest,
  pricing: PricingConfig,
  flatZones: FlatZone[],
  voucher: Voucher | null,
  rawVoucherCode?: string | null
): { ok: true; breakdown: EstimateBreakdown } | { ok: false; error: string } {
  const lineItems: Array<{ label: string; amount: number }> = [];
  let subtotal = 0;
  let flatZoneName: string | null = null;

  if (req.pricing_mode === 'flat_zone') {
    const zone = flatZones.find((z) => z.id === Number(req.flat_zone_id) && z.active === 1);
    if (!zone) {
      return { ok: false, error: 'Please select a valid flat airport zone.' };
    }
    flatZoneName = zone.name;
    subtotal = roundMoney(zone.flat_rate);
    lineItems.push({ label: `Flat Airport Rate — ${zone.name}`, amount: subtotal });
  } else if (req.pricing_mode === 'hourly') {
    const rawHours = Number(req.duration_hours);
    if (!Number.isFinite(rawHours) || rawHours <= 0) {
      return { ok: false, error: 'Please enter the number of charter hours.' };
    }
    const billedHours = Math.max(pricing.hourly_min_hours, Math.ceil(rawHours * 2) / 2);
    subtotal = roundMoney(billedHours * pricing.hourly_rate);
    lineItems.push({
      label: `Hourly Charter (${billedHours} hrs × $${pricing.hourly_rate.toFixed(2)}/hr, ${pricing.hourly_min_hours}-hr min)`,
      amount: subtotal,
    });
  } else {
    // Distance-based Point-to-Point
    const miles = Number(req.distance_miles);
    if (!Number.isFinite(miles) || miles <= 0) {
      return { ok: false, error: 'Please enter the estimated trip distance in miles.' };
    }
    const base = roundMoney(pricing.p2p_base_fare);
    const mileageCost = roundMoney(miles * pricing.p2p_per_mile);
    const rawTotal = roundMoney(base + mileageCost);
    lineItems.push({ label: 'Base Chauffeur Fare', amount: base });
    lineItems.push({
      label: `Distance (${miles.toFixed(1)} mi × $${pricing.p2p_per_mile.toFixed(2)}/mi)`,
      amount: mileageCost,
    });

    if (rawTotal < pricing.p2p_min_fare) {
      const minAdj = roundMoney(pricing.p2p_min_fare - rawTotal);
      lineItems.push({
        label: `Minimum Fare Adjustment ($${pricing.p2p_min_fare.toFixed(2)} min)`,
        amount: minAdj,
      });
      subtotal = roundMoney(pricing.p2p_min_fare);
    } else {
      subtotal = rawTotal;
    }
  }

  let discountAmount = 0;
  let voucherApplied: EstimateBreakdown['voucher_applied'] = null;
  let voucherError: string | null = null;
  const trimmedCode = (rawVoucherCode || '').trim().toUpperCase();

  if (trimmedCode) {
    if (!voucher || voucher.active !== 1) {
      voucherError = `Promo code "${trimmedCode}" is invalid or inactive.`;
    } else if (voucher.expires_at && new Date(voucher.expires_at).getTime() < Date.now()) {
      voucherError = `Promo code "${trimmedCode}" has expired.`;
    } else if (voucher.max_uses !== null && voucher.uses_count >= voucher.max_uses) {
      voucherError = `Promo code "${trimmedCode}" has reached its redemption limit.`;
    } else if (subtotal < voucher.min_fare) {
      voucherError = `Promo code "${trimmedCode}" requires a minimum fare of $${voucher.min_fare.toFixed(2)}.`;
    } else {
      if (voucher.discount_type === 'percent') {
        discountAmount = roundMoney(subtotal * (voucher.discount_value / 100));
      } else {
        discountAmount = roundMoney(Math.min(subtotal, voucher.discount_value));
      }
      voucherApplied = {
        code: voucher.code,
        description: voucher.description,
        discount_type: voucher.discount_type,
        discount_value: voucher.discount_value,
      };
      lineItems.push({
        label:
          voucher.discount_type === 'percent'
            ? `Promo Code ${voucher.code} (-${voucher.discount_value}%)`
            : `Promo Code ${voucher.code} (-$${voucher.discount_value.toFixed(2)})`,
        amount: -discountAmount,
      });
    }
  }

  const estimatedTotal = roundMoney(Math.max(0, subtotal - discountAmount));

  return {
    ok: true,
    breakdown: {
      pricing_mode: req.pricing_mode,
      subtotal,
      discount_amount: discountAmount,
      estimated_total: estimatedTotal,
      voucher_applied: voucherApplied,
      voucher_error: voucherError,
      flat_zone_name: flatZoneName,
      line_items: lineItems,
    },
  };
}

export function generateBookingReference(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `BS-${hex.slice(0, 6)}`;
}
