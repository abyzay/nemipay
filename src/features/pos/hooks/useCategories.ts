import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { paymentKeys } from '@/features/payments/queries/keys';
import { useUiStore } from '@/stores';
import {
  archiveCategory,
  createCategory,
  fetchActiveCategories,
  updateCategory,
} from '../services/categoriesService';
import type { PosCategory, PosCategoryDraft } from '../types';

export function useCategoriesQuery(enabled = true, merchantIdOverride?: string) {
  const storeUserId = useUiStore((state) => state.authenticatedUser?.id ?? '');
  const merchantId = merchantIdOverride ?? storeUserId;

  return useQuery<PosCategory[], Error>({
    queryKey: paymentKeys.categories(merchantId),
    queryFn: () => fetchActiveCategories(merchantId || undefined),
    enabled,
    staleTime: 2 * 60_000,
  });
}

export function useCreateCategoryMutation(merchantId: string | undefined) {
  const queryClient = useQueryClient();
  const keyScope = merchantId ?? '';
  return useMutation<PosCategory, Error, PosCategoryDraft>({
    retry: false,
    mutationFn: (draft) => {
      if (!merchantId) {
        return Promise.reject(new Error('Sesión requerida.'));
      }
      return createCategory(merchantId, draft);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: paymentKeys.categories(keyScope) });
    },
  });
}

export function useUpdateCategoryMutation(merchantId?: string) {
  const queryClient = useQueryClient();
  const keyScope = merchantId ?? '';
  return useMutation<PosCategory, Error, { categoryId: string; draft: PosCategoryDraft }>({
    retry: false,
    mutationFn: ({ categoryId, draft }) => updateCategory(categoryId, draft, merchantId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: paymentKeys.categories(keyScope) });
      void queryClient.invalidateQueries({ queryKey: paymentKeys.products(keyScope) });
    },
  });
}

export function useArchiveCategoryMutation(merchantId?: string) {
  const queryClient = useQueryClient();
  const keyScope = merchantId ?? '';
  return useMutation<void, Error, string>({
    retry: false,
    mutationFn: (categoryId) => archiveCategory(categoryId, merchantId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: paymentKeys.categories(keyScope) });
      void queryClient.invalidateQueries({ queryKey: paymentKeys.products(keyScope) });
    },
  });
}
