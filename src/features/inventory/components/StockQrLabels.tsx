import { useEffect, useMemo, useState } from 'react';

import { createPortal } from 'react-dom';

import { QrCode } from 'lucide-react';
import { useTranslations } from 'next-intl';
import QRCode from 'qrcode';

import { Alert } from '@/components/Common/Alert/Alert';
import { Button } from '@/components/Common/Button/Button';
import Modal from '@/components/Common/Modal/Modal';
import { useAuthStore } from '@/stores/authStore';

export type StockQrKind = 'all' | 'combined' | 'bin' | 'sku' | 'lot';

export interface StockQrLineItem {
  readonly key: string;
  readonly sku: string;
  readonly productName?: string | null;
  readonly binCode?: string | null;
  readonly lotCode?: string | null;
  readonly shopName?: string | null;
}

interface StockQrEntry {
  key: string;
  title: string;
  meta: string;
  value: string;
}

export function StockQrLabels({
  title,
  items,
  label,
  size = 'sm',
  variant = 'outline',
}: {
  readonly title: string;
  readonly items: readonly StockQrLineItem[];
  readonly label?: string;
  readonly size?: 'sm' | 'md';
  readonly variant?: 'outline' | 'ghost' | 'secondary';
}) {
  const t = useTranslations('InventoryDetail');
  const principal = useAuthStore((s) => s.user);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<StockQrKind>('all');
  const [index, setIndex] = useState(0);
  const [error, setError] = useState(false);
  const [qrMap, setQrMap] = useState(() => new Map<string, string>());

  useEffect(() => {
    setOpen(false);
    setError(false);
  }, [principal]);

  const entries = useMemo<StockQrEntry[]>(() => {
    const visible = items.slice(0, 200);
    const list: StockQrEntry[] = [];
    for (const item of visible) {
      const bin = item.binCode?.trim() || '';
      const sku = item.sku.trim();
      const lot = item.lotCode?.trim() || '';
      const metaParts = [item.productName?.trim(), item.shopName?.trim()].filter(
        (part): part is string => Boolean(part),
      );
      const meta = metaParts.join(' · ') || sku;

      if ((kind === 'all' || kind === 'combined') && bin && sku) {
        const combinedValue = `ORCA-COUNT:${bin}|${sku}|${lot}`;
        list.push({
          key: `${item.key}:combined`,
          title: t('qrLabelCombined', { sku }),
          meta: `${bin}${lot ? ` · ${lot}` : ''}`,
          value: combinedValue,
        });
      }
      if ((kind === 'all' || kind === 'bin') && bin) {
        list.push({
          key: `${item.key}:bin`,
          title: t('qrLabelBin', { value: bin }),
          meta,
          value: bin,
        });
      }
      if ((kind === 'all' || kind === 'sku') && sku) {
        list.push({
          key: `${item.key}:sku`,
          title: t('qrLabelSku', { value: sku }),
          meta,
          value: sku,
        });
      }
      if ((kind === 'all' || kind === 'lot') && lot) {
        list.push({
          key: `${item.key}:lot`,
          title: t('qrLabelLot', { value: lot }),
          meta,
          value: lot,
        });
      }
    }
    return list;
  }, [items, kind, t]);

  useEffect(() => {
    if (!open || entries.length === 0) return;
    let cancelled = false;
    void Promise.all(
      entries.map(async (entry) => {
        const url = await QRCode.toDataURL(entry.value, {
          width: 168,
          margin: 2,
          errorCorrectionLevel: 'M',
        });
        return [entry.value, url] as const;
      }),
    )
      .then((pairs) => {
        if (!cancelled) {
          setQrMap(new Map(pairs));
          setError(false);
        }
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, entries]);

  if (!items.length) return null;

  const activeIndex = entries.length ? Math.min(index, entries.length - 1) : 0;
  const active = entries[activeIndex];
  const modalTitle = `${t('qrModalTitle')} · ${title}`;
  const printLabels = () => {
    try {
      window.print();
      setError(false);
    } catch {
      setError(true);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant={variant}
        size={size}
        onClick={() => {
          setKind('all');
          setIndex(0);
          setOpen(true);
        }}
      >
        <QrCode size={15} aria-hidden="true" />
        {label ?? t('viewQr')}
      </Button>
      {open && (
        <Modal isOpen onClose={() => setOpen(false)} title={modalTitle} width="540px">
          <div className="space-y-4">
            <p className="text-sm text-[var(--sc-text-secondary)]">{t('qrHint')}</p>
            <div className="flex flex-wrap gap-2">
              {(['all', 'combined', 'bin', 'sku', 'lot'] as const).map((option) => (
                <Button
                  key={option}
                  type="button"
                  size="sm"
                  variant={kind === option ? 'primary' : 'outline'}
                  aria-pressed={kind === option}
                  onClick={() => {
                    setKind(option);
                    setIndex(0);
                  }}
                >
                  {t(`qrFilter.${option}`)}
                </Button>
              ))}
            </div>
            {error && <Alert variant="error" title={t('printError')} />}
            {active ? (
              <figure
                key={active.key}
                className="flex flex-col items-center rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-elevated)] p-3 text-center"
              >
                <figcaption
                  aria-live="polite"
                  className="text-sm font-semibold text-[var(--sc-text-primary)]"
                >
                  {active.title}
                </figcaption>
                <p className="mt-0.5 text-xs text-[var(--sc-text-secondary)]">{active.meta}</p>
                <div className="my-2 flex min-h-[152px] items-center justify-center">
                  {qrMap.has(active.value) && (
                    <img
                      src={qrMap.get(active.value)}
                      alt={`QR ${active.value}`}
                      width={152}
                      height={152}
                      className="rounded border border-[var(--sc-border-default)] bg-white p-1"
                    />
                  )}
                </div>
                <p className="break-all font-mono text-xs text-[var(--sc-text-primary)]">
                  {active.value}
                </p>
              </figure>
            ) : (
              <p className="rounded-xl border border-dashed border-[var(--sc-border-default)] p-4 text-center text-sm text-[var(--sc-text-secondary)]">
                {t('qrUnavailable')}
              </p>
            )}
            {entries.length > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={activeIndex === 0}
                  onClick={() => setIndex(activeIndex - 1)}
                >
                  {t('previousQr')}
                </Button>
                <span className="text-xs text-[var(--sc-text-secondary)]">
                  {t('qrProgress', { step: activeIndex + 1, total: entries.length })}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={activeIndex === entries.length - 1}
                  onClick={() => setIndex(activeIndex + 1)}
                >
                  {t('nextQr')}
                </Button>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                {t('closeQr')}
              </Button>
              <Button
                type="button"
                disabled={!entries.length || entries.some((entry) => !qrMap.has(entry.value))}
                onClick={printLabels}
              >
                {t('printQr')}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div id="orca-stock-qr-print">
            <h1 className="mb-3 break-words text-base font-semibold text-black">{modalTitle}</h1>
            <div className="stock-qr-grid">
              {entries.map((entry) => (
                <figure key={entry.key} className="stock-qr-label">
                  <figcaption className="stock-qr-title">{entry.title}</figcaption>
                  <p className="stock-qr-meta">{entry.meta}</p>
                  <div className="stock-qr-codes">
                    {qrMap.has(entry.value) && (
                      <img
                        src={qrMap.get(entry.value)}
                        alt={`QR ${entry.value}`}
                        width={152}
                        height={152}
                        className="stock-qr-img"
                      />
                    )}
                  </div>
                  <p className="stock-qr-value">{entry.value}</p>
                </figure>
              ))}
            </div>
            <style>{`#orca-stock-qr-print {display:none} .stock-qr-grid {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6mm} .stock-qr-label {padding:4mm;background:white;color:black;text-align:center;break-inside:avoid;border:1px solid black} .stock-qr-title {font-size:9pt;font-weight:700;margin-bottom:1mm} .stock-qr-meta {font-size:8pt;margin:0 0 2mm} .stock-qr-codes {display:flex;justify-content:center;margin:2mm 0} .stock-qr-img {display:block;width:36mm;height:36mm;image-rendering:pixelated} .stock-qr-value {font-size:8pt;margin:2mm 0 0;overflow-wrap:anywhere;font-family:monospace} @media print {body > * {display:none !important} body > #orca-stock-qr-print {display:block !important} @page {size:A4;margin:10mm} }`}</style>
          </div>,
          document.body,
        )}
    </>
  );
}
