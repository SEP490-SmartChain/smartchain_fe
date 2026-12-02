import { z } from 'zod';

import { apiClient, type ApiResponse } from '@/services/apiClient';

import { bankTransferSchema } from './invoiceApi';

const path = '/v1/billing/ledger/debt-payments';
const vndPattern = /^(0|[1-9]\d{0,19})$/;
const signedVndPattern = /^-?\d{1,20}$/;
const vnd = z.string().regex(vndPattern);
export const debtPaymentSchema = z
  .object({
    id: z.string().uuid().nullable(),
    status: z.enum(['PENDING', 'POSTED', 'REVIEW', 'SUPERSEDED', 'CLEAR']),
    reference: z
      .string()
      .regex(/^DBT-[A-F0-9]{32}$/)
      .nullable(),
    amountVnd: vnd,
    currentDebtVnd: vnd,
    createdAt: z.string().datetime({ offset: true }).nullable(),
    receiptId: z.string().uuid().nullable(),
    lines: z.array(
      z.object({
        lineId: z.string().uuid(),
        kind: z.enum(['INVOICE', 'LEDGER']),
        sourceType: z.string().min(1),
        sourceId: z.string().min(1),
        description: z.string().min(1),
        amountVnd: z.string().regex(signedVndPattern),
        invoiceNo: z.string().optional(),
        obligationId: z.string().uuid().optional(),
        period: z.string().optional(),
      }),
    ),
    bankTransfer: bankTransferSchema.optional(),
  })
  .superRefine((bill, context) => {
    if (
      vndPattern.test(bill.amountVnd) &&
      bill.lines.every((line) => signedVndPattern.test(line.amountVnd)) &&
      bill.lines.reduce((sum, line) => sum + BigInt(line.amountVnd), BigInt(0)) !==
        BigInt(bill.amountVnd)
    ) {
      context.addIssue({ code: 'custom', message: 'Bill line amounts must equal the total' });
    }
    const withoutRequest = bill.id === null && bill.reference === null && bill.amountVnd === '0';
    const currentBalanceMatches =
      (bill.status === 'CLEAR' && bill.currentDebtVnd === '0') ||
      (bill.status === 'SUPERSEDED' && bill.currentDebtVnd !== '0');
    if (
      bill.status === 'CLEAR'
        ? !withoutRequest || !currentBalanceMatches
        : (!bill.id || !bill.reference) && !(withoutRequest && currentBalanceMatches)
    ) {
      context.addIssue({ code: 'custom', message: 'Invalid bill identity or balance' });
    }
    if (bill.status === 'POSTED' && !bill.receiptId) {
      context.addIssue({ code: 'custom', message: 'Posted bill requires a receipt' });
    }
    if (
      bill.bankTransfer &&
      (bill.status !== 'PENDING' ||
        bill.bankTransfer.content !== 'ORCA' + bill.reference?.replace('-', ''))
    ) {
      context.addIssue({ code: 'custom', message: 'Invalid transfer reference or payment status' });
    }
  });

export type DebtPayment = z.infer<typeof debtPaymentSchema>;

export const debtPaymentApi = {
  async create(operationKey: string, signal?: AbortSignal) {
    const result = await apiClient.post<ApiResponse<unknown>>(
      path,
      { operationKey: z.string().uuid().parse(operationKey) },
      { signal, silent: true },
    );
    return debtPaymentSchema.parse(result.data);
  },
  async get(id: string, signal?: AbortSignal) {
    const result = await apiClient.get<ApiResponse<unknown>>(
      path + '/' + z.string().uuid().parse(id),
      { signal, silent: true },
    );
    return debtPaymentSchema.parse(result.data);
  },
  async latest(signal?: AbortSignal) {
    const result = await apiClient.get<ApiResponse<unknown>>(path + '/latest', {
      signal,
      silent: true,
    });
    return debtPaymentSchema.nullable().parse(result.data);
  },
};
