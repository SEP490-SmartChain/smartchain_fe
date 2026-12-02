import { ApiError } from '@/services/apiClient';

import { isRejectedOperation } from './fulfillmentRetry';

import type { WithdrawalItem } from '../api/withdrawalApi';
import type { withdrawalCommandSchema } from '../schemas/withdrawalSchema';
import type { z } from 'zod';

export type WithdrawalCommand = z.infer<typeof withdrawalCommandSchema>;

export type WithdrawalBatchRow = {
  readonly key: string;
  readonly item: WithdrawalItem;
  readonly qty: number;
};

export type WithdrawalBatchSuccess = {
  readonly key: string;
  readonly orderId: string;
  readonly code: string;
};

export type PendingWithdrawalBatch = {
  readonly currentRow: WithdrawalBatchRow;
  readonly currentCommand: WithdrawalCommand;
  readonly remainingRows: readonly WithdrawalBatchRow[];
  readonly reason: string | undefined;
  readonly addressVersion: number;
  readonly total: number;
  readonly succeeded: readonly WithdrawalBatchSuccess[];
  readonly failedRows: Readonly<Record<string, string>>;
};

export type WithdrawalBatchQueueInput = {
  readonly queue: readonly WithdrawalBatchRow[];
  readonly initialCommand?: WithdrawalCommand;
  readonly initialSucceeded?: readonly WithdrawalBatchSuccess[];
  readonly initialFailedRows?: Readonly<Record<string, string>>;
  readonly reason: string | undefined;
  readonly addressVersion: number;
  readonly total: number;
  readonly doneOffset: number;
};

export type WithdrawalBatchQueueDeps = {
  readonly createUuid: () => string;
  readonly isActive: () => boolean;
  readonly persistPendingWithdrawal: (input: WithdrawalCommand) => void;
  readonly clearPendingWithdrawal: (clientRequestId: string) => void;
  readonly createWithdrawal: (
    input: WithdrawalCommand,
  ) => Promise<{ readonly orderId: string; readonly replayed?: boolean }>;
  readonly translateError: (code: string) => string;
  readonly setProgress: (progress: { done: number; total: number }) => void;
  readonly setPendingCommand: (command: WithdrawalCommand | null) => void;
  readonly setPendingBatch: (batch: PendingWithdrawalBatch | null) => void;
  readonly onRowSucceeded: (entry: WithdrawalBatchSuccess) => void;
  readonly onRowFailed: (key: string, message: string) => void;
  readonly setError: (message: string) => void;
  readonly setNotice: (message: string) => void;
  readonly onCompletedAll: (succeeded: readonly WithdrawalBatchSuccess[]) => void;
  readonly messages: {
    readonly recoveryUnavailable: string;
    readonly unknown: string;
    readonly rejected: string;
    readonly batchPartialNotice: (succeeded: number, total: number) => string;
    readonly batchPartialError: (failed: number) => string;
  };
};

const GLOBAL_STOP_CODES = new Set(['WITHDRAWAL_BLOCKED', 'STALE_VERSION', 'WITHDRAWAL_FORBIDDEN']);

export async function runWithdrawalBatchQueue(
  input: WithdrawalBatchQueueInput,
  deps: WithdrawalBatchQueueDeps,
): Promise<void> {
  const succeeded: WithdrawalBatchSuccess[] = [...(input.initialSucceeded ?? [])];
  const failedRows: Record<string, string> = { ...(input.initialFailedRows ?? {}) };
  let globalError = '';
  let hasUncertain = false;

  for (let i = 0; i < input.queue.length; i++) {
    const row = input.queue[i];
    if (!row) continue;
    if (!deps.isActive()) return;

    deps.setProgress({ done: input.doneOffset + i, total: input.total });

    const cmd: WithdrawalCommand =
      i === 0 && input.initialCommand
        ? input.initialCommand
        : {
            clientRequestId: deps.createUuid(),
            ...(input.reason ? { reason: input.reason } : {}),
            warehouseId: row.item.warehouseId,
            productId: row.item.productId,
            lotId: row.item.lotId,
            qty: row.qty,
            addressVersion: input.addressVersion,
          };

    try {
      deps.persistPendingWithdrawal(cmd);
    } catch {
      deps.setPendingCommand(null);
      deps.setPendingBatch(null);
      deps.setError(deps.messages.recoveryUnavailable);
      hasUncertain = true;
      break;
    }

    try {
      const saved = await deps.createWithdrawal(cmd);
      if (!deps.isActive()) return;
      deps.clearPendingWithdrawal(cmd.clientRequestId);
      deps.setPendingCommand(null);
      deps.setPendingBatch(null);
      const entry: WithdrawalBatchSuccess = {
        key: row.key,
        orderId: saved.orderId,
        code: `WD-${cmd.clientRequestId}`,
      };
      succeeded.push(entry);
      deps.onRowSucceeded(entry);
    } catch (failure) {
      if (!deps.isActive()) return;
      if (
        isRejectedOperation(failure) &&
        failure instanceof ApiError &&
        ![401, 403, 404, 429].includes(failure.status)
      ) {
        deps.clearPendingWithdrawal(cmd.clientRequestId);
        deps.setPendingCommand(null);
        deps.setPendingBatch(null);
        const code = failure.code.split('.').at(-1) ?? '';
        const msg = deps.translateError(code);
        if (GLOBAL_STOP_CODES.has(code)) {
          globalError = msg;
          break;
        }
        failedRows[row.key] = msg;
        deps.onRowFailed(row.key, msg);
      } else {
        deps.setPendingCommand(cmd);
        deps.setPendingBatch({
          currentRow: row,
          currentCommand: cmd,
          remainingRows: input.queue.slice(i + 1),
          reason: input.reason,
          addressVersion: input.addressVersion,
          total: input.total,
          succeeded: [...succeeded],
          failedRows: { ...failedRows },
        });
        deps.setError(deps.messages.unknown);
        if (succeeded.length > 0) {
          deps.setNotice(deps.messages.batchPartialNotice(succeeded.length, input.total));
        }
        hasUncertain = true;
        break;
      }
    }
  }

  if (hasUncertain) return;

  deps.setPendingBatch(null);
  const failedCount = Object.keys(failedRows).length;
  if (
    !globalError &&
    failedCount === 0 &&
    succeeded.length === input.total &&
    succeeded.length > 0
  ) {
    deps.onCompletedAll(succeeded);
  } else if (succeeded.length > 0) {
    deps.setNotice(deps.messages.batchPartialNotice(succeeded.length, input.total));
    deps.setError(globalError || deps.messages.batchPartialError(input.total - succeeded.length));
  } else {
    deps.setError(globalError || Object.values(failedRows)[0] || deps.messages.rejected);
  }
}
