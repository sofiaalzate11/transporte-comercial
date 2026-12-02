import React, { useMemo, useRef, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  PanResponder,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { EvidenceCameraPicker } from './EvidenceCameraPicker';

interface Point {
  x: number;
  y: number;
}

export interface SignaturePodResult {
  firmaBase64: string;
  nombreReceptor: string;
  cedulaReceptor: string;
  observaciones?: string;
  fotosEvidencia: string[];
}

interface Props {
  visible: boolean;
  routeLabel?: string;
  onClose: () => void;
  onConfirm: (data: SignaturePodResult) => Promise<void>;
}

function encodeBase64(input: string): string {
  if (typeof btoa === 'function') {
    return btoa(unescape(encodeURIComponent(input)));
  }
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
  let output = '';
  let i = 0;
  while (i < input.length) {
    const chr1 = input.charCodeAt(i++);
    const chr2 = input.charCodeAt(i++);
    const chr3 = input.charCodeAt(i++);
    const enc1 = chr1 >> 2;
    const enc2 = ((chr1 & 3) << 4) | (chr2 >> 4);
    let enc3 = ((chr2 & 15) << 2) | (chr3 >> 6);
    let enc4 = chr3 & 63;
    if (Number.isNaN(chr2)) {
      enc3 = 64;
      enc4 = 64;
    } else if (Number.isNaN(chr3)) {
      enc4 = 64;
    }
    output += chars.charAt(enc1) + chars.charAt(enc2) + chars.charAt(enc3) + chars.charAt(enc4);
  }
  return output;
}

function strokesToSvgBase64(strokes: Point[][], width: number, height: number): string {
  const paths = strokes
    .filter((s) => s.length > 0)
    .map((stroke) => {
      const d = stroke
        .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
        .join(' ');
      return `<path d="${d}" fill="none" stroke="#0f172a" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />`;
    })
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${paths}</svg>`;
  return `data:image/svg+xml;base64,${encodeBase64(svg)}`;
}

export const SignaturePadModal: React.FC<Props> = ({
  visible,
  routeLabel,
  onClose,
  onConfirm,
}) => {
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const [nombreReceptor, setNombreReceptor] = useState('');
  const [cedulaReceptor, setCedulaReceptor] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [fotosEvidencia, setFotosEvidencia] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const padSize = useRef({ width: 320, height: 150 });

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          const { locationX, locationY } = evt.nativeEvent;
          setStrokes((prev) => [...prev, [{ x: locationX, y: locationY }]]);
        },
        onPanResponderMove: (evt) => {
          const { locationX, locationY } = evt.nativeEvent;
          const clampedX = Math.max(0, Math.min(padSize.current.width, locationX));
          const clampedY = Math.max(0, Math.min(padSize.current.height, locationY));
          setStrokes((prev) => {
            if (prev.length === 0) return [[{ x: clampedX, y: clampedY }]];
            const updated = [...prev];
            const current = updated[updated.length - 1];
            updated[updated.length - 1] = [...current, { x: clampedX, y: clampedY }];
            return updated;
          });
        },
      }),
    [],
  );

  const handleClear = () => {
    setStrokes([]);
  };

  const handleConfirm = async () => {
    if (!nombreReceptor.trim() || !cedulaReceptor.trim()) {
      setError('Ingrese el nombre y documento de identidad de quien recibe la carga.');
      return;
    }
    const totalPoints = strokes.reduce((acc, s) => acc + s.length, 0);
    if (totalPoints < 3) {
      setError('Solicite al receptor trazar su firma digital en el recuadro.');
      return;
    }

    setError(null);
    setEnviando(true);
    try {
      const firmaBase64 = strokesToSvgBase64(
        strokes,
        padSize.current.width,
        padSize.current.height,
      );
      await onConfirm({
        firmaBase64,
        nombreReceptor: nombreReceptor.trim(),
        cedulaReceptor: cedulaReceptor.trim(),
        observaciones: observaciones.trim() || undefined,
        fotosEvidencia,
      });
      setStrokes([]);
      setNombreReceptor('');
      setCedulaReceptor('');
      setObservaciones('');
      setFotosEvidencia([]);
      onClose();
    } catch (e: any) {
      setError(e?.message || 'Error al certificar la entrega digital.');
    } finally {
      setEnviando(false);
    }
  };

  const renderSegments = () => {
    const segments: React.ReactNode[] = [];
    strokes.forEach((stroke, sIdx) => {
      for (let i = 1; i < stroke.length; i++) {
        const p1 = stroke[i - 1];
        const p2 = stroke[i];
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const length = Math.sqrt(dx * dx + dy * dy);
        if (length < 0.5) continue;
        const angle = Math.atan2(dy, dx) * (180 / Math.PI);
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;

        segments.push(
          <View
            key={`seg-${sIdx}-${i}`}
            pointerEvents="none"
            style={[
              styles.strokeSegment,
              {
                width: length,
                left: midX - length / 2,
                top: midY - 1.25,
                transform: [{ rotate: `${angle}deg` }],
              },
            ]}
          />,
        );
      }
    });
    return segments;
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Ionicons name="document-text-outline" size={20} color="#059669" style={{ marginRight: 8 }} />
              <Text style={styles.title}>Prueba de Entrega Digital (POD)</Text>
            </View>
            <TouchableOpacity onPress={onClose} disabled={enviando}>
              <Ionicons name="close" size={24} color="#64748b" />
            </TouchableOpacity>
          </View>

          {routeLabel ? <Text style={styles.subtitle}>{routeLabel}</Text> : null}

          <ScrollView style={styles.scrollArea} nestedScrollEnabled>
            <Text style={styles.label}>Nombre completo del receptor:</Text>
            <TextInput
              style={styles.input}
              placeholder="Ej: María Fernanda Gómez"
              placeholderTextColor="#94a3b8"
              value={nombreReceptor}
              onChangeText={setNombreReceptor}
            />

            <Text style={styles.label}>Cédula o NIT del receptor:</Text>
            <TextInput
              style={styles.input}
              placeholder="Ej: 1020456789"
              placeholderTextColor="#94a3b8"
              value={cedulaReceptor}
              onChangeText={setCedulaReceptor}
              keyboardType="numeric"
            />

            <View style={styles.padHeader}>
              <Text style={styles.label}>Firma digital del receptor en pantalla:</Text>
              <TouchableOpacity style={styles.clearBtn} onPress={handleClear}>
                <Ionicons name="trash-outline" size={13} color="#475569" style={{ marginRight: 3 }} />
                <Text style={styles.clearBtnText}>Limpiar</Text>
              </TouchableOpacity>
            </View>

            <View
              style={styles.signaturePad}
              onLayout={(e) => {
                padSize.current = {
                  width: e.nativeEvent.layout.width,
                  height: e.nativeEvent.layout.height,
                };
              }}
              {...panResponder.panHandlers}
            >
              {strokes.length === 0 ? (
                <Text pointerEvents="none" style={styles.padHint}>
                  Deslice el dedo o cursor aquí para firmar
                </Text>
              ) : null}
              {renderSegments()}
            </View>

            <EvidenceCameraPicker photos={fotosEvidencia} onChange={setFotosEvidencia} />

            <Text style={styles.label}>Observaciones de la entrega (opcional):</Text>
            <TextInput
              style={[styles.input, { minHeight: 56, textAlignVertical: 'top' }]}
              placeholder="Ej: Carga recibida a satisfacción, 24 estibas completas"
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
              style={[styles.confirmBtn, enviando && styles.disabledBtn]}
              onPress={handleConfirm}
              disabled={enviando}
            >
              {enviando ? (
                <ActivityIndicator size="small" color="#ffffff" style={{ marginRight: 6 }} />
              ) : (
                <Ionicons name="checkmark-done" size={16} color="#ffffff" style={{ marginRight: 6 }} />
              )}
              <Text style={styles.confirmBtnText}>
                {enviando ? 'Certificando...' : 'Certificar y Finalizar'}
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
  scrollArea: {
    maxHeight: 460,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginTop: 10,
    marginBottom: 4,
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
  padHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
  },
  clearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#f1f5f9',
  },
  clearBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  signaturePad: {
    height: 145,
    borderWidth: 1.5,
    borderColor: '#94a3b8',
    borderStyle: 'dashed',
    borderRadius: 8,
    backgroundColor: '#f8fafc',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  padHint: {
    fontSize: 12,
    color: '#94a3b8',
    fontStyle: 'italic',
  },
  strokeSegment: {
    position: 'absolute',
    height: 2.5,
    backgroundColor: '#0f172a',
    borderRadius: 2,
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
    backgroundColor: '#059669',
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
