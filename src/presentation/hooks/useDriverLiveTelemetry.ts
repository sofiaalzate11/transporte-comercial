import { useEffect, useMemo, useRef } from 'react';
import { Platform } from 'react-native';
import * as Location from 'expo-location';
import { useAuth } from '../context/AuthContext';
import { useRoutesStore } from '../stores/routes.store';
import { ApiDataSource } from '../../data/datasources/api.datasource';

const apiDs = new ApiDataSource();

interface LiveCoords {
  latitude: number;
  longitude: number;
  speedKmh: number;
  altitude: number;
}

/**
 * Mantiene transmisión GPS real del conductor cada 6 s mientras tenga una ruta activa,
 * independientemente de la pestaña abierta o si el vehículo está detenido.
 */
export function useDriverLiveTelemetry() {
  const { usuario } = useAuth();
  const { rutas, cargarDatos } = useRoutesStore();
  const latestCoordsRef = useRef<LiveCoords | null>(null);
  const lastSentMsRef = useRef<number>(0);

  const esConductor = useMemo(() => {
    if (!usuario) return false;
    if (usuario.rol) return usuario.rol === 'conductor';
    return !usuario.correo?.includes('operador') && !usuario.correo?.includes('cliente');
  }, [usuario]);

  const rutaActiva = useMemo(() => {
    return (
      rutas.find(
        (r) =>
          r.estado === 'en_ruta' ||
          r.estado === 'retrasada' ||
          r.estado === 'en_suspension',
      ) || null
    );
  }, [rutas]);

  const rutaActivaIdRef = useRef<string | null>(null);
  rutaActivaIdRef.current = rutaActiva?.id || null;

  useEffect(() => {
    if (esConductor && rutas.length === 0) {
      void cargarDatos();
    }
  }, [esConductor, rutas.length, cargarDatos]);

  useEffect(() => {
    if (!esConductor) return;
    let active = true;
    let mobileSub: Location.LocationSubscription | null = null;
    let webWatchId: number | null = null;

    const sendNow = async (coords: LiveCoords, force = false) => {
      const routeId = rutaActivaIdRef.current;
      if (!routeId) return;
      const now = Date.now();
      if (!force && now - lastSentMsRef.current < 5000) return;
      lastSentMsRef.current = now;

      try {
        await apiDs.sendTelemetryBatch({
          routeId,
          points: [
            {
              latitude: coords.latitude,
              longitude: coords.longitude,
              speedKmh: coords.speedKmh,
              altitude: coords.altitude,
              batteryLevel: 100,
              capturedAt: new Date().toISOString(),
            },
          ],
        });
      } catch {
        // Reintentará en el próximo ciclo
      }
    };

    const startSensor = async () => {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.geolocation) {
        webWatchId = navigator.geolocation.watchPosition(
          (pos) => {
            if (!active) return;
            const next: LiveCoords = {
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              speedKmh: pos.coords.speed ? Math.max(0, Math.round(pos.coords.speed * 3.6)) : 0,
              altitude: Number(pos.coords.altitude || 0),
            };
            latestCoordsRef.current = next;
            void sendNow(next, false);
          },
          () => {},
          { enableHighAccuracy: true, maximumAge: 3000, timeout: 12000 },
        );
        return;
      }

      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted' || !active) return;

        // Captura inicial inmediata
        try {
          const initial = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.High,
          });
          if (active) {
            const first: LiveCoords = {
              latitude: initial.coords.latitude,
              longitude: initial.coords.longitude,
              speedKmh: initial.coords.speed
                ? Math.max(0, Math.round(initial.coords.speed * 3.6))
                : 0,
              altitude: Number(initial.coords.altitude || 0),
            };
            latestCoordsRef.current = first;
            void sendNow(first, true);
          }
        } catch {}

        mobileSub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.High,
            timeInterval: 5000,
            distanceInterval: 0,
          },
          (loc) => {
            if (!active) return;
            const next: LiveCoords = {
              latitude: loc.coords.latitude,
              longitude: loc.coords.longitude,
              speedKmh: loc.coords.speed ? Math.max(0, Math.round(loc.coords.speed * 3.6)) : 0,
              altitude: Number(loc.coords.altitude || 0),
            };
            latestCoordsRef.current = next;
            void sendNow(next, false);
          },
        );
      } catch {}
    };

    void startSensor();

    // Latido periódico cada 6 s aunque el dispositivo esté quieto
    const heartbeat = setInterval(() => {
      if (!active || !rutaActivaIdRef.current) return;
      if (latestCoordsRef.current) {
        void sendNow(latestCoordsRef.current, true);
      } else if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (!active) return;
            const next: LiveCoords = {
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              speedKmh: pos.coords.speed ? Math.max(0, Math.round(pos.coords.speed * 3.6)) : 0,
              altitude: Number(pos.coords.altitude || 0),
            };
            latestCoordsRef.current = next;
            void sendNow(next, true);
          },
          () => {},
          { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 },
        );
      }
    }, 6000);

    return () => {
      active = false;
      clearInterval(heartbeat);
      if (mobileSub) mobileSub.remove();
      if (
        Platform.OS === 'web' &&
        webWatchId !== null &&
        typeof navigator !== 'undefined' &&
        navigator.geolocation
      ) {
        navigator.geolocation.clearWatch(webWatchId);
      }
    };
  }, [esConductor]);
}
