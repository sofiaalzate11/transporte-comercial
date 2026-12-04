import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Image,
  Platform,
  TextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface Props {
  photos: string[];
  onChange: (photos: string[]) => void;
  maxPhotos?: number;
}

export const EvidenceCameraPicker: React.FC<Props> = ({
  photos,
  onChange,
  maxPhotos = 4,
}) => {
  const [manualLabel, setManualLabel] = useState('');
  const [showManualInput, setShowManualInput] = useState(false);

  const handleAttachPhoto = () => {
    if (photos.length >= maxPhotos) return;

    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.capture = 'environment';
      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            onChange([...photos, reader.result]);
          }
        };
        reader.readAsDataURL(file);
      };
      input.click();
      return;
    }

    // En entorno móvil Expo Go sin binario nativo de cámara adicional, registrar evidencia sellada o URI
    setShowManualInput(true);
  };

  const handleAddMobileEvidence = () => {
    const tag = manualLabel.trim() || `remesa_sellada_${Date.now()}`;
    const uri = `evidence://foto/${encodeURIComponent(tag)}.jpg`;
    onChange([...photos, uri]);
    setManualLabel('');
    setShowManualInput(false);
  };

  const handleRemove = (index: number) => {
    onChange(photos.filter((_, i) => i !== index));
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Ionicons name="camera-outline" size={16} color="#1e3a8a" style={{ marginRight: 6 }} />
          <Text style={styles.label}>
            Fotos de Remesa y Mercancía ({photos.length}/{maxPhotos})
          </Text>
        </View>

        {photos.length < maxPhotos ? (
          <TouchableOpacity style={styles.addBtn} onPress={handleAttachPhoto} activeOpacity={0.8}>
            <Ionicons name="add-circle-outline" size={14} color="#ffffff" style={{ marginRight: 4 }} />
            <Text style={styles.addBtnText}>Adjuntar Foto</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {showManualInput ? (
        <View style={styles.manualRow}>
          <TextInput
            style={styles.manualInput}
            placeholder="Referencia de remesa o precinto (ej: sello_4821)"
            placeholderTextColor="#94a3b8"
            value={manualLabel}
            onChangeText={setManualLabel}
          />
          <TouchableOpacity style={styles.manualConfirmBtn} onPress={handleAddMobileEvidence}>
            <Ionicons name="checkmark" size={16} color="#ffffff" />
          </TouchableOpacity>
        </View>
      ) : null}

      {photos.length === 0 ? (
        <View style={styles.emptyBox}>
          <Ionicons name="images-outline" size={20} color="#94a3b8" style={{ marginRight: 6 }} />
          <Text style={styles.emptyText}>
            Adjunte fotografía de la carga entregada o la remesa sellada.
          </Text>
        </View>
      ) : (
        <View style={styles.grid}>
          {photos.map((uri, index) => {
            const isDataImage = uri.startsWith('data:image') || uri.startsWith('http') || uri.startsWith('file://');
            return (
              <View key={`${uri.slice(0, 24)}-${index}`} style={styles.thumbCard}>
                {isDataImage ? (
                  <Image source={{ uri }} style={styles.thumbImage} resizeMode="cover" />
                ) : (
                  <View style={styles.thumbPlaceholder}>
                    <Ionicons name="document-attach-outline" size={22} color="#1e3a8a" />
                    <Text style={styles.thumbLabel} numberOfLines={1}>
                      Evidencia #{index + 1}
                    </Text>
                  </View>
                )}
                <TouchableOpacity
                  style={styles.removeBadge}
                  onPress={() => handleRemove(index)}
                >
                  <Ionicons name="close-circle" size={18} color="#dc2626" />
                </TouchableOpacity>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginTop: 10,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1e3a8a',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 6,
  },
  addBtnText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
  manualRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  manualInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 12,
    color: '#0f172a',
    backgroundColor: '#f8fafc',
  },
  manualConfirmBtn: {
    backgroundColor: '#16a34a',
    padding: 8,
    borderRadius: 6,
  },
  emptyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
  },
  emptyText: {
    fontSize: 11,
    color: '#64748b',
    flex: 1,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  thumbCard: {
    width: 78,
    height: 78,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f1f5f9',
    overflow: 'hidden',
    position: 'relative',
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  thumbPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  thumbLabel: {
    fontSize: 9,
    color: '#1e3a8a',
    fontWeight: '700',
    marginTop: 2,
  },
  removeBadge: {
    position: 'absolute',
    top: 2,
    right: 2,
    backgroundColor: '#ffffff',
    borderRadius: 10,
  },
});
