import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { Token } from '../core/tokens';
import { fonts } from '../theme';

function isLight(hex: string): boolean {
  const raw = (hex || '#7C8DA6').replace('#', '');
  const full = raw.length === 3 ? raw.split('').map(c => c + c).join('') : raw;
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62;
}

/** Locally rendered token badge (no remote logo fetches, no copied token artwork). */
export function TokenIcon({ token, size = 40 }: { token: Pick<Token, 'symbol' | 'color'>; size?: number }) {
  const color = token.color || '#7C8DA6';
  const label = (token.symbol || '?').replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase() || '?';
  const fg = isLight(color) ? '#161006' : '#FFFFFF';
  const textSize = label.length >= 3 ? size * 0.29 : size * 0.36;
  return (
    <View
      style={[
        styles.badge,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
        },
      ]}
    >
      <View style={[styles.sheen, { borderRadius: size / 2 }]} />
      <Text style={{ fontFamily: fonts.bold, fontSize: textSize, color: fg, letterSpacing: -0.3 }}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  sheen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(255,255,255,0.14)',
    transform: [{ translateY: -8 }],
  },
});
