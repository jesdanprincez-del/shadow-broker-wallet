import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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
  KeyValueRow,
  Note,
  Pill,
  SheetModal,
  ToggleRow,
} from '../components/ui';
import { TokenIcon } from '../components/TokenIcon';
import { Icon } from '../components/Icon';
import { NetworkBadge, TestnetRibbon } from '../components/NetworkBadge';
import { fonts, radius } from '../theme';
import { keyOf, type Token } from '../core/tokens';
import {
  formatFiat,
  formatTokenAmount,
  formatTokenBalance,
  rawToDecimalString,
  validateAmountInput,
} from '../core/precision';
import { shortAddress } from '../core/validation';
import { APPROVAL_GAS_BUFFER_BPS } from '../core/config';
import { getRpc, isNetworkError } from '../core/rpc';
import {
  describeTxError,
  estimateGas,
  fetchGasPrice,
  fetchNativeBalance,
  fetchTokenBalance,
  signAndBroadcast,
  waitForAllowance,
  waitForReceipt,
  withGasBuffer,
} from '../core/evm';
import {
  SwapUnavailableError,
  buildApprovalRequest,
  enforceReviewedMinOut,
  estimateSwapGas,
  getSwapQuoteForDex,
  getSwapQuotes,
  isExtremePriceImpact,
  isHighPriceImpact,
  type SwapQuote,
} from '../core/swap';
import { dexesForChain } from '../core/dexes';
import { VaultError } from '../core/vault';
import { txExplorerUrl } from '../core/chains';

type Side = 'in' | 'out';

interface GasInfo {
  gasPrice: bigint;
  swapGas: bigint;
  approveGas: bigint;
  swapGasExact: boolean;
  feeOnTransfer: boolean;
}

interface SwapResultState {
  hash: string;
  status: 'pending' | 'confirmed' | 'failed';
  fee?: bigint;
  amountIn: bigint;
  amountOut: bigint;
  symbolIn: string;
  symbolOut: string;
  decimalsIn: number;
  decimalsOut: number;
  minOut: bigint;
  dexName: string;
  routeSymbols: string[];
  feeOnTransfer: boolean;
}

const FALLBACK_SWAP_GAS = 300_000n;
const SLIPPAGE_PRESETS = [10, 50, 100, 300];

function formatPercentFromBps(bps: number): string {
  return `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : bps % 10 === 0 ? 1 : 2)}%`;
}

