import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { useTheme } from '../state/ThemeProvider';
import { useSettings } from '../state/SettingsContext';
import { useChainData } from '../state/ChainDataContext';
import { useNavigation } from '../state/NavigationContext';
import { useToast } from '../state/ToastContext';
import { Button, Card, EmptyState, Header, Input, KeyValueRow, Note, Pill, Screen, SheetModal } from '../components/ui';
import { TokenIcon } from '../components/TokenIcon';
import { Icon } from '../components/Icon';
import { NetworkBadge } from '../components/NetworkBadge';
import { fonts, radius } from '../theme';
import { keyOf } from '../core/tokens';
import { validateLogoUrl } from '../core/logos';
import { formatFiat, formatFiatPrecise, formatPrice, formatTokenBalance, parseDecimalPrecision } from '../core/precision';
import { clampPrecision } from '../core/precision';
import { shortAddress } from '../core/validation';

const PRESET_PRECISIONS = [0, 2, 4, 6, 8];

export function TokenDetailScreen({ params }: { params?: Record<string, unknown> }) {
  const { colors } = useTheme();
  const settings = useSettings();
  const { tokens, settings: s, precisionFor, setTokenPrecision, resetTokenPrecision, toggleFavorite, toggleHidden, removeCustomToken, setTokenLogoUrl, currency } = settings;
  const data = useChainData();
  const nav = useNavigation();
  const { showToast } = useToast();
  const chain = data.chain;

  const tokenKey = typeof params?.tokenKey === 'string' ? params.tokenKey : '';
  const token = useMemo(() => tokens.find(t => keyOf(t) === tokenKey), [tokens, tokenKey]);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [logoUrlText, setLogoUrlText] = useState(() => (token ? s.logoUrls[keyOf(token)] ?? '' : ''));
  const [logoError, setLogoError] = useState<string | null>(null);
  const [customPrecision, setCustomPrecision] = useState('');
  const [precisionError, setPrecisionError] = useState<string | null>(null);

  if (!token) {
    return (
      <Screen scroll>
        <Header title="Token" onBack={nav.pop} />
        <EmptyState icon="coins" title="Token not found" message="This token is no longer in your list on this network." />
        <Button title="Back to dashboard" variant="secondary" onPress={() => nav.popToRoot()} />
      </Screen>
    );
  }

  const key = keyOf(token);
  const balance = data.balanceOf(token);
  const favorite = !!s.favorites[key];
  const hidden = !!s.hidden[key];
  const override = s.precisionOverrides[key];
  const globalDefault = s.defaultPrecision;
  const effective = precisionFor(token); // number | null (null = native/full)
  const effectiveDisplay = effective ?? token.decimals;
  const isCustom = override != null;
  const isNative = override == null && globalDefault == null;

  const formattedBalance = balance == null ? '—' : formatTokenBalance(balance, token.decimals, effective);
  const fiatValue = data.fiatValueOf(token);
  const priceUsd = data.pricesUsd[key];
  const priceMeta = data.priceInfoOf(token);
  const onchainRecord = data.onchainPrices[key];

  const sourceLabel = isCustom
    ? `Custom override · ${clampPrecision(override, token.decimals)} decimals`
    : globalDefault != null
      ? `Global default · ${globalDefault} decimals (clamped to token decimals)`
      : 'Native precision · full on-chain decimals';

  const presets = PRESET_PRECISIONS.filter(v => v < token.decimals);

  const selectPrecision = (value: number | null) => {
    if (value == null) {
      resetTokenPrecision(key);
    } else {
      setTokenPrecision(key, clampPrecision(value, token.decimals));
    }
  };

  const step = (delta: number) => {
    const next = Math.max(0, Math.min(token.decimals, effectiveDisplay + delta));
    setTokenPrecision(key, next);
    setPrecisionError(null);
  };

  const applyCustomPrecision = () => {
    const parsed = parseDecimalPrecision(customPrecision, token.decimals);
    if (parsed == null) {
      setPrecisionError(
        token.decimals === 0
          ? 'This token has no fractional units; use 0 decimals'
          : `Enter a whole number from 0 to ${token.decimals}`,
      );
      return;
    }
    setTokenPrecision(key, parsed);
    setPrecisionError(null);
    setCustomPrecision('');
    showToast(`Display precision set to ${parsed} ${parsed === 1 ? 'decimal' : 'decimals'}`, 'success');
  };

  const copy = (text: string, label: string) => {
    Clipboard.setString(text);
    showToast(`${label} copied to clipboard`, 'success');
  };

  const customLogoUrl = s.logoUrls[key] ?? '';
  const saveLogoUrl = () => {
    const checked = validateLogoUrl(logoUrlText);
    if (!checked.valid || !checked.url) {
      setLogoError(checked.error ?? 'Enter a valid https:// image URL');
      return;
    }
    if (!setTokenLogoUrl(key, checked.url)) {
      setLogoError('Could not save this logo URL');
      return;
    }
    setLogoUrlText(checked.url);
    setLogoError(null);
    showToast('Private logo URL saved on this device', 'success');
  };
  const removeLogoUrl = () => {
    setTokenLogoUrl(key, null);
    setLogoUrlText('');
    setLogoError(null);
    showToast('Custom logo URL removed');
  };

  const sampleRaw = 1234567890123456789n;
  const sample = formatTokenBalance(sampleRaw, Math.max(token.decimals, 18), effective);

  return (
    <Screen scroll>
      <Header
        title={`${token.symbol} details`}
        subtitle={chain.name}
        onBack={nav.pop}
        right={
          <Pressable
            onPress={() => {
              toggleFavorite(key);
              showToast(favorite ? `${token.symbol} unpinned` : `${token.symbol} pinned to top`);
            }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={favorite ? 'Unpin token' : 'Pin token'}
            testID="detail-favorite"
            style={[styles.starBtn, { backgroundColor: colors.surface, borderColor: favorite ? colors.accent : colors.border }]}
          >
            <Icon name="star" size={18} color={favorite ? colors.accent : colors.textMuted} fill={favorite ? colors.accent : 'none'} />
          </Pressable>
        }
      />

      {/* Balance card */}
      <Card style={{ alignItems: 'center', paddingVertical: 22 }}>
        <TokenIcon token={token} size={58} />
        <Text style={{ fontFamily: fonts.display, fontSize: 20, color: colors.text, marginTop: 12 }}>{token.name}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
          <Pill label={token.native ? 'NATIVE COIN' : token.curated ? 'CURATED BEP-20' : 'IMPORTED BEP-20'} tone={token.native ? 'gold' : token.curated ? 'info' : 'neutral'} />
          {hidden ? <Pill label="HIDDEN" tone="warning" icon="eyeOff" /> : null}
        </View>
        <Text style={{ fontFamily: fonts.displayBold, fontSize: 32, color: colors.text, marginTop: 16 }} testID="detail-balance">
          {formattedBalance} <Text style={{ fontSize: 18, color: colors.textSecondary }}>{token.symbol}</Text>
        </Text>
        <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.textMuted, marginTop: 6 }} testID="detail-fiat">
          {data.fiatEnabled
            ? balance == null
              ? 'Fiat value unavailable'
              : fiatValue != null
                ? `≈ ${formatFiatPrecise(fiatValue, currency)}`
                : 'Fiat price unavailable'
            : chain.isTestnet
              ? 'Testnet tokens have no fiat value'
              : 'Fiat estimates are turned off'}
        </Text>
        {data.fiatEnabled && priceUsd != null && data.fiatRate != null ? (
          <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 3 }} testID="detail-price">
            1 {token.symbol} = {formatPrice(priceUsd, currency, data.fiatRate)}
          </Text>
        ) : null}
        {data.fiatEnabled && priceMeta ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            <Pill
              label={priceMeta.source === 'onchain' ? 'ON-CHAIN POOL PRICE' : 'MARKET PRICE'}
              tone={priceMeta.source === 'onchain' ? (priceMeta.lowLiquidity ? 'warning' : 'info') : 'success'}
              icon={priceMeta.source === 'onchain' ? 'info' : undefined}
            />
            {priceMeta.source === 'onchain' && priceMeta.lowLiquidity ? (
              <Pill label="LOW LIQUIDITY · EXCLUDED FROM TOTAL" tone="warning" icon="warning" />
            ) : null}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 18 }}>
          <Button title="Send" icon="send" size="md" style={{ flex: 1 }} onPress={() => nav.push('send', { tokenKey: key })} testID="detail-send" />
          <Button title="Receive" icon="receive" size="md" variant="secondary" style={{ flex: 1 }} onPress={() => nav.push('receive', { tokenKey: key })} />
          <Button title="Swap" icon="swap" size="md" variant="secondary" style={{ flex: 1 }} onPress={() => nav.openSwap(key)} testID="detail-swap" />
        </View>
      </Card>

      {data.fiatEnabled && priceMeta?.source === 'onchain' ? (
        <>
          <Text style={[styles.section, { color: colors.textMuted }]}>PRICE SOURCE</Text>
          <Card>
            <KeyValueRow label="Source" value="On-chain DEX pool reserves" valueColor={colors.accent} bold />
            {priceMeta.dexName ? <KeyValueRow label="DEX" value={priceMeta.dexName} /> : null}
            {priceMeta.routeSymbols && priceMeta.routeSymbols.length > 1 ? (
              <KeyValueRow
                label="Pricing route"
                value={`${priceMeta.routeSymbols.join(' → ')}${priceMeta.hopCount && priceMeta.hopCount > 1 ? ` · ${priceMeta.hopCount} pools` : ''}`}
              />
            ) : null}
            {priceMeta.anchorSymbol ? (
              <KeyValueRow
                label={priceMeta.hopCount && priceMeta.hopCount > 1 ? 'Final hop against' : 'Priced against'}
                value={`${priceMeta.anchorSymbol}${priceMeta.anchorSource ? ` (${priceMeta.anchorSource === 'market' ? 'market rate' : priceMeta.anchorSource === 'stable-1usd' ? 'stablecoin $1 peg' : 'on-chain pool'})` : ''}`}
              />
            ) : null}
            {priceMeta.poolAddress ? (
              <KeyValueRow label="Pool contract" value={shortAddress(priceMeta.poolAddress, 8)} mono />
            ) : null}
            {priceMeta.poolLiquidityUsd != null ? (
              <KeyValueRow
                label="Pool liquidity"
                value={`≈ ${formatFiat(priceMeta.poolLiquidityUsd, currency)}`}
                valueColor={priceMeta.lowLiquidity ? colors.warning : undefined}
              />
            ) : null}
            {onchainRecord ? (
              <KeyValueRow
                label="Pool reserves"
                value={`${onchainRecord.tokenReserve.toPrecision(4)} ${token.symbol} / ${onchainRecord.anchorReserve.toPrecision(6)} ${onchainRecord.anchorSymbol}`}
              />
            ) : null}
            <View style={{ marginTop: 10 }}>
              <Note tone={priceMeta.lowLiquidity ? 'warning' : 'info'} icon={priceMeta.lowLiquidity ? 'warning' : 'info'}>
                {priceMeta.lowLiquidity
                  ? `This price comes from a shallow pool (under $1,000 total liquidity). It is shown because you enabled on-chain pricing, but it is easy to manipulate and is excluded from your portfolio total. Do not treat it as a reliable market value.`
                  : 'This price is calculated from the reserve ratio of a DEX pool on verified factories because no public market price was available. It reflects only that pool and can diverge from any real market value.'}
              </Note>
            </View>
          </Card>
        </>
      ) : null}
      {data.fiatEnabled && priceMeta?.source === 'market' ? (
        <View style={{ marginTop: 12 }}>
          <Note tone="neutral" icon="info">
            Price source: public market feed (DefiLlama / FX rates). Approximate only; not an execution quote.
          </Note>
        </View>
      ) : null}

      {/* Coin logo */}
      <Text style={[styles.section, { color: colors.textMuted }]}>COIN LOGO</Text>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <TokenIcon token={token} size={52} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.semibold, fontSize: 14.5, color: colors.text }}>Private logo URL</Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 3, lineHeight: 17 }}>
              {customLogoUrl
                ? 'Using your private custom logo URL on this device.'
                : s.showCoinLogos
                  ? 'Using the automatic logo matched by contract address when available; otherwise a monogram badge.'
                  : 'Automatic coin logos are off in Settings. Showing a monogram badge unless you add a URL.'}
            </Text>
          </View>
        </View>
        <View style={{ height: 12 }} />
        <Input
          label="Custom logo image URL (optional)"
          value={logoUrlText}
          onChangeText={t => {
            setLogoUrlText(t);
            setLogoError(null);
          }}
          placeholder="https://example.com/token-logo.png"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          error={logoError}
          hint="https only. Stored privately in this device's local settings and never uploaded; your device loads the image directly from that host."
          testID="token-logo-url-input"
        />
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
          <Button
            title="Save logo URL"
            size="md"
            style={{ flex: 1 }}
            onPress={saveLogoUrl}
            disabled={!logoUrlText.trim()}
            testID="token-logo-save"
          />
          {customLogoUrl ? (
            <Button title="Remove custom" variant="secondary" size="md" style={{ flex: 1 }} onPress={removeLogoUrl} testID="token-logo-remove" />
          ) : null}
        </View>
        <View style={{ marginTop: 12 }}>
          <Note tone="neutral" icon="info">
            Real coin logos are matched strictly by contract address from public token registries (PancakeSwap, Trust Wallet, CoinGecko, ApeSwap and SushiSwap), filtered to allowlisted hosts. Automatic logos are optional and can be turned off in Settings. A custom URL takes priority, is stored only on this device, and loads directly from the host you choose — that host can see your IP address. SHADOWLYNX never uploads your logo URLs or wallet data.
          </Note>
        </View>
      </Card>

      {/* Display precision */}
      <Text style={[styles.section, { color: colors.textMuted }]}>DISPLAY PRECISION</Text>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted }}>Shown with</Text>
            <Text style={{ fontFamily: fonts.display, fontSize: 21, color: colors.text, marginTop: 2 }} testID="detail-effective-precision">
              {effectiveDisplay} {effectiveDisplay === 1 ? 'decimal' : 'decimals'}
            </Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 3 }}>{sourceLabel}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Pressable
              onPress={() => step(-1)}
              disabled={effectiveDisplay <= 0}
              accessibilityRole="button"
              accessibilityLabel="Decrease display precision"
              testID="precision-minus"
              style={[styles.stepBtn, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, opacity: effectiveDisplay <= 0 ? 0.35 : 1 }]}
            >
              <Icon name="minus" size={18} color={colors.text} />
            </Pressable>
            <Pressable
              onPress={() => step(1)}
              disabled={effectiveDisplay >= token.decimals}
              accessibilityRole="button"
              accessibilityLabel="Increase display precision"
              testID="precision-plus"
              style={[styles.stepBtn, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, opacity: effectiveDisplay >= token.decimals ? 0.35 : 1 }]}
            >
              <Icon name="plus" size={18} color={colors.text} />
            </Pressable>
          </View>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
          <Pressable
            onPress={() => selectPrecision(null)}
            testID="precision-native"
            style={[
              styles.presetChip,
              { backgroundColor: isNative ? colors.accentSoft : colors.surfaceAlt, borderColor: isNative ? colors.accent : colors.border },
            ]}
          >
            <Text style={{ fontFamily: fonts.semibold, fontSize: 12.5, color: isNative ? colors.accent : colors.textSecondary }}>
              Native ({token.decimals})
            </Text>
          </Pressable>
          {presets.map(v => {
            const active = isCustom && clampPrecision(override!, token.decimals) === v;
            return (
              <Pressable
                key={v}
                onPress={() => selectPrecision(v)}
                testID={`precision-${v}`}
                style={[
                  styles.presetChip,
                  { backgroundColor: active ? colors.accentSoft : colors.surfaceAlt, borderColor: active ? colors.accent : colors.border },
                ]}
              >
                <Text style={{ fontFamily: fonts.semibold, fontSize: 12.5, color: active ? colors.accent : colors.textSecondary }}>{v}</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={{ marginTop: 14 }}>
          <Text style={{ fontFamily: fonts.medium, fontSize: 12.5, color: colors.textSecondary, marginBottom: 7, marginLeft: 2 }}>
            Custom decimals (0–{token.decimals})
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
            <Input
              value={customPrecision}
              onChangeText={text => {
                setCustomPrecision(text.replace(/[^\d]/g, '').slice(0, 3));
                setPrecisionError(null);
              }}
              placeholder={`e.g. ${Math.min(token.decimals, 12)}`}
              keyboardType="number-pad"
              maxLength={3}
              error={precisionError}
              containerStyle={{ flex: 1 }}
              testID="precision-custom-input"
              accessibilityLabel="Custom display decimals"
            />
            <Button
              title="Apply"
              variant="secondary"
              size="md"
              fullWidth={false}
              onPress={applyCustomPrecision}
              style={{ marginTop: 3 }}
              testID="precision-custom-apply"
            />
          </View>
        </View>

        <View style={[styles.previewBox, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
          <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, letterSpacing: 0.5 }}>PREVIEW WITH THIS SETTING</Text>
          <Text style={{ fontFamily: fonts.display, fontSize: 19, color: colors.text, marginTop: 4 }} testID="detail-preview">
            {formattedBalance} {token.symbol}
          </Text>
          <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, marginTop: 4, lineHeight: 17 }}>
            Your balance above is shown with {effectiveDisplay} of {token.decimals} decimals and applies on the dashboard too. Chosen decimals are padded with zeros; Native shows each token&apos;s full precision with trailing zeros trimmed. Values below the smallest displayed unit show as “&lt;0.01” instead of rounding up.
          </Text>
        </View>

        {isCustom || globalDefault != null ? (
          <Button
            title="Restore native precision"
            icon="refresh"
            variant="secondary"
            size="md"
            onPress={() => selectPrecision(null)}
            style={{ marginTop: 12 }}
            testID="precision-restore"
          />
        ) : null}
        {isCustom && globalDefault != null ? (
          <Button
            title={`Use global default (${globalDefault})`}
            variant="ghost"
            size="sm"
            onPress={() => resetTokenPrecision(key)}
            style={{ marginTop: 6 }}
          />
        ) : null}

        <View style={{ marginTop: 12 }}>
          <Note tone="info" icon="info">
            Display precision only changes how many decimal places are shown. It never rounds the stored balance, never changes the exact integer amount used when you send or swap, and never affects on-chain balances or token supply.
          </Note>
        </View>
      </Card>

      {/* Token information */}
      <Text style={[styles.section, { color: colors.textMuted }]}>TOKEN INFORMATION</Text>
      <Card>
        <KeyValueRow label="Symbol" value={token.symbol} />
        <KeyValueRow label="Name" value={token.name} />
        <KeyValueRow label="Network" value={`${chain.name} (${chain.chainId})`} />
        <KeyValueRow label="Standard" value={token.native ? 'Native coin' : 'BEP-20 (ERC-20 compatible)'} />
        <KeyValueRow label="On-chain decimals" value={String(token.decimals)} />
        <KeyValueRow label="Balance (exact base units)" value={balance == null ? 'unavailable' : `${balance.toString()} (10^${token.decimals})`} mono />
        <KeyValueRow
          label="Displayed precision"
          value={`${effectiveDisplay} of ${token.decimals} decimals`}
        />
        <KeyValueRow label="Source" value={token.native ? 'Built into the network' : token.curated ? 'Curated list' : 'Imported by you from contract metadata'} />
        <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 6 }} />
        <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, letterSpacing: 0.5 }}>{token.native ? 'ASSET' : 'CONTRACT ADDRESS'}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 5 }}>
          <Text selectable style={{ flex: 1, fontFamily: fonts.medium, fontSize: 13, color: colors.text }} testID="detail-contract">
            {token.native ? `${chain.nativeName} (native)` : token.address}
          </Text>
          {!token.native ? (
            <Pressable
              onPress={() => copy(token.address, 'Contract address')}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Copy contract address"
              style={[styles.copyBtn, { backgroundColor: colors.surfaceAlt }]}
            >
              <Icon name="copy" size={15} color={colors.accent} />
            </Pressable>
          ) : null}
        </View>
        <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, marginTop: 6, lineHeight: 17 }}>
          Sample: 1.234567890123456789 {token.symbol} displays as {sample} {token.symbol} with the current setting.
        </Text>
      </Card>

      {/* Manage */}
      <Text style={[styles.section, { color: colors.textMuted }]}>MANAGE</Text>
      <Card padded={false} style={{ padding: 14 }}>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button
            title={hidden ? 'Show on dashboard' : 'Hide from dashboard'}
            icon={hidden ? 'eye' : 'eyeOff'}
            variant="secondary"
            size="md"
            style={{ flex: 1 }}
            onPress={() => {
              toggleHidden(key);
              showToast(hidden ? `${token.symbol} shown on dashboard` : `${token.symbol} hidden from dashboard`);
            }}
            testID="detail-toggle-hidden"
          />
          <Button
            title={favorite ? 'Unpin' : 'Pin to top'}
            icon="star"
            variant="outline"
            size="md"
            style={{ flex: 1 }}
            onPress={() => {
              toggleFavorite(key);
              showToast(favorite ? `${token.symbol} unpinned` : `${token.symbol} pinned to top`);
            }}
          />
        </View>
        <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 10, lineHeight: 18 }}>
          Hidden tokens keep their balances on-chain; hiding only affects this device&apos;s dashboard. You can show them again from Import &amp; manage tokens.
        </Text>
        {!token.native && !token.curated ? (
          <>
            <View style={{ height: 12 }} />
            <Button
              title="Remove imported token"
              icon="trash"
              variant="danger"
              size="md"
              onPress={() => setRemoveOpen(true)}
              testID="detail-remove-token"
            />
            <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 8, lineHeight: 18 }}>
              Removing a token only removes it from your local list. It does not affect the token contract or your balance.
            </Text>
          </>
        ) : (
          <View style={{ marginTop: 12 }}>
            <Note tone="neutral" icon="info">
              {token.native
                ? 'The native coin is always available as the first asset on every network and cannot be removed.'
                : 'This token is part of the curated registry. You can hide it or change its display precision, but it cannot be removed.'}
            </Note>
          </View>
        )}
      </Card>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18 }}>
        <NetworkBadge />
        <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted }}>Importing a token does not create or endorse it.</Text>
      </View>

      <SheetModal
        visible={removeOpen}
        onClose={() => setRemoveOpen(false)}
        title={`Remove ${token.symbol}?`}
        testID="remove-token-sheet"
        footer={
          <Button
            title="Remove from my token list"
            variant="danger"
            onPress={() => {
              removeCustomToken(chain.chainId, token.address);
              setRemoveOpen(false);
              showToast(`${token.symbol} removed from your list`);
              nav.pop();
            }}
            testID="confirm-remove-token"
          />
        }
      >
        <Note tone="warning" icon="warning">
          This removes the imported token entry from this device only. Your on-chain balance of {token.symbol} and the token contract are untouched.
        </Note>
        <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.textSecondary, marginTop: 12, lineHeight: 19.5 }}>
          You can add {token.symbol} again later by importing its contract address. Make sure you have saved the contract address before removing it.
        </Text>
      </SheetModal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    letterSpacing: 1.3,
    marginTop: 22,
    marginBottom: 10,
    marginLeft: 2,
  },
  starBtn: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  stepBtn: { width: 42, height: 42, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  presetChip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: radius.md, borderWidth: 1 },
  previewBox: { borderRadius: radius.lg, borderWidth: 1, padding: 12, marginTop: 14 },
  copyBtn: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
});
