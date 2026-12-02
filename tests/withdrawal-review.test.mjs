import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

let server, review;
before(async () => {
  server = await createServer({
    configFile: false,
    envFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, watch: null, ws: false },
  });
  review = await server.ssrLoadModule('/src/features/orders/lib/withdrawalReview.ts');
});
after(async () => server?.close());

const saved = {
  recipientName: 'Seller',
  recipientPhone: '0900000000',
  address: '12 Test Street',
  provinceCode: '01',
  wardCode: '00001',
  version: 4,
};
const stock = {
  warehouseId: 'warehouse-a',
  productId: 'product-a',
  lotId: 'lot-a',
  warehouseName: 'Hanoi',
  productName: 'Blue trousers',
  sku: 'PANTS-BLUE',
  lotCode: 'LOT-IDENTITY-UNCHANGED',
  availableQty: 98,
};

test('changing any destination field prevents a new withdrawal until saved or reverted', () => {
  assert.equal(review.withdrawalReviewError(saved, saved, stock, 1), null);
  for (const change of [
    { recipientName: 'Other' },
    { recipientPhone: '0911111111' },
    { address: '99 Other Street' },
    { provinceCode: '02' },
    { wardCode: '00002' },
  ]) {
    const edited = { ...saved, ...change };
    assert.equal(review.withdrawalReviewError(saved, edited, stock, 1), 'ADDRESS_UNSAVED');
    assert.equal(review.withdrawalReviewError({ ...edited, version: 5 }, edited, stock, 1), null);
    assert.equal(review.withdrawalReviewError(saved, saved, stock, 1), null);
  }
});

test('review never accepts missing address, missing stock or an invalid stock quantity', () => {
  assert.equal(review.withdrawalReviewError(null, saved, stock, 1), 'UNAVAILABLE');
  assert.equal(review.withdrawalReviewError(saved, saved, undefined, 1), 'UNAVAILABLE');
  for (const qty of [0, -1, 1.5, 99, Number.NaN]) {
    assert.equal(review.withdrawalReviewError(saved, saved, stock, qty), 'UNAVAILABLE');
  }
  assert.equal(review.withdrawalReviewError(saved, saved, stock, 98), null);
});

test('destination review resolves names by division type and parent and preserves unknown codes', () => {
  const locations = [
    { code: '01', name: 'Hanoi', type: 'PROVINCE', parentCode: null },
    { code: '00001', name: 'Wrong province ward', type: 'WARD', parentCode: '02' },
    { code: '00001', name: 'Ba Dinh', type: 'WARD', parentCode: '01' },
  ];
  assert.equal(review.withdrawalAddressLine(saved, locations), '12 Test Street, Ba Dinh, Hanoi');
  assert.equal(review.withdrawalAddressLine(saved, []), '12 Test Street, 00001, 01');
});

test('stock option starts with product identity and retains complete warehouse, lot and quantity', () => {
  const label = review.withdrawalStockLabel(stock);
  assert.equal(label.startsWith('Blue trousers · PANTS-BLUE'), true);
  for (const value of ['Hanoi', 'LOT-IDENTITY-UNCHANGED', '98'])
    assert.equal(label.includes(value), true);
  assert.notEqual(label, review.withdrawalStockLabel({ ...stock, lotCode: 'ANOTHER-LOT' }));
});

test('suggested address builder fills shop profile, normalizes +84 phones, and filters invalid codes', () => {
  const locations = [
    { code: '79', name: 'TP. Hồ Chí Minh', type: 'PROVINCE', parentCode: null },
    { code: '26734', name: 'Phường Bến Nghé', type: 'WARD', parentCode: '79' },
  ];
  assert.deepEqual(
    review.buildSuggestedAddressDraft(
      {
        recipientName: 'Nguyễn Văn A',
        recipientPhone: '+84 901 234 567',
        address: '12 Lê Lợi',
        provinceCode: '79',
        wardCode: '26734',
      },
      { fullName: 'Fallback Owner', phone: '0911111111' },
      locations,
    ),
    {
      recipientName: 'Nguyễn Văn A',
      recipientPhone: '0901234567',
      address: '12 Lê Lợi',
      provinceCode: '79',
      wardCode: '26734',
    },
  );
  assert.deepEqual(
    review.buildSuggestedAddressDraft(
      {
        recipientName: '',
        recipientPhone: 'invalid',
        address: '12 Lê Lợi',
        provinceCode: '99',
        wardCode: '26734',
      },
      { fullName: 'Fallback Owner', phone: '84909998888' },
      locations,
    ),
    {
      recipientName: 'Fallback Owner',
      recipientPhone: '0909998888',
      address: '12 Lê Lợi',
      provinceCode: '',
      wardCode: '',
    },
  );
});

test('batch review validates unsaved edits on existing address, selected lots, and quantities', () => {
  assert.equal(review.withdrawalBatchReviewError(null, saved, [{ item: stock, qty: 10 }]), null);
  assert.equal(review.withdrawalBatchReviewError(saved, saved, []), 'NO_ITEMS');
  assert.equal(
    review.withdrawalBatchReviewError(saved, saved, [{ item: stock, qty: 99 }]),
    'INVALID_QTY',
  );
  assert.equal(
    review.withdrawalBatchReviewError(saved, { ...saved, recipientName: 'Edited' }, [
      { item: stock, qty: 5 },
    ]),
    'ADDRESS_UNSAVED',
  );
  assert.equal(
    review.withdrawalBatchReviewError(saved, saved, [{ item: stock, qty: 98 }]),
    null,
  );
});
