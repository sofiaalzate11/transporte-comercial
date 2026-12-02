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
import { PreInspectionPayload } from '../../data/datasources/api.datasource';

interface CheckItem {
  key: keyof Pick<
    PreInspectionPayload,
    | 'presionLlantas'
    | 'frenos'
    | 'nivelAceite'
    | 'luces'
    | 'kitCarreteras'
    | 'soatVigente'
    | 'revisionTecnicoMecanicaVigente'
  >;
  label: string;
  detail: string;
  icon: keyof typeof Ionicons.glyphMap;
}

const INSPECTION_ITEMS: CheckItem[] = [
  {
    key: 'presionLlantas',
    label: 'Presión y labrado de llantas',
    detail: 'Verificación visual en todos los ejes y llanta de repuesto',
    icon: 'disc-outline',
  },
  {
    key: 'frenos',
    label: 'Frenos de aire y presión de tanques',
    detail: 'Sin fugas audibles y respuesta normal de frenado',
    icon: 'speedometer-outline',
  },
  {
    key: 'nivelAceite',
    label: 'Nivel de aceite y refrigerante',
    detail: 'Fluidos dentro del rango óptimo de operación',
    icon: 'water-outline',
  },
  {
    key: 'luces',
    label: 'Luces, direccionales y freno',
    detail: 'Alumbrado frontal, trasero y exploradoras funcionando',
    icon: 'sunny-outline',
  },
  {
    key: 'kitCarreteras',
    label: 'Kit de carreteras y derrames',
    detail: 'Extintor vigente, conos reflectivos, botiquín y tacos',
    icon: 'medkit-outline',
  },
  {
    key: 'soatVigente',
    label: 'SOAT vigente y documentos',
    detail: 'Póliza obligatoria y tarjeta de propiedad al día',
    icon: 'document-text-outline',
  },
  {
    key: 'revisionTecnicoMecanicaVigente',
    label: 'Revisión Técnico-Mecánica vigente',
    detail: 'Certificado CDA válido para circulación nacional',
    icon: 'shield-checkmark-outline',
  },
];

interface Props {
  visible: boolean;
  routeLabel?: string;
  driverName?: string;
  onClose: () => void;
  onConfirm: (payload: PreInspectionPayload) => Promise<void>;
}

export const PreInspectionModal: React.FC<Props> = ({
  visible,
  routeLabel,
  driverName,
  onClose,
  onConfirm,
}) => {
  const [checks, setChecks] = useState<Record<CheckItem['key'], boolean>>({
    presionLlantas: false,
    frenos: false,
    nivelAceite: false,
    luces: false,
    kitCarreteras: false,
    soatVigente: false,
    revisionTecnicoMecanicaVigente: false,
  });
  const [observaciones, setObservaciones] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleItem = (key: CheckItem['key']) => {
    setChecks((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleMarkAll = () => {
    setChecks({
      presionLlantas: true,
      frenos: true,
      nivelAceite: true,
      luces: true,
      kitCarreteras: true,
      soatVigente: true,
      revisionTecnicoMecanicaVigente: true,
    });
  };

  const allChecked = Object.values(checks).every(Boolean);

  const handleSubmit = async () => {
    if (!allChecked) {
      setError('Debe verificar y aprobar todos los puntos críticos antes de iniciar viaje.');
      return;
    }
    setError(null);
    setEnviando(true);
    try {
      await onConfirm({
        ...checks,
        firmaConformidadConductor: `CONFORMIDAD:${driverName || 'CONDUCTOR'}:${new Date().toISOString()}`,
        fechaInspeccion: new Date().toISOString(),
        observaciones: observaciones.trim() || undefined,
      });
      setObservaciones('');
      onClose();
    } catch (e: any) {
      setError(e?.message || 'Error al registrar inspección pre-operacional.');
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
              <Ionicons name="clipboard-outline" size={20} color="#1e3a8a" style={{ marginRight: 8 }} />
              <Text style={styles.title}>Inspección Pre-operacional</Text>
            </View>
            <TouchableOpacity onPress={onClose} disabled={enviando}>
              <Ionicons name="close" size={24} color="#64748b" />
            </TouchableOpacity>
          </View>

          {routeLabel ? <Text style={styles.subtitle}>{routeLabel}</Text> : null}

          <View style={styles.toolbarRow}>
            <Text style={styles.toolbarText}>Verificación obligatoria antes de salir</Text>
            <TouchableOpacity style={styles.markAllBtn} onPress={handleMarkAll}>
              <Ionicons name="checkmark-done-outline" size={14} color="#1e3a8a" style={{ marginRight: 4 }} />
              <Text style={styles.markAllText}>Marcar Todo OK</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.scrollArea}>
            {INSPECTION_ITEMS.map((item) => {
              const checked = checks[item.key];
              return (
                <TouchableOpacity
                  key={item.key}
                  style={[styles.checkCard, checked && styles.checkCardActive]}
                  onPress={() => toggleItem(item.key)}
                  activeOpacity={0.75}
                >
                  <Ionicons
                    name={item.icon}
                    size={18}
                    color={checked ? '#15803d' : '#64748b'}
                    style={{ marginRight: 10 }}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.checkLabel, checked && styles.checkLabelActive]}>
                      {item.label}
                    </Text>
                    <Text style={styles.checkDetail}>{item.detail}</Text>
                  </View>
                  <Ionicons
                    name={checked ? 'checkbox' : 'square-outline'}
                    size={22}
                    color={checked ? '#16a34a' : '#94a3b8'}
                  />
                </TouchableOpacity>
              );
            })}

            <Text style={styles.inputLabel}>Observaciones mecánicas (opcional):</Text>
            <TextInput
              style={styles.input}
              placeholder="Ej: Camión en óptimas condiciones para ascenso a cordillera"
              placeholderTextColor="#94a3b8"
              value={observaciones}
              onChangeText={setObservaciones}
              multiline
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
              style={[styles.confirmBtn, (!allChecked || enviando) && styles.disabledBtn]}
              onPress={handleSubmit}
              disabled={enviando}
            >
              {enviando ? (
                <ActivityIndicator size="small" color="#ffffff" style={{ marginRight: 6 }} />
              ) : (
                <Ionicons name="paper-plane" size={15} color="#ffffff" style={{ marginRight: 6 }} />
              )}
              <Text style={styles.confirmBtnText}>
                {enviando ? 'Validando...' : 'Aprobar e Iniciar Viaje'}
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
    maxWidth: 520,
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
  subtitle: {
    fontSize: 12,
    color: '#64748b',
    marginBottom: 8,
  },
  toolbarRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  toolbarText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  markAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  markAllText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1e3a8a',
  },
  scrollArea: {
    maxHeight: 400,
  },
  checkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
    marginBottom: 6,
  },
  checkCardActive: {
    borderColor: '#86efac',
    backgroundColor: '#f0fdf4',
  },
  checkLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1e293b',
  },
  checkLabelActive: {
    color: '#166534',
    fontWeight: '700',
  },
  checkDetail: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 1,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginTop: 8,
    marginBottom: 4,
  },
  input: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    padding: 10,
    fontSize: 13,
    color: '#0f172a',
    backgroundColor: '#f8fafc',
    minHeight: 56,
    textAlignVertical: 'top',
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
    backgroundColor: '#16a34a',
  },
  disabledBtn: {
    opacity: 0.6,
  },
  confirmBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
});
