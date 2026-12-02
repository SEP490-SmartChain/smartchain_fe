import type { WithdrawalOptions } from '../api/withdrawalApi';

type Address = NonNullable<WithdrawalOptions['address']>;
type AddressValues = Omit<Address, 'version'>;
type Choice = WithdrawalOptions['items'][number];
type Location = {
  code: string;
  name: string;
  type: 'PROVINCE' | 'WARD';
  parentCode: string | null;
};

export function withdrawalReviewError(
  saved: Address | null | undefined,
  draft: AddressValues,
  choice: Choice | undefined,
  qty: number,
): 'ADDRESS_UNSAVED' | 'UNAVAILABLE' | null {
  if (!saved) return 'UNAVAILABLE';
  const fields = [
    'recipientName',
    'recipientPhone',
    'address',
    'provinceCode',
    'wardCode',
  ] as const;
  if (fields.some((field) => saved[field] !== draft[field])) return 'ADDRESS_UNSAVED';
  if (!choice || !Number.isInteger(qty) || qty < 1 || qty > choice.availableQty) {
    return 'UNAVAILABLE';
  }
  return null;
}

export function withdrawalAddressLine(address: Address, locations: Location[]): string {
  const province = locations.find(
    (item) => item.type === 'PROVINCE' && item.code === address.provinceCode,
  );
  const ward = locations.find(
    (item) =>
      item.type === 'WARD' &&
      item.code === address.wardCode &&
      item.parentCode === address.provinceCode,
  );
  return [
    address.address,
    ward?.name ?? address.wardCode,
    province?.name ?? address.provinceCode,
  ].join(', ');
}

export function withdrawalStockLabel(choice: Choice): string {
  return `${choice.productName} · ${choice.sku} · ${choice.warehouseName} · ${choice.lotCode} (${choice.availableQty})`;
}

export function withdrawalItemKey(
  item: Pick<Choice, 'warehouseId' | 'productId' | 'lotId'>,
): string {
  return [item.warehouseId, item.productId, item.lotId].join(':');
}

export function normalizeWithdrawalPhone(raw: string | null | undefined): string {
  if (!raw) return '';
  let digits = raw.trim().replace(/[ ()-]/g, '');
  if (/^\+84\d{9}$/.test(digits)) digits = '0' + digits.slice(3);
  else if (/^84\d{9}$/.test(digits)) digits = '0' + digits.slice(2);
  return /^0[0-9]{9}$/.test(digits) ? digits : '';
}

export function buildSuggestedAddressDraft(
  suggested: WithdrawalOptions['suggestedAddress'],
  authUser: { fullName?: string | null; phone?: string | null } | null | undefined,
  locations: Location[],
): AddressValues {
  const recipientName = suggested?.recipientName?.trim() || authUser?.fullName?.trim() || '';
  const recipientPhone =
    normalizeWithdrawalPhone(suggested?.recipientPhone) ||
    normalizeWithdrawalPhone(authUser?.phone);
  const address = suggested?.address?.trim() || '';
  const rawProvince = suggested?.provinceCode?.trim() || '';
  const provinceCode = locations.some((l) => l.type === 'PROVINCE' && l.code === rawProvince)
    ? rawProvince
    : '';
  const rawWard = suggested?.wardCode?.trim() || '';
  const wardCode =
    provinceCode &&
    locations.some((l) => l.type === 'WARD' && l.code === rawWard && l.parentCode === provinceCode)
      ? rawWard
      : '';
  return {
    recipientName,
    recipientPhone,
    address,
    provinceCode,
    wardCode,
  };
}

export function withdrawalBatchReviewError(
  saved: Address | null | undefined,
  draft: AddressValues,
  selectedRows: ReadonlyArray<{ item: Choice; qty: number }>,
): 'ADDRESS_UNSAVED' | 'NO_ITEMS' | 'INVALID_QTY' | null {
  if (saved) {
    const fields = [
      'recipientName',
      'recipientPhone',
      'address',
      'provinceCode',
      'wardCode',
    ] as const;
    if (fields.some((field) => saved[field] !== draft[field])) return 'ADDRESS_UNSAVED';
  }
  if (selectedRows.length === 0) return 'NO_ITEMS';
  if (
    selectedRows.some(
      (row) => !Number.isInteger(row.qty) || row.qty < 1 || row.qty > row.item.availableQty,
    )
  ) {
    return 'INVALID_QTY';
  }
  return null;
}
