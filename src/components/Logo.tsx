import React, { useId } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { ClipPath, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { fonts } from '../theme';
import { useTheme } from '../state/ThemeProvider';

const SHIELD_D =
  'M256 40 L426 94 C436 97 442 105 442 116 V284 C442 378 366 444 262 478 C258 479 254 479 250 478 C146 444 70 378 70 284 V116 C70 105 76 97 86 94 Z';
const SHIELD_INNER_D =
  'M256 76 L400 121 C405 123 408 127 408 133 V282 C408 360 344 416 256 446 C168 416 104 360 104 282 V133 C104 127 107 123 112 121 Z';
const S_PATH =
  'M352 168 C334 130 296 108 252 108 C188 108 140 146 140 198 C140 244 178 266 238 280 L272 288 C314 298 348 312 348 354 C348 398 306 428 250 428 C198 428 158 408 130 374';

/** In-app rendering of the original SHADOW BROKER mark (shield, steel S, gold accent). */
export function LogoMark({ size = 56 }: { size?: number }) {
  const rawId = useId();
  const id = 'sb' + rawId.replace(/[^a-zA-Z0-9]/g, '');
  return (
    <Svg width={size} height={size} viewBox="0 0 512 512">
      <Defs>
        <LinearGradient id={`${id}shield`} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#1E2E44" />
          <Stop offset="0.55" stopColor="#0D141F" />
          <Stop offset="1" stopColor="#05080D" />
        </LinearGradient>
        <LinearGradient id={`${id}gold`} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#FBE3A3" />
          <Stop offset="0.5" stopColor="#E8B44A" />
          <Stop offset="1" stopColor="#B47B1E" />
        </LinearGradient>
        <LinearGradient id={`${id}steel`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" />
          <Stop offset="0.55" stopColor="#E9EFF7" />
          <Stop offset="1" stopColor="#A9B8CC" />
        </LinearGradient>
        <ClipPath id={`${id}clip`}>
          <Path d={SHIELD_D} />
        </ClipPath>
      </Defs>
      <Path d={SHIELD_D} fill={`url(#${id}shield)`} stroke={`url(#${id}gold)`} strokeWidth={10} strokeLinejoin="round" />
      <Path d={SHIELD_INNER_D} fill="none" stroke="#E8B44A" strokeOpacity={0.28} strokeWidth={3} />
      <Path
        d="M330 404 L392 342"
        stroke={`url(#${id}gold)`}
        strokeWidth={8}
        strokeLinecap="round"
        opacity={0.9}
        clipPath={`url(#${id}clip)`}
      />
      <Path
        d={S_PATH}
        fill="none"
        stroke={`url(#${id}gold)`}
        strokeWidth={56}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={0.55}
        transform="translate(6 8)"
      />
      <Path
        d={S_PATH}
        fill="none"
        stroke={`url(#${id}steel)`}
        strokeWidth={52}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

interface LogoLockupProps {
  size?: 'sm' | 'md' | 'lg';
  align?: 'row' | 'column';
  showTagline?: boolean;
}

/** Logo mark plus the SHADOW BROKER wordmark, theme-aware for light/dark surfaces. */
export function LogoLockup({ size = 'md', align = 'row', showTagline = false }: LogoLockupProps) {
  const { colors } = useTheme();
  const markSize = size === 'lg' ? 88 : size === 'md' ? 44 : 32;
  const titleSize = size === 'lg' ? 28 : size === 'md' ? 16 : 13;
  const subSize = size === 'lg' ? 12 : 10;

  return (
    <View
      style={[
        align === 'row' ? styles.row : styles.column,
        align === 'row' && { gap: size === 'lg' ? 16 : 10 },
      ]}
    >
      <LogoMark size={markSize} />
      <View style={align === 'column' ? { alignItems: 'center', marginTop: 16 } : undefined}>
        <Text
          style={{
            fontFamily: fonts.displayBold,
            fontSize: titleSize,
            letterSpacing: titleSize * 0.16,
            color: colors.text,
          }}
        >
          SHADOW BROKER
        </Text>
        <Text
          style={{
            fontFamily: fonts.display,
            fontSize: subSize,
            letterSpacing: subSize * 0.42,
            color: colors.gold,
            marginTop: size === 'lg' ? 6 : 3,
          }}
        >
          WALLET
        </Text>
        {showTagline ? (
          <Text
            style={{
              fontFamily: fonts.regular,
              fontSize: 13,
              color: colors.textSecondary,
              marginTop: 14,
              textAlign: 'center',
              lineHeight: 19,
            }}
          >
            Self-custody for BNB Smart Chain.{'\n'}Your keys. Your coins. Your shadow.
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  column: { alignItems: 'center' },
});
