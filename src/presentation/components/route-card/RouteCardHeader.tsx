import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface StatusVisual {
  label: string;
  bg: string;
  border: string;
  text: string;
  icon: keyof typeof Ionicons.glyphMap;
}

function getStatusVisual(estado: string): StatusVisual {
  switch (estado) {
    case 'en_ruta':
      return {
        label: 'EN RUTA',
        bg: '#dbeafe',
        border: '#93c5fd',
        text: '#1d4ed8',
        icon: 'navigate-circle',
      };
    case 'en_suspension':
      return {
        label: 'SUSPENDIDA',
        bg: '#ffedd5',
        border: '#fdba74',
        text: '#c2410c',
        icon: 'pause-circle',
      };
    case 'completada':
      return {
        label: 'COMPLETADA',
        bg: '#dcfce7',
        border: '#86efac',
        text: '#15803d',
        icon: 'checkmark-circle',
      };
    case 'retrasada':
      return {
        label: 'RETRASADA',
        bg: '#fee2e2',
        border: '#fca5a5',
        text: '#b91c1c',
        icon: 'alert-circle',
      };
    case 'cancelada':
      return {
        label: 'CANCELADA',
        bg: '#f1f5f9',
        border: '#cbd5e1',
        text: '#475569',
        icon: 'close-circle',
      };
    case 'pendiente':
    default:
      return {
        label: 'PENDIENTE',
        bg: '#fef3c7',
        border: '#fde68a',
        text: '#b45309',
        icon: 'time',
      };
  }
}

interface Props {
  codigoManifiesto?: string;
  estado: string;
}

export const RouteCardHeader: React.FC<Props> = ({ codigoManifiesto, estado }) => {
  const status = getStatusVisual(estado);

  return (
    <View style={styles.header}>
      <View style={styles.manifestPill}>
        <Ionicons name="document-text-outline" size={12} color="#4338ca" style={{ marginRight: 4 }} />
        <Text style={styles.manifestText} numberOfLines={1}>
          {codigoManifiesto || 'SIN MANIFIESTO'}
        </Text>
      </View>

      <View
        style={[
          styles.statusBadge,
          { backgroundColor: status.bg, borderColor: status.border },
        ]}
      >
        <Ionicons name={status.icon} size={12} color={status.text} style={{ marginRight: 3 }} />
        <Text style={[styles.statusText, { color: status.text }]}>{status.label}</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  manifestPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#eef2ff',
    paddingVertical: 3,
    paddingHorizontal: 7,
    borderRadius: 6,
    maxWidth: '58%',
  },
  manifestText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#3730a3',
    letterSpacing: 0.3,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 3,
    paddingHorizontal: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
});
