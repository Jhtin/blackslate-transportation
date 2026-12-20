import type { RouteEstimateResult } from '../types';

export interface LocationPoint {
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
}

export type RouteEstimator = (
  origin: LocationPoint,
  destination: LocationPoint,
  departureTimeIso?: string
) => Promise<RouteEstimateResult>;

const KNOWN_LANDMARKS: Array<{ match: RegExp; lat: number; lng: number }> = [
  { match: /\b(bna|nashville international airport)\b/i, lat: 36.1263, lng: -86.6774 },
  { match: /\b(gaylord opryland|2800 opryland)\b/i, lat: 36.2116, lng: -86.6941 },
  { match: /\b(downtown nashville|broadway.*nashville)\b/i, lat: 36.1627, lng: -86.7816 },
];

function hasValidCoords(loc: LocationPoint): loc is { address?: string | null; lat: number; lng: number } {
  return (
    typeof loc.lat === 'number' &&
    typeof loc.lng === 'number' &&
    Number.isFinite(loc.lat) &&
    Number.isFinite(loc.lng) &&
    Math.abs(loc.lat) <= 90 &&
    Math.abs(loc.lng) <= 180
  );
}

function normalizeAddress(addr?: string | null): string {
  return (addr || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function isSameLocation(a: LocationPoint, b: LocationPoint): boolean {
  if (hasValidCoords(a) && hasValidCoords(b)) {
    const dLat = Math.abs(a.lat - b.lat);
    const dLng = Math.abs(a.lng - b.lng);
    // Within ~50 meters
    if (dLat < 0.00045 && dLng < 0.00045) return true;
  }
  const na = normalizeAddress(a.address);
  const nb = normalizeAddress(b.address);
  return Boolean(na && nb && na === nb);
}

function cacheKey(a: LocationPoint, b: LocationPoint): string {
  const ka = hasValidCoords(a) ? `${a.lat.toFixed(4)},${a.lng.toFixed(4)}` : normalizeAddress(a.address);
  const kb = hasValidCoords(b) ? `${b.lat.toFixed(4)},${b.lng.toFixed(4)}` : normalizeAddress(b.address);
  return `${ka}=>${kb}`;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 6000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function geocodeAddressNominatim(
  address: string,
  geoCache: Map<string, { lat: number; lng: number } | null>
): Promise<{ lat: number; lng: number } | null> {
  const norm = normalizeAddress(address);
  if (!norm) return null;
  if (geoCache.has(norm)) return geoCache.get(norm) || null;

  for (const lm of KNOWN_LANDMARKS) {
    if (lm.match.test(norm)) {
      const pt = { lat: lm.lat, lng: lm.lng };
      geoCache.set(norm, pt);
      return pt;
    }
  }

  try {
    const u = new URL('https://nominatim.openstreetmap.org/search');
    u.searchParams.set('format', 'json');
    u.searchParams.set('limit', '1');
    u.searchParams.set('q', address);
    const res = await fetchWithTimeout(
      u.toString(),
      {
        headers: {
          'User-Agent': 'BlackSlateTransportation/1.0 (dispatch@blackslatetransportation.com)',
          Accept: 'application/json',
        },
      },
      5500
    );
    if (!res.ok) {
      geoCache.set(norm, null);
      return null;
    }
    const items = (await res.json()) as Array<{ lat?: string; lon?: string }>;
    const first = items?.[0];
    if (first?.lat && first?.lon) {
      const lat = Number(first.lat);
      const lng = Number(first.lon);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        const pt = { lat, lng };
        geoCache.set(norm, pt);
        return pt;
      }
    }
  } catch {
    // Do not fall back to straight-line guesses; caller handles unavailable routing
  }

  geoCache.set(norm, null);
  return null;
}

async function estimateViaGoogleMaps(
  origin: LocationPoint,
  destination: LocationPoint,
  apiKey: string,
  departureTimeIso?: string
): Promise<RouteEstimateResult> {
  const calculated_at = new Date().toISOString();
  const origStr = hasValidCoords(origin) ? `${origin.lat},${origin.lng}` : (origin.address || '').trim();
  const destStr = hasValidCoords(destination) ? `${destination.lat},${destination.lng}` : (destination.address || '').trim();
  if (!origStr || !destStr) {
    return { ok: false, provider: 'none', calculated_at, error: 'Missing origin or destination location.' };
  }

  try {
    const gmUrl = new URL('https://maps.googleapis.com/maps/api/distancematrix/json');
    gmUrl.searchParams.set('origins', origStr);
    gmUrl.searchParams.set('destinations', destStr);
    gmUrl.searchParams.set('units', 'imperial');
    gmUrl.searchParams.set('mode', 'driving');
    if (departureTimeIso) {
      const depSec = Math.floor(new Date(departureTimeIso).getTime() / 1000);
      const nowSec = Math.floor(Date.now() / 1000);
      if (Number.isFinite(depSec) && depSec > nowSec + 60) {
        gmUrl.searchParams.set('departure_time', String(depSec));
        gmUrl.searchParams.set('traffic_model', 'best_guess');
      }
    }
    gmUrl.searchParams.set('key', apiKey);

    const res = await fetchWithTimeout(gmUrl.toString(), {}, 6000);
    if (!res.ok) {
      return { ok: false, provider: 'none', calculated_at, error: `Google Maps HTTP ${res.status}` };
    }
    const data = (await res.json()) as {
      status?: string;
      rows?: Array<{
        elements?: Array<{
          status?: string;
          distance?: { value?: number };
          duration?: { value?: number };
          duration_in_traffic?: { value?: number };
        }>;
      }>;
    };
    const el = data.rows?.[0]?.elements?.[0];
    if (data.status !== 'OK' || el?.status !== 'OK' || !el.distance?.value || !el.duration?.value) {
      return {
        ok: false,
        provider: 'none',
        calculated_at,
        error: `Google Maps route unavailable (${el?.status || data.status || 'UNKNOWN'})`,
      };
    }

    const distance_miles = Math.round((el.distance.value / 1609.344) * 10) / 10;
    const duration_minutes = Math.round((el.duration.value / 60) * 10) / 10;
    const traffic_duration_minutes = el.duration_in_traffic?.value
      ? Math.round((el.duration_in_traffic.value / 60) * 10) / 10
      : null;

    return {
      ok: true,
      distance_miles,
      duration_minutes,
      traffic_duration_minutes,
      provider: 'google_maps',
      calculated_at,
    };
  } catch (err) {
    return {
      ok: false,
      provider: 'none',
      calculated_at,
      error: err instanceof Error ? err.message : 'Google Maps routing request failed.',
    };
  }
}

async function estimateViaOsrm(
  origin: LocationPoint,
  destination: LocationPoint,
  geoCache: Map<string, { lat: number; lng: number } | null>
): Promise<RouteEstimateResult> {
  const calculated_at = new Date().toISOString();
  const origPt = hasValidCoords(origin)
    ? { lat: origin.lat, lng: origin.lng }
    : origin.address?.trim()
      ? await geocodeAddressNominatim(origin.address.trim(), geoCache)
      : null;
  const destPt = hasValidCoords(destination)
    ? { lat: destination.lat, lng: destination.lng }
    : destination.address?.trim()
      ? await geocodeAddressNominatim(destination.address.trim(), geoCache)
      : null;

  if (!origPt || !destPt) {
    return {
      ok: false,
      provider: 'none',
      calculated_at,
      error: 'Unable to geocode origin or destination address for road routing.',
    };
  }

  try {
    const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${origPt.lng},${origPt.lat};${destPt.lng},${destPt.lat}?overview=false`;
    const res = await fetchWithTimeout(
      osrmUrl,
      {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'BlackSlateTransportation/1.0 (dispatch@blackslatetransportation.com)',
        },
      },
      6000
    );
    if (!res.ok) {
      return { ok: false, provider: 'none', calculated_at, error: `OSRM HTTP ${res.status}` };
    }
    const data = (await res.json()) as {
      code?: string;
      routes?: Array<{ distance?: number; duration?: number }>;
    };
    const route = data.routes?.[0];
    if (data.code !== 'Ok' || typeof route?.distance !== 'number' || typeof route?.duration !== 'number') {
      return { ok: false, provider: 'none', calculated_at, error: `OSRM route unavailable (${data.code || 'UNKNOWN'})` };
    }

    return {
      ok: true,
      distance_miles: Math.round((route.distance / 1609.344) * 10) / 10,
      duration_minutes: Math.round((route.duration / 60) * 10) / 10,
      traffic_duration_minutes: null,
      provider: 'osrm',
      calculated_at,
    };
  } catch (err) {
    return {
      ok: false,
      provider: 'none',
      calculated_at,
      error: err instanceof Error ? err.message : 'OSRM routing request failed.',
    };
  }
}

/**
 * Creates a request-scoped real road-routing estimator.
 * Uses Google Maps Distance Matrix when GOOGLE_MAPS_API_KEY is configured,
 * otherwise uses Nominatim + OSRM driving router. Never uses straight-line distance.
 */
export function createRoadRouteEstimator(options?: { googleMapsApiKey?: string }): RouteEstimator {
  const routeCache = new Map<string, RouteEstimateResult>();
  const geoCache = new Map<string, { lat: number; lng: number } | null>();

  return async (origin, destination, departureTimeIso) => {
    const calculated_at = new Date().toISOString();
    const hasOrigin = hasValidCoords(origin) || Boolean(origin.address?.trim());
    const hasDest = hasValidCoords(destination) || Boolean(destination.address?.trim());

    if (!hasOrigin || !hasDest) {
      return {
        ok: false,
        provider: 'none',
        calculated_at,
        error: 'Origin or destination location is missing; manual verification required.',
      };
    }

    if (isSameLocation(origin, destination)) {
      return {
        ok: true,
        distance_miles: 0,
        duration_minutes: 0,
        traffic_duration_minutes: 0,
        provider: options?.googleMapsApiKey ? 'google_maps' : 'osrm',
        calculated_at,
      };
    }

    const key = cacheKey(origin, destination);
    const cached = routeCache.get(key);
    if (cached) return cached;

    let result: RouteEstimateResult;
    if (options?.googleMapsApiKey) {
      result = await estimateViaGoogleMaps(origin, destination, options.googleMapsApiKey, departureTimeIso);
      if (!result.ok) {
        // Attempt OSRM fallback if Google fails transiently; still real road routing, never straight-line
        const osrmFallback = await estimateViaOsrm(origin, destination, geoCache);
        if (osrmFallback.ok) result = osrmFallback;
      }
    } else {
      result = await estimateViaOsrm(origin, destination, geoCache);
    }

    routeCache.set(key, result);
    return result;
  };
}
