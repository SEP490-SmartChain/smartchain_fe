import { lazy, Suspense } from 'react';

import { useTranslations } from 'next-intl';

import Modal from '@/components/Common/Modal/Modal';

const LabelDocument = lazy(() => import('./LabelDocument'));

export interface LabelPreviewProps {
  trackingNumber: string | null;
  load: (signal: AbortSignal) => Promise<Blob>;
  onClose: () => void;
}

export default function LabelPreview({ trackingNumber, load, onClose }: LabelPreviewProps) {
  const t = useTranslations('Shipments');
  return (
    <Modal isOpen onClose={onClose} title={t('viewLabel')} width="940px">
      <Suspense fallback={<p role="status">{t('loading')}</p>}>
        <LabelDocument trackingNumber={trackingNumber} load={load} />
      </Suspense>
    </Modal>
  );
}
