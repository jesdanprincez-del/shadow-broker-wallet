import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { useTheme } from '../state/ThemeProvider';
import { useSettings } from '../state/SettingsContext';
import { useWallet } from '../state/WalletContext';
import { useChainData } from '../state/ChainDataContext';
import { useActivity } from '../state/ActivityContext';
import { useNavigation } from '../state/NavigationContext';
import { useToast } from '../state/ToastContext';
import {
  Button,
  Card,
  Header,
  Input,
  KeyValueRow,
  Note,
  Pill,
  Screen,
  SheetModal,
} from '../components/ui';
import { TokenIcon } from '../components/TokenIcon';
import { Icon } from '../components/Icon';
import { NetworkBadge, TestnetRibbon } from '../components/NetworkBadge';
import { QrScannerModal } from '../components/QrScannerModal';
import { fonts, radius } from '../theme';
import { keyOf, type Token } from '../core/tokens';
import {
  formatFiat,
  formatGwei,
  formatTokenAmount,
  formatTokenBalance,
  rawToDecimalString,
  validateAmountInput,
} from '../core/precision';
import { shortAddress, validateAddress, extractAddressFromQr, sameAddress } from '../core/validation';
import { MAX_GAS_SLIPPAGE_BUFFER_BPS } from '../core/config';
import { getRpc, isNetworkError } from '../core/rpc';
import {
  describeTxError,
  erc20Interface,
  estimateGas,
  fetchGasPrice,
  signAndBroadcast,
  waitForReceipt,
  withGasBuffer,
} from '../core/evm';
import { VaultError } from '../core/vault';
import { txExplorerUrl } from '../core/chains';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

interface PreviewData {
  raw: bigint;
  to: string;
  callTo: string;
  data: string;
  value: bigint;
  gasPrice: bigint;
  gasLimit: bigint;
  fee: bigint;
}

interface SendResultState {
  hash: string;
  status: 'pending' | 'confirmed' | 'failed';
  fee?: bigint;
}

type Step = 'form' | 'preview' | 'result';

