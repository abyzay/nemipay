import { supabase } from '@/services/supabase';
import type { MovementFilter, MovementsPage, MovementStatus, TodayMovement } from '../types';

export const MOVEMENTS_PAGE_SIZE = 20;

const MEXICO_CITY_TZ = 'America/Mexico_City';

const MEXICO_CITY_DATE_FORMATTER = (() => {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: MEXICO_CITY_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  } catch {
    return null;
  }
})();

const MEXICO_CITY_TIME_FORMATTER = (() => {
  try {
    return new Intl.DateTimeFormat('es-MX', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: MEXICO_CITY_TZ,
    });
  } catch {
    return null;
  }
})();

const SHORT_MONTHS_ES = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
] as const;

function getMexicoCityDateParts(date: Date): {
  year: number;
  month: number;
  day: number;
} {
  try {
    if (MEXICO_CITY_DATE_FORMATTER) {
      const parts = MEXICO_CITY_DATE_FORMATTER.formatToParts(date);
      const year = Number(parts.find((p) => p.type === 'year')?.value ?? date.getFullYear());
      const month = Number(parts.find((p) => p.type === 'month')?.value ?? date.getMonth() + 1);
      const day = Number(parts.find((p) => p.type === 'day')?.value ?? date.getDate());
      return { year, month, day };
    }
  } catch {
    // Fallback abajo
  }
  return {
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
  };
}

function formatMexicoCityTime(date: Date): string {
  try {
    if (MEXICO_CITY_TIME_FORMATTER) {
      return MEXICO_CITY_TIME_FORMATTER.format(date);
    }
  } catch {
    // Fallback abajo
  }
  const hours24 = date.getHours();
  const minutes = date.getMinutes().toString().padStart(2, '0');
  const period = hours24 >= 12 ? 'p.m.' : 'a.m.';
  const hours12 = (hours24 % 12 === 0 ? 12 : hours24 % 12).toString().padStart(2, '0');
  return `${hours12}:${minutes} ${period}`;
}

export function formatMovementDateLabel(isoDate: string, now: Date = new Date()): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const timeLabel = formatMexicoCityTime(date);
  const target = getMexicoCityDateParts(date);
  const today = getMexicoCityDateParts(now);

  const targetUtcDay = Date.UTC(target.year, target.month - 1, target.day);
  const todayUtcDay = Date.UTC(today.year, today.month - 1, today.day);
  const dayDiff = Math.round((todayUtcDay - targetUtcDay) / 86_400_000);

  if (dayDiff === 0) {
    return `Hoy, ${timeLabel}`;
  }
  if (dayDiff === 1) {
    return `Ayer, ${timeLabel}`;
  }

  const dayStr = String(target.day).padStart(2, '0');
  const monthStr = SHORT_MONTHS_ES[target.month - 1] ?? '';
  return `${dayStr} ${monthStr}, ${timeLabel}`;
}

export function formatReceiptDateTime(isoDate: string | null | undefined): string {
  if (!isoDate) {
    return '';
  }
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const parts = getMexicoCityDateParts(date);
  const dayStr = String(parts.day).padStart(2, '0');
  const monthStr = SHORT_MONTHS_ES[parts.month - 1] ?? '';
  const timeLabel = formatMexicoCityTime(date);
  return `${dayStr} ${monthStr} ${parts.year}, ${timeLabel}`;
}

const PENDING_STATUSES: MovementStatus[] = ['AWAITING_PAYMENT', 'CREATING'];
const OTHER_STATUSES: MovementStatus[] = ['EXPIRED', 'CANCELLED', 'FAILED', 'UNDER_REVIEW'];

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export interface FetchMovementsPageParams {
  page?: number;
  pageSize?: number;
  filter?: MovementFilter;
  search?: string;
  merchantId?: string;
}

export async function fetchMovementsPage({
  page = 0,
  pageSize = MOVEMENTS_PAGE_SIZE,
  filter = 'all',
  search = '',
  merchantId,
}: FetchMovementsPageParams = {}): Promise<MovementsPage> {
  const from = page * pageSize;
  const toWithLookahead = from + pageSize;

  let query = supabase
    .from('charges')
    .select(
      'id, concept, amount_cents, currency, status, paid_after_expiry, paid_at, bill_id, created_at'
    )
    .order('created_at', { ascending: false })
    .range(from, toWithLookahead);

  if (merchantId) {
    query = query.eq('merchant_id', merchantId);
  }

  if (filter === 'received') {
    query = query.eq('status', 'CONFIRMED');
  } else if (filter === 'pending') {
    query = query.in('status', PENDING_STATUSES);
  } else if (filter === 'other') {
    query = query.in('status', OTHER_STATUSES);
  }

  const trimmedSearch = search.trim();
  if (trimmedSearch.length > 0) {
    query = query.ilike('concept', `%${escapeLikePattern(trimmedSearch)}%`);
  }

  const { data, error } = await query;

  if (error) {
    throw new Error(error.message);
  }

  const allRows = data ?? [];
  const hasMore = allRows.length > pageSize;
  const rows = hasMore ? allRows.slice(0, pageSize) : allRows;
  const now = new Date();
  const items: TodayMovement[] = rows.map((row) => {
    const timestamp = row.paid_at ?? row.created_at;
    return {
      id: row.id,
      concept: row.concept,
      amountCents: row.amount_cents,
      currency: row.currency === 'MXN' ? 'MXN' : 'MXN',
      timeLabel: formatMovementDateLabel(timestamp, now),
      status: row.status,
      paidAfterExpiry: row.paid_after_expiry,
      billId: row.bill_id ?? null,
      createdAt: row.created_at,
    };
  });

  return {
    items,
    nextPage: hasMore ? page + 1 : null,
    totalCount: null,
  };
}
