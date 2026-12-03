import { z } from 'zod';

import { ApiError, apiClient, type ApiResponse } from '@/services/apiClient';

import {
  bankAccountDetailSchema,
  bankAccountSchema,
  bankRegistrationSchema,
  cashId,
  cashTransferCommandSchema,
  cashWithdrawalPageSchema,
  cashWithdrawalSchema,
  newCashWithdrawalSchema,
  sellerCashWithdrawalPageSchema,
  withdrawalReasonSchema,
  type BankRegistration,
  type CashTransferCommand,
  type NewCashWithdrawal,
} from '../schemas/cashWithdrawalSchema';

const ROOT = '/v1/billing/cash-withdrawals';
const accountPath = (id: string) => ROOT + '/accounts/' + cashId.parse(id);
const requestPath = (id: string) => ROOT + '/' + cashId.parse(id);
const sellerQuery = (tenantId: string) => '?tenantId=' + cashId.parse(tenantId);
const cursorQuery = (cursor?: string) => (cursor ? '?cursor=' + cashId.parse(cursor) : '');
const bankCommand = bankRegistrationSchema.extend({ operationKey: cashId });
const requestCommand = newCashWithdrawalSchema.extend({ operationKey: cashId });

export function isUncertainWithdrawal(failure: unknown) {
  return (
    !(failure instanceof ApiError) ||
    failure.code === 'NETWORK.ERROR' ||
    failure.code === 'API.INVALID_RESPONSE' ||
    failure.status === 408 ||
    failure.status >= 500
  );
}

export const cashWithdrawalApi = {
  async mine(cursor?: string, signal?: AbortSignal) {
    const { data } = await apiClient.get<ApiResponse<unknown>>(ROOT + cursorQuery(cursor), {
      signal,
      silent: true,
    });
    return sellerCashWithdrawalPageSchema.parse(data);
  },
  async queue(cursor?: string, signal?: AbortSignal) {
    const { data } = await apiClient.get<ApiResponse<unknown>>(
      ROOT + '/queue' + cursorQuery(cursor),
      {
        signal,
        silent: true,
      },
    );
    return cashWithdrawalPageSchema.parse(data);
  },
  async account(id: string, tenantId: string, withdrawalId?: string, signal?: AbortSignal) {
    const query =
      sellerQuery(tenantId) + (withdrawalId ? '&withdrawalId=' + cashId.parse(withdrawalId) : '');
    const { data } = await apiClient.get<ApiResponse<unknown>>(accountPath(id) + query, {
      signal,
      silent: true,
    });
    return bankAccountDetailSchema.parse(data);
  },
  async register(command: BankRegistration & { operationKey: string }, signal?: AbortSignal) {
    const { data } = await apiClient.post<ApiResponse<unknown>>(
      ROOT + '/accounts',
      bankCommand.parse(command),
      {
        signal,
        silent: true,
      },
    );
    return bankAccountSchema.parse(data);
  },
  async accountDecision(
    id: string,
    tenantId: string,
    decision: 'VERIFY' | 'REJECT',
    signal?: AbortSignal,
  ) {
    const { data } = await apiClient.post<ApiResponse<unknown>>(
      accountPath(id) + '/decision' + sellerQuery(tenantId),
      { decision },
      { signal, silent: true },
    );
    return bankAccountSchema.parse(data);
  },
  async request(command: NewCashWithdrawal & { operationKey: string }, signal?: AbortSignal) {
    const { data } = await apiClient.post<ApiResponse<unknown>>(
      ROOT,
      requestCommand.parse(command),
      {
        signal,
        silent: true,
      },
    );
    return cashWithdrawalSchema.parse(data);
  },
  async decide(
    id: string,
    tenantId: string,
    command: { decision: 'APPROVE' } | { decision: 'REJECT' | 'FAIL'; reason: string },
    signal?: AbortSignal,
  ) {
    const body =
      command.decision === 'APPROVE'
        ? command
        : { decision: command.decision, ...withdrawalReasonSchema.parse(command) };
    const { data } = await apiClient.post<ApiResponse<unknown>>(
      requestPath(id) + '/decision' + sellerQuery(tenantId),
      body,
      { signal, silent: true },
    );
    return cashWithdrawalSchema.parse(data);
  },
  async evidence(id: string, tenantId: string, file: File, signal?: AbortSignal) {
    const form = new FormData();
    form.set('file', file);
    const { data } = await apiClient.uploadForm<ApiResponse<unknown>>(
      requestPath(id) + '/evidence' + sellerQuery(tenantId),
      form,
      { signal, silent: true },
    );
    return z
      .object({ evidenceKey: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/) })
      .parse(data);
  },
  async recordTransfer(
    id: string,
    tenantId: string,
    command: CashTransferCommand,
    signal?: AbortSignal,
  ) {
    const { data } = await apiClient.post<ApiResponse<unknown>>(
      requestPath(id) + '/transfer' + sellerQuery(tenantId),
      cashTransferCommandSchema.parse(command),
      { signal, silent: true },
    );
    return cashWithdrawalSchema.parse(data);
  },
};
