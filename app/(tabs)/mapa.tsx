import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  StyleSheet,
  Text,
  ActivityIndicator,
  Platform,
  TouchableOpacity,
} from 'react-native';
import { WebView } from 'react-native-webview';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { useRoutesStore } from '../../src/presentation/stores/routes.store';
import { formatearKm, formatearMinutos } from '../../src/shared/utils/formatters';
import { reverseGeocodeLocation } from '../../src/shared/utils/route-geocoder';

interface LiveLocationState {
  latitude: number;
  longitude: number;
  speedKmh: number;
  accuracyMeters: number;
}

export default function MapaScreen() {
  const { incidentes, rutaSeleccionada } = useRoutesStore();
  const webViewRef = useRef<any>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const lastGeocodedCoords = useRef<{ lat: number; lon: number } | null>(null);

  const [livePos, setLivePos] = useState<LiveLocationState | null>(null);
  const [driverAddress, setDriverAddress] = useState<string | null>(null);
  const [followDriver, setFollowDriver] = useState<boolean>(false);
  const [simMode, setSimMode] = useState<boolean>(false);
  const [simPlaying, setSimPlaying] = useState<boolean>(false);
  const [gpsStatus, setGpsStatus] = useState<'buscando' | 'activo' | 'denegado'>('buscando');
  const simModeRef = useRef<boolean>(false);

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

  // Enviar actualización de posición al mapa Leaflet sin recargar el HTML
  const pushLocationToMap = (pos: LiveLocationState, shouldFollow: boolean) => {
    sendMapMessage({
      type: 'DRIVER_LOCATION_UPDATE',
      lat: pos.latitude,
      lon: pos.longitude,
      speedKmh: pos.speedKmh,
      accuracy: pos.accuracyMeters,
      follow: shouldFollow,
    });
  };

  useEffect(() => {
    simModeRef.current = simMode;
    sendMapMessage({ type: 'SET_SIM_MODE', enabled: simMode });
    if (!simMode) {
      setSimPlaying(false);
      sendMapMessage({ type: 'SET_ROUTE_PLAYBACK', playing: false });
    }
  }, [simMode]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const handleMessage = (event: MessageEvent) => {
      const data = event.data;
      if (data && data.type === 'MAP_SIM_LOCATION') {
        setGpsStatus('activo');
        setLivePos({
          latitude: Number(data.lat),
          longitude: Number(data.lon),
          speedKmh: Number(data.speedKmh ?? 58),
          accuracyMeters: 5,
        });
      }
      if (data && data.type === 'ROUTE_PLAYBACK_ENDED') {
        setSimPlaying(false);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  useEffect(() => {
    let active = true;
    let mobileSub: Location.LocationSubscription | null = null;
    let webWatchId: number | null = null;

    const startWatching = async () => {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.geolocation) {
        webWatchId = navigator.geolocation.watchPosition(
          (position) => {
            if (!active || simModeRef.current) return;
            const nextPos: LiveLocationState = {
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
              speedKmh: position.coords.speed ? Math.max(0, Math.round(position.coords.speed * 3.6)) : 0,
              accuracyMeters: Math.round(position.coords.accuracy || 20),
            };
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
            if (!active || simModeRef.current) return;
            const nextPos: LiveLocationState = {
              latitude: location.coords.latitude,
              longitude: location.coords.longitude,
              speedKmh: location.coords.speed ? Math.max(0, Math.round(location.coords.speed * 3.6)) : 0,
              accuracyMeters: Math.round(location.coords.accuracy || 15),
            };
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
      if (Platform.OS === 'web' && webWatchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(webWatchId);
      }
    };
  }, []);

  useEffect(() => {
    if (!livePos) return;
    pushLocationToMap(livePos, followDriver);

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
  }, [livePos, followDriver]);

  const htmlContent = useMemo(() => {
    const centerLat = rutaSeleccionada ? rutaSeleccionada.origenLat : 4.5709;
    const centerLon = rutaSeleccionada ? rutaSeleccionada.origenLon : -74.2973;
    const initialZoom = rutaSeleccionada ? 8 : 6;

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
      rutaSeleccionada
        ? {
            origen: {
              lat: rutaSeleccionada.origenLat,
              lon: rutaSeleccionada.origenLon,
              nombre: rutaSeleccionada.origenNombre,
            },
            destino: {
              lat: rutaSeleccionada.destinoLat,
              lon: rutaSeleccionada.destinoLon,
              nombre: rutaSeleccionada.destinoNombre,
            },
            estado: rutaSeleccionada.estado,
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

          /* Marcador dinámico GPS del conductor */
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

          /* Icono exclusivo de Incidente Vial */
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
            animation: pulse-hazard 2s infinite ease-in-out;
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
          @keyframes pulse-hazard {
            0% { transform: scale(1); opacity: 0.95; }
            50% { transform: scale(1.12); opacity: 1; }
            100% { transform: scale(1); opacity: 0.95; }
          }

          .map-legend {
            position: absolute;
            top: 12px;
            right: 12px;
            background: rgba(255, 255, 255, 0.95);
            padding: 8px 12px;
            border-radius: 8px;
            box-shadow: 0 2px 8px rgba(0,0,0,0.2);
            font-family: sans-serif;
            font-size: 11px;
            z-index: 1000;
            border: 1px solid #e2e8f0;
          }
          .legend-title { font-weight: bold; margin-bottom: 6px; color: #1e293b; font-size: 11px; }
          .legend-row { display: flex; align-items: center; margin-bottom: 4px; }
          .legend-dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; margin-right: 6px; }
          .legend-tri {
            width: 0; height: 0;
            border-left: 5px solid transparent;
            border-right: 5px solid transparent;
            border-bottom: 10px solid #dc2626;
            display: inline-block;
            margin-right: 6px;
          }
        </style>
      </head>
      <body>
        <div id="map"></div>
        <div class="map-legend">
          <div class="legend-title">Convenciones de Ruta</div>
          <div class="legend-row"><span class="legend-dot" style="background:#22c55e;"></span> <strong>Salida</strong> (Origen)</div>
          <div class="legend-row"><span class="legend-dot" style="background:#3b82f6;"></span> <strong>Entrada</strong> (Destino)</div>
          <div class="legend-row"><span class="legend-dot" style="background:#0ea5e9;border:1px solid #0f172a;"></span> <strong>Conductor GPS</strong></div>
          <div class="legend-row"><span class="legend-tri"></span> <strong>Incidente Vial</strong></div>
        </div>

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
              fillOpacity: 0.25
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
              .bindPopup('<strong>PUNTO DE SALIDA (ORIGEN):</strong><br/>' + route.origen.nombre);

            L.marker(destino, { icon: iconEntrada })
              .addTo(map)
              .bindPopup('<strong>PUNTO DE ENTRADA (DESTINO):</strong><br/>' + route.destino.nombre);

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
                      opacity: 0.85,
                      dashArray: route.estado === 'retrasada' ? '8, 8' : null
                    }
                  }).addTo(map);
                  map.fitBounds(roadLayer.getBounds(), { padding: [50, 50] });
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
                map.fitBounds(fallbackLine.getBounds(), { padding: [50, 50] });
              });
          }

          // Marcador móvil en vivo del conductor controlado por GPS del dispositivo
          let driverMarker = null;
          let driverAccuracyCircle = null;

          const driverIcon = L.divIcon({
            className: 'custom-leaflet-icon',
            html: \`
              <div class="driver-pin-container">
                <div class="badge-driver">CONDUCTOR EN VIVO</div>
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
            iconSize: [96, 48],
            iconAnchor: [48, 34],
            popupAnchor: [0, -34]
          });

          window.updateDriverLocation = function(lat, lon, speedKmh, accuracy, follow) {
            const coords = [lat, lon];
            const isApprox = accuracy > 150;
            const visualRadius = Math.min(Math.max(accuracy, 15), 280);
            const precisionNote = isApprox
              ? 'Precisión aproximada por IP en PC (±' + accuracy + ' m)'
              : 'GPS satelital preciso (±' + accuracy + ' m)';
            const popupHtml = '<div class="custom-popup"><strong>Ubicación en Vivo del Conductor</strong><br/>Velocidad: ' + speedKmh + ' km/h<br/>' + precisionNote + '</div>';

            if (!driverMarker) {
              driverMarker = L.marker(coords, { icon: driverIcon, zIndexOffset: 1000 })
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
            } else if (data.type === 'SET_SIM_MODE') {
              window.__simMode = Boolean(data.enabled);
              document.getElementById('map').style.cursor = window.__simMode ? 'crosshair' : '';
              if (!window.__simMode) stopPlayback();
            } else if (data.type === 'SET_ROUTE_PLAYBACK') {
              if (data.playing) startPlayback();
              else stopPlayback();
            }
          });
        </script>
      </body>
      </html>
    `;
  }, [incidentes, rutaSeleccionada]);

  return (
    <View style={styles.container}>
      {Platform.OS === 'web' ? (
        <iframe
          ref={iframeRef}
          title="OpenStreetMap"
          srcDoc={htmlContent}
          onLoad={() => {
            sendMapMessage({ type: 'SET_SIM_MODE', enabled: simMode });
            if (livePos) pushLocationToMap(livePos, followDriver);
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
                setGpsStatus('activo');
                setLivePos({
                  latitude: Number(data.lat),
                  longitude: Number(data.lon),
                  speedKmh: Number(data.speedKmh ?? 58),
                  accuracyMeters: 5,
                });
              } else if (data?.type === 'ROUTE_PLAYBACK_ENDED') {
                setSimPlaying(false);
              }
            } catch {}
          }}
          onLoadEnd={() => {
            sendMapMessage({ type: 'SET_SIM_MODE', enabled: simMode });
            if (livePos) pushLocationToMap(livePos, followDriver);
          }}
          renderLoading={() => (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#1e3a8a" />
              <Text style={styles.loadingText}>Cargando OpenStreetMap...</Text>
            </View>
          )}
        />
      )}

      {/* Panel flotante GPS + Simulador PC + Dirección detectada */}
      <View style={styles.gpsOverlayStack}>
        <View style={styles.gpsButtonsRow}>
          <TouchableOpacity
            style={[
              styles.gpsFloatingBtn,
              followDriver && styles.gpsFloatingBtnActive,
              gpsStatus === 'denegado' && !simMode && styles.gpsFloatingBtnWarn,
            ]}
            onPress={() => {
              const next = !followDriver;
              setFollowDriver(next);
              if (livePos) pushLocationToMap(livePos, next);
            }}
            activeOpacity={0.85}
          >
            <Ionicons
              name={followDriver ? 'locate' : 'locate-outline'}
              size={15}
              color={followDriver ? '#ffffff' : '#0f172a'}
              style={{ marginRight: 5 }}
            />
            <Text
              style={[
                styles.gpsFloatingText,
                followDriver && styles.gpsFloatingTextActive,
              ]}
            >
              {gpsStatus === 'denegado' && !simMode
                ? 'GPS sin permiso'
                : gpsStatus === 'buscando' && !simMode
                ? 'Buscando GPS...'
                : followDriver
                ? `Siguiendo (${livePos?.speedKmh ?? 0} km/h)`
                : `Seguir GPS (${livePos?.speedKmh ?? 0} km/h)`}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.gpsFloatingBtn, simMode && styles.simBtnActive]}
            onPress={() => setSimMode((prev) => !prev)}
            activeOpacity={0.85}
          >
            <Ionicons
              name={simMode ? 'pin' : 'pin-outline'}
              size={15}
              color={simMode ? '#ffffff' : '#0f172a'}
              style={{ marginRight: 5 }}
            />
            <Text style={[styles.gpsFloatingText, simMode && styles.gpsFloatingTextActive]}>
              {simMode ? 'Simulación ON' : 'Simular GPS'}
            </Text>
          </TouchableOpacity>

          {simMode && rutaSeleccionada && rutaSeleccionada.distanciaTotalKm > 0 ? (
            <TouchableOpacity
              style={[styles.gpsFloatingBtn, simPlaying && styles.playBtnActive]}
              onPress={() => {
                const next = !simPlaying;
                setSimPlaying(next);
                sendMapMessage({ type: 'SET_ROUTE_PLAYBACK', playing: next });
              }}
              activeOpacity={0.85}
            >
              <Ionicons
                name={simPlaying ? 'stop-circle-outline' : 'play-circle-outline'}
                size={15}
                color={simPlaying ? '#ffffff' : '#0f172a'}
                style={{ marginRight: 5 }}
              />
              <Text style={[styles.gpsFloatingText, simPlaying && styles.gpsFloatingTextActive]}>
                {simPlaying ? 'Detener' : 'Recorrer Vía'}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {simMode ? (
          <View style={styles.simHintBanner}>
            <Ionicons name="hand-left-outline" size={13} color="#4338ca" style={{ marginRight: 5 }} />
            <Text style={styles.simHintText}>
              Haz clic en cualquier punto del mapa para mover al conductor.
            </Text>
          </View>
        ) : null}

        {livePos ? (
          <View style={styles.gpsAddressCard}>
            <Text style={styles.gpsAddressText} numberOfLines={1}>
              {driverAddress || `${livePos.latitude.toFixed(5)}, ${livePos.longitude.toFixed(5)}`}
            </Text>
            <Text
              style={[
                styles.gpsPrecisionText,
                !simMode && livePos.accuracyMeters > 150 && styles.gpsPrecisionWarn,
              ]}
              numberOfLines={1}
            >
              {simMode
                ? `Posición simulada en PC (±5 m)`
                : livePos.accuracyMeters > 150
                ? `Aproximada por IP en PC (±${livePos.accuracyMeters} m)`
                : `GPS satelital preciso (±${livePos.accuracyMeters} m)`}
            </Text>
          </View>
        ) : null}
      </View>

      {rutaSeleccionada && (
        <View style={styles.overlayBanner}>
          <Text style={styles.overlayTitle}>Ruta de Transporte Seleccionada</Text>

          <View style={styles.pointsContainer}>
            <View style={styles.pointRowOverlay}>
              <View style={[styles.badgePoint, styles.badgePointSalida]}>
                <Text style={styles.badgePointTextSalida}>SALIDA</Text>
              </View>
              <Text style={styles.pointNameOverlay} numberOfLines={1}>
                {rutaSeleccionada.origenNombre}
              </Text>
            </View>

            <View style={styles.pointRowOverlay}>
              <View style={[styles.badgePoint, styles.badgePointEntrada]}>
                <Text style={styles.badgePointTextEntrada}>ENTRADA</Text>
              </View>
              <Text style={styles.pointNameOverlay} numberOfLines={1}>
                {rutaSeleccionada.destinoNombre}
              </Text>
            </View>
          </View>

          <Text style={styles.overlayStatus}>
            Estado: {rutaSeleccionada.estado.toUpperCase()} | Distancia: {formatearKm(rutaSeleccionada.distanciaTotalKm)} | Base: {formatearMinutos(rutaSeleccionada.tiempoEstimadoBaseMin)}
          </Text>

          {rutaSeleccionada.distanciaTotalKm <= 0 ? (
            <View style={styles.routeWarnBox}>
              <Ionicons name="warning-outline" size={14} color="#b45309" style={{ marginRight: 5 }} />
              <Text style={styles.routeWarnText}>
                Salida y entrada tienen la misma coordenada. Edite la ruta con Cambiar seleccionando ciudad para trazar la vía.
              </Text>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#ffffff',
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
  gpsOverlayStack: {
    position: 'absolute',
    top: 12,
    left: 56,
    maxWidth: 460,
    gap: 6,
  },
  gpsButtonsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  simBtnActive: {
    backgroundColor: '#4338ca',
    borderColor: '#3730a3',
  },
  playBtnActive: {
    backgroundColor: '#16a34a',
    borderColor: '#15803d',
  },
  simHintBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(238, 242, 255, 0.96)',
    borderWidth: 1,
    borderColor: '#c7d2fe',
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 8,
  },
  simHintText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#3730a3',
    flex: 1,
  },
  gpsFloatingBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
  },
  gpsAddressCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    elevation: 3,
  },
  gpsAddressText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0f172a',
  },
  gpsPrecisionText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#15803d',
    marginTop: 1,
  },
  gpsPrecisionWarn: {
    color: '#b45309',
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
  gpsFloatingBtnActive: {
    backgroundColor: '#0284c7',
    borderColor: '#0369a1',
  },
  gpsFloatingBtnWarn: {
    backgroundColor: '#fef3c7',
    borderColor: '#f59e0b',
  },
  gpsFloatingText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0f172a',
  },
  gpsFloatingTextActive: {
    color: '#ffffff',
  },
  overlayBanner: {
    position: 'absolute',
    bottom: 24,
    left: 16,
    right: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    padding: 12,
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
    fontSize: 11,
    color: '#64748b',
    fontWeight: '700',
    textTransform: 'uppercase',
    marginBottom: 6,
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
    fontSize: 13,
    fontWeight: '700',
    color: '#1e293b',
    flex: 1,
  },
  overlayStatus: {
    fontSize: 11,
    color: '#475569',
    marginTop: 6,
    fontWeight: '500',
  },
});
