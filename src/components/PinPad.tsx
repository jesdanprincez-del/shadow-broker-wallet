import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from './Icon';
import { fonts } from '../theme';
import { useTheme } from '../state/ThemeProvider';
import { PIN_LENGTH } from '../core/vault';

interface PinPadProps {
  onComplete: (pin: string) => void;
  /** Increment to clear entered digits (e.g. after a wrong PIN). */
  resetSignal?: number;
  disabled?: boolean;
  length?: number;
}

/** Custom numeric keypad with six-dot PIN indicator. */
export function PinPad({ onComplete, resetSignal = 0, disabled = false, length = PIN_LENGTH }: PinPadProps) {
  const { colors } = useTheme();
  const [pin, setPin] = useState('');

  useEffect(() => {
    setPin('');
  }, [resetSignal]);

  const press = (digit: string) => {
    if (disabled || pin.length >= length) {
      return;
    }
    const next = pin + digit;
    setPin(next);
    if (next.length === length) {
      // Defer so the final dot renders before verification starts.
      setTimeout(() => onComplete(next), 30);
    }
  };

  const backspace = () => {
    if (disabled) {
      return;
    }
    setPin(p => p.slice(0, -1));
  };

  const keys: Array<string | 'del' | 'empty'> = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'empty', '0', 'del'];

  return (
    <View style={styles.wrap}>
      <View style={styles.dots}>
        {Array.from({ length }).map((_, i) => (
          <View
            key={i}
            style={[
              styles.dot,
              {
                borderColor: i < pin.length ? colors.accent : colors.borderStrong,
                backgroundColor: i < pin.length ? colors.accent : 'transparent',
              },
            ]}
          />
        ))}
      </View>
      <View style={styles.grid}>
        {keys.map((key, idx) => {
          if (key === 'empty') {
            return <View key={idx} style={styles.key} />;
          }
          if (key === 'del') {
            return (
              <Pressable
                key={idx}
                onPress={backspace}
                accessibilityRole="button"
                accessibilityLabel="Delete digit"
                style={({ pressed }) => [styles.key, { opacity: pressed || disabled ? 0.45 : 1 }]}
              >
                <Icon name="backspace" size={24} color={colors.textSecondary} />
              </Pressable>
            );
          }
          return (
            <Pressable
              key={idx}
              onPress={() => press(key)}
              accessibilityRole="button"
              accessibilityLabel={`Digit ${key}`}
              testID={`pin-key-${key}`}
              style={({ pressed }) => [
                styles.key,
                styles.keyCircle,
                {
                  backgroundColor: pressed ? colors.surfaceHigh : colors.surfaceAlt,
                  borderColor: colors.border,
                  opacity: disabled ? 0.5 : 1,
                },
              ]}
            >
              <Text style={{ fontFamily: fonts.display, fontSize: 25, color: colors.text }}>{key}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center' },
  dots: { flexDirection: 'row', gap: 16, marginBottom: 26, marginTop: 6 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1.6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', width: 288 },
  key: { width: 96, height: 70, alignItems: 'center', justifyContent: 'center' },
  keyCircle: { width: 66, height: 66, borderRadius: 33, borderWidth: 1, marginHorizontal: 15, marginVertical: 6 },
});
