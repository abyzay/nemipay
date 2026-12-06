import { z } from 'npm:zod@3.24.2';

export interface CreateChargeItemInput {
  productId: string;
  quantity: number;
}

export interface SplitCustomShareInput {
  label?: string;
  amountCents: number;
}

export type SplitConfigInput =
  | { mode: 'EQUAL'; people: number }
  | { mode: 'CUSTOM'; shares: SplitCustomShareInput[] }
  | { mode: 'FREE' };

export type CreateChargeBodyInput =
  | {
      amountCents: number;
      concept?: string;
      items?: undefined;
    }
  | {
      items: CreateChargeItemInput[];
      amountCents?: undefined;
      concept?: undefined;
    };

export type CreateBillBodyInput =
  | {
      amountCents: number;
      concept?: string;
      items?: undefined;
      split: SplitConfigInput;
    }
  | {
      items: CreateChargeItemInput[];
      amountCents?: undefined;
      concept?: undefined;
      split: SplitConfigInput;
    };

export const uuidSchema = z.string().uuid();

export const createChargeItemSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.number().int().min(1).max(99),
});

export const MAX_SAFE_PG_INT_CENTS = 2_147_483_647;

export const createChargeFreeAmountSchema = z.object({
  amountCents: z.number().int().min(2).max(MAX_SAFE_PG_INT_CENTS),
  concept: z.string().trim().min(1).max(60).optional(),
  items: z.undefined().optional(),
});

export const createChargeItemsSchema = z.object({
  items: z.array(createChargeItemSchema).min(1).max(50),
  amountCents: z.undefined().optional(),
  concept: z.undefined().optional(),
});

export const createChargeBodySchema = z.union([
  createChargeFreeAmountSchema.strict(),
  createChargeItemsSchema.strict(),
]);

export const chargeIdBodySchema = z.object({
  chargeId: z.string().uuid(),
});

export const billIdBodySchema = z.object({
  billId: z.string().uuid(),
});

export const splitCustomShareSchema = z.object({
  label: z.string().trim().max(20).optional(),
  amountCents: z.number().int().min(100).max(MAX_SAFE_PG_INT_CENTS),
});

export const splitConfigSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('EQUAL'),
    people: z.number().int().min(2).max(4),
  }),
  z.object({
    mode: z.literal('CUSTOM'),
    shares: z.array(splitCustomShareSchema).min(2).max(4),
  }),
  z.object({
    mode: z.literal('FREE'),
  }),
]);

export const createBillBodySchema = z.union([
  createChargeFreeAmountSchema
    .extend({
      amountCents: z.number().int().min(200).max(MAX_SAFE_PG_INT_CENTS),
      split: splitConfigSchema,
    })
    .strict(),
  createChargeItemsSchema
    .extend({
      split: splitConfigSchema,
    })
    .strict(),
]);

export const createShareChargeBodySchema = z
  .object({
    billId: z.string().uuid(),
    participantId: z.string().uuid().optional(),
    amountCents: z.number().int().min(100).max(MAX_SAFE_PG_INT_CENTS).optional(),
    label: z.string().trim().max(20).optional(),
  })
  .strict();

export const peyCreateQrResponseSchema = z
  .union([
    z.object({
      id: z.string().min(1),
      qrString: z.string().min(1),
    }),
    z.object({
      codiQrId: z.string().min(1),
      qr: z.string().min(1),
    }),
  ])
  .transform((data: { id: string; qrString: string } | { codiQrId: string; qr: string }) =>
    'id' in data
      ? { codiQrId: data.id, qr: data.qrString }
      : { codiQrId: data.codiQrId, qr: data.qr }
  );

export const peyTransactionItemSchema = z.object({
  id: z.string().min(1),
  status: z.enum(['PENDING', 'PAID']),
  amount: z.union([z.number(), z.string()]),
  datePaid: z.number().int().optional(),
});

export type SplitModeInput = 'EQUAL' | 'CUSTOM' | 'FREE';

export const bankAccountEntitySchema = z.enum(['PERSON', 'BUSINESS']);
export const bankAccountCodiStatusSchema = z.enum(['PENDING', 'PROCESSING', 'ACTIVE', 'ERROR']);
export const bankAccountModeSchema = z.enum(['API_KEY_DEFAULT', 'REGISTERED_BANK_ACCOUNT']);

