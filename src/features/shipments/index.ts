/**
 * Public API của feature `shipments`.
 *
 * Feature khác CHỈ được import qua file này — không với tay vào file nội bộ.
 * (FE dependency rule #2, SDD mục 1.2.1)
 */
import { shipmentApi } from './api/shipmentApi';

export {};
export { ShipmentManager } from './components/ShipmentManager';
export { getCarrierDisplayInfo } from './lib/carrierTracking';
export { default as LabelPreview } from './components/LabelPreview';
export { CarrierBreakerPanel } from './components/CarrierBreakerPanel';
export {
  SlaExceptionsPanel,
  computeOverdueElapsed,
  mapFulfillmentStatusToStageKey,
  type FulfillmentStageKey,
  type SlaOverdueElapsed,
} from './components/SlaExceptionsPanel';

export const slaExceptionCommands = {
  assign: (id: string, signal?: AbortSignal) => shipmentApi.assignSlaException(id, signal),
  retryLabel: (id: string, signal?: AbortSignal) => shipmentApi.retryLabelException(id, signal),
};
