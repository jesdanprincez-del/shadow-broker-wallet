import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../state/ThemeProvider';
import { useNavigation } from '../state/NavigationContext';
import { useToast } from '../state/ToastContext';
import { Button, Card, Header, Input, KeyValueRow, Note, Pill, Screen } from '../components/ui';
import { Icon } from '../components/Icon';
import { fonts, radius } from '../theme';
import {
  SandboxValidationError,
  buildSandboxSwap,
  type SandboxSwapReceipt,
} from '../core/sandbox';

/**
 * Sandbox Swap Lab — a clearly labelled local simulator.
 * No RPC calls, no wallet context, no signing, no balance changes.
 */
export function SandboxScreen() {
  const { colors } = useTheme();
  const nav = useNavigation();
  const { showToast } = useToast();

  const [inSymbol, setInSymbol] = useState('TEST');
  const [inName, setInName] = useState('Test Token');
  const [inDecimals, setInDecimals] = useState('18');
  const [inPrice, setInPrice] = useState('1');
  const [amountIn, setAmountIn] = useState('1');

  const [outSymbol, setOutSymbol] = useState('CUSTOM');
  const [outName, setOutName] = useState('Custom Output Token');
  const [outAddress, setOutAddress] = useState('');
  const [outDecimals, setOutDecimals] = useState('18');
  const [outPrice, setOutPrice] = useState('0.05');
  const [amountOut, setAmountOut] = useState('1000');

  const [formError, setFormError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<SandboxSwapReceipt | null>(null);
  const [sequence, setSequence] = useState(0);

  const parseDecimals = (text: string): number => {
    const trimmed = text.trim();
    if (!/^\d+$/.test(trimmed)) {
      return Number.NaN;
    }
    return Number.parseInt(trimmed, 10);
  };

  const parsePrice = (text: string): number | null => {
    const trimmed = text.trim();
    if (!trimmed) {
      return null;
    }
    return Number(trimmed);
  };

  const simulate = () => {
    setFormError(null);
    try {
      const next = buildSandboxSwap(
        {
          tokenIn: {
            symbol: inSymbol,
            name: inName,
            decimals: parseDecimals(inDecimals),
            simulatedPriceUsd: parsePrice(inPrice),
          },
          amountIn,
          tokenOut: {
            symbol: outSymbol,
            name: outName,
            address: outAddress,
            decimals: parseDecimals(outDecimals),
            simulatedPriceUsd: parsePrice(outPrice),
          },
          amountOut,
        },
        { sequence: sequence + 1 },
      );
      setSequence(s => s + 1);
      setReceipt(next);
      showToast('Simulation created locally — nothing was sent on-chain', 'success');
    } catch (e) {
      if (e instanceof SandboxValidationError) {
        setFormError(e.message);
      } else {
        setFormError((e as Error)?.message || 'Could not simulate this swap');
      }
    }
  };

  const reset = () => {
    setReceipt(null);
    setFormError(null);
  };

  const renderLeg = (leg: SandboxSwapReceipt['tokenIn'], label: string) => (
    <View style={[styles.leg, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={[styles.monogram, { backgroundColor: colors.warningSoft, borderColor: colors.warning }]}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: colors.warning }}>
            {leg.symbol.slice(0, 2).toUpperCase()}
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, letterSpacing: 0.4 }}>{label}</Text>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: colors.text }} numberOfLines={1}>
            {leg.symbol}
          </Text>
          <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted }} numberOfLines={1}>
            {leg.name}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', maxWidth: '52%' }}>
          <Text style={{ fontFamily: fonts.display, fontSize: 17, color: colors.text }} numberOfLines={1} adjustsFontSizeToFit>
            {leg.amount}
          </Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 11.5, color: colors.textMuted }} numberOfLines={1}>
            {leg.symbol}
          </Text>
        </View>
      </View>
      <View style={{ marginTop: 8 }}>
        <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted }}>
          Decimals: {leg.decimals}
          {leg.address ? ` · Label: ${leg.address}` : ''}
        </Text>
        <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.warning, marginTop: 2 }}>
          {leg.simulatedValueUsd != null
            ? `Simulated value ≈ $${leg.simulatedValueUsd.toLocaleString(undefined, { maximumFractionDigits: 4 })} (your demo price, not market data)`
            : 'No demo price entered — no USD value shown'}
        </Text>
      </View>
    </View>
  );

  return (
    <Screen scroll>
      <Header title="Sandbox Swap Lab" subtitle="Local simulator · never touches the chain" onBack={nav.pop} />

      <View style={{ marginTop: 12 }}>
        <Note tone="warning" icon="warning">
          SIMULATION ONLY. This lab can swap any made-up token to any custom output amount you type, with no liquidity or balance checks — but it does not create a transaction, sign anything, move funds, or fetch real market prices. All prices and values here are demo numbers; they are not a real quote or real market value. Use the Swap tab for real trades.
        </Note>
      </View>

      {receipt ? (
        <>
          <Text style={[styles.section, { color: colors.textMuted }]}>SIMULATED RECEIPT</Text>
          <Card style={{ borderColor: colors.warning }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Text style={{ fontFamily: fonts.semibold, fontSize: 16, color: colors.text }}>Simulated swap</Text>
              <Pill label="SIMULATED" tone="warning" icon="warning" />
              <Pill label="NO CHAIN CALLS" tone="neutral" />
            </View>

            <View style={{ marginTop: 12 }}>
              {renderLeg(receipt.tokenIn, 'SIMULATED INPUT')}
              <View style={{ alignItems: 'center', marginVertical: 6 }}>
                <Icon name="chevronDown" size={18} color={colors.textMuted} />
              </View>
              {renderLeg(receipt.tokenOut, 'SIMULATED CUSTOM OUTPUT')}
            </View>

            <View style={{ marginTop: 12 }}>
              <KeyValueRow label="Simulated rate" value={receipt.rate} valueColor={colors.warning} bold />
              <KeyValueRow label="Exchange rate source" value="Your typed amounts only" />
              <KeyValueRow label="Liquidity checked" value="No — intentionally skipped in simulator" />
              <KeyValueRow label="Real market data" value="No" />
              <KeyValueRow label="Balance / allowance" value="Not read, not changed" />
              <KeyValueRow label="Transaction / signature" value="None" />
              <KeyValueRow label="Receipt ID" value={receipt.id} mono />
              <KeyValueRow label="Created" value={new Date(receipt.createdAt).toLocaleString()} />
            </View>

            <View style={{ marginTop: 12 }}>
              <Note tone="warning" icon="info">
                This receipt is a local simulation only. It is not proof of any swap, has no on-chain value, and cannot be submitted to a network. Prices shown are the demo USD numbers you entered.
              </Note>
            </View>

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <Button title="Simulate again" icon="refresh" variant="secondary" size="md" style={{ flex: 1 }} onPress={reset} testID="sandbox-again" />
              <Button title="Done" size="md" style={{ flex: 1 }} onPress={nav.pop} testID="sandbox-done" />
            </View>
          </Card>
        </>
      ) : (
        <>
          <Text style={[styles.section, { color: colors.textMuted }]}>SIMULATED INPUT TOKEN</Text>
          <Card>
            <Input label="Symbol" value={inSymbol} onChangeText={setInSymbol} autoCapitalize="characters" placeholder="TEST" testID="sandbox-in-symbol" />
            <Input label="Name (optional)" value={inName} onChangeText={setInName} placeholder="Test Token" containerStyle={{ marginTop: 10 }} />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
              <Input label="Decimals (0–255)" value={inDecimals} onChangeText={setInDecimals} keyboardType="number-pad" containerStyle={{ flex: 1 }} testID="sandbox-in-decimals" />
              <Input label="Demo USD price (optional)" value={inPrice} onChangeText={setInPrice} keyboardType="decimal-pad" placeholder="none" containerStyle={{ flex: 1 }} testID="sandbox-in-price" />
            </View>
            <Input label="Amount to simulate selling" value={amountIn} onChangeText={setAmountIn} keyboardType="decimal-pad" placeholder="1" containerStyle={{ marginTop: 10 }} testID="sandbox-amount-in" />
          </Card>

          <Text style={[styles.section, { color: colors.textMuted }]}>CUSTOM OUTPUT TOKEN (ANY TOKEN)</Text>
          <Card>
            <Input label="Symbol" value={outSymbol} onChangeText={setOutSymbol} autoCapitalize="characters" placeholder="CUSTOM" testID="sandbox-out-symbol" />
            <Input label="Name (optional)" value={outName} onChangeText={setOutName} placeholder="Custom Output Token" containerStyle={{ marginTop: 10 }} />
            <Input
              label="Contract address or label (optional, never resolved)"
              value={outAddress}
              onChangeText={setOutAddress}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Any text — not looked up on-chain"
              containerStyle={{ marginTop: 10 }}
              testID="sandbox-out-address"
            />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
              <Input label="Decimals (0–255)" value={outDecimals} onChangeText={setOutDecimals} keyboardType="number-pad" containerStyle={{ flex: 1 }} testID="sandbox-out-decimals" />
              <Input label="Demo USD price (optional)" value={outPrice} onChangeText={setOutPrice} keyboardType="decimal-pad" placeholder="none" containerStyle={{ flex: 1 }} testID="sandbox-out-price" />
            </View>
            <Input
              label="Custom output amount (exact, arbitrary)"
              value={amountOut}
              onChangeText={setAmountOut}
              keyboardType="decimal-pad"
              placeholder="1000"
              containerStyle={{ marginTop: 10 }}
              hint="No liquidity, supply, balance or market check is applied — this is the point of the sandbox simulator. It never leaves this device."
              testID="sandbox-amount-out"
            />
          </Card>

          {formError ? (
            <View style={{ marginTop: 12 }}>
              <Note tone="danger" icon="warning">{formError}</Note>
            </View>
          ) : null}

          <Button
            title="Simulate swap (local only)"
            icon="swap"
            onPress={simulate}
            style={{ marginTop: 16 }}
            testID="sandbox-simulate"
          />
          <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, textAlign: 'center', marginTop: 10, lineHeight: 17 }}>
            No RPC request, no signature, no balance change, no real market or valuable data.
          </Text>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    letterSpacing: 1.3,
    marginTop: 20,
    marginBottom: 10,
    marginLeft: 2,
  },
  leg: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 12,
  },
  monogram: {
    width: 40,
    height: 40,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
