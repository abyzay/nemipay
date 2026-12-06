import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { reportKeys } from '@/features/reports/queries/keys';
import { supabase } from '@/services/supabase';
import { useUiStore } from '@/stores';
import type { Database } from '@/types/database';
import { paymentKeys } from '../queries/keys';
import { checkCharge, fetchChargeById, mapDbChargeRowToCharge } from '../services/chargesService';
import { TERMINAL_OR_STOP_STATUSES, type Charge } from '../types';

type DbChargeRow = Database['public']['Tables']['charges']['Row'];

const CHECK_FALLBACK_INTERVAL_MS = 8_000;

function isAppForegroundActive(): boolean {
  const nativeActive = AppState.currentState === undefined || AppState.currentState === 'active';
  const webVisible =
    Platform.OS !== 'web' ||
    typeof document === 'undefined' ||
    document.visibilityState === 'visible';
  return nativeActive && webVisible;
}

export function useChargeLive(chargeId: string | undefined) {
  const queryClient = useQueryClient();
  const merchantId = useUiStore((state) => state.authenticatedUser?.id ?? '');

  const query = useQuery<Charge, Error>({
    queryKey: paymentKeys.charge(chargeId ?? '', merchantId),
    queryFn: () => fetchChargeById(chargeId!, merchantId || undefined),
    enabled: Boolean(chargeId),
    staleTime: 0,
  });

  const status = query.data?.status;
  const isDelegatedToBill = Boolean(query.data?.billId);
  const isStopped =
    isDelegatedToBill || (status !== undefined && TERMINAL_OR_STOP_STATUSES.has(status));

  useEffect(() => {
    if (!chargeId || isStopped) {
      return;
    }

    let isDisposed = false;

    const invalidateConfirmedDependents = () => {
      void queryClient.invalidateQueries({ queryKey: paymentKeys.dailySummary(merchantId) });
      void queryClient.invalidateQueries({ queryKey: paymentKeys.movementsRoot(merchantId) });
      void queryClient.invalidateQueries({ queryKey: reportKeys.all });
    };

    const syncFromCheck = () => {
      if (isDisposed) return;
      void checkCharge(chargeId)
        .then((updated) => {
          if (isDisposed) return;
          queryClient.setQueryData(paymentKeys.charge(chargeId, merchantId), updated);
          if (updated.status === 'CONFIRMED') {
            invalidateConfirmedDependents();
          }
        })
        .catch(() => {
          // Respaldo silencioso; Realtime o el siguiente ciclo reintentan
        });
    };

    const channelSuffix = Math.random().toString(36).slice(2, 8);
    const channel = supabase
      .channel(`charge-live-${chargeId}-${channelSuffix}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'charges',
          filter: `id=eq.${chargeId}`,
        },
        (payload) => {
          if (isDisposed) return;
          const updated = mapDbChargeRowToCharge(payload.new as DbChargeRow);
          queryClient.setQueryData(paymentKeys.charge(chargeId, merchantId), updated);
          if (updated.status === 'CONFIRMED') {
            invalidateConfirmedDependents();
          }
        }
      )
      .subscribe();

    const intervalId = setInterval(() => {
      if (isAppForegroundActive()) {
        syncFromCheck();
      }
    }, CHECK_FALLBACK_INTERVAL_MS);

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        syncFromCheck();
      }
    });

    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        syncFromCheck();
      }
    };

    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    return () => {
      isDisposed = true;
      clearInterval(intervalId);
      appStateSub.remove();
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      void supabase.removeChannel(channel);
    };
  }, [chargeId, isStopped, merchantId, queryClient]);

  return query;
}
