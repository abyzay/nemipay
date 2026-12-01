import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { paymentKeys } from '@/features/payments/queries/keys';
import { checkCharge } from '@/features/payments/services/chargesService';
import { supabase } from '@/services/supabase';
import { billKeys } from '../queries/keys';
import { fetchBillDetail } from '../services/billsService';
import type { BillDetail } from '../types';

const DETAIL_FALLBACK_INTERVAL_MS = 10_000;
const ACTIVE_CHECK_INTERVAL_MS = 8_000;

function isAppForegroundActive(): boolean {
  const nativeActive = AppState.currentState === undefined || AppState.currentState === 'active';
  const webVisible =
    Platform.OS !== 'web' ||
    typeof document === 'undefined' ||
    document.visibilityState === 'visible';
  return nativeActive && webVisible;
}

export function useBillLive(billId: string | undefined) {
  const queryClient = useQueryClient();

  const query = useQuery<BillDetail, Error>({
    queryKey: billKeys.detail(billId ?? ''),
    queryFn: () => fetchBillDetail(billId!),
    enabled: Boolean(billId),
    staleTime: 0,
  });

  const billStatus = query.data?.bill.status;
  const collectedCents = query.data?.bill.collectedCents;
  const isTerminal =
    billStatus === 'PAID' || billStatus === 'CANCELLED' || billStatus === 'EXPIRED';

  const prevBillStateRef = useRef<{ status: string; collectedCents: number } | null>(null);

  useEffect(() => {
    prevBillStateRef.current = null;
  }, [billId]);

  useEffect(() => {
    if (billStatus === undefined || collectedCents === undefined) {
      return;
    }
    const prev = prevBillStateRef.current;
    prevBillStateRef.current = { status: billStatus, collectedCents };
    if (!prev) {
      return;
    }
    if (prev.status !== billStatus || prev.collectedCents !== collectedCents) {
      void queryClient.invalidateQueries({ queryKey: billKeys.open() });
      void queryClient.invalidateQueries({ queryKey: paymentKeys.dailySummary() });
      void queryClient.invalidateQueries({ queryKey: paymentKeys.recentMovements() });
    }
  }, [billStatus, collectedCents, queryClient]);

  useEffect(() => {
    if (!billId || isTerminal) {
      return;
    }

    let isDisposed = false;
    let realtimeQueued = false;

    const refreshDetail = () => {
      if (isDisposed) return;
      void queryClient.invalidateQueries({ queryKey: billKeys.detail(billId) });
    };

    const scheduleRealtimeRefresh = () => {
      if (realtimeQueued || isDisposed) return;
      realtimeQueued = true;
      void Promise.resolve().then(() => {
        realtimeQueued = false;
        refreshDetail();
      });
    };

    const channelSuffix = Math.random().toString(36).slice(2, 8);
    const channel = supabase
      .channel(`bill-live-${billId}-${channelSuffix}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'bills',
          filter: `id=eq.${billId}`,
        },
        scheduleRealtimeRefresh
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'charges',
          filter: `bill_id=eq.${billId}`,
        },
        scheduleRealtimeRefresh
      )
      .subscribe();

    const detailIntervalId = setInterval(() => {
      if (isAppForegroundActive()) {
        refreshDetail();
      }
    }, DETAIL_FALLBACK_INTERVAL_MS);

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        refreshDetail();
      }
    });

    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        refreshDetail();
      }
    };

    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    return () => {
      isDisposed = true;
      clearInterval(detailIntervalId);
      appStateSub.remove();
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      void supabase.removeChannel(channel);
    };
  }, [billId, isTerminal, queryClient]);

  return query;
}

export function useActiveSharePolling(
  billId: string | undefined,
  activeChargeId: string | null,
  isTerminal: boolean
) {
  const queryClient = useQueryClient();

  // El front solo consulta check-charge para la diapositiva activa (~8 s) cuando la app está activa
  useEffect(() => {
    if (!billId || !activeChargeId || isTerminal) {
      return;
    }

    const pollActive = () => {
      if (!isAppForegroundActive()) {
        return;
      }
      void checkCharge(activeChargeId)
        .then((updated) => {
          if (updated.status !== 'AWAITING_PAYMENT') {
            void queryClient.invalidateQueries({ queryKey: billKeys.detail(billId) });
          }
        })
        .catch(() => {
          // Respaldo silencioso
        });
    };

    const intervalId = setInterval(pollActive, ACTIVE_CHECK_INTERVAL_MS);
    return () => clearInterval(intervalId);
  }, [activeChargeId, billId, isTerminal, queryClient]);
}
