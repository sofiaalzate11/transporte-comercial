export const LOGISTIC_NODES: Record<string, { lat: number; lon: number }> = {
  bogota: { lat: 4.711, lon: -74.0721 },
  medellin: { lat: 6.2442, lon: -75.5812 },
  cali: { lat: 3.4516, lon: -76.532 },
  barranquilla: { lat: 10.9685, lon: -74.7813 },
  cartagena: { lat: 10.391, lon: -75.4794 },
  bucaramanga: { lat: 7.1254, lon: -73.1198 },
  pereira: { lat: 4.8133, lon: -75.6961 },
  manizales: { lat: 5.0689, lon: -75.5174 },
  ibague: { lat: 4.4389, lon: -75.2322 },
  cucuta: { lat: 7.8939, lon: -72.5078 },
  'santa marta': { lat: 11.2408, lon: -74.199 },
  buenaventura: { lat: 3.8801, lon: -77.0312 },
  pasto: { lat: 1.2136, lon: -77.2811 },
  villavicencio: { lat: 4.142, lon: -73.6266 },
  neiva: { lat: 2.9273, lon: -75.2819 },
  armenia: { lat: 4.5339, lon: -75.6811 },
  girardot: { lat: 4.3014, lon: -74.8061 },
  tunja: { lat: 5.5353, lon: -73.3678 },
};

export const COLOMBIA_QUICK_CITIES = [
  'Medellín',
  'Bogotá',
  'Cali',
  'Barranquilla',
  'Cartagena',
  'Bucaramanga',
  'Pereira',
  'Manizales',
  'Ibagué',
];

export interface PresetFixedRoute {
  codigoManifiesto: string;
  origenNombre: string;
  origenLat: number;
  origenLon: number;
  destinoNombre: string;
  destinoLat: number;
  destinoLon: number;
  distanciaTotalKm: number;
  tiempoEstimadoBaseMin: number;
}

export interface GeocodedCandidate {
  lat: number;
  lon: number;
  nombre: string;
  direccionResuelta: string;
  score: number;
}

export const PRESET_FIXED_ROUTES: PresetFixedRoute[] = [
  {
    codigoManifiesto: 'MAN-40-BOG-GIR',
    origenNombre: 'Bogotá (Terminal Carga)',
    origenLat: 4.711,
    origenLon: -74.0721,
    destinoNombre: 'Girardot (Centro Logístico)',
    destinoLat: 4.3014,
    destinoLon: -74.8061,
    distanciaTotalKm: 135.5,
    tiempoEstimadoBaseMin: 180,
  },
  {
    codigoManifiesto: 'MAN-25-BOG-MED',
    origenNombre: 'Bogotá (Terminal Salitre)',
    origenLat: 4.6533,
    origenLon: -74.1089,
    destinoNombre: 'Medellín (Parque Industrial)',
    destinoLat: 6.2442,
    destinoLon: -75.5812,
    distanciaTotalKm: 420.0,
    tiempoEstimadoBaseMin: 480,
  },
  {
    codigoManifiesto: 'MAN-40-CAL-BUE',
    origenNombre: 'Cali (Zona Franca)',
    origenLat: 3.4516,
    origenLon: -76.532,
    destinoNombre: 'Buenaventura (Puerto Marítimo)',
    destinoLat: 3.8801,
    destinoLon: -77.0312,
    distanciaTotalKm: 125.0,
    tiempoEstimadoBaseMin: 150,
  },
  {
    codigoManifiesto: 'MAN-29-MED-MAN',
    origenNombre: 'Medellín (Centro Logístico)',
    origenLat: 6.2442,
    origenLon: -75.5812,
    destinoNombre: 'Manizales (Terminal)',
    destinoLat: 5.0689,
    destinoLon: -75.5174,
    distanciaTotalKm: 215.0,
    tiempoEstimadoBaseMin: 280,
  },
];

/**
 * Normaliza nomenclatura vial colombiana: "Cl. 45b#103a70" -> "Calle 45b # 103a - 70"
 */
