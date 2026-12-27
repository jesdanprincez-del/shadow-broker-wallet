import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import type { ChainId } from '../core/chains';
import { isSupportedChainId } from '../core/chains';
import { fetchReceipt } from '../core/evm';
import { PENDING_POLL_MS } from '../core/config';
import { STORAGE_KEYS, readJson, writeJson } from '../core/storage';
import { getRpc } from '../core/rpc';

export type ActivityType = 'send' | 'approve' | 'swap';
export type ActivityStatus = 'pending' | 'confirmed' | 'failed';

export interface ActivityItem {
  id: string;
  hash: string;
  chainId: ChainId;
  from: string;
  to: string;
  type: ActivityType;
  /** Symbol of the asset sent (or the input asset for swaps/approvals). */
  symbol: string;
  /** Exact integer base units as a decimal string. */
  amount: string;
  decimals: number;
  /** For swaps: output asset symbol, raw amount and decimals. */
  toSymbol?: string;
  toAmount?: string;
  toDecimals?: number;
  timestamp: number;
  status: ActivityStatus;
  blockNumber?: number;
  /** Actual network fee in wei (base units of the native coin), as a decimal string. */
  fee?: string;
  nonce?: number;
  /** Set when a pending transaction was replaced/failed at submission time. */
  note?: string;
}

type ActivityMap = Record<string, ActivityItem[]>;

export type NewActivity = Omit<ActivityItem, 'id' | 'status' | 'timestamp'> & {
  status?: ActivityStatus;
  timestamp?: number;
};

interface ActivityContextValue {
  loaded: boolean;
  addActivity: (item: NewActivity) => ActivityItem;
  updateActivity: (id: string, patch: Partial<ActivityItem>) => void;
  refreshPending: (chainId?: ChainId) => Promise<void>;
  activitiesFor: (chainId: ChainId, address: string) => ActivityItem[];
  pendingCount: (chainId: ChainId, address: string) => number;
  allActivities: ActivityItem[];
}

const ActivityContext = createContext<ActivityContextValue | null>(null);

function sortItems(items: ActivityItem[]): ActivityItem[] {
  return [...items].sort((a, b) => {
    if (a.status === 'pending' && b.status !== 'pending') {
      return -1;
    }
    if (b.status === 'pending' && a.status !== 'pending') {
      return 1;
    }
    return b.timestamp - a.timestamp;
  });
}

