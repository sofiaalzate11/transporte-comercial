import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RouteModel } from '../../domain/entities/route.model';
import { ReassignRoutePayload } from '../../data/datasources/api.datasource';
import {
  calculateRoadMetrics,
  COLOMBIA_QUICK_CITIES,
  geocodeLocation,
  PRESET_FIXED_ROUTES,
} from '../../shared/utils/route-geocoder';

interface DriverOption {
  id: string;
  nombre: string;
  documento: string;
  viajeActivo?: {
    id: string;
    origen: string;
    destino: string;
    estado: string;
  } | null;
}

interface Props {
  visible: boolean;
  mode: 'reassign' | 'cancel';
  route: RouteModel | null;
  conductores: DriverOption[];
  onClose: () => void;
  onConfirmReassign: (routeId: string, payload: ReassignRoutePayload) => Promise<void>;
  onConfirmCancel: (routeId: string, motivo: string) => Promise<void>;
}

export const OperatorRouteManageModal: React.FC<Props> = ({
  visible,
  mode,
  route,
  conductores,
  onClose,
  onConfirmReassign,
  onConfirmCancel,
}) => {
  const [activeTab, setActiveTab] = useState<'reassign' | 'cancel'>(mode);
  const [conductorId, setConductorId] = useState<string>('');
  const [origenNombre, setOrigenNombre] = useState<string>('');
  const [ciudadOrigen, setCiudadOrigen] = useState<string>('');
  const [destinoNombre, setDestinoNombre] = useState<string>('');
  const [ciudadDestino, setCiudadDestino] = useState<string>('');
  const [motivo, setMotivo] = useState<string>('');
  const [motivoCancelacion, setMotivoCancelacion] = useState<string>('');
  const [guardando, setGuardando] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(mode);
    if (route) {
      setConductorId(route.usuarioId);
      setOrigenNombre(route.origenNombre);
      setCiudadOrigen('');
      setDestinoNombre(route.destinoNombre);
      setCiudadDestino('');
      setMotivo('');
      setMotivoCancelacion('');
      setError(null);
    }
  }, [mode, route, visible]);

  if (!route) return null;

  const handleSelectPreset = (presetIndex: number) => {
    const preset = PRESET_FIXED_ROUTES[presetIndex];
    if (!preset) return;
    setOrigenNombre(preset.origenNombre);
    setDestinoNombre(preset.destinoNombre);
  };

  const handleSaveReassign = async () => {
    if (!origenNombre.trim() || !destinoNombre.trim()) {
      setError('Indique punto de salida y punto de entrada válidos.');
      return;
    }

    setError(null);
    setGuardando(true);
    try {
      const payload: ReassignRoutePayload = {
        conductorId: conductorId || route.usuarioId,
        motivo: motivo.trim() || 'Cambio logístico realizado por operador',
      };

      const changedRouteText =
        origenNombre.trim() !== route.origenNombre ||
        destinoNombre.trim() !== route.destinoNombre ||
        Boolean(ciudadOrigen.trim()) ||
        Boolean(ciudadDestino.trim()) ||
        route.distanciaTotalKm <= 0;

      if (changedRouteText) {
        const origenCoords = await geocodeLocation(origenNombre, ciudadOrigen);
        const destinoCoords = await geocodeLocation(destinoNombre, ciudadDestino);
        const metrics = await calculateRoadMetrics(
          origenCoords.lat,
          origenCoords.lon,
          destinoCoords.lat,
          destinoCoords.lon,
        );
        payload.origenNombre = origenCoords.nombre;
        payload.origenLat = origenCoords.lat;
        payload.origenLon = origenCoords.lon;
        payload.destinoNombre = destinoCoords.nombre;
        payload.destinoLat = destinoCoords.lat;
        payload.destinoLon = destinoCoords.lon;
        payload.distanciaTotalKm = metrics.distanciaKm;
        payload.tiempoEstimadoBaseMin = metrics.tiempoBaseMin;
        payload.etaPactado = new Date(
          Date.now() + metrics.tiempoBaseMin * 60000,
        ).toISOString();
      }

      await onConfirmReassign(route.id, payload);
      onClose();
    } catch (e: any) {
      setError(e?.message || 'No se pudo aplicar el cambio al viaje.');
    } finally {
      setGuardando(false);
    }
  };

  const handleSaveCancel = async () => {
    if (!motivoCancelacion.trim()) {
      setError('Indique el motivo obligatorio para cancelar este viaje.');
      return;
    }
    setError(null);
    setGuardando(true);
    try {
      await onConfirmCancel(route.id, motivoCancelacion.trim());
      onClose();
    } catch (e: any) {
      setError(e?.message || 'No se pudo cancelar el viaje.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Ionicons name="options-outline" size={20} color="#1e3a8a" style={{ marginRight: 8 }} />
              <Text style={styles.title}>Gestión Operativa del Viaje</Text>
            </View>
            <TouchableOpacity onPress={onClose} disabled={guardando}>
              <Ionicons name="close" size={24} color="#64748b" />
            </TouchableOpacity>
          </View>

          <Text style={styles.routeSummary} numberOfLines={1}>
            {route.codigoManifiesto || 'Orden'} · {route.origenNombre} → {route.destinoNombre}
          </Text>

          <View style={styles.tabRow}>
            <TouchableOpacity
              style={[styles.tabBtn, activeTab === 'reassign' && styles.tabBtnActive]}
              onPress={() => {
                setError(null);
                setActiveTab('reassign');
              }}
            >
              <Ionicons
                name="swap-horizontal-outline"
                size={14}
                color={activeTab === 'reassign' ? '#1e3a8a' : '#64748b'}
                style={{ marginRight: 5 }}
              />
              <Text style={[styles.tabText, activeTab === 'reassign' && styles.tabTextActive]}>
                Cambiar / Reasignar
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tabBtn, activeTab === 'cancel' && styles.tabBtnCancelActive]}
              onPress={() => {
                setError(null);
                setActiveTab('cancel');
              }}
            >
              <Ionicons
                name="close-circle-outline"
                size={14}
                color={activeTab === 'cancel' ? '#b91c1c' : '#64748b'}
                style={{ marginRight: 5 }}
              />
              <Text style={[styles.tabText, activeTab === 'cancel' && styles.tabTextCancelActive]}>
                Cancelar Viaje
              </Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.scrollArea}>
            {activeTab === 'reassign' ? (
              <>
                <Text style={styles.label}>1. Conductor asignado:</Text>
                <View style={styles.driverList}>
                  {conductores.map((c) => {
                    const selected = conductorId === c.id;
                    const busy = Boolean(c.viajeActivo && c.viajeActivo.id !== route.id);
                    return (
                      <TouchableOpacity
                        key={c.id}
                        style={[
                          styles.driverChip,
                          selected && styles.driverChipSelected,
                          busy && styles.driverChipBusy,
                        ]}
                        onPress={() => setConductorId(c.id)}
                      >
                        <Ionicons
                          name={selected ? 'radio-button-on' : 'radio-button-off'}
                          size={15}
                          color={selected ? '#1e3a8a' : '#94a3b8'}
                          style={{ marginRight: 6 }}
                        />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.driverName}>{c.nombre}</Text>
                          <Text style={styles.driverDoc}>
                            {c.documento} {busy ? '· En otro viaje' : '· Disponible'}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={styles.label}>2. Cambiar rápidamente a corredor fijo:</Text>
                <View style={styles.presetRow}>
                  {PRESET_FIXED_ROUTES.map((p, idx) => (
                    <TouchableOpacity
                      key={p.codigoManifiesto}
                      style={styles.presetChip}
                      onPress={() => handleSelectPreset(idx)}
                    >
                      <Text style={styles.presetChipText}>{p.codigoManifiesto}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={styles.label}>Punto de Salida (Dirección o Ciudad):</Text>
                <TextInput
                  style={styles.input}
                  value={origenNombre}
                  onChangeText={setOrigenNombre}
                  placeholder="Ej: Calle 45B # 103A - 70"
                  placeholderTextColor="#94a3b8"
                />
                <View style={styles.cityChipRow}>
                  {COLOMBIA_QUICK_CITIES.slice(0, 6).map((c) => (
                    <TouchableOpacity
                      key={`orig-${c}`}
                      style={[styles.cityChip, ciudadOrigen === c && styles.cityChipActive]}
                      onPress={() => setCiudadOrigen(ciudadOrigen === c ? '' : c)}
                    >
                      <Text
                        style={[
                          styles.cityChipText,
                          ciudadOrigen === c && styles.cityChipTextActive,
                        ]}
                      >
                        {c}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={styles.label}>Punto de Entrada (Dirección o Ciudad):</Text>
                <TextInput
                  style={styles.input}
                  value={destinoNombre}
                  onChangeText={setDestinoNombre}
                  placeholder="Ej: Calle 183 # 17 - 32"
                  placeholderTextColor="#94a3b8"
                />
                <View style={styles.cityChipRow}>
                  {COLOMBIA_QUICK_CITIES.slice(0, 6).map((c) => (
                    <TouchableOpacity
                      key={`dest-${c}`}
                      style={[styles.cityChip, ciudadDestino === c && styles.cityChipActive]}
                      onPress={() => setCiudadDestino(ciudadDestino === c ? '' : c)}
                    >
                      <Text
                        style={[
                          styles.cityChipText,
                          ciudadDestino === c && styles.cityChipTextActive,
                        ]}
                      >
                        {c}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={styles.label}>Motivo del cambio (auditoría):</Text>
                <TextInput
                  style={styles.input}
                  value={motivo}
                  onChangeText={setMotivo}
                  placeholder="Ej: Reasignación por disponibilidad de vehículo"
                  placeholderTextColor="#94a3b8"
                />
              </>
            ) : (
              <View style={styles.cancelBox}>
                <View style={styles.cancelWarnBanner}>
                  <Ionicons name="warning" size={18} color="#b91c1c" style={{ marginRight: 8 }} />
                  <Text style={styles.cancelWarnText}>
                    Esta acción libera al conductor actual y marca la orden como CANCELADA de forma permanente.
                  </Text>
                </View>

                <Text style={styles.label}>Motivo obligatorio de cancelación:</Text>
                <TextInput
                  style={[styles.input, { minHeight: 82, textAlignVertical: 'top' }]}
                  value={motivoCancelacion}
                  onChangeText={setMotivoCancelacion}
                  placeholder="Ej: Cancelación solicitada por cliente o cambio de despacho"
                  placeholderTextColor="#94a3b8"
                  multiline
                />
              </View>
            )}

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={14} color="#b91c1c" style={{ marginRight: 6 }} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity style={styles.cancelFooterBtn} onPress={onClose} disabled={guardando}>
              <Text style={styles.cancelFooterText}>Cerrar</Text>
            </TouchableOpacity>

            {activeTab === 'reassign' ? (
              <TouchableOpacity
                style={[styles.saveBtn, guardando && styles.disabledBtn]}
                onPress={handleSaveReassign}
                disabled={guardando}
              >
                {guardando ? (
                  <ActivityIndicator size="small" color="#ffffff" style={{ marginRight: 6 }} />
                ) : (
                  <Ionicons name="checkmark-circle-outline" size={15} color="#ffffff" style={{ marginRight: 6 }} />
                )}
                <Text style={styles.saveBtnText}>
                  {guardando ? 'Aplicando...' : 'Guardar Cambios'}
                </Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[styles.dangerBtn, guardando && styles.disabledBtn]}
                onPress={handleSaveCancel}
                disabled={guardando}
              >
                {guardando ? (
                  <ActivityIndicator size="small" color="#ffffff" style={{ marginRight: 6 }} />
                ) : (
                  <Ionicons name="trash-outline" size={15} color="#ffffff" style={{ marginRight: 6 }} />
                )}
                <Text style={styles.saveBtnText}>
                  {guardando ? 'Cancelando...' : 'Confirmar Cancelación'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 18,
    width: '100%',
    maxWidth: 540,
    maxHeight: '92%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  routeSummary: {
    fontSize: 12,
    color: '#64748b',
    marginBottom: 10,
  },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    borderRadius: 8,
    padding: 3,
    marginBottom: 10,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    borderRadius: 6,
  },
  tabBtnActive: {
    backgroundColor: '#ffffff',
  },
  tabBtnCancelActive: {
    backgroundColor: '#fef2f2',
  },
  tabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748b',
  },
  tabTextActive: {
    color: '#1e3a8a',
    fontWeight: '700',
  },
  tabTextCancelActive: {
    color: '#b91c1c',
    fontWeight: '700',
  },
  scrollArea: {
    maxHeight: 410,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginTop: 10,
    marginBottom: 5,
  },
  driverList: {
    gap: 6,
  },
  driverChip: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
  },
  driverChipSelected: {
    borderColor: '#3b82f6',
    backgroundColor: '#eff6ff',
  },
  driverChipBusy: {
    borderColor: '#fed7aa',
  },
  driverName: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0f172a',
  },
  driverDoc: {
    fontSize: 11,
    color: '#64748b',
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  presetChip: {
    backgroundColor: '#eef2ff',
    borderWidth: 1,
    borderColor: '#c7d2fe',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  presetChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#3730a3',
  },
  cityChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 5,
  },
  cityChip: {
    paddingVertical: 3,
    paddingHorizontal: 7,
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
  input: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    color: '#0f172a',
    backgroundColor: '#f8fafc',
  },
  cancelBox: {
    paddingVertical: 4,
  },
  cancelWarnBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    borderRadius: 8,
    padding: 10,
  },
  cancelWarnText: {
    fontSize: 12,
    color: '#991b1b',
    fontWeight: '600',
    flex: 1,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    borderRadius: 6,
    padding: 8,
    marginTop: 10,
  },
  errorText: {
    fontSize: 12,
    color: '#b91c1c',
    flex: 1,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 14,
  },
  cancelFooterBtn: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 6,
    backgroundColor: '#e2e8f0',
  },
  cancelFooterText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 6,
    backgroundColor: '#1e3a8a',
  },
  dangerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 6,
    backgroundColor: '#dc2626',
  },
  disabledBtn: {
    opacity: 0.65,
  },
  saveBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
});
