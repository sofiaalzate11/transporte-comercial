import axios from 'axios';

/**
 * Extrae una explicación clara del motivo del error sin exponer códigos HTTP técnicos.
 */
export function obtenerMensajeErrorAmigable(
  error: unknown,
  fallback = 'No se pudo completar la acción. Inténtalo nuevamente.',
): string {
  if (!error) return fallback;

  if (typeof error === 'string') {
    return limpiarTextoTecnico(error, fallback);
  }

  if (axios.isAxiosError(error)) {
    const serverMessage = error.response?.data?.message;
    if (Array.isArray(serverMessage) && serverMessage.length > 0) {
      return limpiarTextoTecnico(serverMessage.join('. '), fallback);
    }
    if (typeof serverMessage === 'string' && serverMessage.trim().length > 0) {
      return limpiarTextoTecnico(serverMessage, fallback);
    }

    if (!error.response) {
      return 'Sin conexión con el servidor. Verifica tu señal de internet.';
    }

    const status = error.response.status;
    if (status === 400) {
      return 'La operación no cumple las reglas del despacho. Verifica el estado del conductor y la ruta.';
    }
    if (status === 401) {
      return 'Tu sesión venció. Ingresa nuevamente con tus credenciales.';
    }
    if (status === 403) {
      return 'Tu rol no tiene permisos para realizar esta acción.';
    }
    if (status === 404) {
      return 'No se encontró la ruta o el registro solicitado.';
    }
    if (status === 409) {
      return 'Ya existe un registro conflictivo para esta operación.';
    }
    if (status >= 500) {
      return 'El servidor presentó una falla temporal. Intenta en unos segundos.';
    }
  }

  const rawMessage = (error as any)?.message;
  if (typeof rawMessage === 'string' && rawMessage.trim().length > 0) {
    return limpiarTextoTecnico(rawMessage, fallback);
  }

  return fallback;
}

function limpiarTextoTecnico(text: string, fallback: string): string {
  const trimmed = text.trim();
  if (
    /Request failed with status code/i.test(trimmed) ||
    /AxiosError/i.test(trimmed) ||
    /Network Error/i.test(trimmed) ||
    /timeout of \d+ms exceeded/i.test(trimmed)
  ) {
    if (/Network Error|timeout/i.test(trimmed)) {
      return 'Sin conexión con el servidor. Verifica tu señal de internet.';
    }
    return fallback;
  }
  return trimmed;
}
