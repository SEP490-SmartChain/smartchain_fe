import { useOutletContext } from 'react-router-dom';

import { PickingWorkspace, type OutboundWarehouseScope } from '@/features/orders';

export default function PickingPage() {
  const scope = useOutletContext<OutboundWarehouseScope | undefined>();
  return <PickingWorkspace scope={scope} />;
}
