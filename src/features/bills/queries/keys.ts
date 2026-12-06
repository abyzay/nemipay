export const billKeys = {
  all: ['bills'] as const,
  open: (merchantId = '') => [...billKeys.all, merchantId, 'open'] as const,
  detail: (billId: string, merchantId = '') =>
    [...billKeys.all, merchantId, 'detail', billId] as const,
} as const;
