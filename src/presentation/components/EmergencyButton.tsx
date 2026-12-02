import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { IncidentSeverity, IncidentType } from '../../shared/types';
import { ReportIncidentPayload } from '../../data/datasources/api.datasource';
import { getCurrentGpsCoordinates } from '../../data/services/telemetry-sync.service';

interface EmergencyOption {
  id: string;
  label: string;
  detail: string;
  incidentType: IncidentType;
  icon: keyof typeof Ionicons.glyphMap;
}

const EMERGENCY_TYPES: EmergencyOption[] = [
  {
    id: 'seguridad',
    label: 'Intento de hurto o riesgo de seguridad',
    detail: 'Notificación silenciosa urgente a central y autoridades',
    incidentType: IncidentType.PROTEST,
    icon: 'shield-outline',
  },
  {
    id: 'volcamiento',
    label: 'Volcamiento o accidente grave',
    detail: 'Envío de ubicación GPS para rescate y grúa',
    incidentType: IncidentType.ACCIDENT,
    icon: 'alert-circle-outline',
  },
  {
    id: 'medica',
    label: 'Emergencia médica en cabina',
    detail: 'Solicitud inmediata de ambulancia y soporte vial',
    incidentType: IncidentType.ACCIDENT,
    icon: 'medkit-outline',
  },
];

interface Props {
  defaultLat?: number;
  defaultLon?: number;
  driverName?: string;
  onTriggerSos: (payload: ReportIncidentPayload) => Promise<{ ok: boolean; queuedOffline?: boolean; error?: string }>;
}

export const EmergencyButton: React.FC<Props> = ({
  defaultLat = 4.711,
  defaultLon = -74.0721,
  driverName,
  onTriggerSos,
}) => {
  const [visible, setVisible] = useState(false);
  const [sending, setSending] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const handleConfirmEmergency = async (option: EmergencyOption) => {
    setSending(true);
    setStatusMessage(null);
    try {
      const coords = await getCurrentGpsCoordinates(defaultLat, defaultLon);
      const res = await onTriggerSos({
        tipoEvento: option.incidentType,
        gravedad: IncidentSeverity.CRITICAL,
        descripcion: `ALERTA SOS CABINA (${driverName || 'Conductor'}): ${option.label}`,
        viaCodigo: 'ALERTA SOS PRIORITARIA',
        latitud: coords.latitude,
        longitud: coords.longitude,
        radioAfectacionKm: 2,
        retrasoEstimadoMin: 120,
        fuente: 'SOS Cabina',
      });

      if (res.ok) {
        setStatusMessage(
          res.queuedOffline
            ? 'SOS registrado localmente sin señal. Se enviará al recuperar cobertura.'
            : 'Alerta SOS recibida por la central de despacho con su posición GPS.',
        );
      } else {
        setStatusMessage(res.error || 'No se pudo emitir la alerta SOS.');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <TouchableOpacity
        style={styles.sosBtn}
        onPress={() => {
          setStatusMessage(null);
          setVisible(true);
        }}
        activeOpacity={0.85}
      >
        <Ionicons name="warning" size={16} color="#ffffff" style={{ marginRight: 6 }} />
        <Text style={styles.sosBtnText}>SOS Cabina</Text>
      </TouchableOpacity>

      <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
        <View style={styles.overlay}>
          <View style={styles.card}>
            <View style={styles.header}>
              <View style={styles.headerLeft}>
                <Ionicons name="warning" size={22} color="#dc2626" style={{ marginRight: 8 }} />
                <Text style={styles.title}>Alerta SOS de Emergencia</Text>
              </View>
              <TouchableOpacity onPress={() => setVisible(false)} disabled={sending}>
                <Ionicons name="close" size={24} color="#64748b" />
              </TouchableOpacity>
            </View>

            <Text style={styles.subtitle}>
              Pulse la emergencia correspondiente para alertar de inmediato a la central de operaciones con sus coordenadas GPS:
            </Text>

            {EMERGENCY_TYPES.map((option) => (
              <TouchableOpacity
                key={option.id}
                style={styles.emergencyOption}
                onPress={() => handleConfirmEmergency(option)}
                disabled={sending}
                activeOpacity={0.8}
              >
                <Ionicons name={option.icon} size={20} color="#dc2626" style={{ marginRight: 10 }} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.optionLabel}>{option.label}</Text>
                  <Text style={styles.optionDetail}>{option.detail}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#dc2626" />
              </TouchableOpacity>
            ))}

            {sending ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color="#dc2626" style={{ marginRight: 8 }} />
                <Text style={styles.loadingText}>Transmitiendo alerta SOS con GPS...</Text>
              </View>
            ) : null}

            {statusMessage ? (
              <View style={styles.statusBox}>
                <Ionicons name="information-circle" size={16} color="#991b1b" style={{ marginRight: 6 }} />
                <Text style={styles.statusText}>{statusMessage}</Text>
              </View>
            ) : null}

            <TouchableOpacity
              style={styles.closeBtn}
              onPress={() => setVisible(false)}
              disabled={sending}
            >
              <Text style={styles.closeBtnText}>Cerrar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  sosBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#dc2626',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#991b1b',
  },
  sosBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 18,
    width: '100%',
    maxWidth: 460,
    borderWidth: 2,
    borderColor: '#fca5a5',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: '#991b1b',
  },
  subtitle: {
    fontSize: 12,
    color: '#475569',
    marginBottom: 12,
    lineHeight: 17,
  },
  emergencyOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
    marginBottom: 8,
  },
  optionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#991b1b',
  },
  optionDetail: {
    fontSize: 11,
    color: '#7f1d1d',
    marginTop: 2,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  loadingText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#dc2626',
  },
  statusBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fee2e2',
    borderRadius: 6,
    padding: 10,
    marginTop: 6,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#991b1b',
    flex: 1,
  },
  closeBtn: {
    marginTop: 12,
    alignSelf: 'flex-end',
    backgroundColor: '#e2e8f0',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 6,
  },
  closeBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
});
