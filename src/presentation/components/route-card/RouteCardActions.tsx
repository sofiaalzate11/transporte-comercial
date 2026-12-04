import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RouteModel } from '../../../domain/entities/route.model';

interface Props {
  route: RouteModel;
  userRole?: string;
  canManageStatus: boolean;
  tieneViajeActivo?: boolean;
  actualizando: boolean;
  onStatusChange: (nuevoEstado: string) => void;
  onRequestPreInspection?: (route: RouteModel) => void;
  onRequestSuspend?: (route: RouteModel) => void;
  onRequestPod?: (route: RouteModel) => void;
  onRequestOperatorManage?: (route: RouteModel) => void;
  onRequestCancel?: (route: RouteModel) => void;
}

export const RouteCardActions: React.FC<Props> = ({
  route,
  userRole,
  canManageStatus,
  tieneViajeActivo,
  actualizando,
  onStatusChange,
  onRequestPreInspection,
  onRequestSuspend,
  onRequestPod,
  onRequestOperatorManage,
  onRequestCancel,
}) => {
  if (!canManageStatus) return null;

  const isOperador = userRole === 'operador';
  const isClosed = route.estado === 'completada' || route.estado === 'cancelada';
  const isTripInProgress = route.estado === 'en_ruta' || route.estado === 'en_suspension';

  if (actualizando) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="small" color="#1e3a8a" />
      </View>
    );
  }

  // Controles completos de gestión operativa para el Operador Central
  if (isOperador) {
    if (isClosed) {
      return (
        <View style={styles.container}>
          <View style={styles.closedNote}>
            <Ionicons name="lock-closed-outline" size={13} color="#64748b" style={{ marginRight: 5 }} />
            <Text style={styles.closedNoteText}>
              Orden {route.estado === 'completada' ? 'entregada' : 'cancelada'}
            </Text>
          </View>
        </View>
      );
    }

    return (
      <View style={styles.container}>
        <View style={styles.operatorRow}>
          {route.estado === 'pendiente' && (
            <TouchableOpacity
              style={[styles.btnCompact, styles.btnPrimary]}
              onPress={() => onStatusChange('en_ruta')}
            >
              <Ionicons name="play-outline" size={13} color="#ffffff" style={{ marginRight: 3 }} />
              <Text style={styles.btnText}>Iniciar</Text>
            </TouchableOpacity>
          )}

          {route.estado === 'en_suspension' && (
            <TouchableOpacity
              style={[styles.btnCompact, styles.btnResume]}
              onPress={() => onStatusChange('en_ruta')}
            >
              <Ionicons name="play-outline" size={13} color="#ffffff" style={{ marginRight: 3 }} />
              <Text style={styles.btnText}>Reanudar</Text>
            </TouchableOpacity>
          )}

          {route.estado !== 'en_suspension' && (
            <TouchableOpacity
              style={[styles.btnCompact, styles.btnSuspend]}
              onPress={() =>
                onRequestSuspend ? onRequestSuspend(route) : onStatusChange('en_suspension')
              }
            >
              <Ionicons name="pause-outline" size={13} color="#ffffff" style={{ marginRight: 3 }} />
              <Text style={styles.btnText}>Suspender</Text>
            </TouchableOpacity>
          )}

          {onRequestOperatorManage && (
            <TouchableOpacity
              style={[styles.btnCompact, styles.btnEdit]}
              onPress={() => onRequestOperatorManage(route)}
            >
              <Ionicons name="swap-horizontal-outline" size={13} color="#1e3a8a" style={{ marginRight: 3 }} />
              <Text style={styles.btnEditText}>Cambiar</Text>
            </TouchableOpacity>
          )}

          {onRequestCancel && (
            <TouchableOpacity
              style={[styles.btnCompact, styles.btnCancel]}
              onPress={() => onRequestCancel(route)}
            >
              <Ionicons name="close-circle-outline" size={13} color="#b91c1c" style={{ marginRight: 3 }} />
              <Text style={styles.btnCancelText}>Cancelar</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  }

  // Controles operativos para el Conductor
  return (
    <View style={styles.container}>
      {route.estado === 'pendiente' &&
        (tieneViajeActivo && !isTripInProgress ? (
          <View style={styles.blockedBox}>
            <Ionicons name="lock-closed" size={13} color="#92400e" style={{ marginRight: 4 }} />
            <Text style={styles.blockedText}>
              Finalice su entrega actual antes de tomar esta ruta.
            </Text>
          </View>
        ) : (
          <TouchableOpacity
            style={[styles.btnCompact, styles.btnPrimary]}
            onPress={() =>
              onRequestPreInspection ? onRequestPreInspection(route) : onStatusChange('en_ruta')
            }
          >
            <Ionicons name="paper-plane" size={13} color="#ffffff" style={{ marginRight: 5 }} />
            <Text style={styles.btnText}>Aceptar e Iniciar Viaje</Text>
          </TouchableOpacity>
        ))}

      {route.estado === 'en_ruta' && (
        <View style={styles.operatorRow}>
          <TouchableOpacity
            style={[styles.btnCompact, styles.btnSuspend]}
            onPress={() =>
              onRequestSuspend ? onRequestSuspend(route) : onStatusChange('en_suspension')
            }
          >
            <Ionicons name="pause" size={13} color="#ffffff" style={{ marginRight: 4 }} />
            <Text style={styles.btnText}>Suspender</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.btnCompact, styles.btnComplete]}
            onPress={() =>
              onRequestPod ? onRequestPod(route) : onStatusChange('completada')
            }
          >
            <Ionicons name="checkmark-done" size={13} color="#ffffff" style={{ marginRight: 4 }} />
            <Text style={styles.btnText}>Finalizar</Text>
          </TouchableOpacity>
        </View>
      )}

      {route.estado === 'en_suspension' && (
        <View style={styles.operatorRow}>
          <TouchableOpacity
            style={[styles.btnCompact, styles.btnResume]}
            onPress={() => onStatusChange('en_ruta')}
          >
            <Ionicons name="play" size={13} color="#ffffff" style={{ marginRight: 4 }} />
            <Text style={styles.btnText}>Reanudar</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.btnCompact, styles.btnComplete]}
            onPress={() =>
              onRequestPod ? onRequestPod(route) : onStatusChange('completada')
            }
          >
            <Ionicons name="checkmark-done" size={13} color="#ffffff" style={{ marginRight: 4 }} />
            <Text style={styles.btnText}>Finalizar</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  operatorRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  btnCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 6,
    flexGrow: 1,
    minWidth: 82,
  },
  btnPrimary: {
    backgroundColor: '#16a34a',
  },
  btnSuspend: {
    backgroundColor: '#ea580c',
  },
  btnResume: {
    backgroundColor: '#2563eb',
  },
  btnComplete: {
    backgroundColor: '#059669',
  },
  btnEdit: {
    backgroundColor: '#eef2ff',
    borderWidth: 1,
    borderColor: '#c7d2fe',
  },
  btnCancel: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  btnText: {
    color: '#ffffff',
    fontSize: 11.5,
    fontWeight: '700',
  },
  btnEditText: {
    color: '#1e3a8a',
    fontSize: 11.5,
    fontWeight: '700',
  },
  btnCancelText: {
    color: '#b91c1c',
    fontSize: 11.5,
    fontWeight: '700',
  },
  blockedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fffbeb',
    borderColor: '#fde68a',
    borderWidth: 1,
    padding: 7,
    borderRadius: 6,
  },
  blockedText: {
    fontSize: 11,
    color: '#92400e',
    fontWeight: '600',
    flex: 1,
  },
  closedNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  closedNoteText: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '600',
  },
});
