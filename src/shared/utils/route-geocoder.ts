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

export async function geocodeLocation(
  query: string,
): Promise<{ lat: number; lon: number; nombre: string }> {
  const clean = query.trim();
  const normalized = clean
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  for (const [key, coords] of Object.entries(LOGISTIC_NODES)) {
    if (normalized.includes(key)) {
      return { lat: coords.lat, lon: coords.lon, nombre: clean };
    }
  }

  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&countrycodes=co&limit=1&q=${encodeURIComponent(
        clean,
      )}`,
    );
    const data = await res.json();
    if (data && data.length > 0) {
      return {
        lat: parseFloat(data[0].lat),
        lon: parseFloat(data[0].lon),
        nombre: clean,
      };
    }
  } catch {
    // Usar respaldo de nodo central si Nominatim no responde
  }

  return { lat: 4.711, lon: -74.0721, nombre: clean };
}

export async function calculateRoadMetrics(
  origenLat: number,
  origenLon: number,
  destinoLat: number,
  destinoLon: number,
): Promise<{ distanciaKm: number; tiempoBaseMin: number }> {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${origenLon},${origenLat};${destinoLon},${destinoLat}?overview=false`;
    const res = await fetch(url);
    const data = await res.json();
    if (data.routes && data.routes.length > 0) {
      const distanceMeters = data.routes[0].distance;
      const durationSeconds = data.routes[0].duration;
      return {
        distanciaKm: Math.round((distanceMeters / 1000) * 10) / 10,
        tiempoBaseMin: Math.round(durationSeconds / 60),
      };
    }
  } catch {
    // Fallback geodésico si OSRM no responde
  }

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
  const kmCarretera = Math.round(kmDirecto * 1.35 * 10) / 10;
  const minEstimados = Math.round((kmCarretera / 45) * 60);
  return { distanciaKm: kmCarretera, tiempoBaseMin: minEstimados };
}
