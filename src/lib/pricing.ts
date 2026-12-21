import type { EstimateBreakdown, EstimateRequest, FlatZone, PricingConfig, Voucher } from '../types';

const NASHVILLE_CENTER = { lat: 36.1627, lng: -86.7816 };
const BNA_CENTER = { lat: 36.1263, lng: -86.6774 };
const MAX_SERVICE_RADIUS_MILES = 420; // ~6-hour driving radius around Nashville
const MAX_BNA_FLAT_ZONE_MILES = 75;
const MAX_P2P_ROAD_MILES = 480;
export const MAX_ONLINE_HOURLY_HOURS = 12;

function haversineAirMiles(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 3958.8;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function validateServiceArea(params: {
  pricingMode: 'flat_zone' | 'distance' | 'hourly';
  pickupLat: number | null;
  pickupLng: number | null;
  dropoffLat: number | null;
  dropoffLng: number | null;
  distanceMiles?: number | null;
  publicPhone?: string;
}): { valid: boolean; error?: string } {
  const phone = params.publicPhone || '(615) 440-6254';
  const maxRadius =
    params.pricingMode === 'flat_zone' ? MAX_BNA_FLAT_ZONE_MILES : MAX_SERVICE_RADIUS_MILES;
  const anchor = params.pricingMode === 'flat_zone' ? BNA_CENTER : NASHVILLE_CENTER;

  if (params.pickupLat !== null && params.pickupLng !== null) {
    const dist = haversineAirMiles(anchor.lat, anchor.lng, params.pickupLat, params.pickupLng);
    if (dist > maxRadius) {
      return {
        valid: false,
        error:
          params.pricingMode === 'flat_zone'
            ? `Flat BNA airport rates apply only to Middle Tennessee zones around Nashville (BNA). Your pickup pin is ${Math.round(dist)} miles away.`
            : `BlackSlate Transportation serves Nashville and anywhere within a 6-hour radius (~${MAX_SERVICE_RADIUS_MILES} miles). Your pickup location is outside our service area.`,
      };
    }
  }

  if (params.dropoffLat !== null && params.dropoffLng !== null) {
    const dist = haversineAirMiles(anchor.lat, anchor.lng, params.dropoffLat, params.dropoffLng);
    if (dist > maxRadius) {
      return {
        valid: false,
        error:
          params.pricingMode === 'flat_zone'
            ? `Flat BNA airport rates apply only to Middle Tennessee zones around Nashville (BNA). Your drop-off pin is ${Math.round(dist)} miles away.`
            : `BlackSlate Transportation serves Nashville and anywhere within a 6-hour radius (~${MAX_SERVICE_RADIUS_MILES} miles). Your drop-off location is outside our service area.`,
      };
    }
  }

  if (
    params.pricingMode === 'distance' &&
    params.distanceMiles !== null &&
    params.distanceMiles !== undefined &&
    Number(params.distanceMiles) > MAX_P2P_ROAD_MILES
  ) {
    return {
      valid: false,
      error: `Online point-to-point reservations cover trips up to ${MAX_P2P_ROAD_MILES} miles (6-hour radius from Nashville). For longer multi-day charters, please call ${phone}.`,
    };
  }

  return { valid: true };
}

export function validateFlatZoneBnaEndpoint(params: {
  pricingMode: 'flat_zone' | 'distance' | 'hourly';
  pickupAddress: string;
  dropoffAddress: string | null;
  pickupLat: number | null;
  pickupLng: number | null;
  dropoffLat: number | null;
  dropoffLng: number | null;
}): { valid: boolean; error?: string } {
  if (params.pricingMode !== 'flat_zone') return { valid: true };
  const bnaRegex = /\bbna\b|nashville international airport|terminal dr/i;
  const textHasBna =
    bnaRegex.test(params.pickupAddress || '') || bnaRegex.test(params.dropoffAddress || '');
  const pinNearBna =
    (params.pickupLat !== null &&
      params.pickupLng !== null &&
      haversineAirMiles(BNA_CENTER.lat, BNA_CENTER.lng, params.pickupLat, params.pickupLng) <= 5) ||
    (params.dropoffLat !== null &&
      params.dropoffLng !== null &&
      haversineAirMiles(BNA_CENTER.lat, BNA_CENTER.lng, params.dropoffLat, params.dropoffLng) <= 5);

  if (!textHasBna && !pinNearBna) {
    return {
      valid: false,
      error:
        'Flat BNA Airport rates require Nashville International Airport (BNA) as either the pickup or drop-off. Please select Point-to-Point for non-airport trips.',
    };
  }
  return { valid: true };
}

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
    if (rawHours > MAX_ONLINE_HOURLY_HOURS) {
      return {
        ok: false,
        error: `Online hourly charters cover up to ${MAX_ONLINE_HOURLY_HOURS} hours. For longer or multi-day charters, please call (615) 440-6254.`,
      };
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
    if (miles > MAX_P2P_ROAD_MILES) {
      return {
        ok: false,
        error: `Online Point-to-Point bookings cover trips up to ${MAX_P2P_ROAD_MILES} miles (~6-hour radius from Nashville). For long-distance charters, please call (615) 440-6254.`,
      };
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
