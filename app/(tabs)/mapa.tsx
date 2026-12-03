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
}

export default function MapaScreen() {
  const { usuario } = useAuth();
  const { incidentes, rutaSeleccionada } = useRoutesStore();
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

  // Nunca trazar rutas canceladas ni completadas como activas en el mapa
  const rutaActivaMapa = useMemo(() => {
    if (!rutaSeleccionada || !isRouteOpen(rutaSeleccionada.estado)) return null;
    return rutaSeleccionada;
  }, [rutaSeleccionada]);

  const [livePos, setLivePos] = useState<LiveLocationState | null>(null);
  const [fleetPoints, setFleetPoints] = useState<LiveTelemetryPoint[]>([]);
  const [driverAddress, setDriverAddress] = useState<string | null>(null);
  const [followDriver, setFollowDriver] = useState<boolean>(false);
  const [simMode, setSimMode] = useState<boolean>(false);
  const [simPlaying, setSimPlaying] = useState<boolean>(false);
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

  const pushDriverLocationToMap = (pos: LiveLocationState, shouldFollow: boolean) => {
    sendMapMessage({
      type: 'DRIVER_LOCATION_UPDATE',
      lat: pos.latitude,
      lon: pos.longitude,
      speedKmh: pos.speedKmh,
      accuracy: pos.accuracyMeters,
      follow: shouldFollow,
    });
  };

  const pushFleetToMap = (points: LiveTelemetryPoint[], focusRouteId?: string | null) => {
    sendMapMessage({
      type: 'FLEET_TELEMETRY_UPDATE',
      points,
      focusRouteId: focusRouteId || null,
    });
  };

  const restoreRealGpsSignal = async () => {
    if (realGpsPosRef.current) {
      const realPos = realGpsPosRef.current;
      lastGeocodedCoords.current = null;
      setLivePos(realPos);
      pushDriverLocationToMap(realPos, true);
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
          };
          realGpsPosRef.current = freshPos;
          lastGeocodedCoords.current = null;
          setGpsStatus('activo');
          setLivePos(freshPos);
          pushDriverLocationToMap(freshPos, true);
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
      };
      realGpsPosRef.current = freshPos;
      lastGeocodedCoords.current = null;
      setGpsStatus('activo');
      setLivePos(freshPos);
      pushDriverLocationToMap(freshPos, true);
    } catch {
      // Mantiene realGpsPosRef si el sensor está temporalmente ocupado
    }
  };

  // Transmitir telemetría del conductor al backend para que el operador lo vea en vivo
  const transmitTelemetryPoint = async (
    pos: LiveLocationState,
    forceImmediate = false,
  ) => {
    if (!rutaActivaMapa) return;
    if (
      rutaActivaMapa.estado !== 'en_ruta' &&
      rutaActivaMapa.estado !== 'en_suspension' &&
      rutaActivaMapa.estado !== 'retrasada'
    ) {
      return;
    }

    const now = Date.now();
    if (!forceImmediate && now - lastTelemetrySentMs.current < 8000) return;
    lastTelemetrySentMs.current = now;

    try {
      await apiDs.sendTelemetryBatch({
        routeId: rutaActivaMapa.id,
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
    sendMapMessage({ type: 'SET_SIM_MODE', enabled: simMode, clearDriverMarker: esOperador });

    if (!simMode && wasSim) {
      setSimPlaying(false);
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
        restoreRealGpsSignal();
      }
    }
  }, [simMode, esOperador, esConductor, rutaActivaMapa]);

  // Escuchar eventos simulados desde iframe web (solo vista local, sin sobrescribir GPS real)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const handleMessage = (event: MessageEvent) => {
      const data = event.data;
      if (data && data.type === 'MAP_SIM_LOCATION') {
        const nextPos: LiveLocationState = {
          latitude: Number(data.lat),
          longitude: Number(data.lon),
          speedKmh: Number(data.speedKmh ?? 58),
          accuracyMeters: 5,
        };
        setGpsStatus('activo');
        setLivePos(nextPos);
      }
      if (data && data.type === 'ROUTE_PLAYBACK_ENDED') {
        setSimPlaying(false);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [rutaActivaMapa]);

  // Operador: consultar telemetría real de conductores activos desde PostgreSQL cada 5s
  useEffect(() => {
    if (!esOperador) return;
    let active = true;

    const loadFleet = async () => {
      try {
        const points = await apiDs.fetchLiveTelemetry();
        if (!active) return;
        setFleetPoints(points);
        pushFleetToMap(points);
      } catch {
        // Reintentará en el siguiente ciclo
      }
    };

    loadFleet();
    const timer = setInterval(loadFleet, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [esOperador]);

  // Conductor: leer GPS real del dispositivo (celular GNSS o navegador) y transmitirlo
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
            };
            realGpsPosRef.current = nextPos;
            if (simModeRef.current) return;
            setGpsStatus('activo');
            setLivePos(nextPos);
          },
          () => {
            if (active) setGpsStatus('denegado');
          },
          { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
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
            distanceInterval: 10,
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

    startWatching();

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
    pushDriverLocationToMap(livePos, followDriver);
    if (esConductor && !simMode) {
      transmitTelemetryPoint(livePos, false);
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
  }, [livePos, followDriver, esConductor, simMode]);

  const htmlContent = useMemo(() => {
    const centerLat = rutaActivaMapa ? rutaActivaMapa.origenLat : 4.5709;
    const centerLon = rutaActivaMapa ? rutaActivaMapa.origenLon : -74.2973;
    const initialZoom = rutaActivaMapa ? 8 : 6;

    const incidentsJson = JSON.stringify(
      incidentes.map((inc) => ({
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
          .badge-driver {
            background-color: #0f172a;
            color: #ffffff;
            font-size: 8px;
            font-weight: 800;
            padding: 2px 6px;
            border-radius: 4px;
            margin-bottom: 2px;
            white-space: nowrap;
            box-shadow: 0 1px 4px rgba(15, 23, 42, 0.4);
          }
          .driver-dot {
            width: 30px;
            height: 30px;
            border-radius: 50%;
            background-color: #0ea5e9;
            border: 3px solid #ffffff;
            display: flex;
            align-items: center;
            justify-content: center;
            box-shadow: 0 0 0 6px rgba(14, 165, 233, 0.28);
            animation: driver-pulse 1.8s infinite ease-in-out;
          }
          @keyframes driver-pulse {
            0% { box-shadow: 0 0 0 4px rgba(14, 165, 233, 0.35); }
            50% { box-shadow: 0 0 0 12px rgba(14, 165, 233, 0.08); }
            100% { box-shadow: 0 0 0 4px rgba(14, 165, 233, 0.35); }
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
                window.__osrmCoords = [origen, destino];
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
          const fleetMarkers = {};

          const makeTruckIcon = (labelText) => L.divIcon({
            className: 'custom-leaflet-icon',
            html: \`
              <div class="driver-pin-container">
                <div class="badge-driver">\${labelText}</div>
                <div class="driver-dot">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="1" y="3" width="15" height="13"></rect>
                    <polygon points="16 8 20 8 23 11 23 16 16 16 16 8"></polygon>
                    <circle cx="5.5" cy="18.5" r="2.5"></circle>
                    <circle cx="18.5" cy="18.5" r="2.5"></circle>
                  </svg>
                </div>
              </div>
            \`,
            iconSize: [110, 48],
            iconAnchor: [55, 34],
            popupAnchor: [0, -34]
          });

          window.updateDriverLocation = function(lat, lon, speedKmh, accuracy, follow) {
            const coords = [lat, lon];
            const isApprox = accuracy > 150;
            const visualRadius = Math.min(Math.max(accuracy, 15), 250);
            const precisionNote = isApprox
              ? 'Precisión aproximada por IP en PC (±' + accuracy + ' m)'
              : 'GPS preciso (±' + accuracy + ' m)';
            const popupHtml = '<div class="custom-popup"><strong>Conductor en Vivo</strong><br/>Velocidad: ' + speedKmh + ' km/h<br/>' + precisionNote + '</div>';

            // Evitar doble marcador cuando ya existe marcador de flota para la ruta activa
            if (route && fleetMarkers[route.id]) {
              map.removeLayer(fleetMarkers[route.id]);
              delete fleetMarkers[route.id];
            }

            if (!driverMarker) {
              driverMarker = L.marker(coords, { icon: makeTruckIcon('CONDUCTOR EN VIVO'), zIndexOffset: 1000 })
                .addTo(map)
                .bindPopup(popupHtml);
              driverAccuracyCircle = L.circle(coords, {
                radius: visualRadius,
                color: isApprox ? '#f59e0b' : '#0ea5e9',
                fillColor: isApprox ? '#fbbf24' : '#38bdf8',
                fillOpacity: 0.14,
                weight: 1.5,
                dashArray: isApprox ? '4, 4' : null
              }).addTo(map);
            } else {
              driverMarker.setLatLng(coords);
              driverMarker.setPopupContent(popupHtml);
              if (driverAccuracyCircle) {
                driverAccuracyCircle.setLatLng(coords);
                driverAccuracyCircle.setRadius(visualRadius);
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
              // No duplicar marcador si el simulador o driverMarker ya representa esta ruta activa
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
              const popup = '<div class="custom-popup"><strong>' + p.driverName + '</strong><br/>' +
                p.origenNombre + ' → ' + p.destinoNombre + '<br/>Velocidad: ' + p.speedKmh + ' km/h</div>';
              if (!fleetMarkers[p.routeId]) {
                fleetMarkers[p.routeId] = L.marker(coords, {
                  icon: makeTruckIcon(p.driverName.toUpperCase()),
                  zIndexOffset: 950
                }).addTo(map).bindPopup(popup);
              } else {
                fleetMarkers[p.routeId].setLatLng(coords);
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

          map.on('click', function(e) {
            if (!window.__simMode) return;
            const lat = e.latlng.lat;
            const lon = e.latlng.lng;
            window.updateDriverLocation(lat, lon, 54, 5, false);
            notifyParent({ type: 'MAP_SIM_LOCATION', lat: lat, lon: lon, speedKmh: 54 });
          });

          function stopPlayback() {
            if (window.__playbackTimer) {
              clearInterval(window.__playbackTimer);
              window.__playbackTimer = null;
            }
          }

          function startPlayback() {
            stopPlayback();
            const pts = window.__osrmCoords || [];
            if (pts.length < 2) return;
            const step = Math.max(1, Math.floor(pts.length / 45));
            window.__playbackIdx = 0;
            window.__playbackTimer = setInterval(function() {
              if (window.__playbackIdx >= pts.length) {
                stopPlayback();
                notifyParent({ type: 'ROUTE_PLAYBACK_ENDED' });
                return;
              }
              const pt = pts[window.__playbackIdx];
              window.updateDriverLocation(pt[0], pt[1], 62, 5, true);
              notifyParent({ type: 'MAP_SIM_LOCATION', lat: pt[0], lon: pt[1], speedKmh: 62 });
              window.__playbackIdx += step;
            }, 800);
          }

          window.addEventListener('message', function(event) {
            const data = event.data;
            if (!data) return;
            if (data.type === 'DRIVER_LOCATION_UPDATE') {
              window.updateDriverLocation(data.lat, data.lon, data.speedKmh, data.accuracy, data.follow);
            } else if (data.type === 'FLEET_TELEMETRY_UPDATE') {
              window.updateFleetDrivers(data.points, data.focusRouteId);
            } else if (data.type === 'SET_SIM_MODE') {
              window.__simMode = Boolean(data.enabled);
              document.getElementById('map').style.cursor = window.__simMode ? 'crosshair' : '';
              if (!window.__simMode) {
                stopPlayback();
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
                if (livePos) pushDriverLocationToMap(livePos, next);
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
              <Ionicons name="radio-outline" size={14} color="#0369a1" style={{ marginRight: 5 }} />
              <Text style={styles.fleetPillText}>
                Flota en vivo: {fleetPoints.length} transmitiendo
              </Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.controlChip, simMode && styles.simBtnActive]}
            onPress={() => setSimMode((prev) => !prev)}
            activeOpacity={0.85}
          >
            <Ionicons
              name={simMode ? 'pin' : 'pin-outline'}
              size={14}
              color={simMode ? '#ffffff' : '#0f172a'}
              style={{ marginRight: 5 }}
            />
            <Text style={[styles.controlChipText, simMode && styles.controlChipTextActive]}>
              {simMode ? 'Simulación ON' : 'Simular GPS'}
            </Text>
          </TouchableOpacity>

          {simMode && rutaActivaMapa && rutaActivaMapa.distanciaTotalKm > 0 ? (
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

        {livePos ? (
          <View style={styles.addressStrip}>
            <Ionicons
              name={simMode ? 'pin' : livePos.accuracyMeters > 150 ? 'warning-outline' : 'navigate'}
              size={13}
              color={simMode ? '#4338ca' : livePos.accuracyMeters > 150 ? '#b45309' : '#15803d'}
              style={{ marginRight: 5 }}
            />
            <Text style={styles.addressStripText} numberOfLines={1}>
              {driverAddress || `${livePos.latitude.toFixed(5)}, ${livePos.longitude.toFixed(5)}`}
            </Text>
            <Text
              style={[
                styles.precisionBadge,
                !simMode && livePos.accuracyMeters > 150 && styles.precisionBadgeWarn,
              ]}
            >
              {simMode ? 'Simulado' : `±${livePos.accuracyMeters} m`}
            </Text>
          </View>
        ) : null}

        {simMode ? (
          <Text style={styles.simHintLine}>
            Modo prueba local: toca el mapa para simular; al apagar regresa a la señal GPS real.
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
              sendMapMessage({ type: 'SET_SIM_MODE', enabled: simMode });
              if (livePos) pushDriverLocationToMap(livePos, followDriver);
              if (esOperador && fleetPoints.length > 0) pushFleetToMap(fleetPoints);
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
                  const nextPos: LiveLocationState = {
                    latitude: Number(data.lat),
                    longitude: Number(data.lon),
                    speedKmh: Number(data.speedKmh ?? 58),
                    accuracyMeters: 5,
                  };
                  setGpsStatus('activo');
                  setLivePos(nextPos);
                } else if (data?.type === 'ROUTE_PLAYBACK_ENDED') {
                  setSimPlaying(false);
                }
              } catch {}
            }}
            onLoadEnd={() => {
              sendMapMessage({ type: 'SET_SIM_MODE', enabled: simMode });
              if (livePos) pushDriverLocationToMap(livePos, followDriver);
              if (esOperador && fleetPoints.length > 0) pushFleetToMap(fleetPoints);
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
              <View style={[styles.legendDot, { backgroundColor: '#0ea5e9', borderWidth: 1, borderColor: '#0f172a' }]} />
              <Text style={styles.legendText}>Conductor GPS en vivo</Text>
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
    backgroundColor: '#0284c7',
    borderColor: '#0369a1',
  },
  controlChipWarn: {
    backgroundColor: '#fef3c7',
    borderColor: '#f59e0b',
  },
  simBtnActive: {
    backgroundColor: '#4338ca',
    borderColor: '#3730a3',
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
    backgroundColor: '#e0f2fe',
    borderWidth: 1,
    borderColor: '#7dd3fc',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
  },
  fleetPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0369a1',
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
    color: '#15803d',
    backgroundColor: '#dcfce7',
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 6,
  },
  precisionBadgeWarn: {
    color: '#b45309',
    backgroundColor: '#fef3c7',
  },
  simHintLine: {
    fontSize: 11,
    color: '#4338ca',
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
