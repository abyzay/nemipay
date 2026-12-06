import type { MovementFilter } from '@/features/movements/types';

export const paymentKeys = {
  all: ['payments'] as const,
  charges: (merchantId = '') => [...paymentKeys.all, merchantId, 'charges'] as const,
  charge: (chargeId: string, merchantId = '') =>
    [...paymentKeys.charges(merchantId), chargeId] as const,
  movementsRoot: (merchantId = '') => [...paymentKeys.all, merchantId, 'movements'] as const,
  movements: (filter: MovementFilter, search: string, merchantId = '') =>
    [...paymentKeys.movementsRoot(merchantId), filter, search] as const,
  recentMovements: (merchantId = '') =>
    [...paymentKeys.movementsRoot(merchantId), 'recent'] as const,
  dailySummary: (merchantId = '') => [...paymentKeys.all, merchantId, 'daily-summary'] as const,
  products: (merchantId = '') => ['products', merchantId] as const,
  categories: (merchantId = '') => ['categories', merchantId] as const,
  merchant: (userId: string) => ['merchant', userId] as const,
  bankAccount: (userId: string) => ['bank-account', userId] as const,
  peyConfig: (userId: string) => ['pey-config', userId] as const,
} as const;
