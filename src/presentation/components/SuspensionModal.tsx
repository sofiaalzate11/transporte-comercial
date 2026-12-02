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

export interface SuspensionReasonOption {
  code: string;
  label: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
}

const SUSPENSION_REASONS: SuspensionReasonOption[] = [
  {
    code: 'derrumbe_bloqueo',
    label: 'Derrumbe o cierre de vía',
    description: 'Bloqueo por deslizamiento o cierre total de carretera',
    icon: 'warning-outline',
  },
  {
    code: 'falla_mecanica',
    label: 'Falla mecánica del camión',
    description: 'Avería en motor, frenos, llantas o sistema eléctrico',
    icon: 'construct-outline',
  },
  {
    code: 'control_autoridades',
    label: 'Control de autoridades o retén',
    description: 'Inspección de Policía de Carreteras o báscula vial',
    icon: 'shield-outline',
  },
  {
    code: 'descanso_reglamentario',
    label: 'Descanso reglamentario obligatorio',
    description: 'Pausa activa de conducción segura por jornada',
    icon: 'bed-outline',
  },
  {
    code: 'clima_adverso',
    label: 'Condiciones climáticas adversas',
    description: 'Neblina densa, granizada o lluvia torrencial en cordillera',
    icon: 'rainy-outline',
  },
];

interface Props {
  visible: boolean;
  routeLabel?: string;
  onClose: () => void;
  onConfirm: (motivo: string, observaciones?: string) => Promise<void>;
}

export const SuspensionModal: React.FC<Props> = ({
  visible,
  routeLabel,
  onClose,
  onConfirm,
}) => {
  const [selectedCode, setSelectedCode] = useState<string>('');
  const [observaciones, setObservaciones] = useState<string>('');
  const [enviando, setEnviando] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    if (!selectedCode) {
      setError('Seleccione un motivo para justificar la suspensión.');
      return;
    }
    setError(null);
    setEnviando(true);
    try {
      await onConfirm(selectedCode, observaciones.trim() || undefined);
      setSelectedCode('');
      setObservaciones('');
      onClose();
    } catch (e: any) {
      setError(e?.response?.data?.message || e?.message || 'No se pudo suspender el viaje.');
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
              <Ionicons name="pause-circle" size={22} color="#c2410c" style={{ marginRight: 8 }} />
              <Text style={styles.title}>Suspensión Justificada de Viaje</Text>
            </View>
            <TouchableOpacity onPress={onClose} disabled={enviando}>
              <Ionicons name="close" size={24} color="#64748b" />
            </TouchableOpacity>
          </View>

          {routeLabel ? <Text style={styles.subtitle}>{routeLabel}</Text> : null}

          <ScrollView style={styles.list}>
            <Text style={styles.sectionLabel}>Seleccione el motivo obligatorio:</Text>

            {SUSPENSION_REASONS.map((option) => {
              const selected = selectedCode === option.code;
              return (
                <TouchableOpacity
                  key={option.code}
                  style={[styles.optionCard, selected && styles.optionCardSelected]}
                  onPress={() => setSelectedCode(option.code)}
                  activeOpacity={0.75}
                >
                  <Ionicons
                    name={option.icon}
                    size={20}
                    color={selected ? '#c2410c' : '#475569'}
                    style={{ marginRight: 10 }}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.optionLabel, selected && styles.optionLabelSelected]}>
                      {option.label}
                    </Text>
                    <Text style={styles.optionDesc}>{option.description}</Text>
                  </View>
                  <Ionicons
                    name={selected ? 'radio-button-on' : 'radio-button-off'}
                    size={18}
                    color={selected ? '#c2410c' : '#94a3b8'}
                  />
                </TouchableOpacity>
              );
            })}

            <Text style={styles.sectionLabel}>Observaciones adicionales (opcional):</Text>
            <TextInput
              style={styles.input}
              placeholder="Ej: Kilómetro 38 sector Cajamarca, cola de 2 km"
              placeholderTextColor="#94a3b8"
              value={observaciones}
              onChangeText={setObservaciones}
              multiline
              numberOfLines={3}
            />

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={14} color="#b91c1c" style={{ marginRight: 6 }} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={enviando}>
              <Text style={styles.cancelBtnText}>Cancelar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.confirmBtn, enviando && styles.disabledBtn]}
              onPress={handleConfirm}
              disabled={enviando}
            >
              {enviando ? (
                <ActivityIndicator size="small" color="#ffffff" style={{ marginRight: 6 }} />
              ) : (
                <Ionicons name="pause" size={15} color="#ffffff" style={{ marginRight: 6 }} />
              )}
              <Text style={styles.confirmBtnText}>
                {enviando ? 'Registrando...' : 'Confirmar Suspensión'}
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
    marginBottom: 6,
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
  subtitle: {
    fontSize: 12,
    color: '#64748b',
    marginBottom: 10,
  },
  list: {
    maxHeight: 380,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginTop: 8,
    marginBottom: 6,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
    marginBottom: 6,
  },
  optionCardSelected: {
    borderColor: '#ea580c',
    backgroundColor: '#fff7ed',
  },
  optionLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1e293b',
  },
  optionLabelSelected: {
    color: '#9a3412',
    fontWeight: '700',
  },
  optionDesc: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 1,
  },
  input: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    padding: 10,
    fontSize: 13,
    color: '#0f172a',
    backgroundColor: '#f8fafc',
    textAlignVertical: 'top',
    minHeight: 68,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    borderRadius: 6,
    padding: 8,
    marginTop: 8,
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
  confirmBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 6,
    backgroundColor: '#ea580c',
  },
  disabledBtn: {
    opacity: 0.65,
  },
  confirmBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
});
