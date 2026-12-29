import React from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../state/ThemeProvider';
import { useChainData } from '../state/ChainDataContext';
import { useToast } from '../state/ToastContext';
import { Button, Card, Note, Pill } from './ui';
import { Icon } from './Icon';
import { fonts, radius } from '../theme';
import { formatTokenAmount } from '../core/precision';
import { shortAddress } from '../core/validation';
import { txExplorerUrl } from '../core/chains';
import type { IncomingAsset } from '../core/incoming';

/**
 * Review queue for unsolicited incoming assets. Nothing here is auto-imported;
 * the user must explicitly Add or Dismiss each detected token.
 */
export function IncomingReview() {
  const { colors } = useTheme();
  const data = useChainData();
  const { showToast } = useToast();

  const hasItems = data.incoming.length > 0 || data.nativeIncoming != null;
  if (!hasItems) {
    return null;
  }

  const formatAssetAmount = (asset: IncomingAsset) => {
    try {
      const raw = BigInt(asset.rawAmount);
      return `${formatTokenAmount(raw, asset.decimals, Math.min(asset.decimals, 8))} ${asset.symbol}`;
    } catch {
      return `${asset.rawAmount} ${asset.symbol}`;
    }
  };

  const nativeAmount = (() => {
    if (!data.nativeIncoming) {
      return '';
    }
    try {
      return `${formatTokenAmount(BigInt(data.nativeIncoming.amount), data.chain.nativeDecimals, 8)} ${data.chain.nativeSymbol}`;
    } catch {
      return `${data.chain.nativeSymbol} (unparsed)`;
    }
  })();

  return (
    <View style={{ marginTop: 18 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <Text style={{ fontFamily: fonts.semibold, fontSize: 11.5, letterSpacing: 1.3, color: colors.warning }}>
          INCOMING ACTIVITY
        </Text>
        <Pill label="NEEDS REVIEW" tone="warning" icon="warning" />
      </View>

      {data.nativeIncoming ? (
        <Card style={{ borderColor: colors.warning, marginBottom: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={[styles.iconWrap, { backgroundColor: colors.successSoft }]}>
              <Icon name="receive" size={18} color={colors.success} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: colors.text }}>
                Incoming {data.chain.nativeSymbol} detected
              </Text>
              <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                Balance increased by {nativeAmount}
                {data.nativeIncoming.blockNumber != null ? ` at block #${data.nativeIncoming.blockNumber.toLocaleString()}` : ''}
              </Text>
            </View>
          </View>
          <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 8, lineHeight: 17 }}>
            This was detected from your on-chain balance increasing between refreshes. It is already part of your spendable balance.
          </Text>
          <Button
            title="Dismiss"
            variant="secondary"
            size="sm"
            onPress={() => data.dismissNativeIncoming()}
            style={{ marginTop: 10, alignSelf: 'flex-start' }}
            fullWidth={false}
            testID="dismiss-native-incoming"
          />
        </Card>
      ) : null}

      {data.incoming.map(asset => {
        const transferLike = asset.kind === 'token';
        return (
          <Card key={asset.id} style={{ borderColor: colors.danger, marginBottom: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={[styles.iconWrap, { backgroundColor: colors.dangerSoft }]}>
                <Icon name="warning" size={18} color={colors.danger} />
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Text style={{ fontFamily: fonts.semibold, fontSize: 14.5, color: colors.text }} numberOfLines={1}>
                    {asset.symbol}
                  </Text>
                  <Pill label={asset.kind === 'token' ? 'UNSOLICITED TOKEN' : 'UNVERIFIED CONTRACT'} tone="danger" />
                </View>
                <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 2 }} numberOfLines={1}>
                  {asset.name} · {shortAddress(asset.address, 6)}
                </Text>
              </View>
            </View>

            <View style={{ marginTop: 10 }}>
              <KeyRow label="Current balance" value={formatAssetAmount(asset)} />
              {asset.blockNumber != null ? (
                <KeyRow label="Detected at block" value={`#${asset.blockNumber.toLocaleString()}`} />
              ) : null}
              <KeyRow label="Contract" value={shortAddress(asset.address, 8)} mono />
              {asset.reason ? <KeyRow label="Note" value={asset.reason} /> : null}
            </View>

            <View style={{ marginTop: 10 }}>
              <Note tone="danger" icon="warning">
                Unsolicited tokens can be scam or dust tokens that try to trick you into interacting with them. Never approve or trade a token you did not expect. This wallet did not auto-import it and has not valued it.
              </Note>
            </View>

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              {transferLike && asset.token ? (
                <Button
                  title="Add token"
                  size="sm"
                  onPress={() => {
                    const ok = data.addIncomingToken(asset);
                    showToast(ok ? `${asset.symbol} added to your list` : `${asset.symbol} could not be added`, ok ? 'success' : 'danger');
                  }}
                  style={{ flex: 1, minWidth: 120 }}
                  testID={`incoming-add-${asset.symbol}`}
                />
              ) : null}
              <Button
                title="Dismiss"
                variant="secondary"
                size="sm"
                onPress={() => {
                  data.dismissIncoming(asset);
                  showToast(`${asset.symbol} hidden from incoming review`);
                }}
                style={{ flex: 1, minWidth: 100 }}
                testID={`incoming-dismiss-${asset.symbol}`}
              />
              {asset.txHash ? (
                <Button
                  title="View tx"
                  variant="ghost"
                  size="sm"
                  icon="external"
                  onPress={() => Linking.openURL(txExplorerUrl(data.chain, asset.txHash!)).catch(() => undefined)}
                  style={{ flex: 1, minWidth: 100 }}
                  testID={`incoming-tx-${asset.symbol}`}
                />
              ) : null}
            </View>
          </Card>
        );
      })}
    </View>
  );
}

function KeyRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 4 }}>
      <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted }}>{label}</Text>
      <Text
        style={{ fontFamily: mono ? fonts.medium : fonts.medium, fontSize: 12.5, color: colors.text, flex: 1, textAlign: 'right' }}
        numberOfLines={2}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