export type BankAccountEntityType = z.infer<typeof bankAccountEntitySchema>;
export type BankAccountCodiStatus = z.infer<typeof bankAccountCodiStatusSchema>;
export type BankAccountMode = z.infer<typeof bankAccountModeSchema>;

function isValidWhsecBase64(value: string): boolean {
  const raw = value.startsWith('whsec_') ? value.slice('whsec_'.length) : value;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw) || raw.length % 4 !== 0) {
    return false;
  }
  try {
    return atob(raw).length >= 16;
  } catch {
    return false;
  }
}

export const managePeyConfigBodySchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('init'),
      merchantName: z.string().trim().min(1).max(60).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('update'),
      peyApiKey: z.string().trim().min(8).max(512).optional(),
      peyWebhookSecret: z
        .string()
        .trim()
        .min(12)
        .max(512)
        .startsWith('whsec_', 'El Webhook Secret debe iniciar con whsec_.')
        .refine(
          isValidWhsecBase64,
          'El Webhook Secret no tiene un formato Base64 válido (mínimo 16 bytes).'
        )
        .optional(),
      bankAccountMode: bankAccountModeSchema.optional(),
      codiEnabled: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('test'),
    })
    .strict(),
  z
    .object({
      action: z.literal('rotate_webhook'),
    })
    .strict(),
]);

export type ManagePeyConfigBodyInput =
  | { action: 'init'; merchantName?: string }
  | {
      action: 'update';
      peyApiKey?: string;
      peyWebhookSecret?: string;
      bankAccountMode?: BankAccountMode;
      codiEnabled?: boolean;
    }
  | { action: 'test' }
  | { action: 'rotate_webhook' };

const optionalTrimmedString = (minLen: number, maxLen: number) =>
  z.preprocess(
    (val) => {
      if (typeof val !== 'string') return val;
      const trimmed = val.trim();
      return trimmed.length === 0 ? undefined : trimmed;
    },
    z.string().min(minLen).max(maxLen).optional()
  );

const optionalTaxIdSchema = z.preprocess(
  (val) => {
    if (typeof val !== 'string') return val;
    const normalized = val.trim().toUpperCase();
    return normalized.length === 0 ? undefined : normalized;
  },
  z
    .string()
    .regex(/^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/, 'RFC inválido.')
    .optional()
);

export const registerBankAccountBodySchema = z
  .object({
    clabe: z.string().regex(/^\d{18}$/, 'La CLABE debe tener exactamente 18 dígitos.'),
    legalName: z
      .string()
      .trim()
      .min(3, 'El nombre legal debe tener al menos 3 caracteres.')
      .max(120, 'El nombre legal debe tener máximo 120 caracteres.'),
    entityType: bankAccountEntitySchema,
    taxId: optionalTaxIdSchema,
    bankName: optionalTrimmedString(1, 40),
    alias: optionalTrimmedString(1, 60),
  })
  .strict();

export type RegisterBankAccountBodyInput = z.infer<typeof registerBankAccountBodySchema>;

export const peyRegisterBankAccountResponseSchema = z.object({
  id: z.string().min(1),
  codiStatus: bankAccountCodiStatusSchema,
});

export const peyBankAccountResponseSchema = z.object({
  id: z.string().min(1),
  codiStatus: bankAccountCodiStatusSchema,
  errorMessage: z.string().nullable().optional(),
  clabe: z.string().optional(),
  name: z.string().optional(),
});

export const peyWebhookPayloadSchema = z.object({
  type: z.string().min(1),
  amount: z.union([z.number(), z.string()]).optional(),
  codiQrId: z.string().min(1).optional(),
  transactionId: z.string().min(1).optional(),
  datePaid: z.number().int().optional(),
  bankAccountId: z.string().min(1).optional(),
  codiStatus: bankAccountCodiStatusSchema.optional(),
  errorMessage: z.string().nullable().optional(),
  metadata: z
    .object({
      externalMetadata: z
        .object({
          chargeId: z.string().uuid().optional(),
          merchantId: z.string().uuid().optional(),
        })
        .passthrough()
        .optional(),
    })
    .passthrough()
    .optional(),
});
