/**
 * Utilidades de formateo vial, temporal y monetario para Colombia.
 */

export function formatearKm(distanciaKm: number): string {
  if (!Number.isFinite(distanciaKm) || distanciaKm < 0) return '0.0 km';
  return `${distanciaKm.toFixed(1)} km`;
}

export function formatearMinutos(minutos: number): string {
  if (!Number.isFinite(minutos) || minutos <= 0) return '0 min';
  const total = Math.round(minutos);
  const horas = Math.floor(total / 60);
  const restoMin = total % 60;
  if (horas === 0) return `${restoMin} min`;
  if (restoMin === 0) return `${horas}h 0m`;
  return `${horas}h ${restoMin}m`;
}

export function formatearMonedaCop(valorCop: number): string {
  if (!Number.isFinite(valorCop) || valorCop < 0) return '$ 0 COP';
  const entero = Math.round(valorCop);
  const formateado = entero.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `$ ${formateado} COP`;
}

export function formatearPesoToneladas(pesoKg: number): string {
  if (!Number.isFinite(pesoKg) || pesoKg < 0) return '0.0 Ton';
  const toneladas = pesoKg / 1000;
  return `${toneladas.toFixed(1)} Ton`;
}

export function formatearHoraColombia(fechaIso: string): string {
  try {
    const date = new Date(fechaIso);
    if (Number.isNaN(date.getTime())) return '--:--';
    return date.toLocaleTimeString('es-CO', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '--:--';
  }
}
