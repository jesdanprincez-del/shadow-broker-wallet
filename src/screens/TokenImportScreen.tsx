import React, { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { useTheme } from '../state/ThemeProvider';
import { useSettings } from '../state/SettingsContext';
import { useChainData } from '../state/ChainDataContext';
import { useNavigation } from '../state/NavigationContext';
import { useToast } from '../state/ToastContext';
import { Button, Card, Header, Input, Note, Pill, Screen } from '../components/ui';
import { TokenIcon } from '../components/TokenIcon';
import { Icon } from '../components/Icon';
import { NetworkBadge } from '../components/NetworkBadge';
import { QrScannerModal } from '../components/QrScannerModal';
import { fonts, radius } from '../theme';
import { keyOf, type Token } from '../core/tokens';
import { formatTokenBalance } from '../core/precision';
import { extractAddressFromQr, shortAddress, validateAddress } from '../core/validation';
import { getRpc, isNetworkError } from '../core/rpc';
import { describeTxError, fetchTokenMetadata } from '../core/evm';

export function TokenImportScreen() {
  const { colors } = useTheme();
  const settings = useSettings();
  const {
    tokens,
    settings: s,
    precisionFor,
    toggleFavorite,
    toggleHidden,
    addCustomToken,
    removeCustomToken,
  } = settings;
  const data = useChainData();
  const nav = useNavigation();
  const { showToast } = useToast();
  const chain = data.chain;

  const [query, setQuery] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [contract, setContract] = useState('');
  const [scanOpen, setScanOpen] = useState(false);
  const [looking, setLooking] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [found, setFound] = useState<Token | null>(null);
  const [adding, setAdding] = useState(false);
  const mountedRef = useRef(true);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const hidden = (t: Token) => !!s.hidden[keyOf(t)];
  const favorite = (t: Token) => !!s.favorites[keyOf(t)];
  const custom = (t: Token) => !t.native && !t.curated;

  // Curated + custom tokens on the current chain; native coin cannot be hidden/removed.
  const manageable = useMemo(
    () =>
      tokens.filter(t => {
        if (t.native) {
          return false;
        }
        const q = query.trim().toLowerCase();
        if (q && !t.symbol.toLowerCase().includes(q) && !t.name.toLowerCase().includes(q) && !t.address.toLowerCase().includes(q)) {
          return false;
        }
        return showHidden ? hidden(t) : !hidden(t);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tokens, query, showHidden, s.hidden],
  );

  const hiddenCount = tokens.filter(t => !t.native && hidden(t)).length;
  const visibleCount = tokens.filter(t => !t.native && !hidden(t)).length;

  const contractCheck = contract.trim() ? validateAddress(contract) : null;
  const contractError = contract.trim()
    ? !contractCheck?.valid
      ? contractCheck?.error ?? 'Invalid contract address'
      : tokens.some(t => t.address.toLowerCase() === contractCheck.normalized!.toLowerCase())
        ? 'This token is already in your list on this network'
        : null
    : null;

  const handleScan = (value: string) => {
    const addr = extractAddressFromQr(value);
    setScanOpen(false);
    if (addr) {
      setContract(addr);
      setLookupError(null);
      setFound(null);
    } else {
      showToast('That QR code does not contain a valid contract address', 'danger');
    }
  };

  const lookup = async () => {
    if (looking) {
      return;
    }
    const check = validateAddress(contract);
    if (!check.valid || !check.normalized) {
      setLookupError(check.error ?? 'Enter a valid contract address');
      return;
    }
    if (tokens.some(t => t.address.toLowerCase() === check.normalized!.toLowerCase())) {
      setLookupError('This token is already in your list on this network');
      return;
    }
    setLooking(true);
    setLookupError(null);
    setFound(null);
    try {
      const token = await fetchTokenMetadata(getRpc(chain.chainId), chain.chainId, check.normalized);
      if (mountedRef.current) {
        setFound(token);
      }
    } catch (e) {
      if (mountedRef.current) {
        setLookupError(
          isNetworkError(e)
            ? 'Could not reach the network to read contract metadata. Check your connection and try again.'
            : describeTxError(e),
        );
      }
    } finally {
      if (mountedRef.current) {
        setLooking(false);
      }
    }
  };

  const addFound = () => {
    if (!found || adding) {
      return;
    }
    setAdding(true);
    const ok = addCustomToken(found);
    setAdding(false);
    if (ok) {
      showToast(`${found.symbol} added to your token list`, 'success');
      setFound(null);
      setContract('');
      setLookupError(null);
      setShowHidden(false);
    } else {
      setLookupError('This token could not be added. It may already exist in your list.');
    }
  };

  const paste = async () => {
    try {
      const text = await Clipboard.getString();
      if (!text?.trim()) {
        showToast('Clipboard is empty', 'danger');
        return;
      }
      const addr = extractAddressFromQr(text);
      setContract(addr ?? text.trim());
      setLookupError(null);
      setFound(null);
    } catch {
      showToast('Could not read the clipboard', 'danger');
    }
  };

  return (
    <Screen scroll>
      <Header title="Import & manage tokens" subtitle={chain.name} onBack={nav.pop} right={<NetworkBadge />} />

      <Note tone="warning" icon="warning">
        Anyone can create a token with any name or symbol, including fake versions of well-known tokens. Always verify the contract address from an official source before importing, sending or swapping. Importing a token never creates, endorses or values it.
      </Note>

      {/* Import by contract */}
      <Text style={[styles.section, { color: colors.textMuted }]}>IMPORT BY CONTRACT ADDRESS</Text>
      <Card>
        <Input
          label="BEP-20 contract address"
          testID="import-contract-input"
          value={contract}
          onChangeText={t => {
            setContract(t.trim());
            setLookupError(null);
            setFound(null);
          }}
          placeholder="0x…"
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          error={contractError}
          hint="Metadata (symbol, name, decimals) is read directly from the contract on-chain. Real coin logos are optional and matched separately by contract address."
          right={
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
              <Pressable onPress={paste} hitSlop={8} accessibilityRole="button" accessibilityLabel="Paste contract address" style={{ padding: 8 }}>
                <Icon name="copy" size={18} color={colors.accent} />
              </Pressable>
              <Pressable
                onPress={() => setScanOpen(true)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Scan contract QR code"
                testID="import-scan"
                style={{ padding: 8 }}
              >
                <Icon name="scan" size={19} color={colors.accent} />
              </Pressable>
            </View>
          }
        />
        <View style={{ height: 12 }} />
        <Button
          title={looking ? 'Reading contract on-chain…' : 'Look up token'}
          icon="search"
          variant="secondary"
          onPress={lookup}
          loading={looking}
          disabled={!contract.trim() || !!contractError || looking}
          testID="import-lookup"
        />

        {lookupError ? (
          <View style={{ marginTop: 12 }}>
            <Note tone="danger" icon="warning">{lookupError}</Note>
          </View>
        ) : null}

        {found ? (
          <View style={[styles.foundCard, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <TokenIcon token={found} size={44} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: fonts.display, fontSize: 18, color: colors.text }} testID="import-found-symbol">
                  {found.symbol}
                </Text>
                <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted, marginTop: 2 }} numberOfLines={1}>
                  {found.name}
                </Text>
              </View>
              <Pill label="BEP-20" tone="info" />
            </View>
            <View style={{ marginTop: 12, gap: 5 }}>
              <FoundRow label="Contract" value={found.address} mono />
              <FoundRow label="Decimals" value={String(found.decimals)} />
              <FoundRow label="Network" value={`${chain.name} (${chain.chainId})`} />
              <FoundRow label="Balance" value={data.balanceOf(found) != null ? `${formatTokenBalance(data.balanceOf(found)!, found.decimals, precisionFor(found))} ${found.symbol}` : 'Not loaded yet'} />
            </View>
            <View style={{ height: 12 }} />
            <Button
              title={adding ? 'Adding…' : `Add ${found.symbol} to my token list`}
              icon="plus"
              onPress={addFound}
              loading={adding}
              testID="import-add"
            />
            <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, marginTop: 10, lineHeight: 17 }}>
              Verify this contract address against an official source. A matching symbol does not make a token legitimate. Adding it only displays its real on-chain balance on this device. After adding, open the token&apos;s detail screen to set an optional private logo URL.
            </Text>
          </View>
        ) : null}
      </Card>

      {/* Search & manage */}
      <Text style={[styles.section, { color: colors.textMuted }]}>YOUR TOKENS ON {chain.shortName}</Text>
      <Input
        value={query}
        onChangeText={setQuery}
        placeholder="Search by name, symbol or address"
        autoCapitalize="none"
        autoCorrect={false}
        testID="token-search"
      />

      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
        <Pressable
          onPress={() => setShowHidden(false)}
          testID="tokens-tab-visible"
          style={[
            styles.segment,
            { backgroundColor: !showHidden ? colors.accentSoft : colors.surface, borderColor: !showHidden ? colors.accent : colors.border },
          ]}
        >
          <Text style={{ fontFamily: fonts.semibold, fontSize: 12.5, color: !showHidden ? colors.accent : colors.textSecondary }}>
            Shown · {visibleCount}
          </Text>
        </Pressable>
        <Pressable
          onPress={() => setShowHidden(true)}
          testID="tokens-tab-hidden"
          style={[
            styles.segment,
            { backgroundColor: showHidden ? colors.accentSoft : colors.surface, borderColor: showHidden ? colors.accent : colors.border },
          ]}
        >
          <Text style={{ fontFamily: fonts.semibold, fontSize: 12.5, color: showHidden ? colors.accent : colors.textSecondary }}>
            Hidden · {hiddenCount}
          </Text>
        </Pressable>
      </View>

      <View style={{ height: 12 }} />

      {manageable.length === 0 ? (
        <Card style={{ alignItems: 'center', paddingVertical: 24 }}>
          <Icon name={showHidden ? 'eyeOff' : 'search'} size={26} color={colors.textMuted} />
          <Text style={{ fontFamily: fonts.semibold, fontSize: 14.5, color: colors.text, marginTop: 10 }}>
            {query.trim()
              ? 'No tokens match your search'
              : showHidden
                ? 'No hidden tokens'
                : 'No visible tokens to show'}
          </Text>
          <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted, marginTop: 6, textAlign: 'center', lineHeight: 18 }}>
            {showHidden
              ? 'Tokens you hide from the dashboard appear here, ready to restore.'
              : 'Import a BEP-20 contract above, or search for another token.'}
          </Text>
        </Card>
      ) : (
        manageable.map(t => {
          const key = keyOf(t);
          const bal = data.balanceOf(t);
          const isFav = favorite(t);
          const isHidden = hidden(t);
          return (
            <View key={key} style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Pressable
                onPress={() => nav.push('tokenDetail', { tokenKey: key })}
                style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}
                testID={`token-row-${t.symbol}`}
              >
                <TokenIcon token={t} size={38} />
                <View style={{ flex: 1, marginLeft: 11, marginRight: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={{ fontFamily: fonts.semibold, fontSize: 14.5, color: colors.text }} numberOfLines={1}>{t.symbol}</Text>
                    {!t.curated ? <Pill label="IMPORTED" tone="neutral" /> : null}
                  </View>
                  <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 2 }} numberOfLines={1}>
                    {t.name} · {t.decimals} decimals
                  </Text>
                  <Text style={{ fontFamily: fonts.medium, fontSize: 11.5, color: colors.textMuted, marginTop: 2 }} numberOfLines={1}>
                    {shortAddress(t.address, 5)} · {bal == null ? '—' : `${formatTokenBalance(bal, t.decimals, precisionFor(t))} ${t.symbol}`}
                  </Text>
                </View>
              </Pressable>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                <Pressable
                  onPress={() => toggleFavorite(key)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={isFav ? `Unpin ${t.symbol}` : `Pin ${t.symbol}`}
                  testID={`token-favorite-${t.symbol}`}
                  style={{ padding: 7 }}
                >
                  <Icon name="star" size={18} color={isFav ? colors.accent : colors.textMuted} fill={isFav ? colors.accent : 'none'} />
                </Pressable>
                <Pressable
                  onPress={() => {
                    toggleHidden(key);
                    showToast(isHidden ? `${t.symbol} shown on dashboard` : `${t.symbol} hidden from dashboard`);
                  }}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={isHidden ? `Show ${t.symbol}` : `Hide ${t.symbol}`}
                  testID={`token-hide-${t.symbol}`}
                  style={{ padding: 7 }}
                >
                  <Icon name={isHidden ? 'eye' : 'eyeOff'} size={18} color={isHidden ? colors.accent : colors.textMuted} />
                </Pressable>
                {custom(t) ? (
                  <Pressable
                    onPress={() => {
                      removeCustomToken(chain.chainId, t.address);
                      showToast(`${t.symbol} removed from your token list`);
                    }}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove imported token ${t.symbol}`}
                    testID={`token-remove-${t.symbol}`}
                    style={{ padding: 7 }}
                  >
                    <Icon name="trash" size={17} color={colors.danger} />
                  </Pressable>
                ) : null}
              </View>
            </View>
          );
        })
      )}

      <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 12, lineHeight: 18 }}>
        Pinned tokens are sorted to the top of the dashboard. Hiding only affects this device&apos;s dashboard — balances stay on-chain. Curated tokens cannot be removed, only hidden. Display precision is changed from each token&apos;s detail screen.
      </Text>

      <QrScannerModal
        visible={scanOpen}
        onClose={() => setScanOpen(false)}
        onScanned={handleScan}
        title="Scan token contract"
      />
    </Screen>
  );
}

function FoundRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
      <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted }}>{label}</Text>
      <Text
        selectable={mono}
        style={{
          fontFamily: mono ? fonts.medium : fonts.semibold,
          fontSize: 12.5,
          color: colors.textSecondary,
          flex: 1,
          textAlign: 'right',
        }}
        numberOfLines={mono ? 1 : undefined}
        ellipsizeMode="middle"
      >
        {value}
      </Text>
    </View>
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
  foundCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 14,
    marginTop: 14,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 9,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.xl,
    borderWidth: 1,
    paddingVertical: 10,
    paddingLeft: 11,
    paddingRight: 5,
    marginBottom: 8,
  },
});
