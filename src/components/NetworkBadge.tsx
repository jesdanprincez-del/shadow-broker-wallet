import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Pill } from './ui';
import { Icon } from './Icon';
import { fonts } from '../theme';
import { useTheme } from '../state/ThemeProvider';
import { useSettings } from '../state/SettingsContext';

/** Persistent mainnet/testnet indicator. Testnet uses an amber warning palette. */
export function NetworkBadge({ onPress }: { onPress?: () => void }) {
  const { settings } = useSettings();
  const testnet = settings.network === 'testnet';
  const pill = (
    <Pill
      label={testnet ? 'TESTNET · 97' : 'MAINNET · 56'}
      tone={testnet ? 'testnet' : 'success'}
      icon={testnet ? 'warning' : 'shieldCheck'}
    />
  );
  if (!onPress) {
    return pill;
  }
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel="Network settings">
      {pill}
    </Pressable>
  );
}

/** Amber strip shown on key screens while testnet is selected. */
export function TestnetRibbon() {
  const { settings } = useSettings();
  const { colors } = useTheme();
  if (settings.network !== 'testnet') {
    return null;
  }
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: colors.testnetSoft,
        borderColor: colors.testnet,
        borderWidth: 1,
        borderRadius: 12,
        paddingHorizontal: 12,
        paddingVertical: 8,
        marginBottom: 14,
      }}
    >
      <Icon name="warning" size={15} color={colors.testnet} />
      <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.testnet, flex: 1, lineHeight: 17 }}>
        Testnet active — coins here have no real value. Mainnet balances are separate.
      </Text>
    </View>
  );
}
