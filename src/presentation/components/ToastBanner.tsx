import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export type ToastType = 'error' | 'warning' | 'success' | 'info';

export interface ToastMessage {
  id: number;
  type: ToastType;
  title?: string;
  message: string;
}

interface Props {
  toast: ToastMessage | null;
  onDismiss: () => void;
  durationMs?: number;
}

const TOAST_STYLES: Record<
  ToastType,
  {
    bg: string;
    border: string;
    text: string;
    icon: keyof typeof Ionicons.glyphMap;
    defaultTitle: string;
  }
> = {
  error: {
    bg: '#fef2f2',
    border: '#ef4444',
    text: '#991b1b',
    icon: 'alert-circle',
    defaultTitle: 'Acción no permitida',
  },
  warning: {
    bg: '#fffbeb',
    border: '#f59e0b',
    text: '#92400e',
    icon: 'warning',
    defaultTitle: 'Atención',
  },
  success: {
    bg: '#f0fdf4',
    border: '#22c55e',
    text: '#166534',
    icon: 'checkmark-circle',
    defaultTitle: 'Operación completada',
  },
  info: {
    bg: '#eff6ff',
    border: '#3b82f6',
    text: '#1e40af',
    icon: 'information-circle',
    defaultTitle: 'Información',
  },
};

export const ToastBanner: React.FC<Props> = ({
  toast,
  onDismiss,
  durationMs = 5000,
}) => {
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(-20)).current;

  useEffect(() => {
    if (!toast) return;

    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 220,
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: 220,
        useNativeDriver: true,
      }),
    ]).start();

    const timer = setTimeout(() => {
      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 0,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: -20,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start(() => onDismiss());
    }, durationMs);

    return () => clearTimeout(timer);
  }, [toast, durationMs, onDismiss, opacity, translateY]);

  if (!toast) return null;

  const palette = TOAST_STYLES[toast.type];

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.wrapper,
        {
          opacity,
          transform: [{ translateY }],
        },
      ]}
    >
      <View
        style={[
          styles.container,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
          },
        ]}
      >
        <Ionicons name={palette.icon} size={22} color={palette.border} style={styles.icon} />
        <View style={styles.textCol}>
          <Text style={[styles.title, { color: palette.text }]}>
            {toast.title || palette.defaultTitle}
          </Text>
          <Text style={[styles.message, { color: palette.text }]}>{toast.message}</Text>
        </View>
        <TouchableOpacity onPress={onDismiss} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="close" size={18} color={palette.text} />
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    top: 12,
    left: 16,
    right: 16,
    zIndex: 9999,
    alignItems: 'center',
  },
  container: {
    width: '100%',
    maxWidth: 560,
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1.5,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
  },
  icon: {
    marginRight: 10,
    marginTop: 1,
  },
  textCol: {
    flex: 1,
    marginRight: 8,
  },
  title: {
    fontSize: 13,
    fontWeight: '800',
    marginBottom: 2,
  },
  message: {
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 17,
  },
});
