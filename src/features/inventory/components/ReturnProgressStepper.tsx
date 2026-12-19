import type { ReactNode } from 'react';

import { Check, XCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { getReturnProgressStep } from '../lib/returnDisplay';

export { getReturnProgressStep } from '../lib/returnDisplay';

const STEP_KEYS = ['stepRequested', 'stepTransit', 'stepInspection', 'stepDone'] as const;

export function ReturnProgressStepper({
  status,
  trackingCode,
}: {
  status: string;
  trackingCode?: ReactNode;
}) {
  const t = useTranslations('Returns');
  const { stage, completedAll, cancelled } = getReturnProgressStep(status);

  if (cancelled) {
    return (
      <div className="flex items-center gap-2 rounded-[10px] border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)] px-3.5 py-2.5 text-xs text-[var(--sc-text-secondary)]">
        <XCircle size={15} aria-hidden="true" className="shrink-0 text-[var(--sc-error)]" />
        <span>{t('hintCancelled')}</span>
      </div>
    );
  }

  return (
    <ol
      aria-label={t('progressLabel')}
      className="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-2.5 rounded-[10px] border border-[var(--sc-border-light)] bg-[var(--sc-bg-secondary)]/40 px-3.5 py-3 sm:grid-cols-4 sm:gap-2"
    >
      {STEP_KEYS.map((key, index) => {
        const isDone = completedAll || index < stage;
        const isCurrent = !completedAll && index === stage;
        const hasNext = index < STEP_KEYS.length - 1;
        return (
          <li key={key} className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                isDone
                  ? 'bg-[var(--sc-success)] text-white'
                  : isCurrent
                    ? 'border-2 border-[var(--sc-primary)] bg-[var(--sc-primary-alpha-12)] text-[var(--sc-primary)]'
                    : 'border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] text-[var(--sc-text-tertiary)]'
              }`}
            >
              {isDone ? <Check size={13} strokeWidth={2.5} /> : index + 1}
            </span>
            <span
              className={`min-w-0 text-xs ${
                isCurrent
                  ? 'font-semibold text-[var(--sc-text-primary)]'
                  : isDone
                    ? 'font-medium text-[var(--sc-text-primary)]'
                    : 'text-[var(--sc-text-tertiary)]'
              }`}
            >
              {t(key)}
              {key === 'stepTransit' && trackingCode && (
                <span className="mt-1 block">{trackingCode}</span>
              )}
            </span>
            {hasNext && (
              <span
                aria-hidden="true"
                className={`hidden h-px flex-1 sm:block ${
                  isDone ? 'bg-[var(--sc-success)]' : 'bg-[var(--sc-border-default)]'
                }`}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