export function ActivityProvider({ children }: { children: React.ReactNode }) {
  const [byChain, setByChain] = useState<ActivityMap>({});
  const [loaded, setLoaded] = useState(false);
  const mapRef = useRef<ActivityMap>({});
  const refreshingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const stored = await readJson<ActivityMap>(STORAGE_KEYS.ACTIVITY, {});
      if (!cancelled) {
        const safe: ActivityMap = {};
        if (stored && typeof stored === 'object') {
          for (const [key, list] of Object.entries(stored)) {
            if (Array.isArray(list)) {
              safe[key] = list.filter(
                item => item && typeof item.hash === 'string' && isSupportedChainId(Number(item.chainId)),
              );
            }
          }
        }
        mapRef.current = safe;
        setByChain(safe);
        setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const persist = useCallback((next: ActivityMap) => {
    mapRef.current = next;
    setByChain(next);
    writeJson(STORAGE_KEYS.ACTIVITY, next).catch(() => undefined);
  }, []);

  const addActivity = useCallback(
    (input: NewActivity): ActivityItem => {
      const item: ActivityItem = {
        ...input,
        id: input.hash.toLowerCase(),
        timestamp: input.timestamp ?? Date.now(),
        status: input.status ?? 'pending',
      };
      const current = mapRef.current;
      const key = String(item.chainId);
      const list = current[key] ?? [];
      if (list.some(existing => existing.id === item.id)) {
        return list.find(existing => existing.id === item.id)!;
      }
      persist({ ...current, [key]: sortItems([item, ...list]) });
      return item;
    },
    [persist],
  );

  const updateActivity = useCallback(
    (id: string, patch: Partial<ActivityItem>) => {
      const current = mapRef.current;
      let changed = false;
      const next: ActivityMap = {};
      for (const [key, list] of Object.entries(current)) {
        const updated = list.map(item => {
          if (item.id === id.toLowerCase()) {
            changed = true;
            return { ...item, ...patch };
          }
          return item;
        });
        next[key] = sortItems(updated);
      }
      if (changed) {
        persist(next);
      }
    },
    [persist],
  );

  const refreshPending = useCallback(async (chainId?: ChainId) => {
    if (refreshingRef.current) {
      return;
    }
    refreshingRef.current = true;
    try {
      const snapshot = mapRef.current;
      const pending = Object.values(snapshot)
        .flat()
        .filter(item => item.status === 'pending' && (chainId == null || item.chainId === chainId));
      if (!pending.length) {
        return;
      }
      const updates = new Map<string, Partial<ActivityItem>>();
      for (const item of pending) {
        try {
          const receipt = await fetchReceipt(getRpc(item.chainId), item.hash);
          if (receipt) {
            updates.set(item.id, {
              status: receipt.status,
              blockNumber: receipt.blockNumber,
              fee: receipt.fee.toString(),
            });
          }
        } catch {
          // Network hiccup: keep pending and try again on the next poll.
        }
      }
      if (updates.size === 0) {
        return;
      }
      const current = mapRef.current;
      const next: ActivityMap = {};
      for (const [key, list] of Object.entries(current)) {
        next[key] = sortItems(
          list.map(item => (updates.has(item.id) ? { ...item, ...updates.get(item.id) } : item)),
        );
      }
      persist(next);
    } finally {
      refreshingRef.current = false;
    }
  }, [persist]);

  // Poll pending transactions while the app is in the foreground.
  useEffect(() => {
    if (!loaded) {
      return;
    }
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') {
        refreshPending();
      }
    }, PENDING_POLL_MS);
    return () => clearInterval(timer);
  }, [loaded, refreshPending]);

  // Follow-up check shortly after the journal loads or changes from pending → confirmed.
  const pendingTotal = useMemo(
    () => Object.values(byChain).flat().filter(i => i.status === 'pending').length,
    [byChain],
  );
  useEffect(() => {
    if (loaded && pendingTotal > 0 && AppState.currentState === 'active') {
      const t = setTimeout(() => refreshPending(), 3500);
      return () => clearTimeout(t);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, pendingTotal]);

  const activitiesFor = useCallback(
    (chainId: ChainId, address: string): ActivityItem[] => {
      const list = byChain[String(chainId)] ?? [];
      const owner = address.toLowerCase();
      return sortItems(list.filter(item => item.from.toLowerCase() === owner));
    },
    [byChain],
  );

  const pendingCount = useCallback(
    (chainId: ChainId, address: string): number => {
      const list = byChain[String(chainId)] ?? [];
      const owner = address.toLowerCase();
      return list.filter(item => item.from.toLowerCase() === owner && item.status === 'pending').length;
    },
    [byChain],
  );

  const allActivities = useMemo(
    () => sortItems(Object.values(byChain).flat()),
    [byChain],
  );

  const value = useMemo<ActivityContextValue>(
    () => ({
      loaded,
      addActivity,
      updateActivity,
      refreshPending,
      activitiesFor,
      pendingCount,
      allActivities,
    }),
    [loaded, addActivity, updateActivity, refreshPending, activitiesFor, pendingCount, allActivities],
  );

  return <ActivityContext.Provider value={value}>{children}</ActivityContext.Provider>;
}

export function useActivity(): ActivityContextValue {
  const ctx = useContext(ActivityContext);
  if (!ctx) {
    throw new Error('useActivity must be used inside ActivityProvider');
  }
  return ctx;
}
