import { Banknote, CalendarClock, FileUp, ListChecks } from 'lucide-react';
import { useTranslations } from 'next-intl';

const STEPS = [
  { key: 'upload', Icon: FileUp },
  { key: 'money', Icon: Banknote },
  { key: 'close', Icon: ListChecks },
  { key: 'payout', Icon: CalendarClock },
] as const;

/** BWF-09: the order the Accountant follows, from the carrier file to the weekly seller payout. */
export function SettlementFlowGuide() {
  const t = useTranslations('SettlementGuide');
  return (
    <ol aria-label={t('label')} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {STEPS.map(({ key, Icon }, index) => (
        <li
          key={key}
          className="flex gap-3 rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-elevated)] p-4"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[var(--sc-primary-alpha-12)] text-[var(--sc-primary)]">
            <Icon size={18} aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="m-0 text-sm font-semibold text-[var(--sc-text-primary)]">
              {index + 1}. {t(`${key}.title`)}
            </p>
            <p className="m-0 mt-1 text-xs leading-5 text-[var(--sc-text-secondary)]">
              {t(`${key}.help`)}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
