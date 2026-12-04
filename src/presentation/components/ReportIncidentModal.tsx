import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { IncidentSeverity, IncidentType } from '../../shared/types';
import { ReportIncidentPayload } from '../../data/datasources/api.datasource';
import { getCurrentGpsCoordinates } from '../../data/services/telemetry-sync.service';

interface QuickTypeOption {
  type: IncidentType;
  label: string;
  defaultDelayMin: number;
  defaultSeverity: IncidentSeverity;
  icon: keyof typeof Ionicons.glyphMap;
}

const INCIDENT_OPTIONS: QuickTypeOption[] = [
  {
    type: IncidentType.LANDSLIDE,
    label: 'Derrumbe',
    defaultDelayMin: 90,
    defaultSeverity: IncidentSeverity.CRITICAL,
    icon: 'warning-outline',
  },
  {
    type: IncidentType.TOTAL_CLOSURE,
    label: 'Cierre Total',
    defaultDelayMin: 120,
    defaultSeverity: IncidentSeverity.CRITICAL,
    icon: 'ban-outline',
  },
  {
    type: IncidentType.ONE_LANE_PASS,
    label: 'Paso 1 Carril',
    defaultDelayMin: 40,
    defaultSeverity: IncidentSeverity.HIGH,
    icon: 'git-merge-outline',
  },
  {
    type: IncidentType.ACCIDENT,
    label: 'Accidente',
    defaultDelayMin: 60,
    defaultSeverity: IncidentSeverity.HIGH,
    icon: 'car-outline',
  },
  {
    type: IncidentType.WEATHER,
    label: 'Clima / Neblina',
    defaultDelayMin: 30,
    defaultSeverity: IncidentSeverity.MEDIUM,
    icon: 'rainy-outline',
  },
  {
    type: IncidentType.PROTEST,
    label: 'Retén / Bloqueo',
    defaultDelayMin: 50,
    defaultSeverity: IncidentSeverity.HIGH,
    icon: 'megaphone-outline',
  },
];

interface Props {
  visible: boolean;
  defaultLat?: number;
  defaultLon?: number;
  onClose: () => void;
  onSubmit: (payload: ReportIncidentPayload) => Promise<{ ok: boolean; queuedOffline?: boolean; error?: string }>;
}

