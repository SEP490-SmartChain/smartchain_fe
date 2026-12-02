/**
 * Public API của feature `orders`.
 *
 * Feature khác CHỈ được import qua file này — không với tay vào file nội bộ.
 * (FE dependency rule #2, SDD mục 1.2.1)
 */
export {};
export { SellerOrders } from './components/SellerOrders';
export { PickingWorkspace } from './components/PickingWorkspace';
export { OutboundWorkspace } from './components/OutboundWorkspace';
export type {
  OutboundSeller,
  OutboundWarehouse,
  OutboundWarehouseScope,
} from './types/outboundWarehouse.types';

export { SellerWithdrawalForm } from './components/SellerWithdrawalForm';
export { orderScope } from './lib/orderScope';

export { OrderPolicySettings } from './components/OrderPolicySettings';
export { SellerDispatchPolicySettings } from './components/SellerDispatchPolicySettings';
export { PackingWorkspace } from './components/PackingWorkspace';

export { HandoverWorkspace } from './components/HandoverWorkspace';
export { OperationsCancellationWorkspace } from './components/OperationsCancellationWorkspace';
export {
  ExceptionInvestigation,
  OperationsExceptionQueue,
} from './components/OperationsExceptionQueue';
export { ExceptionAddressCorrection } from './components/ExceptionAddressCorrection';
export { pendingExceptionCommand } from './lib/exceptionPending';