export function normalizeColombianAddress(raw: string): string {
  return raw
    .trim()
    .replace(/\b(cl\.?|cll\.?)\s*/gi, 'Calle ')
    .replace(/\b(cra\.?|cr\.?|kr\.?)\s*/gi, 'Carrera ')
    .replace(/\b(diag\.?|dg\.?)\s*/gi, 'Diagonal ')
    .replace(/\b(transv\.?|tv\.?)\s*/gi, 'Transversal ')
    .replace(/\b(av\.?)\s*/gi, 'Avenida ')
    .replace(/\s*#\s*/g, ' # ')
    .replace(/(#\s*\d+\s*[a-zA-Z]{0,2})\s*-?\s*(\d+)/g, '$1 - $2')
    .replace(/\s+/g, ' ')
    .trim();
}

function looksLikeStreetAddress(text: string): boolean {
  return /#|calle|carrera|diagonal|transversal|avenida|\bcl\b|\bcra\b|\bkr\b|\bav\b|\d+\s*-\s*\d+/i.test(
    text,
  );
}

function appendCityIfMissing(address: string, city?: string): string {
  const cleanCity = city?.trim();
  if (!cleanCity) return address;
  const normAddr = address.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const normCity = cleanCity.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (normAddr.includes(normCity)) return address;
  return `${address}, ${cleanCity}, Colombia`;
}

export async function searchAddressCandidates(
  query: string,
  city?: string,
): Promise<GeocodedCandidate[]> {
  const clean = query.trim();
  if (!clean) return [];

  const normalized = normalizeColombianAddress(clean);
  const fullQuery = appendCityIfMissing(normalized, city);

  try {
    const arcgisUrl =
      'https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?f=json&countryCode=COL&maxLocations=4&SingleLine=' +
      encodeURIComponent(fullQuery);
    const res = await fetch(arcgisUrl);
    const data = await res.json();
    const candidates = Array.isArray(data?.candidates) ? data.candidates : [];

    const valid = candidates
      .filter((c: any) => c?.location && Number.isFinite(c.location.y) && Number.isFinite(c.location.x) && (c.score ?? 0) >= 65)
      .map((c: any) => ({
        lat: Number(c.location.y),
        lon: Number(c.location.x),
        nombre: c.address || fullQuery,
        direccionResuelta: c.address || fullQuery,
        score: Number(c.score || 0),
      }));

    if (valid.length > 0) {
      return valid;
    }
  } catch {
    // Continuar con respaldo Nominatim
  }

  try {
    const nomUrl =
      'https://nominatim.openstreetmap.org/search?format=json&countrycodes=co&limit=3&q=' +
      encodeURIComponent(fullQuery);
    const res = await fetch(nomUrl);
    const data = await res.json();
    if (Array.isArray(data) && data.length > 0) {
      return data.map((item: any) => ({
        lat: parseFloat(item.lat),
        lon: parseFloat(item.lon),
        nombre: item.display_name || fullQuery,
        direccionResuelta: item.display_name || fullQuery,
        score: 80,
      }));
    }
  } catch {
    // Sin conexión a geocodificadores externos
  }

  return [];
}

export async function geocodeLocation(
  query: string,
  city?: string,
): Promise<{ lat: number; lon: number; nombre: string }> {
  const clean = query.trim();
  if (!clean) {
    throw new Error('Ingrese una dirección o ciudad válida.');
  }

  const normalizedPlain = clean
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  // Si es solo nombre de ciudad sin dirección específica, usar nodo logístico conocido
  if (!looksLikeStreetAddress(clean)) {
    for (const [key, coords] of Object.entries(LOGISTIC_NODES)) {
      if (normalizedPlain === key || normalizedPlain.startsWith(`${key} (`)) {
        return { lat: coords.lat, lon: coords.lon, nombre: clean };
      }
    }
  }

  // Buscar coincidencia exacta con ArcGIS / Nominatim
  const candidates = await searchAddressCandidates(clean, city);
  if (candidates.length > 0) {
    const best = candidates[0];
    return {
      lat: best.lat,
      lon: best.lon,
      nombre: best.direccionResuelta,
    };
  }

  // Segundo intento sin símbolo # si el usuario escribió formato muy compacto
  if (clean.includes('#')) {
    const relaxed = normalizeColombianAddress(clean).replace(/#/g, ' ');
    const retry = await searchAddressCandidates(relaxed, city);
    if (retry.length > 0) {
      const best = retry[0];
      return {
        lat: best.lat,
        lon: best.lon,
        nombre: best.direccionResuelta,
      };
    }
  }

  throw new Error(
    `No se encontró la dirección "${clean}". Incluye la ciudad o verifica el formato, por ejemplo: Calle 45B # 103A - 70, Medellín.`,
  );
}

export async function reverseGeocodeLocation(lat: number, lon: number): Promise<string | null> {
  try {
    const url = `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode?f=json&location=${lon},${lat}`;
    const res = await fetch(url);
    const data = await res.json();
    const addr = data?.address;
    if (addr) {
      const parts = [addr.Address, addr.Neighborhood, addr.City].filter(
        (p) => typeof p === 'string' && p.trim().length > 0,
      );
      if (parts.length > 0) return parts.join(', ');
      if (typeof addr.Match_addr === 'string' && addr.Match_addr.trim()) {
        return addr.Match_addr.trim();
      }
    }
  } catch {
    // Fallback silencioso si no hay conexión
  }
  return null;
}

export async function calculateRoadMetrics(
  origenLat: number,
  origenLon: number,
  destinoLat: number,
  destinoLon: number,
): Promise<{ distanciaKm: number; tiempoBaseMin: number }> {
  const dLat = (destinoLat - origenLat) * (Math.PI / 180);
  const dLon = (destinoLon - origenLon) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(origenLat * (Math.PI / 180)) *
      Math.cos(destinoLat * (Math.PI / 180)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const kmDirecto = 6371 * c;

  if (kmDirecto < 0.08) {
    throw new Error(
      'La dirección de salida y la de entrada cayeron en el mismo punto. Verifique ambas direcciones y sus ciudades.',
    );
  }

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${origenLon},${origenLat};${destinoLon},${destinoLat}?overview=false`;
    const res = await fetch(url);
    const data = await res.json();
    if (data.routes && data.routes.length > 0) {
      const distanceMeters = data.routes[0].distance;
      const durationSeconds = data.routes[0].duration;
      const km = Math.max(0.1, Math.round((distanceMeters / 1000) * 10) / 10);
      const min = Math.max(1, Math.round(durationSeconds / 60));
      return {
        distanciaKm: km,
        tiempoBaseMin: min,
      };
    }
  } catch {
    // Fallback geodésico si OSRM no responde
  }

  const kmCarretera = Math.max(0.2, Math.round(kmDirecto * 1.35 * 10) / 10);
  const minEstimados = Math.max(2, Math.round((kmCarretera / 45) * 60));
  return { distanciaKm: kmCarretera, tiempoBaseMin: minEstimados };
}
