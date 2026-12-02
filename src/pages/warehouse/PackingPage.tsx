import { useOutletContext } from 'react-router-dom';

import { PackingWorkspace, type OutboundWarehouseScope } from '@/features/orders';

export default function PackingPage() {
  const scope = useOutletContext<OutboundWarehouseScope | undefined>();
  return <PackingWorkspace scope={scope} />;
}
