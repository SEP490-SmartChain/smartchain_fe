import { useOutletContext } from 'react-router-dom';

import { HandoverWorkspace, type OutboundWarehouseScope } from '@/features/orders';

export default function HandoverPage() {
  const scope = useOutletContext<OutboundWarehouseScope | undefined>();
  return <HandoverWorkspace scope={scope} />;
}
