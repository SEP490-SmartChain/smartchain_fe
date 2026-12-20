import { useEffect, useState } from 'react';

import { useTranslations } from 'next-intl';

import { Alert, Button } from '@/components/Common';
import { PdfPage } from '@/components/Common/pdf-viewer/components/PdfPage';
import { usePdfDocument } from '@/components/Common/pdf-viewer/hooks/usePdfDocument';

import type { LabelPreviewProps } from './LabelPreview';

export default function LabelDocument({
  trackingNumber,
  load,
}: Omit<LabelPreviewProps, 'onClose'>) {
  const t = useTranslations('Shipments');
  const pdf = useTranslations('Commercial');
  const [page, setPage] = useState(1);
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(100);
  const { pdfDoc, numPages, error } = usePdfDocument(url, Boolean(url));

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;
    void load(controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [load]);

  return (
    <>
      {failed || error ? (
        <Alert variant="error">{t('labelPreviewError')}</Alert>
      ) : pdfDoc && numPages ? (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="break-all font-mono text-sm">{trackingNumber}</span>
            {numPages > 1 && (
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page === 1}
                  onClick={() => setPage(page - 1)}
                >
                  {pdf('pdfPrevious')}
                </Button>
                <span role="status">{pdf('pdfPage', { page, total: numPages })}</span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page === numPages}
                  onClick={() => setPage(page + 1)}
                >
                  {pdf('pdfNext')}
                </Button>
              </div>
            )}
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                aria-label={t('zoomOut')}
                disabled={zoom <= 100}
                onClick={() => setZoom(zoom - 50)}
              >
                −
              </Button>
              <span role="status">{zoom}%</span>
              <Button
                size="sm"
                variant="outline"
                aria-label={t('zoomIn')}
                disabled={zoom >= 300}
                onClick={() => setZoom(zoom + 50)}
              >
                +
              </Button>
            </div>
          </div>
          <div className="max-h-[68dvh] overflow-auto">
            <div style={{ width: `${zoom}%` }} className="[&_canvas]:w-full">
              <PdfPage
                key={page}
                pdfDoc={pdfDoc}
                pageNumber={page}
                scale={3}
                onVisible={() => undefined}
              />
            </div>
          </div>
        </>
      ) : (
        <p role="status">{t('loading')}</p>
      )}
    </>
  );
}
