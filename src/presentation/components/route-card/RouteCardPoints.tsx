import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  formatearHoraColombia,
  formatearKm,
  formatearMinutos,
} from '../../../shared/utils/formatters';

interface Props {
  origenNombre: string;
  destinoNombre: string;
  driverName: string;
  distanciaTotalKm: number;
  tiempoEstimadoBaseMin: number;
  etaPactado: string;
}

export const RouteCardPoints: React.FC<Props> = ({
  origenNombre,
  destinoNombre,
  driverName,
  distanciaTotalKm,
  tiempoEstimadoBaseMin,
  etaPactado,
}) => {
  return (
    <View style={styles.container}>
      <View style={styles.pointsBox}>
        <View style={styles.pointRow}>
          <View style={[styles.dot, styles.dotSalida]} />
          <Text style={styles.tagSalida}>SALIDA</Text>
          <Text style={styles.pointName} numberOfLines={1}>
            {origenNombre}
          </Text>
        </View>

        <View style={styles.connectorLine} />

        <View style={styles.pointRow}>
          <View style={[styles.dot, styles.dotEntrada]} />
          <Text style={styles.tagEntrada}>ENTRADA</Text>
          <Text style={styles.pointName} numberOfLines={1}>
            {destinoNombre}
          </Text>
        </View>
      </View>

      <View style={styles.driverChip}>
        <Ionicons name="person-circle-outline" size={15} color="#475569" style={{ marginRight: 5 }} />
        <Text style={styles.driverText} numberOfLines={1}>
          {driverName}
        </Text>
      </View>

      <View style={styles.metricsGrid}>
        <View style={styles.metricPill}>
          <Ionicons name="speedometer-outline" size={12} color="#64748b" style={{ marginRight: 3 }} />
          <Text style={styles.metricText}>{formatearKm(distanciaTotalKm)}</Text>
        </View>

        <View style={styles.metricPill}>
          <Ionicons name="hourglass-outline" size={12} color="#64748b" style={{ marginRight: 3 }} />
          <Text style={styles.metricText}>{formatearMinutos(tiempoEstimadoBaseMin)}</Text>
        </View>

        <View style={styles.metricPill}>
          <Ionicons name="alarm-outline" size={12} color="#64748b" style={{ marginRight: 3 }} />
          <Text style={styles.metricText}>{formatearHoraColombia(etaPactado)}</Text>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  pointsBox: {
    backgroundColor: '#f8fafc',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 8,
  },
  pointRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  dotSalida: {
    backgroundColor: '#16a34a',
  },
  dotEntrada: {
    backgroundColor: '#2563eb',
  },
  connectorLine: {
    width: 1.5,
    height: 8,
    backgroundColor: '#cbd5e1',
    marginLeft: 3.25,
    marginVertical: 2,
  },
  tagSalida: {
    fontSize: 9,
    fontWeight: '800',
    color: '#15803d',
    backgroundColor: '#dcfce7',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    marginRight: 6,
  },
  tagEntrada: {
    fontSize: 9,
    fontWeight: '800',
    color: '#1d4ed8',
    backgroundColor: '#dbeafe',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    marginRight: 6,
  },
  pointName: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0f172a',
    flex: 1,
  },
  driverChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 6,
    marginBottom: 8,
  },
  driverText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1e293b',
    flex: 1,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  metricPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingVertical: 3,
    paddingHorizontal: 7,
    borderRadius: 6,
  },
  metricText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
});
