import React from 'react';
import { StyleSheet, TouchableOpacity, ViewStyle } from 'react-native';
import { RouteModel } from '../../domain/entities/route.model';
import { obtenerMensajeErrorAmigable } from '../../shared/utils/error-helper';
import { RouteCardHeader } from './route-card/RouteCardHeader';
import { RouteCardPoints } from './route-card/RouteCardPoints';
import { RouteCardActions } from './route-card/RouteCardActions';

interface Props {
  route: RouteModel;
  onPress: (route: RouteModel) => void;
  isSelected?: boolean;
  onUpdateStatus?: (routeId: string, nuevoEstado: string) => Promise<void>;
  onRequestPreInspection?: (route: RouteModel) => void;
  onRequestSuspend?: (route: RouteModel) => void;
  onRequestPod?: (route: RouteModel) => void;
  onRequestOperatorManage?: (route: RouteModel) => void;
  onRequestCancel?: (route: RouteModel) => void;
  currentUserId?: string;
  userRole?: string;
  tieneViajeActivo?: boolean;
  containerStyle?: ViewStyle;
}

export const RouteCard: React.FC<Props> = ({
  route,
  onPress,
  isSelected,
  onUpdateStatus,
  onRequestPreInspection,
  onRequestSuspend,
  onRequestPod,
  onRequestOperatorManage,
  onRequestCancel,
  currentUserId,
  userRole,
  tieneViajeActivo,
  containerStyle,
}) => {
  const [actualizando, setActualizando] = React.useState(false);

  const handleStatusChange = async (nuevoEstado: string) => {
    if (!onUpdateStatus) return;
    setActualizando(true);
    try {
      await onUpdateStatus(route.id, nuevoEstado);
    } catch (err) {
      obtenerMensajeErrorAmigable(err);
    } finally {
      setActualizando(false);
    }
  };

  const isAssignedToMe = Boolean(currentUserId && route.usuarioId === currentUserId);
  const canManageStatus = isAssignedToMe || userRole === 'operador';
  const isTripInProgress = route.estado === 'en_ruta' || route.estado === 'en_suspension';
  const driverName = route.usuario?.nombre || 'Conductor por asignar';

  return (
    <TouchableOpacity
      style={[
        styles.card,
        isTripInProgress && styles.cardActiveTrip,
        isSelected && styles.selectedCard,
        containerStyle,
      ]}
      onPress={() => onPress(route)}
      activeOpacity={0.88}
    >
      <RouteCardHeader
        codigoManifiesto={route.codigoManifiesto}
        estado={route.estado}
      />

      <RouteCardPoints
        origenNombre={route.origenNombre}
        destinoNombre={route.destinoNombre}
        driverName={driverName}
        distanciaTotalKm={route.distanciaTotalKm}
        tiempoEstimadoBaseMin={route.tiempoEstimadoBaseMin}
        etaPactado={route.etaPactado}
      />

      <RouteCardActions
        route={route}
        userRole={userRole}
        canManageStatus={canManageStatus}
        tieneViajeActivo={tieneViajeActivo}
        actualizando={actualizando}
        onStatusChange={handleStatusChange}
        onRequestPreInspection={onRequestPreInspection}
        onRequestSuspend={onRequestSuspend}
        onRequestPod={onRequestPod}
        onRequestOperatorManage={onRequestOperatorManage}
        onRequestCancel={onRequestCancel}
      />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#ffffff',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    elevation: 2,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    justifyContent: 'space-between',
  },
  cardActiveTrip: {
    borderColor: '#60a5fa',
    borderWidth: 1.5,
  },
  selectedCard: {
    borderColor: '#1e3a8a',
    borderWidth: 2,
    backgroundColor: '#f8fafc',
  },
});
