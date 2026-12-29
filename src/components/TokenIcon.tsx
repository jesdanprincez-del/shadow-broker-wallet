import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import type { Token } from '../core/tokens';
import { resolveLogoCandidates } from '../core/logos';
import type { LogoStyle } from '../theme';
import { fonts } from '../theme';
import { useSettings } from '../state/SettingsContext';
import { useTokenLogos } from '../state/TokenLogoContext';

function isLight(hex: string): boolean {
  const raw = (hex || '#7C8DA6').replace('#', '');
  const full = raw.length === 3 ? raw.split('').map(c => c + c).join('') : raw;
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62;
}

export type TokenIconToken = Pick<Token, 'symbol' | 'color'> &
  Partial<Pick<Token, 'chainId' | 'address' | 'native'>>;

interface ShapeMetrics {
  outerRadius: number;
  pad: number;
  borderWidth: number;
  innerRadius: number;
  borderColor?: string;
  outerBg?: string;
}

function shapeMetrics(style: LogoStyle, size: number, tokenColor: string): ShapeMetrics {
  switch (style) {
    case 'rounded':
      return {
        outerRadius: size * 0.28,
        pad: 0,
        borderWidth: 0,
        innerRadius: Math.max(2, size * 0.28),
      };
    case 'squircle':
      return {
        outerRadius: size * 0.4,
        pad: 0,
        borderWidth: 0,
        innerRadius: Math.max(2, size * 0.4),
      };
    case 'ring': {
      const bw = Math.max(1.5, Math.round(size * 0.045));
      const pad = Math.max(2, Math.round(size * 0.06));
      const inner = Math.max(1, size - 2 * (bw + pad));
      return {
        outerRadius: size / 2,
        pad,
        borderWidth: bw,
        innerRadius: inner / 2,
        borderColor: tokenColor,
        outerBg: 'transparent',
      };
    }
    case 'glass': {
      const pad = Math.max(2, Math.round(size * 0.055));
      const inner = Math.max(1, size - 2 * (pad + 1));
      return {
        outerRadius: size * 0.32,
        pad,
        borderWidth: 1,
        innerRadius: inner * 0.3,
        borderColor: 'rgba(255,255,255,0.24)',
        outerBg: 'rgba(255,255,255,0.08)',
      };
    }
    case 'circle':
    default:
      return {
        outerRadius: size / 2,
        pad: 0,
        borderWidth: 0,
        innerRadius: size / 2,
      };
  }
}

/**
 * Token logo badge. Resolves a real logo by contract address (custom private
 * URL first, then public registries when enabled) and falls back to the local
 * monogram badge on any missing/failed image or when logos are disabled.
 */
export function TokenIcon({
  token,
  size = 40,
  style,
}: {
  token: TokenIconToken;
  size?: number;
  /** Optional override used by Settings previews. */
  style?: LogoStyle;
}) {
  const { settings } = useSettings();
  const { registry } = useTokenLogos();
  const [failedIndex, setFailedIndex] = useState(0);
  const attemptTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hasAddress = typeof token.chainId === 'number' && typeof token.address === 'string' && token.address.length > 0;
  const tokenKey = hasAddress ? `${token.chainId}:${token.address!.toLowerCase()}` : '';
  const customUrl = tokenKey ? settings.logoUrls[tokenKey] : undefined;

  const candidates = useMemo(() => {
    if (!hasAddress) {
      return [];
    }
    return resolveLogoCandidates({
      token: {
        chainId: token.chainId as Token['chainId'],
        address: token.address as string,
        native: token.native,
      },
      customUrl,
      registry,
      autoLogos: settings.showCoinLogos,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasAddress, token.chainId, token.address, token.native, customUrl, registry, settings.showCoinLogos]);

  const candidateKey = candidates.join('|');
  useEffect(() => {
    setFailedIndex(0);
  }, [candidateKey]);

  const currentUrl = failedIndex < candidates.length ? candidates[failedIndex] : null;
  // Bound each remote attempt so a stalled logo host cannot block the fallback chain.
  useEffect(() => {
    if (!currentUrl) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setFailedIndex(i => (i < candidates.length ? i + 1 : i));
    }, 7000);
    attemptTimer.current = timer;
    return () => {
      clearTimeout(timer);
      if (attemptTimer.current === timer) {
        attemptTimer.current = null;
      }
    };
  }, [currentUrl, candidates.length]);
  const logoStyle = style ?? settings.logoStyle;
  const color = token.color || '#7C8DA6';
  const label = (token.symbol || '?').replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase() || '?';
  const fg = isLight(color) ? '#161006' : '#FFFFFF';
  const textSize = label.length >= 3 ? size * 0.29 : size * 0.36;

  const m = shapeMetrics(logoStyle, size, color);
  const innerSize = Math.max(1, size - 2 * m.borderWidth - 2 * m.pad);
  const innerRadius = Math.min(innerSize / 2, m.innerRadius);

  return (
    <View
      style={[
        styles.outer,
        {
          width: size,
          height: size,
          borderRadius: m.outerRadius,
          padding: m.pad,
          borderWidth: m.borderWidth,
          borderColor: m.borderColor,
          backgroundColor: m.outerBg,
        },
      ]}
    >
      <View
        style={[
          styles.inner,
          {
            width: innerSize,
            height: innerSize,
            borderRadius: innerRadius,
            backgroundColor: currentUrl ? '#FFFFFF' : color,
          },
        ]}
      >
        {currentUrl ? (
          <Image
            key={currentUrl}
            source={{ uri: currentUrl }}
            style={{ width: innerSize, height: innerSize, borderRadius: innerRadius }}
            resizeMode="contain"
            onError={() => setFailedIndex(i => i + 1)}
            onLoad={() => {
              if (attemptTimer.current) {
                clearTimeout(attemptTimer.current);
                attemptTimer.current = null;
              }
            }}
            fadeDuration={120}
            accessibilityIgnoresInvertColors
          />
        ) : (
          <>
            <View style={[styles.sheen, { borderRadius: innerRadius }]} />
            <Text style={{ fontFamily: fonts.bold, fontSize: textSize, color: fg, letterSpacing: -0.3 }}>{label}</Text>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  inner: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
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
