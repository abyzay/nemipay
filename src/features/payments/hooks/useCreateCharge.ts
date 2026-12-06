import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useUiStore } from '@/stores';
import { paymentKeys } from '../queries/keys';
import { createCharge } from '../services/chargesService';
import type { Charge, CreateChargeInput } from '../types';

export interface CreateChargeVariables {
  input: CreateChargeInput;
  idempotencyKey: string;
}

export function useCreateCharge() {
  const queryClient = useQueryClient();
  const merchantId = useUiStore((state) => state.authenticatedUser?.id ?? '');

  return useMutation<Charge, Error, CreateChargeVariables>({
    retry: false,
    mutationFn: ({ input, idempotencyKey }) => createCharge(input, idempotencyKey),
    onSuccess: (charge) => {
      queryClient.setQueryData(paymentKeys.charge(charge.id, merchantId), charge);
      void queryClient.invalidateQueries({ queryKey: paymentKeys.movementsRoot(merchantId) });
    },
  });
}
