import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { paymentKeys } from '@/features/payments/queries/keys';
import { useUiStore } from '@/stores';
import {
  archiveProduct,
  createProduct,
  createProductsBatch,
  fetchActiveProducts,
  updateProduct,
} from '../services/productsService';
import type { PosProduct, PosProductDraft } from '../types';

export function useProductsQuery(enabled = true, merchantIdOverride?: string) {
  const storeUserId = useUiStore((state) => state.authenticatedUser?.id ?? '');
  const merchantId = merchantIdOverride ?? storeUserId;

  return useQuery<PosProduct[], Error>({
    queryKey: paymentKeys.products(merchantId),
    queryFn: () => fetchActiveProducts(merchantId || undefined),
    enabled,
    staleTime: 2 * 60_000,
  });
}

export function useCreateProductMutation(merchantId: string | undefined) {
  const queryClient = useQueryClient();
  const keyScope = merchantId ?? '';
  return useMutation<PosProduct, Error, PosProductDraft>({
    retry: false,
    mutationFn: (draft) => {
      if (!merchantId) {
        return Promise.reject(new Error('Sesión requerida.'));
      }
      return createProduct(merchantId, draft);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: paymentKeys.products(keyScope) });
    },
  });
}

export function useCreateProductsBatchMutation(merchantId: string | undefined) {
  const queryClient = useQueryClient();
  const keyScope = merchantId ?? '';
  return useMutation<PosProduct[], Error, readonly PosProductDraft[]>({
    retry: false,
    mutationFn: (drafts) => {
      if (!merchantId) {
        return Promise.reject(new Error('Sesión requerida.'));
      }
      return createProductsBatch(merchantId, drafts);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: paymentKeys.products(keyScope) });
    },
  });
}

export function useUpdateProductMutation(merchantId?: string) {
  const queryClient = useQueryClient();
  const keyScope = merchantId ?? '';
  return useMutation<PosProduct, Error, { productId: string; draft: PosProductDraft }>({
    retry: false,
    mutationFn: ({ productId, draft }) => updateProduct(productId, draft, merchantId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: paymentKeys.products(keyScope) });
    },
  });
}

export function useArchiveProductMutation(merchantId?: string) {
  const queryClient = useQueryClient();
  const keyScope = merchantId ?? '';
  return useMutation<void, Error, string>({
    retry: false,
    mutationFn: (productId) => archiveProduct(productId, merchantId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: paymentKeys.products(keyScope) });
    },
  });
}