export const ReportIncidentModal: React.FC<Props> = ({
  visible,
  defaultLat = 4.711,
  defaultLon = -74.0721,
  onClose,
  onSubmit,
}) => {
  const [selected, setSelected] = useState<QuickTypeOption>(INCIDENT_OPTIONS[0]);
  const [viaCodigo, setViaCodigo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [retrasoMin, setRetrasoMin] = useState(String(INCIDENT_OPTIONS[0].defaultDelayMin));
  const [enviando, setEnviando] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'ok'; text: string } | null>(null);

  const handleSelectOption = (opt: QuickTypeOption) => {
    setSelected(opt);
    setRetrasoMin(String(opt.defaultDelayMin));
  };

  const handleSend = async () => {
    const desc = descripcion.trim() || `${selected.label} reportado por conductor en carretera`;
    const parsedDelay = Math.max(5, parseInt(retrasoMin, 10) || selected.defaultDelayMin);

    setFeedback(null);
    setEnviando(true);
    try {
      const coords = await getCurrentGpsCoordinates(defaultLat, defaultLon);
      const res = await onSubmit({
        tipoEvento: selected.type,
        gravedad: selected.defaultSeverity,
        descripcion: desc,
        viaCodigo: viaCodigo.trim() || 'Corredor Nacional',
        latitud: coords.latitude,
        longitud: coords.longitude,
        radioAfectacionKm: 4,
        retrasoEstimadoMin: parsedDelay,
        fuente: 'Reporte Conductor en Vía',
      });

      if (!res.ok) {
        setFeedback({ type: 'error', text: res.error || 'No se pudo enviar el reporte.' });
        return;
      }

      setViaCodigo('');
      setDescripcion('');
      setFeedback({
        type: 'ok',
        text: res.queuedOffline
          ? 'Sin señal: reporte guardado offline para envío automático.'
          : 'Novedad vial enviada a la central con coordenadas GPS.',
      });
      setTimeout(() => {
        setFeedback(null);
        onClose();
      }, 900);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Ionicons name="alert-circle-outline" size={20} color="#d97706" style={{ marginRight: 8 }} />
              <Text style={styles.title}>Reportar Novedad en Vía</Text>
            </View>
            <TouchableOpacity onPress={onClose} disabled={enviando}>
              <Ionicons name="close" size={24} color="#64748b" />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.scrollArea}>
            <Text style={styles.sectionLabel}>1. Tipo de afectación (envío en 2 clics):</Text>
            <View style={styles.grid}>
              {INCIDENT_OPTIONS.map((opt) => {
                const active = selected.type === opt.type;
                return (
                  <TouchableOpacity
                    key={opt.type}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => handleSelectOption(opt)}
                  >
                    <Ionicons
                      name={opt.icon}
                      size={18}
                      color={active ? '#b45309' : '#475569'}
                      style={{ marginBottom: 4 }}
                    />
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.sectionLabel}>2. Corredor o sector vial (opcional):</Text>
            <TextInput
              style={styles.input}
              placeholder="Ej: Ruta 40 km 38 Alto de La Línea"
              placeholderTextColor="#94a3b8"
              value={viaCodigo}
              onChangeText={setViaCodigo}
            />

            <Text style={styles.sectionLabel}>Retraso estimado (minutos):</Text>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              value={retrasoMin}
              onChangeText={setRetrasoMin}
            />

            <Text style={styles.sectionLabel}>Descripción rápida:</Text>
            <TextInput
              style={[styles.input, { minHeight: 60, textAlignVertical: 'top' }]}
              placeholder="Detalle breve del cierre, paso restringido o tráfico"
              placeholderTextColor="#94a3b8"
              value={descripcion}
              onChangeText={setDescripcion}
              multiline
            />

            {feedback ? (
              <View
                style={[
                  styles.feedbackBox,
                  feedback.type === 'error' ? styles.feedbackError : styles.feedbackOk,
                ]}
              >
                <Ionicons
                  name={feedback.type === 'error' ? 'alert-circle' : 'checkmark-circle'}
                  size={15}
                  color={feedback.type === 'error' ? '#b91c1c' : '#15803d'}
                  style={{ marginRight: 6 }}
                />
                <Text
                  style={[
                    styles.feedbackText,
                    { color: feedback.type === 'error' ? '#b91c1c' : '#15803d' },
                  ]}
                >
                  {feedback.text}
                </Text>
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={enviando}>
              <Text style={styles.cancelBtnText}>Cerrar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.sendBtn, enviando && styles.disabledBtn]}
              onPress={handleSend}
              disabled={enviando}
            >
              {enviando ? (
                <ActivityIndicator size="small" color="#ffffff" style={{ marginRight: 6 }} />
              ) : (
                <Ionicons name="navigate-outline" size={15} color="#ffffff" style={{ marginRight: 6 }} />
              )}
              <Text style={styles.sendBtnText}>
                {enviando ? 'Enviando GPS...' : 'Enviar Reporte Vial'}
              </Text>
            </TouchableOpacity>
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
    maxWidth: 500,
    maxHeight: '90%',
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
    flex: 1,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  scrollArea: {
    maxHeight: 400,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginTop: 10,
    marginBottom: 6,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    width: '31%',
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
    alignItems: 'center',
  },
  chipActive: {
    borderColor: '#f59e0b',
    backgroundColor: '#fffbeb',
  },
  chipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#334155',
    textAlign: 'center',
  },
  chipTextActive: {
    color: '#92400e',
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
  feedbackBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 6,
    padding: 8,
    marginTop: 10,
  },
  feedbackError: {
    backgroundColor: '#fef2f2',
    borderColor: '#fca5a5',
  },
  feedbackOk: {
    backgroundColor: '#f0fdf4',
    borderColor: '#86efac',
  },
  feedbackText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 14,
  },
  cancelBtn: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 6,
    backgroundColor: '#e2e8f0',
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  sendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 6,
    backgroundColor: '#d97706',
  },
  disabledBtn: {
    opacity: 0.65,
  },
  sendBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
});
