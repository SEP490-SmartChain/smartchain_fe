export interface OutboundWarehouse {
  id: string;
  name: string;
  code: string;
}

export interface OutboundSeller {
  id: string;
  name: string;
}

export interface OutboundWarehouseScope {
  warehouse: OutboundWarehouse;
  seller?: OutboundSeller;
  warehouseCount: number;
  onNavigationLockChange: (locked: boolean) => void;
}
