import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as TaskManager from 'expo-task-manager';
import * as Location from 'expo-location';
import { SQLiteDataSource } from '../datasources/sqlite.datasource';
import { ApiDataSource } from '../datasources/api.datasource';

export const LOCATION_TASK_NAME = 'background-location-task';
const ACTIVE_ROUTE_KEY = '@active_telemetry_route_id';

const sqliteDs = new SQLiteDataSource();
const apiDs = new ApiDataSource();

export async function setActiveTelemetryRoute(routeId: string | null): Promise<void> {
  try {
    if (routeId) {
      await AsyncStorage.setItem(ACTIVE_ROUTE_KEY, routeId);
    } else {
      await AsyncStorage.removeItem(ACTIVE_ROUTE_KEY);
    }
  } catch {
    // Ignorar error de caché en entorno restringido
  }
}

export async function getActiveTelemetryRoute(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(ACTIVE_ROUTE_KEY);
  } catch {
    return null;
  }
}

// Tarea en segundo plano para registrar puntos GPS cada 30 segundos
if (Platform.OS !== 'web') {
  TaskManager.defineTask(LOCATION_TASK_NAME, async ({ data, error }: any) => {
    if (error) {
      console.error('Error en tarea de telemetría de fondo:', error);
      return;
    }

    if (data) {
      const { locations } = data;
      const location = locations?.[0];
      const activeRouteId = await getActiveTelemetryRoute();

      if (location && activeRouteId) {
        await sqliteDs.addTelemetryPoint(
          activeRouteId,
          location.coords.latitude,
          location.coords.longitude,
          location.coords.speed ? Math.max(0, location.coords.speed * 3.6) : 0,
          location.coords.altitude ?? 0,
        );

        await flushTelemetryBuffer();
      }
    }
  });
}

export async function flushTelemetryBuffer(): Promise<number> {
  if (Platform.OS === 'web') return 0;

  const pending = await sqliteDs.getUnsyncedTelemetry(25);
  if (pending.length === 0) return 0;

  try {
    const byRoute = new Map<string, any[]>();
    for (const point of pending) {
      const list = byRoute.get(point.ruta_id) ?? [];
      list.push(point);
      byRoute.set(point.ruta_id, list);
    }

    let syncedTotal = 0;
    for (const [routeId, points] of byRoute.entries()) {
      await apiDs.sendTelemetryBatch({
        routeId,
        points: points.map((p) => ({
          latitude: p.latitud,
          longitude: p.longitud,
          speedKmh: p.velocidad_kmh ?? 0,
          altitude: p.altitud ?? 0,
          batteryLevel: p.bateria_nivel ?? 100,
          capturedAt: p.timestamp_captura,
        })),
      });
      await sqliteDs.markTelemetrySynced(points.map((p) => p.id));
      syncedTotal += points.length;
    }
    return syncedTotal;
  } catch {
    // Sin señal en cordillera: los puntos permanecen en SQLite local
    return 0;
  }
}

export async function startBackgroundTelemetry(routeId?: string): Promise<boolean> {
  if (routeId) {
    await setActiveTelemetryRoute(routeId);
  }

  if (Platform.OS === 'web') {
    return true;
  }

  try {
    const { status: foregroundStatus } = await Location.requestForegroundPermissionsAsync();
    if (foregroundStatus !== 'granted') return false;

    const { status: backgroundStatus } = await Location.requestBackgroundPermissionsAsync();
    if (backgroundStatus !== 'granted') return false;

    const alreadyStarted = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME);
    if (alreadyStarted) return true;

    await Location.startLocationUpdatesAsync(LOCATION_TASK_NAME, {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: 30000, // Cada 30 segundos para proteger batería
      distanceInterval: 100, // O cada 100 metros recorridos
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: 'Transporte Colombia - Monitoreo Activo',
        notificationBody: 'Registrando telemetría y novedades viales en carretera.',
        notificationColor: '#1e3a8a',
      },
    });
    return true;
  } catch {
    return false;
  }
}

export async function stopBackgroundTelemetry(): Promise<void> {
  await setActiveTelemetryRoute(null);
  if (Platform.OS === 'web') return;

  try {
    const hasStarted = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME);
    if (hasStarted) {
      await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME);
    }
  } catch {
    // Evitar errores si el servicio ya estaba detenido
  }
}

export async function getCurrentGpsCoordinates(
  fallbackLat = 4.711,
  fallbackLon = -74.0721,
): Promise<{ latitude: number; longitude: number }> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status === 'granted') {
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      return {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      };
    }
  } catch {
    // Usar coordenadas de respaldo si el GPS no está disponible
  }
  return { latitude: fallbackLat, longitude: fallbackLon };
}
