import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ApiDataSource } from '../../data/datasources/api.datasource';
import { obtenerMensajeErrorAmigable } from '../../shared/utils/error-helper';
import { validarContrasena } from '../../shared/utils/auth.validation';

const apiDs = new ApiDataSource();

interface Props {
  visible: boolean;
  onClose: () => void;
}

export const ChangePasswordModal: React.FC<Props> = ({ visible, onClose }) => {
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const resetForm = () => {
    setActual('');
    setNueva('');
    setConfirmar('');
    setError(null);
    setOkMsg(null);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleSubmit = async () => {
    setError(null);
    setOkMsg(null);

    if (!actual.trim()) {
      setError('Ingresa tu contraseña actual.');
      return;
    }

    const errNueva = validarContrasena(nueva);
    if (errNueva) {
      setError(errNueva);
      return;
    }

    if (nueva !== confirmar) {
      setError('La confirmación de contraseña no coincide.');
      return;
    }

    if (actual === nueva) {
      setError('La nueva contraseña debe ser distinta a la actual.');
      return;
    }

    setGuardando(true);
    try {
      await apiDs.changePassword(actual, nueva);
      setOkMsg('Contraseña actualizada correctamente.');
      setTimeout(() => {
        handleClose();
      }, 900);
    } catch (e) {
      setError(obtenerMensajeErrorAmigable(e, 'No se pudo cambiar la contraseña.'));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Ionicons name="key-outline" size={20} color="#1e3a8a" style={{ marginRight: 8 }} />
              <Text style={styles.title}>Cambiar Contraseña</Text>
            </View>
            <TouchableOpacity onPress={handleClose} disabled={guardando}>
              <Ionicons name="close" size={22} color="#64748b" />
            </TouchableOpacity>
          </View>

          <Text style={styles.label}>Contraseña actual:</Text>
          <TextInput
            style={styles.input}
            secureTextEntry
            value={actual}
            onChangeText={setActual}
            placeholder="Ingresa tu clave actual"
            placeholderTextColor="#94a3b8"
          />

          <Text style={styles.label}>Nueva contraseña:</Text>
          <TextInput
            style={styles.input}
            secureTextEntry
            value={nueva}
            onChangeText={setNueva}
            placeholder="Mínimo 8 caracteres, mayúscula y número"
            placeholderTextColor="#94a3b8"
          />

          <Text style={styles.label}>Confirmar nueva contraseña:</Text>
          <TextInput
            style={styles.input}
            secureTextEntry
            value={confirmar}
            onChangeText={setConfirmar}
            placeholder="Repite la nueva contraseña"
            placeholderTextColor="#94a3b8"
          />

          {error ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={14} color="#b91c1c" style={{ marginRight: 6 }} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          {okMsg ? (
            <View style={styles.okBox}>
              <Ionicons name="checkmark-circle" size={14} color="#15803d" style={{ marginRight: 6 }} />
              <Text style={styles.okText}>{okMsg}</Text>
            </View>
          ) : null}

          <View style={styles.footer}>
            <TouchableOpacity style={styles.cancelBtn} onPress={handleClose} disabled={guardando}>
              <Text style={styles.cancelText}>Cancelar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.saveBtn, guardando && styles.disabledBtn]}
              onPress={handleSubmit}
              disabled={guardando}
            >
              {guardando ? (
                <ActivityIndicator size="small" color="#ffffff" style={{ marginRight: 6 }} />
              ) : (
                <Ionicons name="checkmark" size={15} color="#ffffff" style={{ marginRight: 5 }} />
              )}
              <Text style={styles.saveText}>
                {guardando ? 'Guardando...' : 'Actualizar Clave'}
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
    maxWidth: 440,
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
    fontWeight: '700',
    color: '#0f172a',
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
  okBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#86efac',
    borderRadius: 6,
    padding: 8,
    marginTop: 10,
  },
  okText: {
    fontSize: 12,
    color: '#15803d',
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
  cancelText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 6,
    backgroundColor: '#1e3a8a',
  },
  disabledBtn: {
    opacity: 0.65,
  },
  saveText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
});
