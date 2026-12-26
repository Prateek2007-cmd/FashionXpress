/** Google Maps links — no API key needed. Pin (lat/lng) wins, else address+pincode search. */
export interface MapPlace {
  name?: string | null;
  address?: string | null;
  pincode?: string | null;
  lat?: number | string | null;
  lng?: number | string | null;
}

export function mapsUrl(place?: MapPlace | null): string | null {
  if (!place) return null;
  const lat = place.lat === null || place.lat === undefined || place.lat === '' ? NaN : Number(place.lat);
  const lng = place.lng === null || place.lng === undefined || place.lng === '' ? NaN : Number(place.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
  }
  const query = [place.name, place.address, place.pincode].filter(Boolean).join(', ').trim();
  if (!query) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** Pickup (shop) → drop (customer) route link when both sides are known. */
export function routeUrl(pickup?: MapPlace | null, drop?: MapPlace | null): string | null {
  const dest = (p?: MapPlace | null) => {
    if (!p) return null;
    const lat = p.lat === null || p.lat === undefined || p.lat === '' ? NaN : Number(p.lat);
    const lng = p.lng === null || p.lng === undefined || p.lng === '' ? NaN : Number(p.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return `${lat},${lng}`;
    const q = [p.name, p.address, p.pincode].filter(Boolean).join(', ').trim();
    return q || null;
  };
  const from = dest(pickup);
  const to = dest(drop);
  if (!to) return null;
  const params = new URLSearchParams({ api: '1', destination: to });
  if (from) params.set('origin', from);
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}
