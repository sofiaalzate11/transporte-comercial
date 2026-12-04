import React, { useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { ChangePasswordModal } from './ChangePasswordModal';

export const LogoutButton: React.FC = () => {
  const { logout } = useAuth();
  const [saliendo, setSaliendo] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);

  const handleLogout = async () => {
    setSaliendo(true);
    try {
      await logout();
    } catch {
      setSaliendo(false);
    }
  };

  return (
    <View style={styles.row}>
      <TouchableOpacity
        style={styles.keyBtn}
        onPress={() => setPasswordModalOpen(true)}
        accessibilityRole="button"
        accessibilityLabel="Cambiar contraseña"
        hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
      >
        <Ionicons name="key-outline" size={15} color="#dbeafe" style={{ marginRight: 4 }} />
        <Text style={styles.keyText}>Clave</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.boton}
        onPress={handleLogout}
        disabled={saliendo}
        accessibilityRole="button"
        accessibilityLabel="Cerrar sesión"
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        {saliendo ? (
          <ActivityIndicator size="small" color="#ffffff" />
        ) : (
          <Text style={styles.texto}>Cerrar sesión</Text>
        )}
      </TouchableOpacity>

      <ChangePasswordModal
        visible={passwordModalOpen}
        onClose={() => setPasswordModalOpen(false)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  keyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  keyText: {
    color: '#dbeafe',
    fontSize: 12,
    fontWeight: '600',
  },
  boton: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  texto: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
});
