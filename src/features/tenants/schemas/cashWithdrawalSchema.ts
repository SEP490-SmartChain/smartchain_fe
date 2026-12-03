import { z } from 'zod';

export const cashId = z.uuid();
const integer = z.string().regex(/^\d{1,20}$/);
const amount = z
  .string()
  .trim()
  .regex(/^[1-9]\d{0,19}$/);
const timestamp = z.iso.datetime({ offset: true });

export const bankAccountSchema = z.object({
  id: cashId,
  tenantId: cashId,
  bankName: z.string(),
  accountHolder: z.string(),
  accountLast4: z.string().length(4),
  status: z.enum(['PENDING', 'VERIFIED', 'REJECTED']),
  createdAt: timestamp,
});

const accountNumber = z
  .string()
  .trim()
  .regex(/^\d{6,34}$/);
export const bankAccountDetailSchema = bankAccountSchema.extend({
  accountNumber: accountNumber.optional(),
});

export const cashWithdrawalSchema = z.object({
  id: cashId,
  tenantId: cashId,
  bankAccountId: cashId,
  bankName: z.string(),
  accountHolder: z.string(),
  accountLast4: z.string().length(4),
  amountVnd: amount,
  status: z.enum(['REQUESTED', 'APPROVED', 'REJECTED', 'FAILED', 'PAID']),
  createdAt: timestamp,
  approvedAt: timestamp.nullable(),
  transferredAt: timestamp.nullable(),
  bankReference: z.string().nullable(),
  reason: z.string().nullable(),
  canRecordTransfer: z.boolean().optional().default(false),
});

export const cashWithdrawalPageSchema = z.object({
  accounts: z.array(bankAccountSchema),
  requests: z.array(cashWithdrawalSchema),
  nextCursor: cashId.nullable(),
});

export const sellerCashWithdrawalPageSchema = cashWithdrawalPageSchema.extend({
  availableVnd: integer,
  heldVnd: integer,
});

export const bankRegistrationSchema = z.object({
  bankName: z.string().trim().min(2).max(100),
  accountHolder: z.string().trim().min(2).max(150),
  accountNumber,
});

export const newCashWithdrawalSchema = z.object({
  bankAccountId: cashId,
  amountVnd: amount,
});

export const withdrawalReasonSchema = z.object({
  reason: z.string().trim().min(5).max(500),
});

export function vietnamTransferTime(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return null;
  const local = value.length === 16 ? value + ':00' : value;
  const date = new Date(local + 'Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 19) !== local) return null;
  return new Date(local + '+07:00').toISOString();
}

export const cashTransferFormSchema = z.object({
  bankReference: z.string().trim().min(3).max(200),
  transferredAt: z.string().refine((value) => vietnamTransferTime(value) !== null),
  file: z
    .custom<FileList>((value) => typeof FileList !== 'undefined' && value instanceof FileList)
    .refine((files) => files.length === 1)
    .refine((files) => {
      const file = files.item(0);
      return (
        file &&
        file.size > 0 &&
        file.size <= 20 * 1024 * 1024 &&
        (file.type === 'application/pdf' || (!file.type && /\.pdf$/i.test(file.name)))
      );
    }),
});

export const cashTransferCommandSchema = cashTransferFormSchema
  .pick({ bankReference: true })
  .extend({
    transferredAt: timestamp,
    evidenceKey: z.string().min(1).max(500),
  });

export type BankAccount = z.infer<typeof bankAccountSchema>;
export type BankAccountDetail = z.infer<typeof bankAccountDetailSchema>;
export type CashWithdrawal = z.infer<typeof cashWithdrawalSchema>;
export type CashWithdrawalPage = z.infer<typeof cashWithdrawalPageSchema>;
export type SellerCashWithdrawalPage = z.infer<typeof sellerCashWithdrawalPageSchema>;
export type BankRegistration = z.infer<typeof bankRegistrationSchema>;
export type NewCashWithdrawal = z.infer<typeof newCashWithdrawalSchema>;
export type CashTransferFormValues = z.infer<typeof cashTransferFormSchema>;
export type CashTransferCommand = z.infer<typeof cashTransferCommandSchema>;
