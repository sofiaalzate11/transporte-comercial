import React, { useEffect, useState, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  RefreshControl,
  TouchableOpacity,
  Modal,
  ActivityIndicator,
  ScrollView,
  TextInput,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../src/presentation/context/AuthContext';
import { useRoutesStore } from '../../src/presentation/stores/routes.store';
import { RouteCard } from '../../src/presentation/components/RouteCard';
import { RouteModel } from '../../src/domain/entities/route.model';
import { SuspensionModal } from '../../src/presentation/components/SuspensionModal';
import {
  SignaturePadModal,
  SignaturePodResult,
} from '../../src/presentation/components/SignaturePadModal';
import { PreInspectionModal } from '../../src/presentation/components/PreInspectionModal';
import { ReportIncidentModal } from '../../src/presentation/components/ReportIncidentModal';
import { EmergencyButton } from '../../src/presentation/components/EmergencyButton';
import {
  ToastBanner,
  ToastMessage,
  ToastType,
} from '../../src/presentation/components/ToastBanner';
import { OperatorRouteManageModal } from '../../src/presentation/components/OperatorRouteManageModal';
import {
  PreInspectionPayload,
  ReassignRoutePayload,
} from '../../src/data/datasources/api.datasource';
import { obtenerMensajeErrorAmigable } from '../../src/shared/utils/error-helper';
import { offlineSyncManager } from '../../src/data/services/offline-sync.manager';
import { getCurrentGpsCoordinates } from '../../src/data/services/telemetry-sync.service';
import {
  calculateRoadMetrics,
  COLOMBIA_QUICK_CITIES,
  geocodeLocation,
  PRESET_FIXED_ROUTES,
  PresetFixedRoute,
} from '../../src/shared/utils/route-geocoder';
import { formatearHoraColombia } from '../../src/shared/utils/formatters';
import { useRouter } from 'expo-router';

type RouteFilter = 'vigentes' | 'activas' | 'pendientes' | 'completadas' | 'canceladas';

const FILTER_OPTIONS: Array<{ key: RouteFilter; label: string }> = [
  { key: 'vigentes', label: 'En Operación' },
  { key: 'activas', label: 'Activas' },
  { key: 'pendientes', label: 'Pendientes' },
  { key: 'completadas', label: 'Completadas' },
  { key: 'canceladas', label: 'Canceladas' },
];

export default function RutasScreen() {
  const { width } = useWindowDimensions();
  const numColumns = width >= 1200 ? 3 : width >= 768 ? 2 : 1;
  const isWideDesktop = width >= 900;

  const { usuario } = useAuth();
  const {
    rutas,
    conductores,
    cargando,
    pendientesOffline,
    cargarDatos,
    cargarConductores,
    seleccionarRuta,
    rutaSeleccionada,
    evaluacionRetraso,
    crearRuta,
    actualizarEstadoRuta,
    suspenderRuta,
    cancelarRuta,
    reasignarRuta,
    registrarPreInspeccion,
    registrarPodEntrega,
    reportarIncidenteVial,
    sincronizarOffline,
  } = useRoutesStore();
  const router = useRouter();

  const [actualizando, setActualizando] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [creando, setCreando] = useState(false);
  const [conductorSeleccionadoId, setConductorSeleccionadoId] = useState<string>('');
  const [filtroEstado, setFiltroEstado] = useState<RouteFilter>('vigentes');

  const [rutaPreInspeccion, setRutaPreInspeccion] = useState<RouteModel | null>(null);
  const [rutaSuspension, setRutaSuspension] = useState<RouteModel | null>(null);
  const [rutaPod, setRutaPod] = useState<RouteModel | null>(null);
  const [manageTarget, setManageTarget] = useState<{
    route: RouteModel;
    mode: 'reassign' | 'cancel';
  } | null>(null);
  const [reportIncidentVisible, setReportIncidentVisible] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [tipoDespacho, setTipoDespacho] = useState<'preset' | 'personalizado'>('preset');
  const [origenInput, setOrigenInput] = useState('');
  const [ciudadOrigenInput, setCiudadOrigenInput] = useState('');
  const [destinoInput, setDestinoInput] = useState('');
  const [ciudadDestinoInput, setCiudadDestinoInput] = useState('');
  const [manifiestoInput, setManifiestoInput] = useState('');
  const [errorDespacho, setErrorDespacho] = useState<string | null>(null);

  const showToast = (type: ToastType, message: string, title?: string) => {
    setToast({ id: Date.now(), type, message, title });
  };

  useEffect(() => {
    cargarDatos();
    cargarConductores();
    offlineSyncManager.startAutoSync(30000);
    return () => {
      offlineSyncManager.stopAutoSync();
    };
  }, []);

  useEffect(() => {
    if (conductores.length > 0 && !conductorSeleccionadoId) {
      setConductorSeleccionadoId(conductores[0].id);
    }
  }, [conductores, conductorSeleccionadoId]);

  const rolActual = useMemo(() => {
    if (usuario?.rol) return usuario.rol;
    if (usuario?.correo?.includes('operador')) return 'operador';
    if (usuario?.correo?.includes('cliente')) return 'consulta';
    return 'conductor';
  }, [usuario]);

  const esOperador = rolActual === 'operador';
  const esConductor = rolActual === 'conductor';

  const viajeActivoConductor = useMemo(() => {
    if (!esConductor) return null;
    return (
      rutas.find(
        (r) =>
          (r.estado === 'en_ruta' || r.estado === 'en_suspension') &&
          (!usuario?.id || r.usuarioId === usuario.id),
      ) || null
    );
  }, [rutas, esConductor, usuario]);

  const tieneViajeActivo = Boolean(viajeActivoConductor);

  const rutasPendientesConductor = useMemo(() => {
    if (!esConductor) return [];
    return rutas.filter(
      (r) => r.estado === 'pendiente' && (!usuario?.id || r.usuarioId === usuario.id),
    );
  }, [rutas, esConductor, usuario]);

  const rutasFiltradas = useMemo(() => {
    switch (filtroEstado) {
      case 'activas':
        return rutas.filter(
          (r) => r.estado === 'en_ruta' || r.estado === 'en_suspension' || r.estado === 'retrasada',
        );
      case 'pendientes':
        return rutas.filter((r) => r.estado === 'pendiente');
      case 'completadas':
        return rutas.filter((r) => r.estado === 'completada');
      case 'canceladas':
        return rutas.filter((r) => r.estado === 'cancelada');
      case 'vigentes':
      default:
        return rutas.filter(
          (r) =>
            r.estado === 'en_ruta' ||
            r.estado === 'retrasada' ||
            r.estado === 'en_suspension' ||
            r.estado === 'pendiente',
        );
    }
  }, [rutas, filtroEstado]);

  const handleSelectRoute = (ruta: RouteModel) => {
    seleccionarRuta(ruta);
  };

  const handleOpenMap = () => {
    router.push('/(tabs)/mapa');
  };

  const handleRefresh = async () => {
    setActualizando(true);
    await Promise.all([cargarDatos(), cargarConductores()]);
    setActualizando(false);
  };

  const handleDispatchPreset = async (preset: PresetFixedRoute) => {
    setCreando(true);
    const etaPactado = new Date(Date.now() + preset.tiempoEstimadoBaseMin * 60000).toISOString();
    const res = await crearRuta({
      ...preset,
      conductorId: conductorSeleccionadoId || undefined,
      etaPactado,
      estado: 'pendiente',
    });
    setCreando(false);
    if (!res.ok) {
      setModalVisible(false);
      showToast('error', res.error || 'No se pudo despachar la ruta.', 'Despacho rechazado');
      return;
    }
    setModalVisible(false);
    showToast('success', `Ruta ${preset.codigoManifiesto} despachada al conductor.`, 'Despacho creado');
  };

  const handleCustomDispatch = async () => {
    if (!origenInput.trim() || !destinoInput.trim()) {
      setErrorDespacho('Ingrese la dirección o ciudad de salida y de entrada.');
      return;
    }
    setErrorDespacho(null);
    setCreando(true);
    try {
      const origenCoords = await geocodeLocation(origenInput, ciudadOrigenInput);
      const destinoCoords = await geocodeLocation(destinoInput, ciudadDestinoInput);
      const metrics = await calculateRoadMetrics(
        origenCoords.lat,
        origenCoords.lon,
        destinoCoords.lat,
        destinoCoords.lon,
      );

      const etaPactado = new Date(Date.now() + metrics.tiempoBaseMin * 60000).toISOString();
      const codigo = manifiestoInput.trim() || `MAN-${Date.now().toString().slice(-6)}`;

      const res = await crearRuta({
        codigoManifiesto: codigo,
        origenNombre: origenCoords.nombre,
        origenLat: origenCoords.lat,
        origenLon: origenCoords.lon,
        destinoNombre: destinoCoords.nombre,
        destinoLat: destinoCoords.lat,
        destinoLon: destinoCoords.lon,
        distanciaTotalKm: metrics.distanciaKm,
        tiempoEstimadoBaseMin: metrics.tiempoBaseMin,
        conductorId: conductorSeleccionadoId || undefined,
        etaPactado,
        estado: 'pendiente',
      });

      if (!res.ok) {
        setErrorDespacho(res.error || 'No se pudo despachar la ruta.');
        showToast('error', res.error || 'No se pudo despachar la ruta.', 'Despacho rechazado');
        return;
      }

      setOrigenInput('');
      setCiudadOrigenInput('');
      setDestinoInput('');
      setCiudadDestinoInput('');
      setManifiestoInput('');
      setModalVisible(false);
      showToast('success', `Orden ${codigo} creada y asignada al conductor.`, 'Despacho creado');
    } catch (e) {
      const msg = obtenerMensajeErrorAmigable(e, 'No se pudo calcular y despachar la ruta.');
      setErrorDespacho(msg);
      showToast('error', msg, 'Error en despacho');
    } finally {
      setCreando(false);
    }
  };

  const handleUpdateStatus = async (routeId: string, nuevoEstado: string) => {
    const res = await actualizarEstadoRuta(routeId, nuevoEstado);
    if (!res.ok) {
      showToast('error', res.error || 'No se pudo actualizar el estado del viaje.', 'No se puede iniciar');
      return;
    }
    if (nuevoEstado === 'en_ruta') {
      showToast('success', 'Viaje iniciado. Telemetría activa en carretera.', 'Viaje en curso');
    } else if (nuevoEstado === 'completada') {
      showToast('success', 'Entrega finalizada correctamente.', 'Viaje completado');
    }
  };

  const handleConfirmPreInspection = async (payload: PreInspectionPayload) => {
    if (!rutaPreInspeccion) return;
    const res = await registrarPreInspeccion(rutaPreInspeccion.id, payload);
    if (!res.ok) {
      showToast('error', res.error || 'Inspección pre-operacional rechazada.', 'Revisión fallida');
      throw new Error(res.error || 'No se pudo validar la inspección pre-operacional.');
    }
    const startRes = await actualizarEstadoRuta(
      rutaPreInspeccion.id,
      'en_ruta',
      'Inspección pre-operacional aprobada',
    );
    if (!startRes.ok) {
      showToast('error', startRes.error || 'No se pudo iniciar el viaje.', 'No se puede iniciar');
      throw new Error(startRes.error || 'No se pudo iniciar el viaje.');
    }
    showToast('success', 'Inspección aprobada y viaje iniciado en ruta.', 'Viaje en curso');
  };

  const handleConfirmSuspension = async (motivo: string, observaciones?: string) => {
    if (!rutaSuspension) return;
    const coords = await getCurrentGpsCoordinates(rutaSuspension.origenLat, rutaSuspension.origenLon);
    const res = await suspenderRuta(rutaSuspension.id, {
      motivo,
      observaciones,
      latitud: coords.latitude,
      longitud: coords.longitude,
    });
    if (!res.ok) {
      showToast('error', res.error || 'No se pudo suspender la ruta.', 'Suspensión rechazada');
      throw new Error(res.error || 'No se pudo suspender la ruta.');
    }
    showToast('warning', 'Viaje puesto en suspensión con motivo registrado.', 'Viaje suspendido');
  };

  const handleConfirmReassign = async (routeId: string, payload: ReassignRoutePayload) => {
    const res = await reasignarRuta(routeId, payload);
    if (!res.ok) {
      showToast('error', res.error || 'No se pudo cambiar o reasignar el viaje.', 'Cambio rechazado');
      throw new Error(res.error || 'No se pudo cambiar o reasignar el viaje.');
    }
    showToast('success', 'Viaje actualizado y reasignado correctamente.', 'Cambio aplicado');
  };

  const handleConfirmCancel = async (routeId: string, motivo: string) => {
    const res = await cancelarRuta(routeId, { motivo });
    if (!res.ok) {
      showToast('error', res.error || 'No se pudo cancelar el viaje.', 'Cancelación rechazada');
      throw new Error(res.error || 'No se pudo cancelar el viaje.');
    }
    showToast('warning', 'Orden cancelada y conductor liberado.', 'Viaje cancelado');
  };

  const handleConfirmPod = async (data: SignaturePodResult) => {
    if (!rutaPod) return;
    const coords = await getCurrentGpsCoordinates(rutaPod.destinoLat, rutaPod.destinoLon);
    const res = await registrarPodEntrega(rutaPod.id, {
      ...data,
      fechaHoraEntrega: new Date().toISOString(),
      latitudEntrega: coords.latitude,
      longitudEntrega: coords.longitude,
    });
    if (!res.ok) {
      showToast('error', res.error || 'No se pudo registrar la Prueba de Entrega Digital.', 'Error en POD');
      throw new Error(res.error || 'No se pudo registrar la Prueba de Entrega Digital.');
    }
    showToast('success', 'Prueba de Entrega Digital certificada y viaje finalizado.', 'Entrega completada');
  };

  return (
    <View style={styles.container}>
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

      {/* Barra de Perfil, Rol y Estado del Usuario */}
      <View style={styles.userBar}>
        <View style={styles.userInfo}>
          <Text style={styles.userName}>{usuario?.nombre || 'Usuario Conectado'}</Text>
          <Text style={styles.userEmail}>{usuario?.correo || 'Sin correo'}</Text>
        </View>

        <View style={styles.userStatusCol}>
          <View
            style={[
              styles.roleBadge,
              esOperador
                ? styles.roleBadgeOperador
                : rolActual === 'consulta'
                ? styles.roleBadgeCliente
                : styles.roleBadgeConductor,
            ]}
          >
            <Ionicons
              name={
                esOperador
                  ? 'shield-checkmark'
                  : rolActual === 'consulta'
                  ? 'eye-outline'
                  : 'car-sport-outline'
              }
              size={12}
              color={
                esOperador ? '#4338ca' : rolActual === 'consulta' ? '#b45309' : '#15803d'
              }
              style={{ marginRight: 4 }}
            />
            <Text
              style={[
                styles.roleText,
                esOperador
                  ? styles.roleTextOperador
                  : rolActual === 'consulta'
                  ? styles.roleTextCliente
                  : styles.roleTextConductor,
              ]}
            >
              {rolActual.toUpperCase()}
            </Text>
          </View>
          <View style={styles.statusRow}>
            <View style={styles.statusDot} />
            <Text style={styles.statusText}>En línea · Activo</Text>
          </View>
        </View>
      </View>

      {/* Banners compactos responsivos (en PC van en fila horizontal para evitar scroll excesivo) */}
      <View style={[styles.topWorkspace, isWideDesktop && styles.topWorkspaceRow]}>
        {esOperador && (
          <View style={[styles.operatorCard, isWideDesktop && styles.topPanelHalf]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.operatorTitle}>Panel de Despacho</Text>
              <Text style={styles.operatorSubtitle}>
                Cree, cambie, suspenda o cancele viajes de la flota
              </Text>
            </View>
            <TouchableOpacity
              style={styles.dispatchButton}
              onPress={() => setModalVisible(true)}
              activeOpacity={0.8}
            >
              <Ionicons name="add-circle" size={16} color="#ffffff" style={{ marginRight: 4 }} />
              <Text style={styles.dispatchButtonText}>Despachar Ruta</Text>
            </TouchableOpacity>
          </View>
        )}

        {esConductor && viajeActivoConductor && (
          <View style={[styles.activeTripBanner, isWideDesktop && styles.topPanelHalf]}>
            <View style={styles.activeTripHeader}>
              <Ionicons name="navigate-circle" size={16} color="#1d4ed8" style={{ marginRight: 5 }} />
              <Text style={styles.activeTripTitle}>VIAJE ACTIVO</Text>
              <View
                style={[
                  styles.activeTripBadge,
                  viajeActivoConductor.estado === 'en_suspension'
                    ? styles.badgeSuspended
                    : styles.badgeEnRuta,
                ]}
              >
                <Text style={styles.activeTripBadgeText}>
                  {viajeActivoConductor.estado === 'en_suspension' ? 'SUSPENDIDA' : 'EN RUTA'}
                </Text>
              </View>
            </View>
            <Text style={styles.activeTripRoute} numberOfLines={1}>
              {viajeActivoConductor.origenNombre} → {viajeActivoConductor.destinoNombre}
            </Text>
          </View>
        )}

        {evaluacionRetraso && (
          <View
            style={[
              styles.alertBox,
              evaluacionRetraso.isDelayed ? styles.alertDelayed : styles.alertOk,
              isWideDesktop && styles.topPanelHalf,
            ]}
          >
            <View style={styles.alertRowTop}>
              <Ionicons
                name={evaluacionRetraso.isDelayed ? 'warning' : 'checkmark-circle'}
                size={16}
                color={evaluacionRetraso.isDelayed ? '#dc2626' : '#15803d'}
                style={{ marginRight: 6 }}
              />
              <Text style={styles.alertTitle} numberOfLines={1}>
                {evaluacionRetraso.isDelayed
                  ? `INCIDENTES VIALES: +${evaluacionRetraso.deltaMinutes} min`
                  : 'CRONOGRAMA AL DÍA'}
              </Text>
              <TouchableOpacity style={styles.mapButton} onPress={handleOpenMap}>
                <Ionicons name="map-outline" size={13} color="#ffffff" style={{ marginRight: 4 }} />
                <Text style={styles.mapButtonText}>Mapa</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.alertSub} numberOfLines={1}>
              Afectaciones: {evaluacionRetraso.affectingIncidentsCount} · ETA:{' '}
              {formatearHoraColombia(evaluacionRetraso.recalculatedEta)}
            </Text>
          </View>
        )}
      </View>

      {/* Herramientas de Cabina para Conductor */}
      {esConductor && (
        <View style={styles.cabinToolsBar}>
          <TouchableOpacity
            style={styles.reportRoadBtn}
            onPress={() => setReportIncidentVisible(true)}
            activeOpacity={0.8}
          >
            <Ionicons name="alert-circle-outline" size={16} color="#92400e" style={{ marginRight: 6 }} />
            <Text style={styles.reportRoadBtnText}>Reportar Novedad Vial</Text>
          </TouchableOpacity>

          <EmergencyButton
            defaultLat={viajeActivoConductor?.origenLat || rutaSeleccionada?.origenLat}
            defaultLon={viajeActivoConductor?.origenLon || rutaSeleccionada?.origenLon}
            driverName={usuario?.nombre}
            onTriggerSos={reportarIncidenteVial}
          />
        </View>
      )}

      {esConductor && rutasPendientesConductor.length > 0 && (
        <View style={styles.conductorAlertCard}>
          <Ionicons name="notifications-circle" size={20} color="#b45309" style={{ marginRight: 8 }} />
          <Text style={styles.conductorAlertTitle} numberOfLines={2}>
            Tiene {rutasPendientesConductor.length} orden(es) pendiente(s).{' '}
            {tieneViajeActivo
              ? 'Finalice su viaje activo para habilitar la siguiente.'
              : 'Pulse Aceptar e Iniciar Viaje para comenzar.'}
          </Text>
        </View>
      )}

      {pendientesOffline > 0 && (
        <TouchableOpacity
          style={styles.offlineBanner}
          onPress={() => sincronizarOffline()}
          activeOpacity={0.8}
        >
          <Ionicons name="cloud-upload-outline" size={16} color="#1e3a8a" style={{ marginRight: 6 }} />
          <Text style={styles.offlineBannerText}>
            {pendientesOffline} evento(s) pendiente(s) por sincronizar. Pulse para enviar ahora.
          </Text>
        </TouchableOpacity>
      )}

      {/* Barra de Título, Filtros de Estado y Botón Actualizar */}
      <View style={styles.topActions}>
        <Text style={styles.headerTitle}>
          {esOperador ? 'Rutas Despachadas' : 'Mis Rutas'} ({rutasFiltradas.length}/{rutas.length})
        </Text>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterChipsRow}
        >
          {FILTER_OPTIONS.map((opt) => {
            const active = filtroEstado === opt.key;
            return (
              <TouchableOpacity
                key={opt.key}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setFiltroEstado(opt.key)}
              >
                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <TouchableOpacity
          style={styles.refreshButton}
          onPress={handleRefresh}
          disabled={actualizando || cargando}
          activeOpacity={0.7}
        >
          {actualizando || cargando ? (
            <ActivityIndicator size="small" color="#1e3a8a" style={{ marginRight: 4 }} />
          ) : (
            <Ionicons name="sync-outline" size={15} color="#1e3a8a" style={{ marginRight: 4 }} />
          )}
          <Text style={styles.refreshButtonText}>
            {actualizando || cargando ? 'Actualizando...' : 'Actualizar'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Grid Responsivo de Tarjetas de Ruta */}
      <FlatList
        key={`routes-grid-${numColumns}`}
        data={rutasFiltradas}
        numColumns={numColumns}
        keyExtractor={(item) => item.id}
        columnWrapperStyle={numColumns > 1 ? styles.gridRow : undefined}
        renderItem={({ item }) => (
          <View
            style={[
              styles.cardSlot,
              numColumns > 1 ? { flex: 1 / numColumns, maxWidth: `${100 / numColumns}%` } : null,
            ]}
          >
            <RouteCard
              route={item}
              isSelected={rutaSeleccionada?.id === item.id}
              onPress={handleSelectRoute}
              onUpdateStatus={handleUpdateStatus}
              onRequestPreInspection={esConductor ? (r) => setRutaPreInspeccion(r) : undefined}
              onRequestSuspend={(r) => setRutaSuspension(r)}
              onRequestPod={(r) => setRutaPod(r)}
              onRequestOperatorManage={
                esOperador ? (r) => setManageTarget({ route: r, mode: 'reassign' }) : undefined
              }
              onRequestCancel={
                esOperador ? (r) => setManageTarget({ route: r, mode: 'cancel' }) : undefined
              }
              currentUserId={usuario?.id}
              userRole={rolActual}
              tieneViajeActivo={tieneViajeActivo}
              containerStyle={numColumns > 1 ? styles.gridCardStretch : undefined}
            />
          </View>
        )}
        refreshControl={<RefreshControl refreshing={cargando} onRefresh={handleRefresh} />}
        ListEmptyComponent={
          !cargando ? (
            <View style={styles.emptyContainer}>
              <Ionicons name="trail-sign-outline" size={44} color="#94a3b8" />
              <Text style={styles.emptyTitle}>Sin rutas en esta vista</Text>
              <Text style={styles.emptyText}>
                {esOperador
                  ? 'Cambie el filtro o pulse Despachar Ruta para asignar un nuevo viaje.'
                  : 'Las órdenes de despacho de carga son asignadas por la central de operaciones.'}
              </Text>
              <TouchableOpacity style={styles.emptyButton} onPress={handleRefresh}>
                <Ionicons name="sync-outline" size={16} color="#ffffff" style={{ marginRight: 6 }} />
                <Text style={styles.emptyButtonText}>Verificar Despachos</Text>
              </TouchableOpacity>
            </View>
          ) : undefined
        }
        contentContainerStyle={styles.listContent}
      />

      {/* Modal para Crear y Despachar Rutas (Solo Operador) */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Ionicons name="shield-checkmark" size={20} color="#1e3a8a" style={{ marginRight: 6 }} />
                <Text style={styles.modalTitle}>Despacho de Ruta de Carga</Text>
              </View>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <Ionicons name="close" size={24} color="#64748b" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 460 }}>
              <Text style={styles.modalSectionLabel}>1. Seleccionar Conductor Asignado:</Text>
              {conductores.length === 0 ? (
                <Text style={styles.noDriversText}>Cargando conductores disponibles...</Text>
              ) : (
                <View style={styles.driverListContainer}>
                  {conductores.map((c: any) => {
                    const isSelected = conductorSeleccionadoId === c.id;
                    const tieneActivo = Boolean(c.viajeActivo);
                    return (
                      <TouchableOpacity
                        key={c.id}
                        style={[
                          styles.driverOptionChip,
                          isSelected && styles.driverOptionChipSelected,
                          tieneActivo && styles.driverOptionChipBusy,
                        ]}
                        onPress={() => setConductorSeleccionadoId(c.id)}
                      >
                        <Ionicons
                          name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                          size={16}
                          color={isSelected ? '#1e3a8a' : '#94a3b8'}
                          style={{ marginRight: 6 }}
                        />
                        <View style={{ flex: 1 }}>
                          <View
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                            }}
                          >
                            <Text
                              style={[
                                styles.driverOptionName,
                                isSelected && styles.driverOptionNameSelected,
                              ]}
                            >
                              {c.nombre}
                            </Text>
                            {tieneActivo ? (
                              <View style={styles.driverBusyBadge}>
                                <Text style={styles.driverBusyBadgeText}>En Viaje Activo</Text>
                              </View>
                            ) : (
                              <View style={styles.driverFreeBadge}>
                                <Text style={styles.driverFreeBadgeText}>Disponible</Text>
                              </View>
                            )}
                          </View>
                          <Text style={styles.driverOptionDoc}>
                            {c.documento}
                            {tieneActivo
                              ? ` · (${c.viajeActivo.origen} → ${c.viajeActivo.destino})`
                              : ''}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              <Text style={styles.modalSectionLabel}>2. Definición del Recorrido:</Text>
              <View style={styles.modeTabs}>
                <TouchableOpacity
                  style={[styles.modeTab, tipoDespacho === 'preset' && styles.modeTabActive]}
                  onPress={() => setTipoDespacho('preset')}
                >
                  <Ionicons
                    name="list-outline"
                    size={14}
                    color={tipoDespacho === 'preset' ? '#1e3a8a' : '#64748b'}
                    style={{ marginRight: 4 }}
                  />
                  <Text style={[styles.modeTabText, tipoDespacho === 'preset' && styles.modeTabTextActive]}>
                    Corredores Fijos
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.modeTab, tipoDespacho === 'personalizado' && styles.modeTabActive]}
                  onPress={() => setTipoDespacho('personalizado')}
                >
                  <Ionicons
                    name="location-outline"
                    size={14}
                    color={tipoDespacho === 'personalizado' ? '#1e3a8a' : '#64748b'}
                    style={{ marginRight: 4 }}
                  />
                  <Text
                    style={[
                      styles.modeTabText,
                      tipoDespacho === 'personalizado' && styles.modeTabTextActive,
                    ]}
                  >
                    Dirección / Ciudad Libre
                  </Text>
                </TouchableOpacity>
              </View>

              {tipoDespacho === 'preset' ? (
                PRESET_FIXED_ROUTES.map((preset, index) => (
                  <TouchableOpacity
                    key={index}
                    style={styles.presetItem}
                    onPress={() => handleDispatchPreset(preset)}
                    disabled={creando}
                    activeOpacity={0.7}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.presetManifiesto}>{preset.codigoManifiesto}</Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2 }}>
                        <Text style={styles.presetPointSalida}>Salida: {preset.origenNombre}</Text>
                        <Text style={{ marginHorizontal: 4, color: '#94a3b8' }}>→</Text>
                        <Text style={styles.presetPointEntrada}>Entrada: {preset.destinoNombre}</Text>
                      </View>
                      <Text style={styles.presetInfo}>
                        {preset.distanciaTotalKm} km · {preset.tiempoEstimadoBaseMin / 60} horas estimadas
                      </Text>
                    </View>
                    <Ionicons name="arrow-forward-circle" size={24} color="#1e3a8a" />
                  </TouchableOpacity>
                ))
              ) : (
                <View style={styles.customFormBox}>
                  <Text style={styles.inputLabel}>Punto de Salida (Dirección o Ciudad Origen):</Text>
                  <TextInput
                    style={styles.textInput}
                    placeholder="Ej: Calle 45B # 103A - 70"
                    placeholderTextColor="#94a3b8"
                    value={origenInput}
                    onChangeText={setOrigenInput}
                  />
                  <View style={styles.cityChipRow}>
                    {COLOMBIA_QUICK_CITIES.slice(0, 6).map((c) => (
                      <TouchableOpacity
                        key={`d-orig-${c}`}
                        style={[styles.cityChip, ciudadOrigenInput === c && styles.cityChipActive]}
                        onPress={() => setCiudadOrigenInput(ciudadOrigenInput === c ? '' : c)}
                      >
                        <Text
                          style={[
                            styles.cityChipText,
                            ciudadOrigenInput === c && styles.cityChipTextActive,
                          ]}
                        >
                          {c}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <Text style={styles.inputLabel}>Punto de Entrada (Dirección o Ciudad Destino):</Text>
                  <TextInput
                    style={styles.textInput}
                    placeholder="Ej: Calle 183 # 17 - 32"
                    placeholderTextColor="#94a3b8"
                    value={destinoInput}
                    onChangeText={setDestinoInput}
                  />
                  <View style={styles.cityChipRow}>
                    {COLOMBIA_QUICK_CITIES.slice(0, 6).map((c) => (
                      <TouchableOpacity
                        key={`d-dest-${c}`}
                        style={[styles.cityChip, ciudadDestinoInput === c && styles.cityChipActive]}
                        onPress={() => setCiudadDestinoInput(ciudadDestinoInput === c ? '' : c)}
                      >
                        <Text
                          style={[
                            styles.cityChipText,
                            ciudadDestinoInput === c && styles.cityChipTextActive,
                          ]}
                        >
                          {c}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <Text style={styles.inputLabel}>Código de Manifiesto / Remesa (Opcional):</Text>
                  <TextInput
                    style={styles.textInput}
                    placeholder="Ej: MAN-2026-BOG-CTG"
                    placeholderTextColor="#94a3b8"
                    value={manifiestoInput}
                    onChangeText={setManifiestoInput}
                  />

                  {errorDespacho && (
                    <View style={styles.errorBox}>
                      <Ionicons name="alert-circle" size={14} color="#b91c1c" style={{ marginRight: 4 }} />
                      <Text style={styles.errorTextModal}>{errorDespacho}</Text>
                    </View>
                  )}

                  <TouchableOpacity
                    style={styles.btnCalculateAndDispatch}
                    onPress={handleCustomDispatch}
                    disabled={creando}
                  >
                    {creando ? (
                      <ActivityIndicator size="small" color="#ffffff" style={{ marginRight: 6 }} />
                    ) : (
                      <Ionicons name="calculator-outline" size={16} color="#ffffff" style={{ marginRight: 6 }} />
                    )}
                    <Text style={styles.btnCalculateText}>
                      {creando ? 'Calculando y Despachando...' : 'Calcular Ruta y Despachar'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              {creando && tipoDespacho === 'preset' && (
                <View style={styles.loadingBox}>
                  <ActivityIndicator color="#1e3a8a" />
                  <Text style={{ marginLeft: 8, color: '#1e3a8a', fontWeight: '500' }}>
                    Despachando orden al conductor...
                  </Text>
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Modales de Gestión Operativa y Cabina */}
      <OperatorRouteManageModal
        visible={Boolean(manageTarget)}
        mode={manageTarget?.mode || 'reassign'}
        route={manageTarget?.route || null}
        conductores={conductores as any}
        onClose={() => setManageTarget(null)}
        onConfirmReassign={handleConfirmReassign}
        onConfirmCancel={handleConfirmCancel}
      />

      <PreInspectionModal
        visible={Boolean(rutaPreInspeccion)}
        routeLabel={
          rutaPreInspeccion
            ? `${rutaPreInspeccion.origenNombre} → ${rutaPreInspeccion.destinoNombre}`
            : undefined
        }
        driverName={usuario?.nombre}
        onClose={() => setRutaPreInspeccion(null)}
        onConfirm={handleConfirmPreInspection}
      />

      <SuspensionModal
        visible={Boolean(rutaSuspension)}
        routeLabel={
          rutaSuspension
            ? `${rutaSuspension.origenNombre} → ${rutaSuspension.destinoNombre}`
            : undefined
        }
        onClose={() => setRutaSuspension(null)}
        onConfirm={handleConfirmSuspension}
      />

      <SignaturePadModal
        visible={Boolean(rutaPod)}
        routeLabel={rutaPod ? `${rutaPod.origenNombre} → ${rutaPod.destinoNombre}` : undefined}
        onClose={() => setRutaPod(null)}
        onConfirm={handleConfirmPod}
      />

      <ReportIncidentModal
        visible={reportIncidentVisible}
        defaultLat={viajeActivoConductor?.origenLat || rutaSeleccionada?.origenLat}
        defaultLon={viajeActivoConductor?.origenLon || rutaSeleccionada?.origenLon}
        onClose={() => setReportIncidentVisible(false)}
        onSubmit={reportarIncidenteVial}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f1f5f9',
  },
  userBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  userInfo: {
    flex: 1,
  },
  userName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
  },
  userEmail: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 1,
  },
  userStatusCol: {
    alignItems: 'flex-end',
  },
  roleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  roleBadgeConductor: {
    backgroundColor: '#f0fdf4',
    borderColor: '#bbf7d0',
  },
  roleBadgeOperador: {
    backgroundColor: '#eef2ff',
    borderColor: '#c7d2fe',
  },
  roleBadgeCliente: {
    backgroundColor: '#fefce8',
    borderColor: '#fef08a',
  },
  roleText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  roleTextConductor: {
    color: '#15803d',
  },
  roleTextOperador: {
    color: '#4338ca',
  },
  roleTextCliente: {
    color: '#b45309',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#22c55e',
    marginRight: 4,
  },
  statusText: {
    fontSize: 10,
    color: '#16a34a',
    fontWeight: '600',
  },
  topWorkspace: {
    paddingHorizontal: 16,
    paddingTop: 10,
    gap: 8,
  },
  topWorkspaceRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 12,
  },
  topPanelHalf: {
    flex: 1,
  },
  operatorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#e0e7ff',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#c7d2fe',
  },
  operatorTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1e1b4b',
  },
  operatorSubtitle: {
    fontSize: 11,
    color: '#4338ca',
    marginTop: 1,
  },
  dispatchButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#3730a3',
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 6,
    marginLeft: 8,
  },
  dispatchButtonText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  activeTripBanner: {
    backgroundColor: '#eff6ff',
    borderWidth: 1.5,
    borderColor: '#93c5fd',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    justifyContent: 'center',
  },
  activeTripHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 2,
  },
  activeTripTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#1d4ed8',
    letterSpacing: 0.4,
    flex: 1,
  },
  activeTripBadge: {
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 6,
  },
  badgeEnRuta: {
    backgroundColor: '#dbeafe',
  },
  badgeSuspended: {
    backgroundColor: '#ffedd5',
  },
  activeTripBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#1e3a8a',
  },
  activeTripRoute: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#1e293b',
  },
  alertBox: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
  },
  alertDelayed: {
    backgroundColor: '#fee2e2',
    borderColor: '#ef4444',
  },
  alertOk: {
    backgroundColor: '#ecfdf5',
    borderColor: '#10b981',
  },
  alertRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  alertTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#1f2937',
    flex: 1,
    marginRight: 8,
  },
  alertSub: {
    fontSize: 11,
    color: '#4b5563',
    marginTop: 3,
  },
  mapButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1e3a8a',
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: 5,
  },
  mapButtonText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
  conductorAlertCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginHorizontal: 16,
    marginTop: 8,
    borderRadius: 8,
  },
  conductorAlertTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: '#92400e',
    flex: 1,
  },
  cabinToolsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 8,
  },
  reportRoadBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#fcd34d',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  reportRoadBtnText: {
    color: '#92400e',
    fontSize: 12,
    fontWeight: '700',
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#e0e7ff',
    borderWidth: 1,
    borderColor: '#a5b4fc',
    marginHorizontal: 16,
    marginTop: 8,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  offlineBannerText: {
    color: '#1e3a8a',
    fontSize: 11,
    fontWeight: '700',
    flex: 1,
  },
  topActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 6,
  },
  headerTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#334155',
  },
  filterChipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  filterChip: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  filterChipActive: {
    backgroundColor: '#1e3a8a',
    borderColor: '#1e3a8a',
  },
  filterChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  filterChipTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  refreshButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 5,
    paddingHorizontal: 10,
    backgroundColor: '#e2e8f0',
    borderRadius: 6,
  },
  refreshButtonText: {
    fontSize: 12,
    color: '#1e3a8a',
    fontWeight: '600',
  },
  listContent: {
    paddingHorizontal: 12,
    paddingBottom: 24,
  },
  gridRow: {
    alignItems: 'stretch',
  },
  cardSlot: {
    padding: 5,
  },
  gridCardStretch: {
    flex: 1,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#64748b',
    marginTop: 12,
  },
  emptyText: {
    fontSize: 12,
    color: '#94a3b8',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  emptyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1e3a8a',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 6,
    marginTop: 16,
  },
  emptyButtonText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 18,
    width: '100%',
    maxWidth: 540,
    elevation: 5,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1e3a8a',
  },
  modalSectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
    marginTop: 10,
    marginBottom: 6,
  },
  noDriversText: {
    fontSize: 12,
    color: '#94a3b8',
    fontStyle: 'italic',
    marginBottom: 8,
  },
  driverListContainer: {
    flexDirection: 'column',
    gap: 6,
    marginBottom: 8,
  },
  driverOptionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
  },
  driverOptionChipSelected: {
    borderColor: '#3b82f6',
    backgroundColor: '#eff6ff',
  },
  driverOptionChipBusy: {
    borderColor: '#fed7aa',
    backgroundColor: '#fffbeb',
  },
  driverOptionName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  driverOptionNameSelected: {
    color: '#1e3a8a',
    fontWeight: '700',
  },
  driverOptionDoc: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  driverBusyBadge: {
    backgroundColor: '#ffedd5',
    paddingVertical: 1,
    paddingHorizontal: 6,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#fdba74',
  },
  driverBusyBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#c2410c',
  },
  driverFreeBadge: {
    backgroundColor: '#dcfce7',
    paddingVertical: 1,
    paddingHorizontal: 6,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#86efac',
  },
  driverFreeBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#15803d',
  },
  modeTabs: {
    flexDirection: 'row',
    marginBottom: 10,
    backgroundColor: '#f1f5f9',
    borderRadius: 8,
    padding: 3,
  },
  modeTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    borderRadius: 6,
  },
  modeTabActive: {
    backgroundColor: '#ffffff',
    elevation: 1,
  },
  modeTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748b',
  },
  modeTabTextActive: {
    color: '#1e3a8a',
    fontWeight: '700',
  },
  presetItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginVertical: 4,
    backgroundColor: '#ffffff',
  },
  presetManifiesto: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2563eb',
  },
  presetPointSalida: {
    fontSize: 12,
    fontWeight: '600',
    color: '#15803d',
  },
  presetPointEntrada: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1d4ed8',
  },
  presetInfo: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  customFormBox: {
    padding: 6,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 4,
    marginTop: 6,
  },
  textInput: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    color: '#0f172a',
  },
  btnCalculateAndDispatch: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1e3a8a',
    paddingVertical: 10,
    borderRadius: 6,
    marginTop: 14,
  },
  btnCalculateText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    padding: 6,
    borderRadius: 6,
    marginTop: 8,
  },
  errorTextModal: {
    fontSize: 11,
    color: '#b91c1c',
  },
  loadingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
  },
  cityChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 5,
    marginBottom: 4,
  },
  cityChip: {
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#ffffff',
  },
  cityChipActive: {
    borderColor: '#1e3a8a',
    backgroundColor: '#1e3a8a',
  },
  cityChipText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#475569',
  },
  cityChipTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
});
