import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  StyleSheet,
  Text,
  ActivityIndicator,
  Platform,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { WebView } from 'react-native-webview';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../src/presentation/context/AuthContext';
import { isRouteOpen, useRoutesStore } from '../../src/presentation/stores/routes.store';
import {
  ApiDataSource,
  LiveTelemetryPoint,
} from '../../src/data/datasources/api.datasource';
import { formatearKm, formatearMinutos } from '../../src/shared/utils/formatters';
import { reverseGeocodeLocation } from '../../src/shared/utils/route-geocoder';

const apiDs = new ApiDataSource();

interface LiveLocationState {
  latitude: number;
  longitude: number;
  speedKmh: number;
  accuracyMeters: number;
  isSimulated?: boolean;
}

interface SimMetricsState {
  progressPct: number;
  traveledKm: number;
  remainingKm: number;
  totalKm: number;
  etaRemainingMin: number;
  delayMin: number;
  nearbyIncidentsCount: number;
  nearestIncidentDesc?: string;
  speedKmh: number;
}

function formatSignalClock(iso?: string): string {
  if (!iso) return '--:--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  return d.toLocaleTimeString('es-CO', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export default function MapaScreen() {
  const { usuario } = useAuth();
  const { rutas, incidentes, rutaSeleccionada } = useRoutesStore();
  const webViewRef = useRef<any>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const lastGeocodedCoords = useRef<{ lat: number; lon: number } | null>(null);
  const lastTelemetrySentMs = useRef<number>(0);

  const rolActual = useMemo(() => {
    if (usuario?.rol) return usuario.rol;
    if (usuario?.correo?.includes('operador')) return 'operador';
    if (usuario?.correo?.includes('cliente')) return 'consulta';
    return 'conductor';
  }, [usuario]);

  const esOperador = rolActual === 'operador';
  const esConductor = rolActual === 'conductor';

  // Nunca trazar rutas canceladas ni completadas; si no hay selección, tomar la ruta abierta prioritaria
  const rutaActivaMapa = useMemo(() => {
    if (rutaSeleccionada && isRouteOpen(rutaSeleccionada.estado)) {
      return rutaSeleccionada;
    }
    return rutas.find((r) => isRouteOpen(r.estado)) || null;
  }, [rutaSeleccionada, rutas]);

  const [livePos, setLivePos] = useState<LiveLocationState | null>(null);
  const [fleetPoints, setFleetPoints] = useState<LiveTelemetryPoint[]>([]);
  const [driverAddress, setDriverAddress] = useState<string | null>(null);
  const [followDriver, setFollowDriver] = useState<boolean>(false);
  const [simMode, setSimMode] = useState<boolean>(false);
  const [simPlaying, setSimPlaying] = useState<boolean>(false);
  const [simMetrics, setSimMetrics] = useState<SimMetricsState | null>(null);
  const [legendVisible, setLegendVisible] = useState<boolean>(false);
  const [gpsStatus, setGpsStatus] = useState<'buscando' | 'activo' | 'denegado'>('buscando');
  const simModeRef = useRef<boolean>(false);
  const wasSimModeRef = useRef<boolean>(false);
  const realGpsPosRef = useRef<LiveLocationState | null>(null);

  const sendMapMessage = (payload: Record<string, any>) => {
    if (Platform.OS === 'web') {
      try {
        iframeRef.current?.contentWindow?.postMessage(payload, '*');
      } catch {
        // Iframe en inicialización
      }
      return;
    }

    const serialized = JSON.stringify(payload);
    webViewRef.current?.injectJavaScript(
      `window.dispatchEvent(new MessageEvent('message', { data: ${serialized} })); true;`,
    );
  };

  const pushDriverLocationToMap = (
    pos: LiveLocationState,
    shouldFollow: boolean,
    isSimulatedOverride?: boolean,
  ) => {
    sendMapMessage({
      type: 'DRIVER_LOCATION_UPDATE',
      lat: pos.latitude,
      lon: pos.longitude,
      speedKmh: pos.speedKmh,
      accuracy: pos.accuracyMeters,
      follow: shouldFollow,
      isSimulated: isSimulatedOverride ?? Boolean(pos.isSimulated),
    });
  };

  const pushFleetToMap = (points: LiveTelemetryPoint[], focusRouteId?: string | null) => {
    sendMapMessage({
      type: 'FLEET_TELEMETRY_UPDATE',
      points,
      focusRouteId: focusRouteId || null,
    });
  };

  const applySimEventPayload = (data: any) => {
    const nextPos: LiveLocationState = {
      latitude: Number(data.lat),
      longitude: Number(data.lon),
      speedKmh: Number(data.speedKmh ?? 60),
      accuracyMeters: 5,
      isSimulated: true,
    };
    setGpsStatus('activo');
    setLivePos(nextPos);
    if (typeof data.remainingKm === 'number') {
      setSimMetrics({
        progressPct: Number(data.progressPct ?? 0),
        traveledKm: Number(data.traveledKm ?? 0),
        remainingKm: Number(data.remainingKm ?? 0),
        totalKm: Number(data.totalKm ?? 0),
        etaRemainingMin: Number(data.etaRemainingMin ?? 0),
        delayMin: Number(data.delayMin ?? 0),
        nearbyIncidentsCount: Number(data.nearbyIncidentsCount ?? 0),
        nearestIncidentDesc: data.nearestIncidentDesc || undefined,
        speedKmh: Number(data.speedKmh ?? 60),
      });
    }
  };

  const restoreRealGpsSignal = async () => {
    if (realGpsPosRef.current) {
      const realPos: LiveLocationState = { ...realGpsPosRef.current, isSimulated: false };
      lastGeocodedCoords.current = null;
      setLivePos(realPos);
      pushDriverLocationToMap(realPos, true, false);
    }

    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (simModeRef.current) return;
          const freshPos: LiveLocationState = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            speedKmh: position.coords.speed
              ? Math.max(0, Math.round(position.coords.speed * 3.6))
              : 0,
            accuracyMeters: Math.round(position.coords.accuracy || 20),
            isSimulated: false,
          };
          realGpsPosRef.current = freshPos;
          lastGeocodedCoords.current = null;
          setGpsStatus('activo');
          setLivePos(freshPos);
          pushDriverLocationToMap(freshPos, true, false);
        },
        () => {},
        { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 },
      );
      return;
    }

    try {
      const { status } = await Location.getForegroundPermissionsAsync();
      if (status !== 'granted') return;
      const current = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      if (simModeRef.current) return;
      const freshPos: LiveLocationState = {
        latitude: current.coords.latitude,
        longitude: current.coords.longitude,
        speedKmh: current.coords.speed
          ? Math.max(0, Math.round(current.coords.speed * 3.6))
          : 0,
        accuracyMeters: Math.round(current.coords.accuracy || 15),
        isSimulated: false,
      };
      realGpsPosRef.current = freshPos;
      lastGeocodedCoords.current = null;
      setGpsStatus('activo');
      setLivePos(freshPos);
      pushDriverLocationToMap(freshPos, true, false);
    } catch {
      // Mantiene realGpsPosRef si el sensor está temporalmente ocupado
    }
  };

  // Transmitir telemetría real del conductor al backend
  const transmitTelemetryPoint = async (
    pos: LiveLocationState,
    forceImmediate = false,
  ) => {
    if (pos.isSimulated || simModeRef.current) return;
    const rutaTransmision =
      rutaActivaMapa &&
      (rutaActivaMapa.estado === 'en_ruta' ||
        rutaActivaMapa.estado === 'en_suspension' ||
        rutaActivaMapa.estado === 'retrasada')
        ? rutaActivaMapa
        : rutas.find(
            (r) =>
              r.estado === 'en_ruta' ||
              r.estado === 'en_suspension' ||
              r.estado === 'retrasada',
          ) || null;

    if (!rutaTransmision) return;

    const now = Date.now();
    if (!forceImmediate && now - lastTelemetrySentMs.current < 5000) return;
    lastTelemetrySentMs.current = now;

    try {
      await apiDs.sendTelemetryBatch({
        routeId: rutaTransmision.id,
        points: [
          {
            latitude: pos.latitude,
            longitude: pos.longitude,
            speedKmh: pos.speedKmh,
            altitude: 0,
            batteryLevel: 100,
            capturedAt: new Date().toISOString(),
          },
        ],
      });
    } catch {
      // Ignorar si no hay red en carretera
    }
  };

  useEffect(() => {
    const wasSim = wasSimModeRef.current;
    wasSimModeRef.current = simMode;
    simModeRef.current = simMode;
    sendMapMessage({
      type: 'SET_SIM_MODE',
      enabled: simMode,
      clearDriverMarker: esOperador,
      initAtOrigin: simMode,
    });

    if (!simMode && wasSim) {
      setSimPlaying(false);
      setSimMetrics(null);
      sendMapMessage({ type: 'SET_ROUTE_PLAYBACK', playing: false });

      if (esOperador) {
        setLivePos(null);
        setDriverAddress(null);
        apiDs
          .fetchLiveTelemetry()
          .then((points) => {
            setFleetPoints(points);
            pushFleetToMap(points, rutaActivaMapa?.id || points[0]?.routeId || null);
          })
          .catch(() => {
            pushFleetToMap(fleetPoints, rutaActivaMapa?.id || fleetPoints[0]?.routeId || null);
          });
      } else if (esConductor) {
        void restoreRealGpsSignal();
      }
    }
  }, [simMode, esOperador, esConductor, rutaActivaMapa]);

  // Escuchar eventos simulados desde iframe web (solo vista local, sin sobrescribir GPS real)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const handleMessage = (event: MessageEvent) => {
      const data = event.data;
      if (data && data.type === 'MAP_SIM_LOCATION') {
        applySimEventPayload(data);
      }
      if (data && data.type === 'ROUTE_PLAYBACK_ENDED') {
        setSimPlaying(false);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [rutaActivaMapa]);

  // Operador: consultar telemetría real de conductores activos desde PostgreSQL cada 4 s
  useEffect(() => {
    if (!esOperador) return;
    let active = true;

    const loadFleet = async () => {
      try {
        const points = await apiDs.fetchLiveTelemetry();
        if (!active) return;
        setFleetPoints(points);
      } catch {
        // Reintentará en el siguiente ciclo
      }
    };

    void loadFleet();
    const timer = setInterval(loadFleet, 4000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [esOperador]);

  // Empujar puntos de flota al mapa cada vez que cambian o se desactiva simulación
  useEffect(() => {
    if (!esOperador || simMode) return;
    pushFleetToMap(fleetPoints);
  }, [fleetPoints, esOperador, simMode]);

  // Conductor: leer GPS real del dispositivo (celular GNSS o navegador) sin filtro de 10 m
  useEffect(() => {
    if (!esConductor) return;
    let active = true;
    let mobileSub: Location.LocationSubscription | null = null;
    let webWatchId: number | null = null;

    const startWatching = async () => {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.geolocation) {
        webWatchId = navigator.geolocation.watchPosition(
          (position) => {
            if (!active) return;
            const nextPos: LiveLocationState = {
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
              speedKmh: position.coords.speed
                ? Math.max(0, Math.round(position.coords.speed * 3.6))
                : 0,
              accuracyMeters: Math.round(position.coords.accuracy || 20),
              isSimulated: false,
            };
            realGpsPosRef.current = nextPos;
            if (simModeRef.current) return;
            setGpsStatus('activo');
            setLivePos(nextPos);
          },
          () => {
            if (active) setGpsStatus('denegado');
          },
          { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 },
        );
        return;
      }

      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
          if (active) setGpsStatus('denegado');
          return;
        }

        mobileSub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.High,
            timeInterval: 5000,
            distanceInterval: 0,
          },
          (location) => {
            if (!active) return;
            const nextPos: LiveLocationState = {
              latitude: location.coords.latitude,
              longitude: location.coords.longitude,
              speedKmh: location.coords.speed
                ? Math.max(0, Math.round(location.coords.speed * 3.6))
                : 0,
              accuracyMeters: Math.round(location.coords.accuracy || 15),
              isSimulated: false,
            };
            realGpsPosRef.current = nextPos;
            if (simModeRef.current) return;
            setGpsStatus('activo');
            setLivePos(nextPos);
          },
        );
      } catch {
        if (active) setGpsStatus('denegado');
      }
    };

    void startWatching();

    return () => {
      active = false;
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

  useEffect(() => {
    if (!livePos) return;
    pushDriverLocationToMap(livePos, followDriver, Boolean(livePos.isSimulated || simMode));
    if (esConductor && !simMode && !livePos.isSimulated) {
      void transmitTelemetryPoint(livePos, false);
    }

    const prev = lastGeocodedCoords.current;
    const movedEnough =
      !prev ||
      Math.abs(prev.lat - livePos.latitude) > 0.0005 ||
      Math.abs(prev.lon - livePos.longitude) > 0.0005;

    if (movedEnough) {
      lastGeocodedCoords.current = { lat: livePos.latitude, lon: livePos.longitude };
      reverseGeocodeLocation(livePos.latitude, livePos.longitude).then((addr) => {
        if (addr) setDriverAddress(addr);
      });
    }
  }, [livePos, followDriver, esConductor, simMode, rutaActivaMapa]);

  const latestSignalClock = useMemo(() => {
    if (fleetPoints.length === 0) return null;
    const match = rutaActivaMapa
      ? fleetPoints.find((p) => p.routeId === rutaActivaMapa.id) || fleetPoints[0]
      : fleetPoints[0];
    return formatSignalClock(match?.capturedAt);
  }, [fleetPoints, rutaActivaMapa]);

  const htmlContent = useMemo(() => {
    const centerLat = rutaActivaMapa ? rutaActivaMapa.origenLat : 4.5709;
    const centerLon = rutaActivaMapa ? rutaActivaMapa.origenLon : -74.2973;
    const initialZoom = rutaActivaMapa ? 8 : 6;

    const incidentsJson = JSON.stringify(
      incidentes.map((inc) => ({
        id: inc.id,
        lat: inc.latitud,
        lon: inc.longitud,
        tipo: inc.tipoEvento,
        gravedad: inc.gravedad,
        descripcion: inc.descripcion,
        via: inc.viaCodigo || 'Vía Nacional',
        retraso: inc.retrasoEstimadoMin,
        radio: inc.radioAfectacionKm,
      })),
    );

    const routeJson = JSON.stringify(
      rutaActivaMapa
        ? {
            id: rutaActivaMapa.id,
            origen: {
              lat: rutaActivaMapa.origenLat,
              lon: rutaActivaMapa.origenLon,
              nombre: rutaActivaMapa.origenNombre,
            },
            destino: {
              lat: rutaActivaMapa.destinoLat,
              lon: rutaActivaMapa.destinoLon,
              nombre: rutaActivaMapa.destinoNombre,
            },
            distanciaTotalKm: rutaActivaMapa.distanciaTotalKm,
            tiempoEstimadoBaseMin: rutaActivaMapa.tiempoEstimadoBaseMin,
            estado: rutaActivaMapa.estado,
          }
        : null,
    );

    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
        <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
        <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
        <style>
          html, body, #map { height: 100%; width: 100%; margin: 0; padding: 0; }
          .custom-popup { font-family: sans-serif; font-size: 12px; line-height: 1.4; }
          .badge { display: inline-block; padding: 2px 6px; border-radius: 4px; color: #fff; font-weight: bold; font-size: 10px; margin-bottom: 4px; }
          .badge-critica { background-color: #dc2626; }
          .badge-alta { background-color: #ea580c; }
          .badge-media { background-color: #d97706; }
          .badge-baja { background-color: #0284c7; }

          .marker-container { display: flex; flex-direction: column; align-items: center; }
          .badge-label {
            font-size: 9px;
            font-weight: 800;
            padding: 2px 5px;
            border-radius: 4px;
            color: #ffffff;
            white-space: nowrap;
            margin-bottom: 2px;
            box-shadow: 0 1px 3px rgba(0,0,0,0.3);
          }
          .icon-pin {
            width: 28px;
            height: 28px;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 13px;
            font-weight: 800;
            color: #ffffff;
            box-shadow: 0 2px 5px rgba(0,0,0,0.4);
            border: 2px solid #ffffff;
          }

          .badge-salida { background-color: #16a34a; }
          .pin-salida { background-color: #22c55e; }
          .badge-entrada { background-color: #1d4ed8; }
          .pin-entrada { background-color: #3b82f6; }

          .driver-pin-container { display: flex; flex-direction: column; align-items: center; }
          .badge-driver-live {
            background-color: #0f172a;
            color: #ffffff;
            font-size: 8px;
            font-weight: 800;
            padding: 2px 6px;
            border-radius: 4px;
            margin-bottom: 2px;
            white-space: nowrap;
            display: flex;
            align-items: center;
            gap: 4px;
            box-shadow: 0 1px 4px rgba(15, 23, 42, 0.45);
          }
          .live-dot-green {
            width: 6px;
            height: 6px;
            border-radius: 50%;
            background-color: #22c55e;
            display: inline-block;
          }
          .driver-dot-live {
            width: 30px;
            height: 30px;
            border-radius: 50%;
            background-color: #059669;
            border: 3px solid #ffffff;
            display: flex;
            align-items: center;
            justify-content: center;
            box-shadow: 0 0 0 6px rgba(5, 150, 105, 0.30);
            animation: live-pulse 1.8s infinite ease-in-out;
          }
          @keyframes live-pulse {
            0% { box-shadow: 0 0 0 4px rgba(5, 150, 105, 0.38); }
            50% { box-shadow: 0 0 0 12px rgba(5, 150, 105, 0.08); }
            100% { box-shadow: 0 0 0 4px rgba(5, 150, 105, 0.38); }
          }

          .badge-driver-sim {
            background-color: #5b21b6;
            color: #ffffff;
            font-size: 8px;
            font-weight: 800;
            padding: 2px 6px;
            border-radius: 4px;
            margin-bottom: 2px;
            white-space: nowrap;
            box-shadow: 0 1px 4px rgba(91, 33, 182, 0.45);
          }
          .driver-dot-sim {
            width: 32px;
            height: 32px;
            border-radius: 50%;
            background-color: #7c3aed;
            border: 3px dashed #ffffff;
            display: flex;
            align-items: center;
            justify-content: center;
            box-shadow: 0 0 0 6px rgba(124, 58, 237, 0.28);
            animation: sim-pulse 1.4s infinite ease-in-out;
          }
          @keyframes sim-pulse {
            0% { box-shadow: 0 0 0 4px rgba(124, 58, 237, 0.38); }
            50% { box-shadow: 0 0 0 12px rgba(124, 58, 237, 0.10); }
            100% { box-shadow: 0 0 0 4px rgba(124, 58, 237, 0.38); }
          }

          .incident-pin-container { display: flex; flex-direction: column; align-items: center; }
          .incident-triangle {
            width: 32px;
            height: 32px;
            background-color: #dc2626;
            clip-path: polygon(50% 0%, 0% 100%, 100% 100%);
            display: flex;
            align-items: flex-end;
            justify-content: center;
            padding-bottom: 2px;
            box-shadow: 0 2px 6px rgba(220, 38, 38, 0.5);
          }
          .incident-exclamation {
            color: #ffffff;
            font-weight: 900;
            font-size: 15px;
            font-family: monospace;
          }
          .badge-incidente {
            background-color: #b91c1c;
            color: #ffffff;
            font-size: 8px;
            font-weight: 800;
            padding: 1px 4px;
            border-radius: 3px;
            margin-bottom: 1px;
            white-space: nowrap;
          }
        </style>
      </head>
      <body>
        <div id="map"></div>
        <script>
          const map = L.map('map', { zoomControl: true }).setView([${centerLat}, ${centerLon}], ${initialZoom});

          L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 18,
            attribution: '&copy; OpenStreetMap contributors'
          }).addTo(map);

          const incidents = ${incidentsJson};
          const route = ${routeJson};

          function haversineKm(lat1, lon1, lat2, lon2) {
            const R = 6371;
            const dLat = (lat2 - lat1) * Math.PI / 180;
            const dLon = (lon2 - lon1) * Math.PI / 180;
            const a =
              Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
            return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
          }

          function buildRoutePoints() {
            if (window.__osrmCoords && window.__osrmCoords.length >= 2) {
              return window.__osrmCoords;
            }
            if (!route) return [];
            const pts = [];
            const steps = 40;
            for (let i = 0; i <= steps; i++) {
              const t = i / steps;
              pts.push([
                route.origen.lat + (route.destino.lat - route.origen.lat) * t,
                route.origen.lon + (route.destino.lon - route.origen.lon) * t
              ]);
            }
            return pts;
          }

          const createIncidentIcon = (gravedad) => {
            const colorClass = gravedad === 'critica' ? 'badge-critica' : (gravedad === 'alta' ? 'badge-alta' : 'badge-media');
            return L.divIcon({
              className: 'custom-leaflet-icon',
              html: \`
                <div class="incident-pin-container">
                  <div class="badge-incidente \${colorClass}">INCIDENTE</div>
                  <div class="incident-triangle">
                    <span class="incident-exclamation">!</span>
                  </div>
                </div>
              \`,
              iconSize: [60, 48],
              iconAnchor: [30, 48],
              popupAnchor: [0, -48]
            });
          };

          incidents.forEach(inc => {
            const circleColor = inc.gravedad === 'critica' ? '#dc2626' : (inc.gravedad === 'alta' ? '#ea580c' : '#d97706');
            L.circle([inc.lat, inc.lon], {
              radius: (inc.radio || 1) * 1000,
              color: circleColor,
              fillColor: circleColor,
              fillOpacity: 0.22
            }).addTo(map);

            const popupContent = \`
              <div class="custom-popup">
                <div style="font-weight: 800; color: #b91c1c; margin-bottom: 4px;">ALERTA DE INCIDENTE VIAL</div>
                <span class="badge badge-\${inc.gravedad}">\${inc.tipo.toUpperCase()}</span>
                <div><strong>Vía:</strong> \${inc.via}</div>
                <div><strong>Detalle:</strong> \${inc.descripcion}</div>
                <div><em>Retraso Estimado: +\${inc.retraso} min</em></div>
              </div>
            \`;
            L.marker([inc.lat, inc.lon], { icon: createIncidentIcon(inc.gravedad) })
              .addTo(map)
              .bindPopup(popupContent);
          });

          if (route) {
            const origen = [route.origen.lat, route.origen.lon];
            const destino = [route.destino.lat, route.destino.lon];
            const lineColor = route.estado === 'retrasada' ? '#dc2626' : '#2563eb';

            const iconSalida = L.divIcon({
              className: 'custom-leaflet-icon',
              html: \`
                <div class="marker-container">
                  <div class="badge-label badge-salida">SALIDA</div>
                  <div class="icon-pin pin-salida">A</div>
                </div>
              \`,
              iconSize: [50, 42],
              iconAnchor: [25, 42],
              popupAnchor: [0, -42]
            });

            const iconEntrada = L.divIcon({
              className: 'custom-leaflet-icon',
              html: \`
                <div class="marker-container">
                  <div class="badge-label badge-entrada">ENTRADA</div>
                  <div class="icon-pin pin-entrada">B</div>
                </div>
              \`,
              iconSize: [50, 42],
              iconAnchor: [25, 42],
              popupAnchor: [0, -42]
            });

            L.marker(origen, { icon: iconSalida })
              .addTo(map)
              .bindPopup('<strong>PUNTO DE SALIDA:</strong><br/>' + route.origen.nombre);

            L.marker(destino, { icon: iconEntrada })
              .addTo(map)
              .bindPopup('<strong>PUNTO DE ENTRADA:</strong><br/>' + route.destino.nombre);

            const osrmUrl = 'https://router.project-osrm.org/route/v1/driving/' +
              route.origen.lon + ',' + route.origen.lat + ';' +
              route.destino.lon + ',' + route.destino.lat + '?overview=full&geometries=geojson';

            fetch(osrmUrl)
              .then(function(res) { return res.json(); })
              .then(function(data) {
                if (data.routes && data.routes.length > 0 && data.routes[0].geometry) {
                  window.__osrmCoords = (data.routes[0].geometry.coordinates || []).map(function(c) { return [c[1], c[0]]; });
                  const roadLayer = L.geoJSON(data.routes[0].geometry, {
                    style: {
                      color: lineColor,
                      weight: 5,
                      opacity: 0.88,
                      dashArray: route.estado === 'retrasada' ? '8, 8' : null
                    }
                  }).addTo(map);
                  map.fitBounds(roadLayer.getBounds(), { padding: [45, 45] });
                } else {
                  throw new Error('Sin trazado OSRM');
                }
              })
              .catch(function() {
                window.__osrmCoords = buildRoutePoints();
                const fallbackLine = L.polyline([origen, destino], {
                  color: lineColor,
                  weight: 5,
                  opacity: 0.85,
                  dashArray: route.estado === 'retrasada' ? '8, 8' : null
                }).addTo(map);
                map.fitBounds(fallbackLine.getBounds(), { padding: [45, 45] });
              });
          }

          let driverMarker = null;
          let driverAccuracyCircle = null;
          let simProgressLine = null;
          let simConnectorLine = null;
          const fleetMarkers = {};

          const makeLiveTruckIcon = (labelText) => L.divIcon({
            className: 'custom-leaflet-icon',
            html: \`
              <div class="driver-pin-container">
                <div class="badge-driver-live"><span class="live-dot-green"></span>\${labelText}</div>
                <div class="driver-dot-live">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="1" y="3" width="15" height="13"></rect>
                    <polygon points="16 8 20 8 23 11 23 16 16 16 16 8"></polygon>
                    <circle cx="5.5" cy="18.5" r="2.5"></circle>
                    <circle cx="18.5" cy="18.5" r="2.5"></circle>
                  </svg>
                </div>
              </div>
            \`,
            iconSize: [120, 48],
            iconAnchor: [60, 34],
            popupAnchor: [0, -34]
          });

          const makeSimTruckIcon = (labelText) => L.divIcon({
            className: 'custom-leaflet-icon',
            html: \`
              <div class="driver-pin-container">
                <div class="badge-driver-sim">\${labelText}</div>
                <div class="driver-dot-sim">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                    <polygon points="3 11 22 2 13 21 11 13 3 11"></polygon>
                  </svg>
                </div>
              </div>
            \`,
            iconSize: [124, 50],
            iconAnchor: [62, 35],
            popupAnchor: [0, -35]
          });

          function clearSimOverlays() {
            if (simProgressLine) {
              map.removeLayer(simProgressLine);
              simProgressLine = null;
            }
            if (simConnectorLine) {
              map.removeLayer(simConnectorLine);
              simConnectorLine = null;
            }
          }

          window.updateDriverLocation = function(lat, lon, speedKmh, accuracy, follow, isSimulated, simInfo) {
            const coords = [lat, lon];
            const simFlag = Boolean(isSimulated);
            const isApprox = !simFlag && accuracy > 150;
            const visualRadius = simFlag ? 20 : Math.min(Math.max(accuracy, 15), 250);
            const targetIcon = simFlag
              ? makeSimTruckIcon('SIMULACIÓN GPS')
              : makeLiveTruckIcon('GPS REAL EN VIVO');

            let popupHtml = '';
            if (simFlag && simInfo) {
              popupHtml =
                '<div class="custom-popup"><strong style="color:#5b21b6;">Simulación de Ruta</strong><br/>' +
                'Avance: <strong>' + simInfo.progressPct + '%</strong> | Velocidad: ' + speedKmh + ' km/h<br/>' +
                'Restante: ' + simInfo.remainingKm.toFixed(1) + ' km | ETA: ' + simInfo.etaRemainingMin + ' min<br/>' +
                'Incidentes adelante: ' + simInfo.nearbyIncidentsCount + ' (+' + simInfo.delayMin + ' min)</div>';
            } else {
              const precisionNote = isApprox
                ? 'Aproximado por IP en PC (±' + accuracy + ' m)'
                : 'GPS real preciso (±' + accuracy + ' m)';
              popupHtml =
                '<div class="custom-popup"><strong style="color:#059669;">Señal GPS Real</strong><br/>' +
                'Velocidad: ' + speedKmh + ' km/h<br/>' + precisionNote + '</div>';
            }

            // Evitar doble marcador cuando ya existe marcador de flota para la ruta activa
            if (route && fleetMarkers[route.id]) {
              map.removeLayer(fleetMarkers[route.id]);
              delete fleetMarkers[route.id];
            }

            const circleStyle = {
              radius: visualRadius,
              color: simFlag ? '#7c3aed' : (isApprox ? '#f59e0b' : '#059669'),
              fillColor: simFlag ? '#a78bfa' : (isApprox ? '#fbbf24' : '#34d399'),
              fillOpacity: 0.16,
              weight: 1.5,
              dashArray: simFlag || isApprox ? '4, 4' : null
            };

            if (!driverMarker) {
              driverMarker = L.marker(coords, { icon: targetIcon, zIndexOffset: 1000 })
                .addTo(map)
                .bindPopup(popupHtml);
              driverAccuracyCircle = L.circle(coords, circleStyle).addTo(map);
            } else {
              driverMarker.setLatLng(coords);
              driverMarker.setIcon(targetIcon);
              driverMarker.setPopupContent(popupHtml);
              if (driverAccuracyCircle) {
                driverAccuracyCircle.setLatLng(coords);
                driverAccuracyCircle.setRadius(visualRadius);
                driverAccuracyCircle.setStyle(circleStyle);
              }
            }

            if (follow) {
              map.panTo(coords, { animate: true });
            }
          };

          window.updateFleetDrivers = function(points, focusRouteId) {
            const seenIds = {};
            let focusCoords = null;
            (points || []).forEach(function(p) {
              if (route && p.routeId === route.id && (window.__simMode || driverMarker)) {
                if (fleetMarkers[p.routeId]) {
                  map.removeLayer(fleetMarkers[p.routeId]);
                  delete fleetMarkers[p.routeId];
                }
                return;
              }
              seenIds[p.routeId] = true;
              const coords = [p.latitude, p.longitude];
              if (focusRouteId && p.routeId === focusRouteId) {
                focusCoords = coords;
              }
              const hora = p.capturedAt ? new Date(p.capturedAt).toLocaleTimeString('es-CO', { hour12: false }) : '--:--:--';
              const popup = '<div class="custom-popup"><strong style="color:#059669;">' + p.driverName + ' (GPS Real)</strong><br/>' +
                p.origenNombre + ' → ' + p.destinoNombre + '<br/>Velocidad: ' + p.speedKmh + ' km/h<br/>Última señal: ' + hora + '</div>';
              if (!fleetMarkers[p.routeId]) {
                fleetMarkers[p.routeId] = L.marker(coords, {
                  icon: makeLiveTruckIcon(p.driverName.toUpperCase()),
                  zIndexOffset: 950
                }).addTo(map).bindPopup(popup);
              } else {
                fleetMarkers[p.routeId].setLatLng(coords);
                fleetMarkers[p.routeId].setIcon(makeLiveTruckIcon(p.driverName.toUpperCase()));
                fleetMarkers[p.routeId].setPopupContent(popup);
              }
            });
            Object.keys(fleetMarkers).forEach(function(id) {
              if (!seenIds[id]) {
                map.removeLayer(fleetMarkers[id]);
                delete fleetMarkers[id];
              }
            });
            if (focusCoords) {
              map.panTo(focusCoords, { animate: true });
            }
          };

          window.__simMode = false;
          window.__playbackTimer = null;
          window.__playbackIdx = 0;

          function notifyParent(msg) {
            try {
              if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
                window.ReactNativeWebView.postMessage(JSON.stringify(msg));
              } else if (window.parent && window.parent !== window) {
                window.parent.postMessage(msg, '*');
              }
            } catch (e) {}
          }

          function computeAndApplySimulation(lat, lon, speedKmh, idxOverride, shouldPan) {
            const pts = buildRoutePoints();
            let nearestIdx = 0;
            let minSnapKm = Infinity;

            if (pts.length >= 2) {
              if (typeof idxOverride === 'number' && idxOverride >= 0 && idxOverride < pts.length) {
                nearestIdx = idxOverride;
                minSnapKm = haversineKm(lat, lon, pts[nearestIdx][0], pts[nearestIdx][1]);
              } else {
                for (let i = 0; i < pts.length; i++) {
                  const d = haversineKm(lat, lon, pts[i][0], pts[i][1]);
                  if (d < minSnapKm) {
                    minSnapKm = d;
                    nearestIdx = i;
                  }
                }
              }
              window.__playbackIdx = nearestIdx;
            }

            let traveledKm = 0;
            let remainingOnPathKm = 0;
            for (let i = 1; i < pts.length; i++) {
              const seg = haversineKm(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
              if (i <= nearestIdx) traveledKm += seg;
              else remainingOnPathKm += seg;
            }

            const totalPathKm = traveledKm + remainingOnPathKm;
            const totalKm = totalPathKm > 0.5 ? totalPathKm : (route ? (route.distanciaTotalKm || 0) : 0);
            const offRouteKm = Number.isFinite(minSnapKm) && minSnapKm > 0.4 ? minSnapKm : 0;
            const remainingKm = Math.round((remainingOnPathKm + offRouteKm) * 10) / 10;
            const traveledRounded = Math.round(traveledKm * 10) / 10;
            const totalRounded = Math.round(totalKm * 10) / 10;
            const progressPct = totalKm > 0.5
              ? Math.max(0, Math.min(100, Math.round((traveledKm / totalKm) * 100)))
              : 0;

            // Detectar incidentes viales cercanos al camión simulado o sobre el tramo restante
            let delayMin = 0;
            let nearbyIncidentsCount = 0;
            let nearestIncidentDesc = '';
            let nearestIncDist = Infinity;

            const sampleStep = Math.max(1, Math.floor((pts.length - nearestIdx) / 25));
            incidents.forEach(function(inc) {
              let minIncDist = haversineKm(lat, lon, inc.lat, inc.lon);
              for (let j = nearestIdx; j < pts.length; j += sampleStep) {
                const d = haversineKm(pts[j][0], pts[j][1], inc.lat, inc.lon);
                if (d < minIncDist) minIncDist = d;
              }
              const thresholdKm = Math.max(15, (inc.radio || 2) + 8);
              if (minIncDist <= thresholdKm) {
                nearbyIncidentsCount += 1;
                delayMin += Number(inc.retraso || 0);
                if (minIncDist < nearestIncDist) {
                  nearestIncDist = minIncDist;
                  nearestIncidentDesc = inc.via + ': ' + inc.tipo.replace(/_/g, ' ');
                }
              }
            });

            const effectiveSpeed = Math.max(speedKmh || 60, 45);
            const baseRemainingMin = (remainingKm / effectiveSpeed) * 60;
            const etaRemainingMin = Math.max(0, Math.round(baseRemainingMin + delayMin));

            // Dibujar tramo recorrido en verde brillante
            clearSimOverlays();
            if (pts.length >= 2 && nearestIdx > 0) {
              const doneCoords = pts.slice(0, nearestIdx + 1);
              simProgressLine = L.polyline(doneCoords, {
                color: '#16a34a',
                weight: 6,
                opacity: 0.92
              }).addTo(map);
            }
            if (pts.length >= 2 && offRouteKm > 0.8) {
              simConnectorLine = L.polyline([[lat, lon], pts[nearestIdx]], {
                color: '#7c3aed',
                weight: 3,
                dashArray: '6, 6',
                opacity: 0.85
              }).addTo(map);
            }

            const metrics = {
              progressPct: progressPct,
              traveledKm: traveledRounded,
              remainingKm: remainingKm,
              totalKm: totalRounded,
              etaRemainingMin: etaRemainingMin,
              delayMin: Math.round(delayMin),
              nearbyIncidentsCount: nearbyIncidentsCount,
              nearestIncidentDesc: nearestIncidentDesc
            };

            window.updateDriverLocation(lat, lon, speedKmh, 5, shouldPan, true, metrics);
            notifyParent({
              type: 'MAP_SIM_LOCATION',
              lat: lat,
              lon: lon,
              speedKmh: speedKmh,
              progressPct: metrics.progressPct,
              traveledKm: metrics.traveledKm,
              remainingKm: metrics.remainingKm,
              totalKm: metrics.totalKm,
              etaRemainingMin: metrics.etaRemainingMin,
              delayMin: metrics.delayMin,
              nearbyIncidentsCount: metrics.nearbyIncidentsCount,
              nearestIncidentDesc: metrics.nearestIncidentDesc
            });
          }

          map.on('click', function(e) {
            if (!window.__simMode) return;
            stopPlayback();
            computeAndApplySimulation(e.latlng.lat, e.latlng.lng, 60, null, false);
          });

          function stopPlayback() {
            if (window.__playbackTimer) {
              clearInterval(window.__playbackTimer);
              window.__playbackTimer = null;
            }
          }

          function startPlayback() {
            stopPlayback();
            const pts = buildRoutePoints();
            if (pts.length < 2) return;
            const step = Math.max(1, Math.floor(pts.length / 50));
            if (window.__playbackIdx >= pts.length - 1 || window.__playbackIdx < 0) {
              window.__playbackIdx = 0;
            }
            // Paso inicial inmediato al pulsar Recorrer Vía
            const firstPt = pts[window.__playbackIdx];
            computeAndApplySimulation(firstPt[0], firstPt[1], 64, window.__playbackIdx, true);

            window.__playbackTimer = setInterval(function() {
              window.__playbackIdx += step;
              if (window.__playbackIdx >= pts.length - 1) {
                const lastIdx = pts.length - 1;
                const endPt = pts[lastIdx];
                computeAndApplySimulation(endPt[0], endPt[1], 0, lastIdx, true);
                stopPlayback();
                notifyParent({ type: 'ROUTE_PLAYBACK_ENDED' });
                return;
              }
              const pt = pts[window.__playbackIdx];
              computeAndApplySimulation(pt[0], pt[1], 64, window.__playbackIdx, true);
            }, 450);
          }

          window.addEventListener('message', function(event) {
            const data = event.data;
            if (!data) return;
            if (data.type === 'DRIVER_LOCATION_UPDATE') {
              window.updateDriverLocation(
                data.lat,
                data.lon,
                data.speedKmh,
                data.accuracy,
                data.follow,
                Boolean(data.isSimulated),
                null
              );
            } else if (data.type === 'FLEET_TELEMETRY_UPDATE') {
              window.updateFleetDrivers(data.points, data.focusRouteId);
            } else if (data.type === 'SET_SIM_MODE') {
              window.__simMode = Boolean(data.enabled);
              document.getElementById('map').style.cursor = window.__simMode ? 'crosshair' : '';
              if (window.__simMode) {
                if (data.initAtOrigin && route) {
                  window.__playbackIdx = 0;
                  computeAndApplySimulation(route.origen.lat, route.origen.lon, 60, 0, true);
                }
              } else {
                stopPlayback();
                clearSimOverlays();
                if (data.clearDriverMarker && driverMarker) {
                  map.removeLayer(driverMarker);
                  driverMarker = null;
                  if (driverAccuracyCircle) {
                    map.removeLayer(driverAccuracyCircle);
                    driverAccuracyCircle = null;
                  }
                }
              }
            } else if (data.type === 'SET_ROUTE_PLAYBACK') {
              if (data.playing) startPlayback();
              else stopPlayback();
            }
          });
        </script>
      </body>
      </html>
    `;
  }, [incidentes, rutaActivaMapa]);

  return (
    <View style={styles.container}>
      {/* Barra superior dedicada sin superposición en celular ni PC */}
      <View style={styles.topControlsBar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.controlsScrollRow}
        >
          {esConductor ? (
            <TouchableOpacity
              style={[
                styles.controlChip,
                followDriver && styles.controlChipActive,
                gpsStatus === 'denegado' && !simMode && styles.controlChipWarn,
              ]}
              onPress={() => {
                const next = !followDriver;
                setFollowDriver(next);
                if (livePos) pushDriverLocationToMap(livePos, next, simMode);
              }}
              activeOpacity={0.85}
            >
              <Ionicons
                name={followDriver ? 'locate' : 'locate-outline'}
                size={14}
                color={followDriver ? '#ffffff' : '#0f172a'}
                style={{ marginRight: 5 }}
              />
              <Text style={[styles.controlChipText, followDriver && styles.controlChipTextActive]}>
                {gpsStatus === 'denegado' && !simMode
                  ? 'GPS sin permiso'
                  : gpsStatus === 'buscando' && !simMode
                  ? 'Buscando GPS...'
                  : `${followDriver ? 'Siguiendo' : 'Seguir GPS'} (${livePos?.speedKmh ?? 0} km/h)`}
              </Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.fleetPill}>
              <Ionicons name="radio-outline" size={14} color="#047857" style={{ marginRight: 5 }} />
              <Text style={styles.fleetPillText}>
                Flota real: {fleetPoints.length}
                {latestSignalClock ? ` · ${latestSignalClock}` : ''}
              </Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.controlChip, simMode && styles.simBtnActive]}
            onPress={() => setSimMode((prev) => !prev)}
            activeOpacity={0.85}
          >
            <Ionicons
              name={simMode ? 'navigate-circle' : 'navigate-circle-outline'}
              size={14}
              color={simMode ? '#ffffff' : '#0f172a'}
              style={{ marginRight: 5 }}
            />
            <Text style={[styles.controlChipText, simMode && styles.controlChipTextActive]}>
              {simMode ? 'Simulación ON' : 'Simular GPS'}
            </Text>
          </TouchableOpacity>

          {simMode && rutaActivaMapa ? (
            <TouchableOpacity
              style={[styles.controlChip, simPlaying && styles.playBtnActive]}
              onPress={() => {
                const next = !simPlaying;
                setSimPlaying(next);
                sendMapMessage({ type: 'SET_ROUTE_PLAYBACK', playing: next });
              }}
              activeOpacity={0.85}
            >
              <Ionicons
                name={simPlaying ? 'stop-circle-outline' : 'play-circle-outline'}
                size={14}
                color={simPlaying ? '#ffffff' : '#0f172a'}
                style={{ marginRight: 5 }}
              />
              <Text style={[styles.controlChipText, simPlaying && styles.controlChipTextActive]}>
                {simPlaying ? 'Detener' : 'Recorrer Vía'}
              </Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            style={[styles.controlChip, legendVisible && styles.legendBtnActive]}
            onPress={() => setLegendVisible((prev) => !prev)}
            activeOpacity={0.85}
          >
            <Ionicons
              name="layers-outline"
              size={14}
              color={legendVisible ? '#ffffff' : '#0f172a'}
              style={{ marginRight: 5 }}
            />
            <Text style={[styles.controlChipText, legendVisible && styles.controlChipTextActive]}>
              Leyenda
            </Text>
          </TouchableOpacity>
        </ScrollView>

        {simMode && simMetrics ? (
          <View style={styles.simMetricsCard}>
            <View style={styles.simMetricsRow}>
              <Text style={styles.simMetricChip}>Avance: {simMetrics.progressPct}%</Text>
              <Text style={styles.simMetricChip}>
                Restante: {formatearKm(simMetrics.remainingKm)}
              </Text>
              <Text style={styles.simMetricChip}>
                ETA: {formatearMinutos(simMetrics.etaRemainingMin)}
              </Text>
              <Text
                style={[
                  styles.simMetricChip,
                  simMetrics.delayMin > 0 && styles.simMetricChipWarn,
                ]}
              >
                Retraso: +{simMetrics.delayMin} min ({simMetrics.nearbyIncidentsCount})
              </Text>
            </View>
            {simMetrics.nearestIncidentDesc ? (
              <Text style={styles.simIncidentNote} numberOfLines={1}>
                Alerta en corredor: {simMetrics.nearestIncidentDesc}
              </Text>
            ) : null}
          </View>
        ) : null}

        {livePos ? (
          <View style={styles.addressStrip}>
            <Ionicons
              name={simMode ? 'navigate-circle' : livePos.accuracyMeters > 150 ? 'warning-outline' : 'radio'}
              size={13}
              color={simMode ? '#6d28d9' : livePos.accuracyMeters > 150 ? '#b45309' : '#059669'}
              style={{ marginRight: 5 }}
            />
            <Text style={styles.addressStripText} numberOfLines={1}>
              {driverAddress || `${livePos.latitude.toFixed(5)}, ${livePos.longitude.toFixed(5)}`}
            </Text>
            <Text
              style={[
                styles.precisionBadge,
                simMode && styles.precisionBadgeSim,
                !simMode && livePos.accuracyMeters > 150 && styles.precisionBadgeWarn,
              ]}
            >
              {simMode ? 'Simulado' : `Real ±${livePos.accuracyMeters} m`}
            </Text>
          </View>
        ) : null}

        {simMode ? (
          <Text style={styles.simHintLine}>
            Toca cualquier punto o pulsa Recorrer Vía; al apagar cambia al icono GPS real.
          </Text>
        ) : null}
      </View>

      {/* Contenedor principal del mapa */}
      <View style={styles.mapWrapper}>
        {Platform.OS === 'web' ? (
          <iframe
            ref={iframeRef}
            title="OpenStreetMap"
            srcDoc={htmlContent}
            onLoad={() => {
              sendMapMessage({
                type: 'SET_SIM_MODE',
                enabled: simMode,
                clearDriverMarker: esOperador,
                initAtOrigin: simMode,
              });
              if (livePos) pushDriverLocationToMap(livePos, followDriver, simMode);
              if (esOperador && fleetPoints.length > 0 && !simMode) pushFleetToMap(fleetPoints);
            }}
            style={{ width: '100%', height: '100%', border: 'none' }}
          />
        ) : (
          <WebView
            ref={webViewRef}
            originWhitelist={['*']}
            source={{ html: htmlContent }}
            style={styles.map}
            startInLoadingState={true}
            onMessage={(event) => {
              try {
                const data = JSON.parse(event.nativeEvent.data);
                if (data?.type === 'MAP_SIM_LOCATION') {
                  applySimEventPayload(data);
                } else if (data?.type === 'ROUTE_PLAYBACK_ENDED') {
                  setSimPlaying(false);
                }
              } catch {}
            }}
            onLoadEnd={() => {
              sendMapMessage({
                type: 'SET_SIM_MODE',
                enabled: simMode,
                clearDriverMarker: esOperador,
                initAtOrigin: simMode,
              });
              if (livePos) pushDriverLocationToMap(livePos, followDriver, simMode);
              if (esOperador && fleetPoints.length > 0 && !simMode) pushFleetToMap(fleetPoints);
            }}
            renderLoading={() => (
              <View style={styles.loadingContainer}>
                <ActivityIndicator size="large" color="#1e3a8a" />
                <Text style={styles.loadingText}>Cargando OpenStreetMap...</Text>
              </View>
            )}
          />
        )}

        {/* Popover de Leyenda desplegable bajo demanda */}
        {legendVisible ? (
          <View style={styles.legendPopover}>
            <Text style={styles.legendTitle}>Convenciones de Ruta</Text>
            <View style={styles.legendRow}>
              <View style={[styles.legendDot, { backgroundColor: '#22c55e' }]} />
              <Text style={styles.legendText}>Salida (Origen)</Text>
            </View>
            <View style={styles.legendRow}>
              <View style={[styles.legendDot, { backgroundColor: '#3b82f6' }]} />
              <Text style={styles.legendText}>Entrada (Destino)</Text>
            </View>
            <View style={styles.legendRow}>
              <View style={[styles.legendDot, { backgroundColor: '#059669', borderWidth: 1, borderColor: '#0f172a' }]} />
              <Text style={styles.legendText}>GPS Real en Vivo</Text>
            </View>
            <View style={styles.legendRow}>
              <View style={[styles.legendDot, { backgroundColor: '#7c3aed', borderWidth: 1, borderColor: '#4c1d95' }]} />
              <Text style={styles.legendText}>Simulación GPS</Text>
            </View>
            <View style={styles.legendRow}>
              <Ionicons name="warning" size={13} color="#dc2626" style={{ marginRight: 6 }} />
              <Text style={styles.legendText}>Incidente Vial</Text>
            </View>
          </View>
        ) : null}

        {/* Banner inferior compacto */}
        {rutaActivaMapa ? (
          <View style={styles.overlayBanner}>
            <Text style={styles.overlayTitle}>Ruta Activa en Mapa</Text>
            <View style={styles.pointsContainer}>
              <View style={styles.pointRowOverlay}>
                <View style={[styles.badgePoint, styles.badgePointSalida]}>
                  <Text style={styles.badgePointTextSalida}>SALIDA</Text>
                </View>
                <Text style={styles.pointNameOverlay} numberOfLines={1}>
                  {rutaActivaMapa.origenNombre}
                </Text>
              </View>
              <View style={styles.pointRowOverlay}>
                <View style={[styles.badgePoint, styles.badgePointEntrada]}>
                  <Text style={styles.badgePointTextEntrada}>ENTRADA</Text>
                </View>
                <Text style={styles.pointNameOverlay} numberOfLines={1}>
                  {rutaActivaMapa.destinoNombre}
                </Text>
              </View>
            </View>
            <Text style={styles.overlayStatus}>
              Estado: {rutaActivaMapa.estado.toUpperCase()} | Distancia: {formatearKm(rutaActivaMapa.distanciaTotalKm)} | Base: {formatearMinutos(rutaActivaMapa.tiempoEstimadoBaseMin)}
            </Text>
            {rutaActivaMapa.distanciaTotalKm <= 0 ? (
              <View style={styles.routeWarnBox}>
                <Ionicons name="warning-outline" size={14} color="#b45309" style={{ marginRight: 5 }} />
                <Text style={styles.routeWarnText}>
                  Salida y entrada coinciden. Edite la ruta en Cambiar eligiendo ciudad.
                </Text>
              </View>
            ) : null}
          </View>
        ) : (
          <View style={styles.emptyRouteBanner}>
            <Ionicons name="trail-sign-outline" size={16} color="#475569" style={{ marginRight: 8 }} />
            <Text style={styles.emptyRouteText}>
              Sin ruta abierta seleccionada. Las rutas canceladas o completadas no se trazan aquí.
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  topControlsBar: {
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 6,
    zIndex: 10,
  },
  controlsScrollRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  controlChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  controlChipActive: {
    backgroundColor: '#059669',
    borderColor: '#047857',
  },
  controlChipWarn: {
    backgroundColor: '#fef3c7',
    borderColor: '#f59e0b',
  },
  simBtnActive: {
    backgroundColor: '#6d28d9',
    borderColor: '#5b21b6',
  },
  playBtnActive: {
    backgroundColor: '#16a34a',
    borderColor: '#15803d',
  },
  legendBtnActive: {
    backgroundColor: '#1e3a8a',
    borderColor: '#1e3a8a',
  },
  controlChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0f172a',
  },
  controlChipTextActive: {
    color: '#ffffff',
  },
  fleetPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#6ee7b7',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
  },
  fleetPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#047857',
  },
  simMetricsCard: {
    backgroundColor: '#f5f3ff',
    borderWidth: 1,
    borderColor: '#c4b5fd',
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 8,
    gap: 4,
  },
  simMetricsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  simMetricChip: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4c1d95',
    backgroundColor: '#ede9fe',
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 6,
  },
  simMetricChipWarn: {
    color: '#991b1b',
    backgroundColor: '#fee2e2',
  },
  simIncidentNote: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#991b1b',
  },
  addressStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    paddingVertical: 5,
    paddingHorizontal: 8,
  },
  addressStripText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '600',
    color: '#0f172a',
    marginRight: 6,
  },
  precisionBadge: {
    fontSize: 10,
    fontWeight: '700',
    color: '#047857',
    backgroundColor: '#d1fae5',
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 6,
  },
  precisionBadgeSim: {
    color: '#5b21b6',
    backgroundColor: '#ede9fe',
  },
  precisionBadgeWarn: {
    color: '#b45309',
    backgroundColor: '#fef3c7',
  },
  simHintLine: {
    fontSize: 11,
    color: '#5b21b6',
    fontWeight: '600',
    paddingHorizontal: 2,
  },
  mapWrapper: {
    flex: 1,
    position: 'relative',
  },
  map: {
    flex: 1,
  },
  loadingContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#ffffff',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: '#64748b',
    fontWeight: '500',
  },
  legendPopover: {
    position: 'absolute',
    top: 10,
    right: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.97)',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 6,
    zIndex: 20,
    gap: 5,
  },
  legendTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0f172a',
    marginBottom: 2,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 7,
  },
  legendText: {
    fontSize: 11,
    color: '#334155',
    fontWeight: '600',
  },
  overlayBanner: {
    position: 'absolute',
    bottom: 14,
    left: 12,
    right: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    padding: 11,
    borderRadius: 8,
    elevation: 4,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
  },
  overlayTitle: {
    fontSize: 10.5,
    color: '#64748b',
    fontWeight: '700',
    textTransform: 'uppercase',
    marginBottom: 5,
  },
  pointsContainer: {
    flexDirection: 'column',
    gap: 4,
  },
  pointRowOverlay: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  badgePoint: {
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 4,
    marginRight: 6,
  },
  badgePointSalida: {
    backgroundColor: '#dcfce7',
    borderWidth: 1,
    borderColor: '#86efac',
  },
  badgePointEntrada: {
    backgroundColor: '#dbeafe',
    borderWidth: 1,
    borderColor: '#93c5fd',
  },
  badgePointTextSalida: {
    fontSize: 9,
    fontWeight: '800',
    color: '#15803d',
  },
  badgePointTextEntrada: {
    fontSize: 9,
    fontWeight: '800',
    color: '#1d4ed8',
  },
  pointNameOverlay: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#1e293b',
    flex: 1,
  },
  overlayStatus: {
    fontSize: 11,
    color: '#475569',
    marginTop: 5,
    fontWeight: '500',
  },
  routeWarnBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 6,
    padding: 6,
    marginTop: 6,
  },
  routeWarnText: {
    fontSize: 11,
    color: '#92400e',
    fontWeight: '600',
    flex: 1,
  },
  emptyRouteBanner: {
    position: 'absolute',
    bottom: 14,
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  emptyRouteText: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '600',
    flex: 1,
  },
});
