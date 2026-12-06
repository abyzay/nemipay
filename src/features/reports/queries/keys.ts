import type { ReportRange } from '../types';

export const reportKeys = {
  all: ['reports'] as const,
  sales: (range: ReportRange, merchantId = '') =>
    [...reportKeys.all, merchantId, 'sales', range] as const,
} as const;