export function SendScreen({ params }: { params?: Record<string, unknown> }) {
  const { colors } = useTheme();
  const { tokens, currency, precisionFor } = useSettings();
  const wallet = useWallet();
  const data = useChainData();
  const activity = useActivity();
  const nav = useNavigation();
  const { showToast } = useToast();
  const chain = data.chain;
  const account = wallet.activeAccount;

  const defaultToken = useMemo(() => {
    const fromParam = typeof params?.tokenKey === 'string' ? tokens.find(t => keyOf(t) === params.tokenKey) : undefined;
    return fromParam ?? tokens.find(t => t.native) ?? tokens[0];
  }, [params, tokens]);

  const [tokenKey, setTokenKey] = useState<string>(defaultToken ? keyOf(defaultToken) : '');
  const [recipient, setRecipient] = useState<string>(typeof params?.recipient === 'string' ? params.recipient : '');
  const [amountText, setAmountText] = useState('');
  const [assetSheet, setAssetSheet] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [step, setStep] = useState<Step>('form');
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [result, setResult] = useState<SendResultState | null>(null);
  const mountedRef = useRef(true);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const token: Token = useMemo(() => tokens.find(t => keyOf(t) === tokenKey) ?? defaultToken ?? tokens[0], [tokens, tokenKey, defaultToken]);
  const key = token ? keyOf(token) : '';
  const balance = token ? data.balanceOf(token) : undefined;
  const nativeToken = useMemo(() => tokens.find(t => t.native), [tokens]);
  const nativeBalance = nativeToken ? data.balanceOf(nativeToken) : undefined;

  const recipientCheck = useMemo(() => (recipient.trim() ? validateAddress(recipient) : null), [recipient]);
  const recipientAddress = recipientCheck?.valid ? recipientCheck.normalized! : null;
  const isZero = recipientAddress === ZERO_ADDRESS;
  const isSelf = !!account && sameAddress(recipientAddress, account.address);
  const recipientError = recipient.trim()
    ? isZero
      ? 'The zero address cannot receive funds'
      : recipientCheck && !recipientCheck.valid
        ? recipientCheck.error ?? 'Invalid address'
        : null
    : null;

  const amountCheck = useMemo(() => {
    if (!token || !amountText.trim()) {
      return null;
    }
    if (balance == null) {
      return null;
    }
    return validateAmountInput(amountText, token.decimals, token.native ? balance : balance);
  }, [amountText, token, balance]);

  const amountRaw: bigint | null = amountCheck?.valid && amountCheck.raw != null ? amountCheck.raw : null;

  const fiatEstimate = useMemo(() => {
    if (!token || amountRaw == null || !data.fiatEnabled) {
      return null;
    }
    const price = data.pricesUsd[keyOf(token)];
    if (price == null || data.fiatRate == null) {
      return null;
    }
    return (Number(amountRaw) / 10 ** token.decimals) * price * data.fiatRate;
  }, [token, amountRaw, data.fiatEnabled, data.pricesUsd, data.fiatRate]);

  const feeToFiat = useCallback(
    (fee: bigint) => {
      if (!data.fiatEnabled || !nativeToken) {
        return null;
      }
      const price = data.pricesUsd[keyOf(nativeToken)];
      if (price == null || data.fiatRate == null) {
        return null;
      }
      return (Number(fee) / 1e18) * price * data.fiatRate;
    },
    [data.fiatEnabled, data.pricesUsd, data.fiatRate, nativeToken],
  );

  const canPreview =
    !!token &&
    !!account &&
    balance != null &&
    !!amountCheck?.valid &&
    !!recipientAddress &&
    !isZero &&
    !previewBusy;

  const setMax = async () => {
    if (!token || balance == null || !account) {
      return;
    }
    if (!token.native) {
      setAmountText(rawToDecimalString(balance, token.decimals));
      return;
    }
    try {
      const rpc = getRpc(chain.chainId);
      const gasPrice = await fetchGasPrice(rpc);
      const fee = withGasBuffer(21000n, MAX_GAS_SLIPPAGE_BUFFER_BPS) * gasPrice;
      if (balance <= fee) {
        showToast('Balance is too low to cover the network fee', 'danger');
        return;
      }
      setAmountText(rawToDecimalString(balance - fee, token.decimals));
    } catch (e) {
      showToast(describeTxError(e), 'danger');
    }
  };

  const handleScanned = (value: string) => {
    const addr = extractAddressFromQr(value);
    setScanOpen(false);
    if (addr) {
      setRecipient(addr);
      showToast('Recipient address scanned', 'success');
    } else {
      showToast('That QR code does not contain a valid BSC address', 'danger');
    }
  };

  const goPreview = async () => {
    if (!canPreview || !token || !account || amountRaw == null || !recipientAddress) {
      return;
    }
    setPreviewBusy(true);
    setPreviewError(null);
    try {
      const rpc = getRpc(chain.chainId);
      const dataHex = token.native ? '0x' : erc20Interface.encodeFunctionData('transfer', [recipientAddress, amountRaw]);
      const callTo = token.native ? recipientAddress : token.address;
      const value = token.native ? amountRaw : 0n;
      const [gasPrice, estimate] = await Promise.all([
        fetchGasPrice(rpc),
        estimateGas(rpc, { from: account.address, to: callTo, data: dataHex, value }),
      ]);
      if (estimate <= 0n) {
        throw new Error('Could not estimate the network fee for this transaction.');
      }
      const gasLimit = withGasBuffer(estimate, MAX_GAS_SLIPPAGE_BUFFER_BPS);
      const fee = gasLimit * gasPrice;

      if (token.native) {
        if (amountRaw + fee > balance!) {
          throw new Error(
            `Insufficient ${chain.nativeSymbol}. You need about ${formatTokenAmount(amountRaw + fee, 18, 8)} ${chain.nativeSymbol} including the network fee.`,
          );
        }
      } else {
        if (amountRaw > balance!) {
          throw new Error(`Insufficient ${token.symbol} balance.`);
        }
        if (nativeBalance == null || nativeBalance < fee) {
          throw new Error(
            `Insufficient ${chain.nativeSymbol} to pay the network fee (about ${formatTokenAmount(fee, 18, 8)} ${chain.nativeSymbol}).`,
          );
        }
      }

      setPreview({ raw: amountRaw, to: recipientAddress, callTo, data: dataHex, value, gasPrice, gasLimit, fee });
      setStep('preview');
    } catch (e) {
      if (isNetworkError(e)) {
        setPreviewError('Network unavailable. Check your connection and try again. Nothing was signed or sent.');
      } else {
        setPreviewError(describeTxError(e));
      }
    } finally {
      setPreviewBusy(false);
    }
  };

  const trackReceipt = async (hash: string) => {
    try {
      const receipt = await waitForReceipt(getRpc(chain.chainId), hash, { timeoutMs: 75000, pollMs: 3000 });
      if (!receipt) {
        return;
      }
      activity.updateActivity(hash, {
        status: receipt.status,
        blockNumber: receipt.blockNumber,
        fee: receipt.fee.toString(),
      });
      if (mountedRef.current) {
        setResult(prev => (prev && prev.hash === hash ? { ...prev, status: receipt.status, fee: receipt.fee } : prev));
      }
      data.refresh();
    } catch {
      // ActivityContext keeps polling pending items.
    }
  };

  const confirmSend = async () => {
    if (!preview || !token || !account || sending) {
      return;
    }
    setSending(true);
    setSendError(null);
    try {
      const amountLabel = formatTokenAmount(preview.raw, token.decimals, precisionFor(token) ?? Math.min(token.decimals, 8));
      const privateKey = await wallet.authorizePrivateKey(account.id, `Send ${amountLabel} ${token.symbol} on ${chain.shortName}`);
      const rpc = getRpc(chain.chainId);
      const res = await signAndBroadcast(rpc, privateKey, chain.chainId, {
        to: preview.callTo,
        data: preview.data,
        value: preview.value,
        gasLimit: preview.gasLimit,
        gasPrice: preview.gasPrice,
      });
      activity.addActivity({
        hash: res.hash,
        chainId: chain.chainId,
        from: account.address,
        to: preview.to,
        type: 'send',
        symbol: token.symbol,
        amount: preview.raw.toString(),
        decimals: token.decimals,
        nonce: res.nonce,
      });
      setResult({ hash: res.hash, status: 'pending' });
      setStep('result');
      data.refresh();
      trackReceipt(res.hash);
    } catch (e) {
      if (e instanceof VaultError && e.code === 'CANCELLED') {
        setSendError(null);
      } else if (isNetworkError(e)) {
        setSendError('Network unavailable while broadcasting. Nothing was sent. Check your connection and try again.');
      } else {
        setSendError(describeTxError(e));
      }
    } finally {
      setSending(false);
    }
  };

  /* ── Result step ─────────────────────────────────────────────────────── */
  if (step === 'result' && result && token) {
    const statusColor = result.status === 'confirmed' ? colors.success : result.status === 'failed' ? colors.danger : colors.warning;
    const statusIcon = result.status === 'confirmed' ? 'checkCircle' : result.status === 'failed' ? 'xCircle' : 'clock';
    const statusTitle = result.status === 'confirmed' ? 'Transaction confirmed' : result.status === 'failed' ? 'Transaction failed' : 'Transaction submitted';
    const statusText =
      result.status === 'confirmed'
        ? 'The transfer is confirmed on-chain.'
        : result.status === 'failed'
          ? 'The transaction was included in a block but reverted. The network fee was still charged.'
          : 'Waiting for the network to confirm. You can leave this screen — Activity keeps checking automatically.';
    return (
      <Screen scroll>
        <Header title="Send" subtitle={chain.shortName} />
        <View style={{ alignItems: 'center', paddingTop: 18 }}>
          <View style={[styles.resultIcon, { backgroundColor: statusColor + '22', borderColor: statusColor }]}>
            <Icon name={statusIcon} size={34} color={statusColor} />
          </View>
          <Text style={{ fontFamily: fonts.display, fontSize: 22, color: colors.text, marginTop: 16, textAlign: 'center' }} testID="send-result-title">
            {statusTitle}
          </Text>
          <Text style={{ fontFamily: fonts.regular, fontSize: 13.5, color: colors.textSecondary, marginTop: 8, textAlign: 'center', lineHeight: 20, maxWidth: 310 }}>
            {statusText}
          </Text>
        </View>

        <Card style={{ marginTop: 20 }}>
          <KeyValueRow label="Amount" value={`${formatTokenAmount(preview?.raw ?? 0n, token.decimals, precisionFor(token) ?? Math.min(token.decimals, 8))} ${token.symbol}`} bold />
          <KeyValueRow label="To" value={preview?.to ?? ''} mono />
          <KeyValueRow label="Network" value={`${chain.name} (${chain.chainId})`} />
          <KeyValueRow
            label="Network fee"
            value={
              result.fee != null
                ? `${formatTokenAmount(result.fee, 18, 8)} ${chain.nativeSymbol}`
                : preview
                  ? `≤ ${formatTokenAmount(preview.fee, 18, 8)} ${chain.nativeSymbol}`
                  : '—'
            }
          />
          <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 8 }} />
          <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, letterSpacing: 0.6, marginBottom: 4 }}>TRANSACTION HASH</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text selectable style={{ flex: 1, fontFamily: fonts.medium, fontSize: 12.5, color: colors.text }} testID="send-tx-hash">
              {result.hash}
            </Text>
            <Pressable
              onPress={() => {
                Clipboard.setString(result.hash);
                showToast('Transaction hash copied', 'success');
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Copy transaction hash"
              style={[styles.iconChip, { backgroundColor: colors.surfaceAlt }]}
            >
              <Icon name="copy" size={16} color={colors.accent} />
            </Pressable>
          </View>
        </Card>

        <View style={{ marginTop: 14 }}>
          <Note tone={result.status === 'failed' ? 'danger' : result.status === 'confirmed' ? 'success' : 'warning'} icon={result.status === 'failed' ? 'warning' : 'shieldCheck'}>
            {result.status === 'pending'
              ? 'This transaction is pending. Never resend it with the same nonce from another wallet. If it stays pending, wait for Activity to update.'
              : result.status === 'failed'
                ? 'The transfer did not complete. Check the explorer for the revert reason. Your token balance is unchanged apart from the network fee.'
                : 'The recipient can now see the funds in their wallet. Verify on BscScan using the link below.'}
          </Note>
        </View>

        <View style={{ height: 16 }} />
        <Button
          title="View on explorer"
          icon="external"
          variant="secondary"
          onPress={() => Linking.openURL(txExplorerUrl(chain, result.hash)).catch(() => showToast('Could not open the browser', 'danger'))}
        />
        <View style={{ height: 10 }} />
        <Button
          title="Done"
          onPress={() => nav.popToRoot()}
          testID="send-done"
        />
        <Pressable
          onPress={() => {
            nav.setTab('activity');
          }}
          style={{ alignItems: 'center', paddingVertical: 14 }}
        >
          <Text style={{ fontFamily: fonts.medium, fontSize: 13.5, color: colors.accent }}>View activity</Text>
        </Pressable>
      </Screen>
    );
  }

  /* ── Preview step ────────────────────────────────────────────────────── */
  if (step === 'preview' && preview && token) {
    const feeFiat = feeToFiat(preview.fee);
    const totalNative = token.native ? preview.raw + preview.fee : preview.fee;
    return (
      <Screen scroll>
        <Header title="Review transaction" subtitle="Verify every detail before confirming" onBack={() => !sending && setStep('form')} right={<NetworkBadge />} />
        <View style={{ height: 4 }} />
        <TestnetRibbon />

        <Card tone="accent">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <TokenIcon token={token} size={46} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted }}>You are sending</Text>
              <Text style={{ fontFamily: fonts.display, fontSize: 24, color: colors.text, marginTop: 2 }} testID="preview-amount">
                {formatTokenAmount(preview.raw, token.decimals, precisionFor(token) ?? Math.min(token.decimals, 8))} {token.symbol}
              </Text>
              {fiatEstimate != null ? (
                <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textSecondary, marginTop: 3 }}>
                  ≈ {formatFiat(fiatEstimate, currency)}
                </Text>
              ) : null}
            </View>
          </View>
        </Card>

        <Card style={{ marginTop: 12 }}>
          <KeyValueRow label="From" value={`${account?.label ?? 'Account'} · ${shortAddress(account?.address ?? '', 6)}`} />
          <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 4 }} />
          <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, letterSpacing: 0.6, marginTop: 6 }}>TO ADDRESS</Text>
          <Text selectable style={{ fontFamily: fonts.medium, fontSize: 14, color: colors.text, marginTop: 4, lineHeight: 20 }} testID="preview-to">
            {preview.to}
          </Text>
          {isSelf ? (
            <View style={{ marginTop: 8 }}>
              <Pill label="THIS IS YOUR OWN ADDRESS" tone="warning" icon="warning" />
            </View>
          ) : null}
        </Card>

        <Card style={{ marginTop: 12 }}>
          <KeyValueRow label="Network" value={`${chain.name} (${chain.chainId})`} />
          <KeyValueRow label="Asset" value={token.native ? `${chain.nativeName} (native)` : `${token.name} · BEP-20`} />
          <KeyValueRow label="Contract" value={token.native ? 'Native coin' : token.address} mono />
          <KeyValueRow label="Gas price" value={`${formatGwei(preview.gasPrice, 3)} gwei`} />
          <KeyValueRow label="Gas limit" value={preview.gasLimit.toString()} mono />
          <KeyValueRow
            label="Network fee (max)"
            value={`${formatTokenAmount(preview.fee, 18, 8)} ${chain.nativeSymbol}${feeFiat != null ? ` · ${formatFiat(feeFiat, currency)}` : ''}`}
            bold
          />
          <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 6 }} />
          <KeyValueRow
            label="Total debit"
            value={
              token.native
                ? `−${formatTokenAmount(totalNative, 18, 8)} ${chain.nativeSymbol}`
                : `−${formatTokenAmount(preview.raw, token.decimals, precisionFor(token) ?? Math.min(token.decimals, 8))} ${token.symbol}  +  ${formatTokenAmount(preview.fee, 18, 8)} ${chain.nativeSymbol} fee`
            }
            bold
          />
        </Card>

        {isSelf ? (
          <View style={{ marginTop: 12 }}>
            <Note tone="warning" icon="warning">
              The recipient is the same address you are sending from. The transfer will still pay a network fee and you will effectively only lose the fee.
            </Note>
          </View>
        ) : null}

        <View style={{ marginTop: 12 }}>
          <Note tone="info" icon="lock">
            You will confirm with {wallet.unlockMode === 'pin' ? 'your app PIN' : 'biometric or device authentication'} before the transaction is signed locally and broadcast. Display precision settings never change the exact on-chain amount.
          </Note>
        </View>

        {sendError ? (
          <View style={{ marginTop: 12 }}>
            <Note tone="danger" icon="warning">{sendError}</Note>
          </View>
        ) : null}

        <View style={{ height: 18 }} />
        <Button
          title={sending ? 'Signing and broadcasting…' : 'Confirm & send'}
          icon="send"
          onPress={confirmSend}
          loading={sending}
          testID="confirm-send"
        />
        <View style={{ height: 8 }} />
        <Button title="Edit transaction" variant="ghost" onPress={() => setStep('form')} disabled={sending} />
      </Screen>
    );
  }

  /* ── Form step ───────────────────────────────────────────────────────── */
  const formattedBalance = token && balance != null ? formatTokenBalance(balance, token.decimals, precisionFor(token)) : balance == null ? '—' : '';
  const errorForAmount = amountText.trim() && amountCheck && !amountCheck.valid ? amountCheck.error ?? 'Invalid amount' : null;

  return (
    <Screen scroll>
      <Header title="Send" subtitle={chain.name} onBack={nav.pop} right={<NetworkBadge />} />
      <View style={{ height: 4 }} />
      <TestnetRibbon />

      {/* Asset selector */}
      <Text style={[styles.label, { color: colors.textSecondary }]}>ASSET</Text>
      <Pressable
        onPress={() => setAssetSheet(true)}
        testID="send-asset-selector"
        style={({ pressed }) => [styles.assetSelector, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.82 : 1 }]}
      >
        {token ? <TokenIcon token={token} size={40} /> : null}
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 15.5, color: colors.text }}>{token?.symbol ?? 'Select asset'}</Text>
          <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 2 }} numberOfLines={1}>
            {token?.name ?? ''}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', marginRight: 8 }}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: colors.text }}>{formattedBalance}</Text>
          <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, marginTop: 2 }}>
            {data.status === 'loading' && balance == null ? 'Loading…' : 'Available'}
          </Text>
        </View>
        <Icon name="chevronDown" size={18} color={colors.textMuted} />
      </Pressable>

      <View style={{ height: 16 }} />

      {/* Recipient */}
      <Input
        label="Recipient address"
        testID="send-recipient"
        value={recipient}
        onChangeText={setRecipient}
        placeholder="0x…"
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        multiline
        inputStyle={{ fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 21 }}
        error={recipientError}
        hint={
          recipientAddress && !isZero
            ? isSelf
              ? 'This is your own address'
              : 'Valid BNB Smart Chain address'
            : 'Paste or scan a 0x address. Never send to a contract or exchange deposit address you have not verified.'
        }
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            <Pressable
              onPress={async () => {
                try {
                  const text = await Clipboard.getString();
                  if (text && text.trim()) {
                    const extracted = extractAddressFromQr(text);
                    setRecipient(extracted ?? text.trim());
                  } else {
                    showToast('Clipboard is empty', 'danger');
                  }
                } catch {
                  showToast('Could not read the clipboard', 'danger');
                }
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Paste recipient address"
              testID="send-paste"
              style={{ padding: 8 }}
            >
              <Icon name="copy" size={18} color={colors.accent} />
            </Pressable>
            <Pressable
              onPress={() => setScanOpen(true)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Scan recipient QR code"
              testID="send-scan"
              style={{ padding: 8 }}
            >
              <Icon name="scan" size={19} color={colors.accent} />
            </Pressable>
          </View>
        }
      />

      <View style={{ height: 16 }} />

      {/* Amount */}
      <Input
        label="Amount"
        testID="send-amount"
        value={amountText}
        onChangeText={t => {
          const cleaned = t.replace(',', '.').replace(/[^0-9.]/g, '');
          setAmountText(cleaned);
        }}
        placeholder="0.0"
        keyboardType="decimal-pad"
        inputStyle={{ fontFamily: fonts.display, fontSize: 22, paddingVertical: 12 }}
        error={errorForAmount}
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 4 }}>
            <Text style={{ fontFamily: fonts.semibold, fontSize: 13.5, color: colors.textSecondary }}>{token?.symbol}</Text>
            <Pressable
              onPress={setMax}
              accessibilityRole="button"
              accessibilityLabel="Use maximum amount"
              testID="send-max"
              style={({ pressed }) => [
                styles.maxBtn,
                { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder, opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Text style={{ fontFamily: fonts.bold, fontSize: 11.5, color: colors.accent, letterSpacing: 0.4 }}>MAX</Text>
            </Pressable>
          </View>
        }
        hint={
          token && balance != null
            ? `Available: ${formattedBalance} ${token.symbol}${token.native ? ' (keep some for the network fee)' : ''}`
            : undefined
        }
      />

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, paddingHorizontal: 2 }}>
        <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted }}>
          {amountRaw != null ? `Exact: ${rawToDecimalString(amountRaw, token?.decimals ?? 18)} ${token?.symbol ?? ''}` : ' '}
        </Text>
        {fiatEstimate != null ? (
          <Text style={{ fontFamily: fonts.medium, fontSize: 12.5, color: colors.textSecondary }}>≈ {formatFiat(fiatEstimate, currency)}</Text>
        ) : data.fiatEnabled && amountRaw != null ? (
          <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted }}>Fiat estimate unavailable</Text>
        ) : null}
      </View>

      {previewError ? (
        <View style={{ marginTop: 14 }}>
          <Note tone="danger" icon="warning">{previewError}</Note>
        </View>
      ) : null}

      {balance == null && data.status === 'error' ? (
        <View style={{ marginTop: 14 }}>
          <Note tone="warning" icon="globe">
            Balance data is unavailable right now. Pull to refresh on the dashboard or check your connection before sending.
          </Note>
        </View>
      ) : null}

      {!token?.native && balance != null && balance === 0n ? (
        <View style={{ marginTop: 14 }}>
          <Note tone="neutral" icon="info">You have no {token?.symbol} to send on {chain.shortName}.</Note>
        </View>
      ) : null}

      <View style={{ height: 20 }} />
      <Button
        title="Review transaction"
        icon="chevronRight"
        onPress={goPreview}
        loading={previewBusy}
        disabled={!canPreview}
        testID="send-review"
      />
      <View style={{ marginTop: 12 }}>
        <Note tone="neutral" icon="info">
          The network fee is estimated from the live chain before you confirm. You can still cancel after reviewing. Nothing is signed until you authenticate.
        </Note>
      </View>

      {/* Asset picker */}
      <SheetModal visible={assetSheet} onClose={() => setAssetSheet(false)} title="Select asset to send" testID="send-asset-sheet">
        {tokens.map(t => {
          const bal = data.balanceOf(t);
          const selected = keyOf(t) === key;
          return (
            <Pressable
              key={keyOf(t)}
              onPress={() => {
                setTokenKey(keyOf(t));
                setAssetSheet(false);
              }}
              style={[styles.assetOption, { backgroundColor: selected ? colors.accentSoft : colors.surface, borderColor: selected ? colors.accent : colors.border }]}
            >
              <TokenIcon token={t} size={38} />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={{ fontFamily: fonts.semibold, fontSize: 14.5, color: colors.text }}>{t.symbol}</Text>
                <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 2 }} numberOfLines={1}>{t.name}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ fontFamily: fonts.semibold, fontSize: 13.5, color: bal != null && bal > 0n ? colors.text : colors.textMuted }}>
                  {bal == null ? '—' : formatTokenBalance(bal, t.decimals, precisionFor(t))}
                </Text>
                {selected ? (
                  <Text style={{ fontFamily: fonts.medium, fontSize: 11, color: colors.accent, marginTop: 2 }}>Selected</Text>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </SheetModal>

      <QrScannerModal
        visible={scanOpen}
        onClose={() => setScanOpen(false)}
        onScanned={handleScanned}
        title="Scan recipient address"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  label: {
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    color: '#8C9BB0',
    letterSpacing: 0.4,
    marginBottom: 7,
    marginLeft: 2,
  },
  assetSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: 12,
  },
  assetOption: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 11,
    marginBottom: 8,
  },
  maxBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
  },
  iconChip: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultIcon: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