export function SwapScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const settings = useSettings();
  const { tokens, currency, precisionFor, updateSettings, settings: appSettings } = settings;
  const wallet = useWallet();
  const data = useChainData();
  const activity = useActivity();
  const nav = useNavigation();
  const { showToast } = useToast();
  const chain = data.chain;
  const account = wallet.activeAccount;
  const owner = account?.address ?? '';

  const nativeToken = useMemo(() => tokens.find(t => t.native), [tokens]);
  const availableDexes = useMemo(() => dexesForChain(chain.chainId), [chain.chainId]);

  // Switching network changes the verified DEX list; fall back to automatic best.
  useEffect(() => {
    setDexChoice('best');
  }, [chain.chainId]);
  const defaultOut = useMemo(() => {
    // Prefer a stablecoin on mainnet; on testnet prefer WBNB (the router's wrapped native).
    const preferred = tokens.find(t => !t.native && (t.symbol === 'USDT' || t.symbol === 'WBNB'));
    return preferred ?? tokens.find(t => !t.native) ?? nativeToken;
  }, [tokens, nativeToken]);

  const [tokenInKey, setTokenInKey] = useState<string>(nativeToken ? keyOf(nativeToken) : '');
  const [tokenOutKey, setTokenOutKey] = useState<string>(defaultOut ? keyOf(defaultOut) : '');
  const [amountText, setAmountText] = useState('');
  const [pickerFor, setPickerFor] = useState<Side | null>(null);
  const [customSlippageOpen, setCustomSlippageOpen] = useState(false);
  const [customSlippageText, setCustomSlippageText] = useState('');
  const [feeOnTransferMode, setFeeOnTransferMode] = useState(false);

  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [dexChoice, setDexChoice] = useState<string>('best');
  const [dexQuotes, setDexQuotes] = useState<SwapQuote[]>([]);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteUnavailable, setQuoteUnavailable] = useState(false);
  const [gas, setGas] = useState<GasInfo | null>(null);
  const [gasBusy, setGasBusy] = useState(false);
  const [gasError, setGasError] = useState<string | null>(null);

  const [reviewOpen, setReviewOpen] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [execStage, setExecStage] = useState<string>('');
  const [execError, setExecError] = useState<string | null>(null);
  const [result, setResult] = useState<SwapResultState | null>(null);

  const quoteSeq = useRef(0);
  const gasSeq = useRef(0);
  const lastSwapNonce = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const tokenIn = useMemo(() => tokens.find(t => keyOf(t) === tokenInKey) ?? nativeToken ?? tokens[0], [tokens, tokenInKey, nativeToken]);
  const tokenOut = useMemo(() => tokens.find(t => keyOf(t) === tokenOutKey) ?? defaultOut ?? tokens[0], [tokens, tokenOutKey, defaultOut]);
  const sameToken = !!tokenIn && !!tokenOut && tokenIn.address.toLowerCase() === tokenOut.address.toLowerCase();

  // Fee-on-transfer mode is a per-pair choice; do not carry it to a different token.
  useEffect(() => {
    setFeeOnTransferMode(false);
  }, [tokenInKey, tokenOutKey]);

  // Ensure selections stay valid if the token registry changes (custom token removed, network switch).
  useEffect(() => {
    if (tokenIn && keyOf(tokenIn) !== tokenInKey) {
      setTokenInKey(keyOf(tokenIn));
    }
    if (tokenOut && keyOf(tokenOut) !== tokenOutKey) {
      setTokenOutKey(keyOf(tokenOut));
    }
  }, [tokenIn, tokenOut, tokenInKey, tokenOutKey]);

  // Apply a token preselected from another screen (e.g. token detail → Swap).
  useEffect(() => {
    const req = nav.swapRequest;
    if (!req || req.nonce === lastSwapNonce.current) {
      return;
    }
    lastSwapNonce.current = req.nonce;
    setResult(null);
    setAmountText('');
    setQuote(null);
    setQuoteError(null);
    setQuoteUnavailable(false);
    if (req.tokenKey) {
      const picked = tokens.find(t => keyOf(t) === req.tokenKey);
      if (picked) {
        if (keyOf(picked) === tokenOutKey) {
          setTokenOutKey(tokenInKey || (nativeToken ? keyOf(nativeToken) : ''));
        }
        setTokenInKey(keyOf(picked));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav.swapRequest]);

  const balanceIn = tokenIn ? data.balanceOf(tokenIn) : undefined;
  const balanceOut = tokenOut ? data.balanceOf(tokenOut) : undefined;
  const nativeBalance = nativeToken ? data.balanceOf(nativeToken) : undefined;

  const amountCheck = useMemo(() => {
    if (!tokenIn || !amountText.trim()) {
      return null;
    }
    if (balanceIn == null) {
      return validateAmountInput(amountText, tokenIn.decimals, undefined);
    }
    return validateAmountInput(amountText, tokenIn.decimals, balanceIn);
  }, [amountText, tokenIn, balanceIn]);
  const amountIn: bigint | null = amountCheck?.valid && amountCheck.raw != null ? amountCheck.raw : null;

  const slippageBps = appSettings.slippageBps;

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

  /* ── Quote (debounced, across all verified DEX sources or one selected DEX) ── */
  useEffect(() => {
    const seq = ++quoteSeq.current;
    setQuote(null);
    setDexQuotes([]);
    setQuoteError(null);
    setQuoteUnavailable(false);
    setGas(null);
    setGasError(null);
    if (!tokenIn || !tokenOut || sameToken || amountIn == null || amountIn <= 0n || !owner) {
      setQuoting(false);
      return undefined;
    }
    setQuoting(true);
    const timer = setTimeout(async () => {
      try {
        const request = {
          rpc: getRpc(chain.chainId),
          chain,
          tokenIn,
          tokenOut,
          amountIn,
          owner,
          slippageBps,
        };
        const activeChoice = availableDexes.some(d => d.id === dexChoice) ? dexChoice : 'best';
        const quotes =
          activeChoice === 'best'
            ? await getSwapQuotes(request)
            : [await getSwapQuoteForDex(request, activeChoice)];
        if (seq !== quoteSeq.current) {
          return;
        }
        setDexQuotes(quotes);
        setQuote(quotes[0] ?? null);
        setQuoteError(null);
        setQuoteUnavailable(false);
      } catch (e) {
        if (seq !== quoteSeq.current) {
          return;
        }
        setQuote(null);
        setDexQuotes([]);
        if (e instanceof SwapUnavailableError) {
          setQuoteUnavailable(true);
          setQuoteError(e.message);
        } else if (isNetworkError(e)) {
          setQuoteError('Unable to reach BNB Smart Chain RPC endpoints. Check your connection and try again.');
        } else {
          setQuoteError(describeTxError(e));
        }
      } finally {
        if (seq === quoteSeq.current) {
          setQuoting(false);
        }
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [tokenIn, tokenOut, sameToken, amountIn, owner, chain, slippageBps, dexChoice, availableDexes]);

  /* ── Gas estimate for the quoted swap ──────────────────────────────── */
  useEffect(() => {
    const seq = ++gasSeq.current;
    setGas(null);
    setGasError(null);
    if (!quote || !owner) {
      setGasBusy(false);
      return;
    }
    setGasBusy(true);
    (async () => {
      try {
        const rpc = getRpc(chain.chainId);
        const gasPrice = await fetchGasPrice(rpc);
        let approveGas = 0n;
        if (quote.needsApproval && !tokenIn.native) {
          const approval = buildApprovalRequest(chain, tokenIn, quote.amountIn, quote.router);
          const estA = await estimateGas(rpc, { from: owner, to: approval.to, data: approval.data, value: 0n });
          approveGas = withGasBuffer(estA, APPROVAL_GAS_BUFFER_BPS);
        }
        let swapGas: bigint;
        let swapGasExact = true;
        let usedFeeOnTransfer = feeOnTransferMode;
        try {
          // Tries the standard swap method first, then the balance-checking
          // fee-on-transfer variant if the standard call reverts. The exact
          // calldata used for the estimate is reused at signing time.
          const estS = await estimateSwapGas(rpc, chain, quote, owner, {
            forceFeeOnTransfer: feeOnTransferMode,
          });
          swapGas = estS.gas;
          usedFeeOnTransfer = estS.feeOnTransfer;
        } catch (e) {
          if (!quote.needsApproval) {
            throw e;
          }
          // A swap cannot be simulated before the allowance exists. Show a conservative
          // cap now and re-estimate for real once the approval is confirmed.
          swapGas = FALLBACK_SWAP_GAS;
          swapGasExact = false;
        }
        if (seq !== gasSeq.current) {
          return;
        }
        setGas({ gasPrice, swapGas, approveGas, swapGasExact, feeOnTransfer: usedFeeOnTransfer });
        setGasError(null);
      } catch (e) {
        if (seq !== gasSeq.current) {
          return;
        }
        setGas(null);
        if (isNetworkError(e)) {
          setGasError('Unable to estimate the network fee while offline.');
        } else {
          setGasError(describeTxError(e));
        }
      } finally {
        if (seq === gasSeq.current) {
          setGasBusy(false);
        }
      }
    })();
  }, [quote, owner, chain, tokenIn, feeOnTransferMode]);

  useEffect(() => {
    setGas(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chain.chainId]);

  const totalFee = useMemo(() => {
    if (!gas) {
      return null;
    }
    const units = gas.swapGas + (quote?.needsApproval ? gas.approveGas : 0n);
    return units * gas.gasPrice;
  }, [gas, quote]);

  const balanceProblem = useMemo(() => {
    if (!tokenIn || amountIn == null) {
      return null;
    }
    if (balanceIn == null) {
      return 'Your balance is not available yet. Check your connection.';
    }
    if (totalFee == null) {
      return null;
    }
    if (tokenIn.native) {
      if (amountIn + totalFee > balanceIn) {
        return `Insufficient ${tokenIn.symbol} to cover the amount plus the network fee (${formatTokenAmount(totalFee, 18, 8)} ${chain.nativeSymbol}).`;
      }
    } else {
      if (amountIn > balanceIn) {
        return `Insufficient ${tokenIn.symbol} balance.`;
      }
      if (nativeBalance == null || nativeBalance < totalFee) {
        return `Insufficient ${chain.nativeSymbol} to pay the network fee (${formatTokenAmount(totalFee, 18, 8)} ${chain.nativeSymbol}).`;
      }
    }
    return null;
  }, [tokenIn, amountIn, balanceIn, nativeBalance, totalFee, chain.nativeSymbol]);

  const impactBps = quote?.priceImpactBps ?? 0;
  const extremeImpact = quote != null && isExtremePriceImpact(impactBps);
  const highImpact = quote != null && isHighPriceImpact(impactBps);

  const rateDisplay = useMemo(() => {
    if (!quote || !tokenIn || !tokenOut) {
      return null;
    }
    try {
      const scaled = (quote.amountOut * 10n ** BigInt(tokenIn.decimals)) / quote.amountIn;
      const formatted = formatTokenAmount(scaled, tokenOut.decimals, Math.min(tokenOut.decimals, 8));
      return `1 ${tokenIn.symbol} ≈ ${formatted} ${tokenOut.symbol}`;
    } catch {
      return null;
    }
  }, [quote, tokenIn, tokenOut]);

  const canReview =
    !!quote &&
    !!gas &&
    !quoting &&
    !gasBusy &&
    !gasError &&
    !quoteError &&
    !balanceProblem &&
    !extremeImpact &&
    !sameToken &&
    amountIn != null &&
    amountIn > 0n;

  const resetQuoteState = () => {
    setQuote(null);
    setDexQuotes([]);
    setQuoteError(null);
    setQuoteUnavailable(false);
    setGas(null);
    setGasError(null);
  };

  const selectDex = (id: string) => {
    if (id === dexChoice) {
      return;
    }
    resetQuoteState();
    setDexChoice(id);
  };

  const handlePick = (side: Side, picked: Token) => {
    const pickedKey = keyOf(picked);
    if (side === 'in') {
      if (pickedKey === tokenOutKey) {
        setTokenOutKey(tokenInKey);
      }
      setTokenInKey(pickedKey);
    } else {
      if (pickedKey === tokenInKey) {
        setTokenInKey(tokenOutKey);
      }
      setTokenOutKey(pickedKey);
    }
    setPickerFor(null);
    resetQuoteState();
  };

  const flip = () => {
    if (!tokenIn || !tokenOut) {
      return;
    }
    const inKey = keyOf(tokenIn);
    const outKey = keyOf(tokenOut);
    setTokenInKey(outKey);
    setTokenOutKey(inKey);
    resetQuoteState();
  };

  const setMax = () => {
    if (!tokenIn || balanceIn == null) {
      return;
    }
    if (!tokenIn.native) {
      setAmountText(rawToDecimalString(balanceIn, tokenIn.decimals));
      return;
    }
    if (!gas || !quote) {
      showToast('Fee estimate is not ready yet', 'danger');
      return;
    }
    const reserve = gas.gasPrice * (gas.swapGas + (quote.needsApproval ? gas.approveGas : 0n) + 50_000n);
    if (balanceIn <= reserve) {
      showToast(`Not enough ${tokenIn.symbol} to cover the network fee`, 'danger');
      return;
    }
    setAmountText(rawToDecimalString(balanceIn - reserve, tokenIn.decimals));
  };

  const applySlippage = (bps: number) => {
    const clean = Math.max(1, Math.min(5000, Math.round(bps)));
    updateSettings({ slippageBps: clean });
  };

  const openCustomSlippage = () => {
    setCustomSlippageText(String(slippageBps / 100));
    setCustomSlippageOpen(true);
  };

  const saveCustomSlippage = () => {
    const value = parseFloat(customSlippageText.replace(',', '.'));
    if (!Number.isFinite(value) || value <= 0 || value > 50) {
      showToast('Enter a slippage between 0.01% and 50%', 'danger');
      return;
    }
    const bps = Math.round(value * 100);
    if (bps < 1) {
      showToast('Minimum slippage is 0.01%', 'danger');
      return;
    }
    applySlippage(bps);
    setCustomSlippageOpen(false);
  };

  /* ── Execution ─────────────────────────────────────────────────────── */

  const trackReceipt = async (hash: string) => {
    try {
      const receipt = await waitForReceipt(getRpc(chain.chainId), hash, { timeoutMs: 90000, pollMs: 3000 });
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
      // ActivityContext continues polling pending items.
    }
  };

  const executeSwap = async () => {
    if (!quote || !gas || !tokenIn || !tokenOut || !account || executing) {
      return;
    }
    setExecuting(true);
    setExecError(null);
    setExecStage('Preparing…');
    const rpc = getRpc(chain.chainId);
    let approvalCompleted = false;
    try {
      const refreshQuote = async (suffix: string) => {
        const q = await getSwapQuoteForDex(
          {
            rpc,
            chain,
            tokenIn,
            tokenOut,
            amountIn: quote.amountIn,
            owner: account.address,
            slippageBps,
            routePath: quote.path,
          },
          quote.dexId,
        );
        if (isExtremePriceImpact(q.priceImpactBps)) {
          throw new SwapUnavailableError(
            `Price impact is now ${(q.priceImpactBps / 100).toFixed(2)}%, above the 10% safety limit. Swap cancelled${suffix}.`,
          );
        }
        // Never accept less than the minimum output shown in the review sheet.
        return enforceReviewedMinOut(q, quote.minOut);
      };

      const checkSwapBalances = async (q: SwapQuote, gasLimit: bigint, gasPrice: bigint) => {
        const fee = gasLimit * gasPrice;
        const latestNative = await fetchNativeBalance(rpc, account.address);
        if (tokenIn.native) {
          if (q.amountIn + fee > latestNative) {
            throw new Error(`Insufficient ${chain.nativeSymbol} to cover the swap plus the network fee (${formatTokenAmount(fee, 18, 8)} ${chain.nativeSymbol}).`);
          }
          return;
        }
        const latestToken = await fetchTokenBalance(rpc, account.address, tokenIn);
        if (latestToken < q.amountIn) {
          throw new Error(`Insufficient ${tokenIn.symbol} balance.`);
        }
        if (latestNative < fee) {
          throw new Error(`Insufficient ${chain.nativeSymbol} to pay the network fee (${formatTokenAmount(fee, 18, 8)} ${chain.nativeSymbol}).`);
        }
      };

      /* 1 — refresh the quote so amounts, reserves and impact are current */
      setExecStage('Refreshing quote…');
      // Lock the execution to the DEX and path that produced the reviewed quote
      // so the approval spender and swap router can never diverge between steps.
      let fresh = await refreshQuote('');

      /* 2 — ERC-20 approval (exact amount, never unlimited) */
      if (fresh.needsApproval) {
        if (tokenIn.native) {
          throw new Error('Native coin cannot require approval');
        }
        const approval = buildApprovalRequest(chain, tokenIn, fresh.amountIn, fresh.router);
        setExecStage('Estimating approval fee…');
        const approveEst = await estimateGas(rpc, { from: account.address, to: approval.to, data: approval.data, value: 0n });
        const approveLimit = withGasBuffer(approveEst, APPROVAL_GAS_BUFFER_BPS);
        const approveGasPrice = await fetchGasPrice(rpc);
        const approveFee = approveLimit * approveGasPrice;
        // Make sure the wallet can pay for the swap too before spending an
        // approval fee; otherwise the user pays for an approval they can't use.
        const reserveSwapGas = gas && gas.swapGasExact ? gas.swapGas : FALLBACK_SWAP_GAS;
        const approvalAndSwapReserve = approveFee + reserveSwapGas * approveGasPrice;
        const nativeForApproval = await fetchNativeBalance(rpc, account.address);
        if (nativeForApproval < approvalAndSwapReserve) {
          throw new Error(
            `Insufficient ${chain.nativeSymbol} to cover the approval plus the swap network fee (about ${formatTokenAmount(approvalAndSwapReserve, 18, 8)} ${chain.nativeSymbol}). Add ${chain.nativeSymbol} before approving.`,
          );
        }
        setExecStage('Authenticate to approve…');
        const pkApprove = await wallet.authorizePrivateKey(
          account.id,
          `Approve ${tokenIn.symbol} for ${fresh.dexName}`,
        );
        setExecStage('Approve in your wallet…');
        const approvalRes = await signAndBroadcast(rpc, pkApprove, chain.chainId, {
          to: approval.to,
          data: approval.data,
          value: 0n,
          gasLimit: approveLimit,
          gasPrice: approveGasPrice,
        });
        activity.addActivity({
          hash: approvalRes.hash,
          chainId: chain.chainId,
          from: account.address,
          to: fresh.router,
          type: 'approve',
          symbol: tokenIn.symbol,
          amount: fresh.amountIn.toString(),
          decimals: tokenIn.decimals,
          nonce: approvalRes.nonce,
        });
        setExecStage('Waiting for approval confirmation…');
        const approvalReceipt = await waitForReceipt(rpc, approvalRes.hash, { timeoutMs: 90000, pollMs: 3000 });
        if (!approvalReceipt) {
          throw new Error(
            `Approval transaction ${shortAddress(approvalRes.hash, 6)} is still pending. Track it in Activity; once it confirms, start the swap again.`,
          );
        }
        activity.updateActivity(approvalRes.hash, {
          status: approvalReceipt.status,
          blockNumber: approvalReceipt.blockNumber,
          fee: approvalReceipt.fee.toString(),
        });
        if (approvalReceipt.status !== 'confirmed') {
          throw new Error('The approval transaction failed on-chain. The swap was not submitted.');
        }
        approvalCompleted = true;

        /* 3 — wait until the allowance is visible, then re-quote */
        setExecStage('Verifying allowance…');
        // Public RPC nodes can lag a block behind; poll all endpoints so a
        // fresh approval is visible as soon as any node catches up.
        const allowanceVisible = await waitForAllowance(
          rpc,
          tokenIn.address,
          account.address,
          fresh.router,
          fresh.amountIn,
          { timeoutMs: 30000, pollMs: 1500 },
        );
        if (!allowanceVisible) {
          throw new Error(
            'The approval transaction confirmed, but the updated allowance is not visible yet on the public RPC endpoints. Wait a few seconds and tap Confirm swap again — no new approval is needed once the allowance appears.',
          );
        }
        setExecStage('Preparing swap…');
        fresh = await refreshQuote(' after approval');
        if (fresh.needsApproval) {
          throw new Error('Approval is confirmed but the allowance is not visible yet. Wait a few seconds and try again.');
        }
      }

      /* 4 — estimate the swap before asking for authentication */
      setExecStage('Estimating network fee…');
      let swapEstimate = await estimateSwapGas(rpc, chain, fresh, account.address, {
        forceFeeOnTransfer: feeOnTransferMode,
      });
      let swapGasPrice = await fetchGasPrice(rpc);
      await checkSwapBalances(fresh, swapEstimate.gas, swapGasPrice);

      setExecStage('Authenticate to swap…');
      const pkSwap = await wallet.authorizePrivateKey(
        account.id,
        `Swap ${tokenIn.symbol} for ${tokenOut.symbol} on ${fresh.dexName}`,
      );

      /* 5 — final preflight after authentication: re-quote the locked route,
         enforce the reviewed minimum, re-simulate exact calldata and re-check
         balances so a slow biometric prompt cannot sign a stale trade. */
      setExecStage('Final preflight…');
      fresh = await refreshQuote(' during final preflight');
      if (!tokenIn.native && fresh.needsApproval) {
        throw new Error('The token allowance is no longer sufficient. Refresh the quote and approve again.');
      }
      swapEstimate = await estimateSwapGas(rpc, chain, fresh, account.address, {
        forceFeeOnTransfer: feeOnTransferMode,
      });
      swapGasPrice = await fetchGasPrice(rpc);
      await checkSwapBalances(fresh, swapEstimate.gas, swapGasPrice);

      setExecStage('Swap in your wallet…');
      const swapAction = swapEstimate.request;
      const swapRes = await signAndBroadcast(rpc, pkSwap, chain.chainId, {
        to: swapAction.to,
        data: swapAction.data,
        value: swapAction.value,
        gasLimit: swapEstimate.gas,
        gasPrice: swapGasPrice,
      });
      activity.addActivity({
        hash: swapRes.hash,
        chainId: chain.chainId,
        from: account.address,
        to: account.address,
        type: 'swap',
        symbol: tokenIn.symbol,
        amount: fresh.amountIn.toString(),
        decimals: tokenIn.decimals,
        toSymbol: tokenOut.symbol,
        toAmount: fresh.amountOut.toString(),
        toDecimals: tokenOut.decimals,
        nonce: swapRes.nonce,
      });
      const swapSummary: SwapResultState = {
        hash: swapRes.hash,
        status: 'pending',
        amountIn: fresh.amountIn,
        amountOut: fresh.amountOut,
        minOut: fresh.minOut,
        symbolIn: tokenIn.symbol,
        symbolOut: tokenOut.symbol,
        decimalsIn: tokenIn.decimals,
        decimalsOut: tokenOut.decimals,
        dexName: fresh.dexName,
        routeSymbols: fresh.routeSymbols,
        feeOnTransfer: swapEstimate.feeOnTransfer,
      };
      setReviewOpen(false);
      setResult(swapSummary);
      setExecStage('');
      data.refresh();
      trackReceipt(swapRes.hash);
    } catch (e) {
      if (mountedRef.current) {
        if (e instanceof VaultError && e.code === 'CANCELLED') {
          setExecError(null);
        } else {
          const message =
            e instanceof SwapUnavailableError
              ? e.message
              : isNetworkError(e)
                ? 'Network unavailable. Nothing was signed or broadcast. Check your connection and try again.'
                : describeTxError(e);
          setExecError(approvalCompleted ? `Approval confirmed, but the swap failed: ${message} You can retry the swap without another approval.` : message);
        }
      }
    } finally {
      if (mountedRef.current) {
        setExecuting(false);
        setExecStage('');
      }
    }
  };

  /* ── Result view ───────────────────────────────────────────────────── */
  if (result) {
    const statusColor = result.status === 'confirmed' ? colors.success : result.status === 'failed' ? colors.danger : colors.warning;
    const statusIcon = result.status === 'confirmed' ? 'checkCircle' : result.status === 'failed' ? 'xCircle' : 'clock';
    const statusTitle = result.status === 'confirmed' ? 'Swap confirmed' : result.status === 'failed' ? 'Swap failed' : 'Swap submitted';
    const statusText =
      result.status === 'confirmed'
        ? 'The swap settled on-chain. Both balances have been refreshed.'
        : result.status === 'failed'
          ? 'The swap transaction reverted. The network fee was charged; the input token was not swapped.'
          : 'Waiting for the network to confirm. Activity keeps checking automatically — you can leave this screen.';
    const tail = () => nav.setTab('home');
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 36 }} showsVerticalScrollIndicator={false}>
          <Header title="Swap" subtitle={chain.shortName} onBack={() => setResult(null)} />
          <TestnetRibbon />
          <View style={{ alignItems: 'center', paddingTop: 16 }}>
            <View style={[styles.resultIcon, { backgroundColor: statusColor + '22', borderColor: statusColor }]}>
              <Icon name={statusIcon} size={34} color={statusColor} />
            </View>
            <Text style={{ fontFamily: fonts.display, fontSize: 22, color: colors.text, marginTop: 16, textAlign: 'center' }} testID="swap-result-title">
              {statusTitle}
            </Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 13.5, color: colors.textSecondary, marginTop: 8, textAlign: 'center', lineHeight: 20, maxWidth: 310 }}>
              {statusText}
            </Text>
          </View>

          <Card style={{ marginTop: 20 }}>
            <KeyValueRow label="You paid" value={`${formatTokenAmount(result.amountIn, result.decimalsIn, Math.min(result.decimalsIn, 8))} ${result.symbolIn}`} bold />
            <KeyValueRow label="You received (quoted)" value={`${formatTokenAmount(result.amountOut, result.decimalsOut, Math.min(result.decimalsOut, 8))} ${result.symbolOut}`} bold />
            <KeyValueRow label="Minimum received" value={`${formatTokenAmount(result.minOut, result.decimalsOut, Math.min(result.decimalsOut, 8))} ${result.symbolOut}`} />
            <KeyValueRow label="Swap source" value={result.dexName} />
            <KeyValueRow label="Route" value={result.routeSymbols.join(' → ')} />
            {result.feeOnTransfer ? (
              <KeyValueRow label="Swap method" value="Fee-on-transfer compatible" valueColor={colors.warning} />
            ) : null}
            <KeyValueRow label="Network" value={`${chain.name} (${chain.chainId})`} />
            <KeyValueRow label="Network fee" value={result.fee != null ? `${formatTokenAmount(result.fee, 18, 8)} ${chain.nativeSymbol}` : 'Pending'} />
            <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 8 }} />
            <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, letterSpacing: 0.6, marginBottom: 4 }}>TRANSACTION HASH</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text selectable style={{ flex: 1, fontFamily: fonts.medium, fontSize: 12.5, color: colors.text }} testID="swap-tx-hash">{result.hash}</Text>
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
            <Note tone={result.status === 'failed' ? 'danger' : result.status === 'confirmed' ? 'success' : 'warning'} icon="shieldCheck">
              {result.status === 'failed'
                ? 'The swap transaction reverted and the quoted output was not received. If an approval was confirmed separately, that exact allowance may still remain; check balances before retrying.'
                : result.status === 'confirmed'
                  ? 'The swap settled on-chain. Quoted output uses pool reserves at signing time; the minimum received amount was enforced on-chain by the router.'
                  : 'Quoted output is based on pool reserves at the time of signing. The minimum received amount is enforced on-chain by the router once the swap confirms.'}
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
            onPress={() => {
              setResult(null);
              setAmountText('');
              resetQuoteState();
              tail();
            }}
            testID="swap-done"
          />
          <Pressable onPress={() => nav.setTab('activity')} style={{ alignItems: 'center', paddingVertical: 14 }}>
            <Text style={{ fontFamily: fonts.medium, fontSize: 13.5, color: colors.accent }}>View activity</Text>
          </Pressable>
        </ScrollView>
      </View>
    );
  }

  const amountError = amountText.trim() && amountCheck && !amountCheck.valid ? amountCheck.error ?? 'Invalid amount' : null;
  const inBalanceDisplay = balanceIn == null ? '—' : formatTokenBalance(balanceIn, tokenIn.decimals, precisionFor(tokenIn));
  const outBalanceDisplay = balanceOut == null ? '—' : formatTokenBalance(balanceOut, tokenOut.decimals, precisionFor(tokenOut));

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 36 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Header title="Swap" subtitle="Multi-DEX · direct, 2-hop & 3-hop routes" right={<NetworkBadge />} />
        <TestnetRibbon />

        {/* You pay */}
        <View style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={styles.panelLabel}>YOU PAY</Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted }}>
              Balance: {inBalanceDisplay} {tokenIn?.symbol}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10, gap: 10 }}>
            <Pressable
              onPress={() => setPickerFor('in')}
              testID="swap-pick-in"
              style={[styles.tokenPill, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
            >
              {tokenIn ? <TokenIcon token={tokenIn} size={28} /> : null}
              <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: colors.text }}>{tokenIn?.symbol}</Text>
              <Icon name="chevronDown" size={15} color={colors.textMuted} />
            </Pressable>
            <TextInput
              value={amountText}
              onChangeText={t => setAmountText(t.replace(',', '.').replace(/[^0-9.]/g, ''))}
              placeholder="0.0"
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
              testID="swap-amount"
              style={{ flex: 1, fontFamily: fonts.display, fontSize: 26, color: colors.text, textAlign: 'right', paddingVertical: 4 }}
            />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
            <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, flex: 1 }}>
              {tokenIn && balanceIn != null ? `Available ${inBalanceDisplay} ${tokenIn.symbol}` : 'Loading balance…'}
            </Text>
            <Pressable
              onPress={setMax}
              accessibilityRole="button"
              accessibilityLabel="Use maximum amount"
              testID="swap-max"
              style={[styles.maxBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder }]}
            >
              <Text style={{ fontFamily: fonts.bold, fontSize: 11.5, color: colors.accent, letterSpacing: 0.4 }}>MAX</Text>
            </Pressable>
          </View>
          {amountError ? (
            <Text style={{ fontFamily: fonts.medium, fontSize: 12.5, color: colors.danger, marginTop: 8 }}>{amountError}</Text>
          ) : null}
        </View>

        {/* Flip */}
        <View style={{ alignItems: 'center', marginVertical: -12, zIndex: 2 }}>
          <Pressable
            onPress={flip}
            accessibilityRole="button"
            accessibilityLabel="Swap direction"
            testID="swap-flip"
            style={({ pressed }) => [
              styles.flipBtn,
              { backgroundColor: colors.surfaceHigh, borderColor: colors.borderStrong, opacity: pressed ? 0.75 : 1 },
            ]}
          >
            <Icon name="swap" size={19} color={colors.accent} />
          </Pressable>
        </View>

        {/* You receive */}
        <View style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={styles.panelLabel}>YOU RECEIVE</Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted }}>
              Balance: {outBalanceDisplay} {tokenOut?.symbol}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10, gap: 10 }}>
            <Pressable
              onPress={() => setPickerFor('out')}
              testID="swap-pick-out"
              style={[styles.tokenPill, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
            >
              {tokenOut ? <TokenIcon token={tokenOut} size={28} /> : null}
              <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: colors.text }}>{tokenOut?.symbol}</Text>
              <Icon name="chevronDown" size={15} color={colors.textMuted} />
            </Pressable>
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              {quoting ? (
                <Text style={{ fontFamily: fonts.display, fontSize: 22, color: colors.textMuted }}>…</Text>
              ) : (
                <Text style={{ fontFamily: fonts.display, fontSize: 26, color: quote ? colors.text : colors.textMuted }} numberOfLines={1} adjustsFontSizeToFit testID="swap-quote-out">
                  {quote && tokenOut ? formatTokenAmount(quote.amountOut, tokenOut.decimals, precisionFor(tokenOut) ?? Math.min(tokenOut.decimals, 8)) : '0.0'}
                </Text>
              )}
            </View>
          </View>
          <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 8 }} numberOfLines={1}>
            {rateDisplay ?? (sameToken ? 'Select two different tokens' : quoting ? 'Comparing verified DEX pools…' : 'Enter an amount to compare DEX quotes')}
          </Text>
        </View>

        {sameToken ? (
          <View style={{ marginTop: 12 }}>
            <Note tone="warning" icon="warning">Choose two different assets to swap.</Note>
          </View>
        ) : null}

        {/* Swap source selector */}
        {!sameToken && amountIn != null && amountIn > 0n ? (
          <View style={{ marginTop: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <Text style={styles.panelLabel}>SWAP SOURCE</Text>
              <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted }}>
                {dexChoice === 'best' ? `Best of ${availableDexes.length} verified DEXs` : 'Single verified DEX'}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Pressable
                onPress={() => selectDex('best')}
                testID="swap-dex-best"
                accessibilityRole="button"
                accessibilityState={{ selected: dexChoice === 'best' }}
                style={[
                  styles.sourceChip,
                  {
                    backgroundColor: dexChoice === 'best' ? colors.accentSoft : colors.surface,
                    borderColor: dexChoice === 'best' ? colors.accent : colors.border,
                  },
                ]}
              >
                <Text style={{ fontFamily: fonts.semibold, fontSize: 12.5, color: dexChoice === 'best' ? colors.accent : colors.textSecondary }}>
                  Best price
                </Text>
              </Pressable>
              {availableDexes.map(dex => {
                const active = dexChoice === dex.id;
                const found = dexQuotes.find(q => q.dexId === dex.id);
                return (
                  <Pressable
                    key={dex.id}
                    onPress={() => selectDex(dex.id)}
                    testID={`swap-dex-${dex.id}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[
                      styles.sourceChip,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.surface,
                        borderColor: active ? colors.accent : colors.border,
                      },
                    ]}
                  >
                    <Text style={{ fontFamily: fonts.semibold, fontSize: 12.5, color: active ? colors.accent : colors.textSecondary }}>
                      {dex.name.replace(' V2', '').replace(' BSC', '')}{found ? ' · quoted' : ''}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {quoting ? (
              <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, marginTop: 8 }}>
                Comparing live quotes across verified factories…
              </Text>
            ) : null}
          </View>
        ) : null}

        {quoteError ? (
          <View style={{ marginTop: 12 }}>
            <Note tone={quoteUnavailable ? 'warning' : 'danger'} icon={quoteUnavailable ? 'info' : 'warning'}>
              {quoteUnavailable ? `Swap unavailable: ${quoteError}` : quoteError}
            </Note>
          </View>
        ) : null}

        {quote && tokenIn && tokenOut ? (
          <Card style={{ marginTop: 12 }}>
            <KeyValueRow label="Route" value={quote.routeSymbols.join(' → ')} bold />
            {quote.hopCount > 1 ? (
              <KeyValueRow
                label="Route hops"
                value={`${quote.hopCount} pools · ${quote.hopPriceImpactsBps.map(bps => `${(bps / 100).toFixed(2)}%`).join(' + ')} impact`}
              />
            ) : null}
            <KeyValueRow label="Rate" value={rateDisplay ?? '—'} />
            <KeyValueRow
              label="Price impact"
              value={`${(impactBps / 100).toFixed(2)}%`}
              valueColor={extremeImpact ? colors.danger : highImpact ? colors.warning : colors.success}
              bold
            />
            <KeyValueRow
              label="Minimum received"
              value={`${formatTokenAmount(quote.minOut, tokenOut.decimals, Math.min(tokenOut.decimals, 8))} ${tokenOut.symbol}`}
            />
            <KeyValueRow label="Slippage tolerance" value={formatPercentFromBps(slippageBps)} />
            <KeyValueRow label="Pool fee (configured)" value={formatPercentFromBps(quote.protocolFeeBps)} />
            <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 6 }} />
            <KeyValueRow
              label="Network fee"
              value={
                gas
                  ? `${formatTokenAmount(totalFee ?? 0n, 18, 8)} ${chain.nativeSymbol}${quote.needsApproval ? ' (approval + swap)' : ''}${
                      feeToFiat(totalFee ?? 0n) != null ? ` · ${formatFiat(feeToFiat(totalFee ?? 0n), currency)}` : ''
                    }${gas.swapGasExact ? '' : ' · swap fee to be re-estimated'}`
                  : gasBusy
                    ? 'Estimating…'
                    : gasError
                      ? 'Unavailable'
                      : '—'
              }
            />
            <KeyValueRow label="DEX source" value={quote.dexName} valueColor={colors.accent} bold />
            <KeyValueRow label="Router" value={`${shortAddress(quote.router, 6)} · factory & WBNB verified on-chain`} valueColor={colors.textSecondary} />
            {gas?.feeOnTransfer || feeOnTransferMode ? (
              <KeyValueRow label="Swap method" value="Fee-on-transfer compatible" valueColor={colors.warning} />
            ) : null}
            {quote.needsApproval ? (
              <View style={{ flexDirection: 'row', marginTop: 8 }}>
                <Pill label="ONE-TIME APPROVAL REQUIRED" tone="info" icon="shield" />
              </View>
            ) : null}
          </Card>
        ) : null}

        {/* Slippage selector */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, marginBottom: 8 }}>
          <Text style={styles.panelLabel}>SLIPPAGE TOLERANCE</Text>
          <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted }}>Saved for future swaps</Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {SLIPPAGE_PRESETS.map(bps => {
            const active = slippageBps === bps;
            return (
              <Pressable
                key={bps}
                onPress={() => applySlippage(bps)}
                style={[
                  styles.chip,
                  { backgroundColor: active ? colors.accentSoft : colors.surface, borderColor: active ? colors.accent : colors.border },
                ]}
              >
                <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: active ? colors.accent : colors.textSecondary }}>
                  {formatPercentFromBps(bps)}
                </Text>
              </Pressable>
            );
          })}
          <Pressable
            onPress={openCustomSlippage}
            style={[
              styles.chip,
              {
                backgroundColor: !SLIPPAGE_PRESETS.includes(slippageBps) ? colors.accentSoft : colors.surface,
                borderColor: !SLIPPAGE_PRESETS.includes(slippageBps) ? colors.accent : colors.border,
              },
            ]}
          >
            <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: !SLIPPAGE_PRESETS.includes(slippageBps) ? colors.accent : colors.textSecondary }}>
              {!SLIPPAGE_PRESETS.includes(slippageBps) ? formatPercentFromBps(slippageBps) : 'Custom'}
            </Text>
          </Pressable>
        </View>
        {slippageBps > 100 ? (
          <View style={{ marginTop: 10 }}>
            <Note tone="warning" icon="warning">
              High slippage tolerance ({formatPercentFromBps(slippageBps)}). The trade can execute at a much worse price if the pool moves. Front-running risk increases.
            </Note>
          </View>
        ) : null}

        {/* Fee-on-transfer compatibility */}
        <View style={{ marginTop: 14 }}>
          <Card>
            <ToggleRow
              title="Fee-on-transfer token"
              subtitle="Use the router's balance-checking swap method for tokens that charge a transfer tax. If it is not enabled, the wallet tries the standard method first and falls back automatically when that simulation reverts."
              value={feeOnTransferMode}
              onValueChange={setFeeOnTransferMode}
              testID="swap-fot-toggle"
            />
            {feeOnTransferMode && slippageBps < 100 ? (
              <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.warning, marginTop: 4, lineHeight: 17 }}>
                Taxed tokens usually need 1%–3% slippage so the on-chain minimum is still met after the transfer fee. Raise slippage if the swap reverts.
              </Text>
            ) : null}
          </Card>
        </View>

        {highImpact ? (
          <View style={{ marginTop: 12 }}>
            <Note tone={extremeImpact ? 'danger' : 'warning'} icon="warning">
              {extremeImpact
                ? `Price impact is ${(impactBps / 100).toFixed(2)}% (10% or more). This trade would move the pool price drastically, so swapping is disabled. Try a much smaller amount.`
                : `High price impact (${(impactBps / 100).toFixed(2)}%). This trade moves the pool price significantly. Review the output and consider a smaller amount.`}
            </Note>
          </View>
        ) : null}

        {gas && gasError ? (
          <View style={{ marginTop: 12 }}>
            <Note tone="danger" icon="warning">Network fee estimate failed: {gasError}</Note>
          </View>
        ) : null}

        {balanceProblem ? (
          <View style={{ marginTop: 12 }}>
            <Note tone="danger" icon="warning">{balanceProblem}</Note>
          </View>
        ) : null}

        {!gas && gasError && !balanceProblem && quote ? (
          <View style={{ marginTop: 12 }}>
            <Note tone="warning" icon="warning">Could not estimate the network fee: {gasError}</Note>
          </View>
        ) : null}

        <View style={{ height: 18 }} />
        <Button
          title={quote?.needsApproval ? 'Review approval & swap' : 'Review swap'}
          icon="chevronRight"
          onPress={() => {
            setExecError(null);
            setReviewOpen(true);
          }}
          disabled={!canReview}
          testID="swap-review"
        />
        <View style={{ marginTop: 12 }}>
          <Note tone="neutral" icon="shieldCheck">
            Swaps route through the highest-output verified V2-compatible router on {chain.shortName} ({availableDexes.map(d => d.name).join(', ')}) using direct pairs, 2-hop routes through WBNB{chain.chainId === 56 ? ', USDT, USDC, BUSD, FDUSD, CAKE, BTCB and ETH' : ''}, and a 3-hop fallback through two hubs when no shorter route exists. Each router's factory() and WETH() are verified on-chain before use; quotes come from live pool reserves and the selected route is locked through approval and execution. Execution re-quotes and refuses to sign below the minimum output you reviewed, checks allowance across all RPC endpoints after approval, and runs a final re-quote, balance check and gas simulation after authentication so the exact calldata signed is the calldata that just passed simulation. If no verified pool route exists, or price impact is extreme, swapping is disabled. Low-liquidity pools can be highly volatile — check price impact.
          </Note>
        </View>
      </ScrollView>

      {/* Token picker */}
      <SheetModal
        visible={pickerFor != null}
        onClose={() => setPickerFor(null)}
        title={pickerFor === 'in' ? 'Select token to pay' : 'Select token to receive'}
        testID="swap-token-sheet"
      >
        {tokens.map(t => {
          const bal = data.balanceOf(t);
          const active = pickerFor === 'in' ? keyOf(t) === keyOf(tokenIn) : keyOf(t) === keyOf(tokenOut);
          return (
            <Pressable
              key={keyOf(t)}
              onPress={() => handlePick(pickerFor ?? 'in', t)}
              style={[
                styles.tokenOption,
                { backgroundColor: active ? colors.accentSoft : colors.surface, borderColor: active ? colors.accent : colors.border },
              ]}
            >
              <TokenIcon token={t} size={38} />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={{ fontFamily: fonts.semibold, fontSize: 14.5, color: colors.text }}>{t.symbol}</Text>
                <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 2 }} numberOfLines={1}>{t.name}</Text>
              </View>
              <Text style={{ fontFamily: fonts.semibold, fontSize: 13.5, color: colors.textSecondary }}>
                {bal == null ? '—' : formatTokenBalance(bal, t.decimals, precisionFor(t))}
              </Text>
            </Pressable>
          );
        })}
      </SheetModal>

      {/* Custom slippage */}
      <SheetModal
        visible={customSlippageOpen}
        onClose={() => setCustomSlippageOpen(false)}
        title="Custom slippage tolerance"
        footer={<Button title="Save slippage" onPress={saveCustomSlippage} testID="save-slippage" />}
      >
        <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.textSecondary, lineHeight: 19, marginBottom: 12 }}>
          Enter the maximum price movement you will accept, as a percentage (0.01% – 50%). Lower values protect against front-running but can make the swap fail if the pool moves.
        </Text>
        <View style={[styles.slippageInput, { backgroundColor: colors.inputBg, borderColor: colors.border }]}>
          <TextInput
            value={customSlippageText}
            onChangeText={t => setCustomSlippageText(t.replace(',', '.').replace(/[^0-9.]/g, ''))}
            keyboardType="decimal-pad"
            placeholder="0.5"
            placeholderTextColor={colors.textMuted}
            style={{ flex: 1, fontFamily: fonts.display, fontSize: 24, color: colors.text, paddingVertical: 10 }}
            autoFocus
            testID="custom-slippage-input"
          />
          <Text style={{ fontFamily: fonts.display, fontSize: 22, color: colors.textMuted }}>%</Text>
        </View>
        <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 10 }}>
          Current: {formatPercentFromBps(slippageBps)}. Any slippage above 1% is highlighted as risky.
        </Text>
      </SheetModal>

      {/* Review & confirm sheet */}
      <SheetModal
        visible={reviewOpen}
        onClose={() => !executing && setReviewOpen(false)}
        title="Confirm swap"
        testID="swap-review-sheet"
        footer={
          <>
            <Button
              title={executing ? execStage || 'Processing…' : quote?.needsApproval ? 'Confirm approval & swap' : 'Confirm swap'}
              icon="swap"
              onPress={executeSwap}
              loading={executing}
              disabled={executing || !quote || !gas}
              testID="swap-confirm"
            />
            {!executing ? (
              <Button title="Cancel" variant="ghost" size="md" onPress={() => setReviewOpen(false)} style={{ marginTop: 4 }} />
            ) : null}
          </>
        }
      >
        {quote && tokenIn && tokenOut ? (
          <>
            <View style={{ alignItems: 'center', paddingVertical: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <TokenIcon token={tokenIn} size={34} />
                <Text style={{ fontFamily: fonts.display, fontSize: 20, color: colors.text }}>
                  {formatTokenAmount(quote.amountIn, tokenIn.decimals, precisionFor(tokenIn) ?? Math.min(tokenIn.decimals, 8))} {tokenIn.symbol}
                </Text>
                <Icon name="chevronRight" size={18} color={colors.textMuted} />
                <TokenIcon token={tokenOut} size={34} />
                <Text style={{ fontFamily: fonts.display, fontSize: 20, color: colors.text }}>{tokenOut.symbol}</Text>
              </View>
              <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: colors.accent, marginTop: 10 }} testID="review-quote-out">
                ≈ {formatTokenAmount(quote.amountOut, tokenOut.decimals, Math.min(tokenOut.decimals, 8))} {tokenOut.symbol}
              </Text>
            </View>
            <View style={{ height: 12 }} />
            <KeyValueRow label="Network" value={`${chain.name} (${chain.chainId})`} />
            {quote.needsApproval ? (
              <KeyValueRow label="Step 1 · Approval" value={`Allow ${quote.dexName} router to spend exactly ${formatTokenAmount(quote.amountIn, tokenIn.decimals, Math.min(tokenIn.decimals, 8))} ${tokenIn.symbol}`} />
            ) : null}
            <KeyValueRow
              label={quote.needsApproval ? 'Step 2 · Swap' : 'Swap'}
              value={`${quote.dexName} router · ${shortAddress(quote.router, 6)}`}
            />
            <KeyValueRow label="Route" value={quote.routeSymbols.join(' → ')} />
            {gas?.feeOnTransfer || feeOnTransferMode ? (
              <KeyValueRow label="Swap method" value="Fee-on-transfer compatible" valueColor={colors.warning} />
            ) : null}
            <KeyValueRow label="Minimum received" value={`${formatTokenAmount(quote.minOut, tokenOut.decimals, Math.min(tokenOut.decimals, 8))} ${tokenOut.symbol}`} bold />
            <KeyValueRow label="Slippage tolerance" value={formatPercentFromBps(slippageBps)} />
            <KeyValueRow
              label="Price impact"
              value={`${(impactBps / 100).toFixed(2)}%`}
              valueColor={highImpact ? colors.warning : colors.success}
              bold
            />
            <KeyValueRow label="Pool fee (configured)" value={formatPercentFromBps(quote.protocolFeeBps)} />
            <KeyValueRow
              label="Network fee"
              value={
                gas
                  ? `≤ ${formatTokenAmount(totalFee ?? 0n, 18, 8)} ${chain.nativeSymbol}${quote.needsApproval ? ' (approval + swap)' : ''}`
                  : '—'
              }
            />
            {gas && !gas.swapGasExact ? (
              <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, marginTop: 4, lineHeight: 17 }}>
                Swap gas is re-estimated after the approval confirms. Unused gas limit is never charged.
              </Text>
            ) : null}
            <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, marginTop: 4, lineHeight: 17 }}>
              After you authenticate, the locked route is re-quoted and simulated once more with a fresh balance check. If the price moved below your reviewed minimum, nothing is signed.
            </Text>

            {highImpact ? (
              <View style={{ marginTop: 12 }}>
                <Note tone="warning" icon="warning">
                  High price impact: you will receive about {(impactBps / 100).toFixed(2)}% less than the pool mid-price because your order moves the pool.
                </Note>
              </View>
            ) : null}
            {quote.needsApproval ? (
              <View style={{ marginTop: 12 }}>
                <Note tone="info" icon="key">
                  Approval is required once per token. It grants the router an allowance for this exact amount only and is confirmed separately on-chain before the swap is signed. You will authenticate for each transaction.
                </Note>
              </View>
            ) : null}
            {execError ? (
              <View style={{ marginTop: 12 }}>
                <Note tone="danger" icon="warning">{execError}</Note>
              </View>
            ) : null}
            {executing ? (
              <View style={{ marginTop: 12 }}>
                <Note tone="warning" icon="clock">{execStage || 'Processing…'} Do not close the app.</Note>
              </View>
            ) : null}
          </>
        ) : null}
      </SheetModal>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: 14,
    paddingTop: 12,
  },
  panelLabel: { fontFamily: fonts.semibold, fontSize: 11.5, letterSpacing: 1.1, color: '#8C9BB0' },
  tokenPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingLeft: 7,
    paddingRight: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  maxBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 9, borderWidth: 1 },
  flipBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    flexGrow: 1,
    flexBasis: 56,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  sourceChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  tokenOption: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 11,
    marginBottom: 8,
  },
  slippageInput: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.lg,
    borderWidth: 1,
    paddingHorizontal: 14,
  },
  iconChip: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  resultIcon: { width: 76, height: 76, borderRadius: 38, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
