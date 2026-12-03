import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Redirect } from 'expo-router';
import { useAuth } from '../../src/presentation/context/AuthContext';
import {
  ApiDataSource,
  OperatorAnalyticsSummary,
  ReportIncidentPayload,
} from '../../src/data/datasources/api.datasource';
import { useRoutesStore } from '../../src/presentation/stores/routes.store';
import {
  ToastBanner,
  ToastMessage,
  ToastType,
} from '../../src/presentation/components/ToastBanner';
import { ReportIncidentModal } from '../../src/presentation/components/ReportIncidentModal';
import { obtenerMensajeErrorAmigable } from '../../src/shared/utils/error-helper';
import { formatearKm, formatearMinutos } from '../../src/shared/utils/formatters';

const apiDs = new ApiDataSource();

export default function AdminOperatorScreen() {
  const { usuario } = useAuth();
  const { cargarDatos } = useRoutesStore();
  const { width } = useWindowDimensions();
  const isWide = width >= 900;

  const [data, setData] = useState<OperatorAnalyticsSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [syncingOfficial, setSyncingOfficial] = useState<boolean>(false);
  const [newIncidentVisible, setNewIncidentVisible] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const esOperador = useMemo(() => {
    if (usuario?.rol) return usuario.rol === 'operador';
    return Boolean(usuario?.correo?.includes('operador'));
  }, [usuario]);

  const showToast = (type: ToastType, message: string, title?: string) => {
    setToast({ id: Date.now(), type, message, title });
  };

  const loadSummary = useCallback(async () => {
    if (!esOperador) {
      setLoading(false);
      return;
    }
    try {
      const summary = await apiDs.fetchOperatorAnalytics();
      setData(summary);
    } catch (e) {
      showToast('error', obtenerMensajeErrorAmigable(e, 'No se pudo cargar el panel administrador.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [esOperador]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadSummary();
  };

  const handleSyncOfficialApis = async () => {
    setSyncingOfficial(true);
    try {
      const res = await apiDs.syncOfficialColombiaApis();
      const peajes = res.fuentes.peajesInvias.insertados + res.fuentes.peajesInvias.actualizados;
      const vias = res.fuentes.estadoViasDitra.insertados + res.fuentes.estadoViasDitra.actualizados;
      const ideam = res.fuentes.climaIdeam.insertados + res.fuentes.climaIdeam.actualizados;
      showToast(
        'success',
        `INVIAS: ${peajes} peajes | DITRA: ${vias} vías | IDEAM: ${ideam} alertas.`,
        'APIs Colombia sincronizadas',
      );
      await Promise.all([loadSummary(), cargarDatos()]);
    } catch (e) {
      showToast('error', obtenerMensajeErrorAmigable(e, 'No se pudo sincronizar con Datos Abiertos Colombia.'));
    } finally {
      setSyncingOfficial(false);
    }
  };

  const handleResolveIncident = async (incidentId: string) => {
    setResolvingId(incidentId);
    try {
      await apiDs.updateIncidentState(incidentId, 'resuelto');
      showToast('success', 'Incidente vial marcado como resuelto.', 'Vía habilitada');
      await Promise.all([loadSummary(), cargarDatos()]);
    } catch (e) {
      showToast('error', obtenerMensajeErrorAmigable(e, 'No se pudo resolver el incidente.'));
    } finally {
      setResolvingId(null);
    }
  };

  const handleCreateOfficialIncident = async (payload: ReportIncidentPayload) => {
    try {
      await apiDs.createOfficialIncident(payload);
      showToast('success', 'Incidente vial publicado en el sistema.', 'Alerta oficial');
      await Promise.all([loadSummary(), cargarDatos()]);
      return { ok: true };
    } catch (e) {
      const msg = obtenerMensajeErrorAmigable(e, 'No se pudo registrar el incidente.');
      showToast('error', msg);
      return { ok: false, error: msg };
    }
  };

  if (!esOperador) {
    return <Redirect href="/(tabs)/rutas" />;
  }

  if (loading && !data) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color="#1e3a8a" />
        <Text style={styles.loadingText}>Analizando flota e incidentes viales...</Text>
      </View>
    );
  }

  const global = data?.resumenGlobal;
  const drivers = data?.rendimientoPorUsuario || [];
  const incStats = data?.analisisIncidentes;

  return (
    <View style={styles.container}>
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
      >
        {/* Cabecera Operativa */}
        <View style={styles.headerBar}>
          <View style={{ flex: 1 }}>
            <Text style={styles.pageTitle}>Panel Administrador de Operaciones</Text>
            <Text style={styles.pageSubtitle}>
              Analítica de incidentes viales y rutas exitosas por conductor
            </Text>
          </View>

          <View style={styles.headerActions}>
            <TouchableOpacity
              style={styles.syncOfficialBtn}
              onPress={handleSyncOfficialApis}
              disabled={syncingOfficial}
            >
              <Ionicons name="cloud-download-outline" size={15} color="#ffffff" style={{ marginRight: 5 }} />
              <Text style={styles.syncOfficialText}>
                {syncingOfficial ? 'Sincronizando...' : 'APIs Colombia'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.newIncidentBtn}
              onPress={() => setNewIncidentVisible(true)}
            >
              <Ionicons name="add-circle-outline" size={15} color="#ffffff" style={{ marginRight: 5 }} />
              <Text style={styles.newIncidentText}>Nuevo Incidente</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.refreshBtn} onPress={handleRefresh}>
              <Ionicons name="sync-outline" size={15} color="#1e3a8a" style={{ marginRight: 4 }} />
              <Text style={styles.refreshText}>Actualizar</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Tarjetas KPI Globales */}
        <View style={styles.kpiGrid}>
          <View style={[styles.kpiCard, { borderLeftColor: '#2563eb' }]}>
            <Text style={styles.kpiLabel}>Rutas Activas</Text>
            <Text style={styles.kpiValue}>{global?.activas ?? 0}</Text>
            <Text style={styles.kpiHint}>{global?.pendientes ?? 0} pendientes</Text>
          </View>

          <View style={[styles.kpiCard, { borderLeftColor: '#16a34a' }]}>
            <Text style={styles.kpiLabel}>Entregas Exitosas</Text>
            <Text style={[styles.kpiValue, { color: '#15803d' }]}>
              {global?.completadasExitosas ?? 0}
            </Text>
            <Text style={styles.kpiHint}>{global?.canceladas ?? 0} canceladas</Text>
          </View>

          <View style={[styles.kpiCard, { borderLeftColor: '#4f46e5' }]}>
            <Text style={styles.kpiLabel}>Tasa de Éxito</Text>
            <Text style={[styles.kpiValue, { color: '#3730a3' }]}>
              {global?.tasaExitoGlobal ?? 0}%
            </Text>
            <Text style={styles.kpiHint}>Sobre {global?.totalRutas ?? 0} despachos</Text>
          </View>

          <View style={[styles.kpiCard, { borderLeftColor: '#dc2626' }]}>
            <Text style={styles.kpiLabel}>Incidentes Activos</Text>
            <Text style={[styles.kpiValue, { color: '#b91c1c' }]}>
              {global?.incidentesActivos ?? 0}
            </Text>
            <Text style={styles.kpiHint}>
              Prom. +{formatearMinutos(global?.retrasoPromedioIncidentesMin ?? 0)}
            </Text>
          </View>
        </View>

        {/* Layout 2 columnas en PC, apilado en celular */}
        <View style={[styles.sectionsContainer, isWide && styles.sectionsRow]}>
          {/* Sección 1: Rutas Exitosas por Usuario */}
          <View style={[styles.sectionCard, isWide && styles.sectionHalf]}>
            <View style={styles.sectionHeader}>
              <Ionicons name="trophy-outline" size={18} color="#15803d" style={{ marginRight: 6 }} />
              <Text style={styles.sectionTitle}>Rutas Exitosas por Usuario ({drivers.length})</Text>
            </View>

            {drivers.length === 0 ? (
              <Text style={styles.emptySection}>Sin conductores registrados.</Text>
            ) : (
              drivers.map((d) => (
                <View key={d.usuarioId} style={styles.driverRowCard}>
                  <View style={styles.driverTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.driverName}>{d.nombre}</Text>
                      <Text style={styles.driverEmail}>{d.correo}</Text>
                    </View>
                    <View style={styles.successPill}>
                      <Text style={styles.successPillText}>{d.tasaExitoPorcentaje}% éxito</Text>
                    </View>
                  </View>

                  <View style={styles.progressTrack}>
                    <View
                      style={[
                        styles.progressFill,
                        { width: `${Math.min(100, Math.max(0, d.tasaExitoPorcentaje))}%` },
                      ]}
                    />
                  </View>

                  <View style={styles.driverStatsRow}>
                    <Text style={styles.statBadgeGreen}>Exitosas: {d.completadasExitosas}</Text>
                    <Text style={styles.statBadgeBlue}>En curso: {d.enCurso}</Text>
                    <Text style={styles.statBadgeAmber}>Pend: {d.pendientes}</Text>
                    <Text style={styles.statBadgeGray}>Canc: {d.canceladas}</Text>
                    <Text style={styles.statBadgeKm}>{formatearKm(d.kmExitosos)}</Text>
                  </View>
                </View>
              ))
            )}
          </View>

          {/* Sección 2: Análisis de Incidentes Viales */}
          <View style={[styles.sectionCard, isWide && styles.sectionHalf]}>
            <View style={styles.sectionHeader}>
              <Ionicons name="warning-outline" size={18} color="#dc2626" style={{ marginRight: 6 }} />
              <Text style={styles.sectionTitle}>
                Análisis de Incidentes Viales ({incStats?.totalActivos ?? 0} activos)
              </Text>
            </View>

            {/* Desglose por gravedad */}
            <View style={styles.severityGrid}>
              <View style={[styles.sevChip, { backgroundColor: '#fee2e2', borderColor: '#fca5a5' }]}>
                <Text style={[styles.sevLabel, { color: '#991b1b' }]}>Crítica</Text>
                <Text style={[styles.sevVal, { color: '#991b1b' }]}>
                  {incStats?.porGravedad?.critica ?? 0}
                </Text>
              </View>
              <View style={[styles.sevChip, { backgroundColor: '#ffedd5', borderColor: '#fdba74' }]}>
                <Text style={[styles.sevLabel, { color: '#9a3412' }]}>Alta</Text>
                <Text style={[styles.sevVal, { color: '#9a3412' }]}>
                  {incStats?.porGravedad?.alta ?? 0}
                </Text>
              </View>
              <View style={[styles.sevChip, { backgroundColor: '#fef3c7', borderColor: '#fde68a' }]}>
                <Text style={[styles.sevLabel, { color: '#92400e' }]}>Media</Text>
                <Text style={[styles.sevVal, { color: '#92400e' }]}>
                  {incStats?.porGravedad?.media ?? 0}
                </Text>
              </View>
              <View style={[styles.sevChip, { backgroundColor: '#e0f2fe', borderColor: '#7dd3fc' }]}>
                <Text style={[styles.sevLabel, { color: '#075985' }]}>Baja</Text>
                <Text style={[styles.sevVal, { color: '#075985' }]}>
                  {incStats?.porGravedad?.baja ?? 0}
                </Text>
              </View>
            </View>

            {/* Desglose por tipo de evento */}
            <View style={styles.typeRow}>
              {Object.entries(incStats?.porTipo || {}).map(([tipo, count]) => (
                <View key={tipo} style={styles.typeChip}>
                  <Text style={styles.typeChipText}>
                    {tipo.replace(/_/g, ' ').toUpperCase()}: {count}
                  </Text>
                </View>
              ))}
            </View>

            <Text style={styles.delaySummary}>
              Retraso acumulado en red vial: +{formatearMinutos(incStats?.retrasoAcumuladoActivoMin ?? 0)} · Resueltos históricos: {incStats?.totalResueltos ?? 0}
            </Text>

            {/* Lista de incidentes activos con acción rápida de resolver */}
            {(incStats?.incidentesActivosLista || []).length === 0 ? (
              <Text style={styles.emptySection}>Sin incidentes viales activos actualmente.</Text>
            ) : (
              (incStats?.incidentesActivosLista || []).map((inc) => (
                <View key={inc.id} style={styles.incidentItem}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.incidentHeaderRow}>
                      <Text style={styles.incidentType}>
                        {inc.tipoEvento.replace(/_/g, ' ').toUpperCase()} · {inc.gravedad.toUpperCase()}
                      </Text>
                      <Text style={styles.incidentDelay}>+{inc.retrasoEstimadoMin} min</Text>
                    </View>
                    <Text style={styles.incidentVia}>{inc.viaCodigo || 'Vía Nacional'}</Text>
                    <Text style={styles.incidentDesc} numberOfLines={2}>
                      {inc.descripcion}
                    </Text>
                  </View>

                  <TouchableOpacity
                    style={styles.resolveBtn}
                    onPress={() => handleResolveIncident(inc.id)}
                    disabled={resolvingId === inc.id}
                  >
                    {resolvingId === inc.id ? (
                      <ActivityIndicator size="small" color="#15803d" />
                    ) : (
                      <>
                        <Ionicons name="checkmark-done" size={14} color="#15803d" style={{ marginRight: 3 }} />
                        <Text style={styles.resolveBtnText}>Resolver</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              ))
            )}
          </View>
        </View>
      </ScrollView>

      <ReportIncidentModal
        visible={newIncidentVisible}
        onClose={() => setNewIncidentVisible(false)}
        onSubmit={handleCreateOfficialIncident}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f1f5f9',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#f1f5f9',
  },
  restrictedTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#334155',
    marginTop: 12,
  },
  restrictedText: {
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 6,
  },
  loadingText: {
    marginTop: 10,
    fontSize: 13,
    color: '#475569',
  },
  headerBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  pageTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0f172a',
  },
  pageSubtitle: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  syncOfficialBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0369a1',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 6,
  },
  syncOfficialText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  newIncidentBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#dc2626',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 6,
  },
  newIncidentText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#e2e8f0',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 6,
  },
  refreshText: {
    color: '#1e3a8a',
    fontSize: 12,
    fontWeight: '700',
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  kpiCard: {
    flexGrow: 1,
    flexBasis: 150,
    backgroundColor: '#ffffff',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderLeftWidth: 4,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748b',
    textTransform: 'uppercase',
  },
  kpiValue: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0f172a',
    marginVertical: 2,
  },
  kpiHint: {
    fontSize: 11,
    color: '#64748b',
  },
  sectionsContainer: {
    gap: 14,
  },
  sectionsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  sectionCard: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  sectionHalf: {
    flex: 1,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f172a',
  },
  emptySection: {
    fontSize: 12,
    color: '#94a3b8',
    fontStyle: 'italic',
    paddingVertical: 8,
  },
  driverRowCard: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
  },
  driverTop: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  driverName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  driverEmail: {
    fontSize: 11,
    color: '#64748b',
  },
  successPill: {
    backgroundColor: '#dcfce7',
    borderWidth: 1,
    borderColor: '#86efac',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 999,
  },
  successPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#15803d',
  },
  progressTrack: {
    height: 6,
    backgroundColor: '#e2e8f0',
    borderRadius: 999,
    overflow: 'hidden',
    marginBottom: 8,
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#16a34a',
  },
  driverStatsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  statBadgeGreen: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803d',
  },
  statBadgeBlue: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1d4ed8',
  },
  statBadgeAmber: {
    fontSize: 11,
    fontWeight: '700',
    color: '#b45309',
  },
  statBadgeGray: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748b',
  },
  statBadgeKm: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  severityGrid: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 10,
  },
  sevChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  sevLabel: {
    fontSize: 10,
    fontWeight: '700',
  },
  sevVal: {
    fontSize: 16,
    fontWeight: '800',
  },
  typeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 8,
  },
  typeChip: {
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingVertical: 3,
    paddingHorizontal: 7,
    borderRadius: 6,
  },
  typeChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#334155',
  },
  delaySummary: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#475569',
    marginBottom: 10,
  },
  incidentItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
  },
  incidentHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  incidentType: {
    fontSize: 10,
    fontWeight: '800',
    color: '#b91c1c',
  },
  incidentDelay: {
    fontSize: 11,
    fontWeight: '800',
    color: '#9a3412',
  },
  incidentVia: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0f172a',
  },
  incidentDesc: {
    fontSize: 11,
    color: '#475569',
    marginTop: 2,
  },
  resolveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#dcfce7',
    borderWidth: 1,
    borderColor: '#86efac',
    paddingVertical: 6,
    paddingHorizontal: 9,
    borderRadius: 6,
  },
  resolveBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803d',
  },
});
