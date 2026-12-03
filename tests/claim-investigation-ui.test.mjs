import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { createServer } from 'vite';

let server, Form, auth, policy, statusHelper;
const messages = JSON.parse(readFileSync(new URL('../messages/vi.json', import.meta.url), 'utf8'));
const claim = {
  id: '00001314-0000-4000-8000-000000000001',
  version: 4,
  status: 'INVESTIGATING',
  responsibility: 'ORCA_WAREHOUSE',
  investigationNote: 'Đã đối chiếu ảnh tại kho',
  investigationCompletedAt: '2026-11-03T12:00:00Z',
  evidence: [{ verifiedAt: '2026-11-03T11:00:00Z' }],
  canInvestigate: true,
};
before(async () => {
  server = await createServer({
    configFile: false,
    envFile: false,
    esbuild: { jsx: 'automatic' },
    optimizeDeps: { noDiscovery: true, include: [] },
    root: fileURLToPath(new URL('..', import.meta.url)),
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    server: { middlewareMode: true, watch: null, ws: false },
  });
  ({ ClaimReviewForm: Form } = await server.ssrLoadModule(
    '/src/features/claims/components/ClaimReviewForm.tsx',
  ));
  statusHelper = await server.ssrLoadModule('/src/features/claims/lib/claimStatus.ts');
  ({ useAuthStore: auth } = await server.ssrLoadModule('/src/stores/authStore.ts'));
  policy = await server.ssrLoadModule('/src/lib/accessPolicy.ts');
});
after(async () => server?.close());
function render(overrides = {}, role = 'OPS_DISPATCHER', mode = 'investigate') {
  auth.getState().setSession({
    accessToken: 'synthetic',
    expiresIn: 900,
    user: {
      userId: claim.id,
      tenantId: role === 'SELLER_OWNER' ? claim.id : null,
      actorScope: role === 'SELLER_OWNER' ? 'TENANT' : 'PLATFORM',
      roles: [role],
      permissions: [],
      warehouseIds: [],
      email: 'test@example.test',
      fullName: 'Synthetic',
    },
  });
  // Zustand's server snapshot is the initial state; seed it for this SSR-only render.
  auth.getInitialState().user = auth.getState().user;
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: 'vi', messages, timeZone: 'Asia/Ho_Chi_Minh' },
      createElement(Form, {
        claim: { ...claim, ...overrides },
        mode,
        scope: {},
        signal: new AbortController().signal,
        onChanged() {},
      }),
    ),
  );
}
test('completed Ops investigation shows saved summary and explicit update, without a blank form', () => {
  const html = render();
  assert.match(html, /Đã đối chiếu ảnh tại kho/);
  assert.match(html, /Chờ kế toán xem xét/);
  assert.match(html, /Cập nhật điều tra/);
  assert.doesNotMatch(html, /<form|<textarea|type="checkbox"/);
  assert.equal((html.match(/Kết quả điều tra/g) ?? []).length, 1);
});
test('saved draft is collapsed but explicitly requires completion', () => {
  const html = render({ investigationCompletedAt: null });
  assert.match(html, /Đã đối chiếu ảnh tại kho/);
  assert.match(html, /Chờ ORCA kiểm tra bằng chứng và hoàn tất điều tra/);
  assert.match(html, /Cập nhật điều tra/);
  assert.doesNotMatch(html, /<form/);
});
test('first investigation opens a form; read-only roles never receive Ops edit actions', () => {
  assert.match(render({ investigationNote: null, investigationCompletedAt: null }), /<form/);
  for (const role of ['SELLER_OWNER', 'ORCA_ACCOUNTANT', 'ORCA_ADMIN']) {
    const html = render({}, role);
    assert.match(html, /Đã đối chiếu ảnh tại kho/);
    assert.doesNotMatch(html, /Cập nhật điều tra|<form/);
  }
  assert.equal(
    render({ investigationNote: null, investigationCompletedAt: null }, 'SELLER_OWNER'),
    '',
  );
});
test('closed investigation remains read-only even for Ops', () => {
  assert.doesNotMatch(
    render({ status: 'APPROVED', canInvestigate: false }),
    /Cập nhật điều tra|<form|Chờ kế toán xem xét/,
  );
});
test('evidence terminology describes the business purpose and scoped access', () => {
  assert.equal(messages.Claims.evidence, 'Ảnh minh chứng');
  assert.equal(messages.Claims.addPhoto, 'Thêm ảnh minh chứng');
  assert.match(messages.Claims.evidenceHint, /quyền truy cập/);
});
test('photo upload stays with Owner and Ops; investigation and decision remain separate duties', () => {
  for (const role of [
    'SELLER_OWNER',
    'SELLER_STAFF',
    'OPS_DISPATCHER',
    'WAREHOUSE_MANAGER',
    'WAREHOUSE_STAFF',
    'ORCA_ACCOUNTANT',
    'ORCA_ADMIN',
  ]) {
    assert.equal(
      policy.can([role], 'claims.evidence.add'),
      ['SELLER_OWNER', 'OPS_DISPATCHER'].includes(role),
      role,
    );
    assert.equal(policy.can([role], 'claims.investigate'), role === 'OPS_DISPATCHER', role);
    assert.equal(policy.can([role], 'claims.decide'), role === 'ORCA_ACCOUNTANT', role);
  }
});

test('Accountant decision waits for completed investigation and verified evidence', () => {
  const submitButton = (html) => html.match(/<button\b[^>]*type="submit"[^>]*>/)?.[0] ?? '';
  const disabled = /(?:^|\s)disabled(?:=""|\s|>)/;
  const notReady = render(
    { canDecide: true, investigationCompletedAt: null, evidence: [{ verifiedAt: null }] },
    'ORCA_ACCOUNTANT',
    'decide',
  );
  assert.match(submitButton(notReady), disabled);

  const ready = render({ canDecide: true }, 'ORCA_ACCOUNTANT', 'decide');
  assert.doesNotMatch(submitButton(ready), disabled);
  const sellerLiability = render(
    { canDecide: true, responsibility: 'SELLER' },
    'ORCA_ACCOUNTANT',
    'decide',
  );
  assert.match(sellerLiability, /<option\b[^>]*value="APPROVE"[^>]*disabled/);
  assert.equal(render({ canDecide: true }, 'OPS_DISPATCHER', 'decide'), '');
});

test('carrier option is disabled with explanation when parcel has no confirmed shipment', () => {
  const noShipment = render({
    investigationNote: null,
    investigationCompletedAt: null,
    responsibility: null,
    hasConfirmedShipment: false,
    evidence: [],
  });
  assert.match(noShipment, /<option\b[^>]*value="CARRIER"[^>]*disabled/);
  assert.match(noShipment, /chưa có vận đơn hợp lệ/);
  assert.match(noShipment, /Cần có ít nhất 1 ảnh minh chứng đã xác minh/);

  const withShipment = render({
    investigationNote: null,
    investigationCompletedAt: null,
    responsibility: null,
    hasConfirmedShipment: true,
    carrierName: 'GHN',
    shipmentTrackingNumber: 'GHN-001',
  });
  assert.doesNotMatch(withShipment, /<option\b[^>]*value="CARRIER"[^>]*disabled/);
  assert.match(withShipment, /GHN · GHN-001/);
});

test('claimStatusBadge and deriveClaimProgress cover all claim lifecycle states', () => {
  assert.equal(statusHelper.claimStatusBadge('OPEN'), 'info');
  assert.equal(statusHelper.claimStatusBadge('INVESTIGATING'), 'warning');
  assert.equal(statusHelper.claimStatusBadge('APPROVED'), 'info');
  assert.equal(statusHelper.claimStatusBadge('CREDITED'), 'success');
  assert.equal(statusHelper.claimStatusBadge('REJECTED'), 'error');

  const needEvidence = statusHelper.deriveClaimProgress({
    status: 'OPEN',
    creditState: 'NOT_APPROVED',
    investigationCompletedAt: null,
    responsibility: null,
    evidence: [],
  });
  assert.equal(needEvidence.nextStepKey, 'needEvidence');
  assert.equal(needEvidence.steps[0].state, 'current');

  const needDecision = statusHelper.deriveClaimProgress({
    status: 'INVESTIGATING',
    creditState: 'NOT_APPROVED',
    investigationCompletedAt: '2026-11-03T12:00:00Z',
    responsibility: 'ORCA_WAREHOUSE',
    evidence: [{ verifiedAt: '2026-11-03T11:00:00Z' }],
  });
  assert.equal(needDecision.nextStepKey, 'needDecision');
  assert.equal(needDecision.steps[2].state, 'current');

  const credited = statusHelper.deriveClaimProgress({
    status: 'CREDITED',
    creditState: 'POSTED',
    investigationCompletedAt: '2026-11-03T12:00:00Z',
    responsibility: 'ORCA_WAREHOUSE',
    evidence: [{ verifiedAt: '2026-11-03T11:00:00Z' }],
  });
  assert.equal(credited.nextStepKey, 'credited');
  assert.deepEqual(
    credited.steps.map((s) => s.state),
    ['done', 'done', 'done', 'done'],
  );

  const rejected = statusHelper.deriveClaimProgress({
    status: 'REJECTED',
    creditState: 'NOT_APPROVED',
    investigationCompletedAt: '2026-11-03T12:00:00Z',
    responsibility: 'SELLER',
    evidence: [{ verifiedAt: '2026-11-03T11:00:00Z' }],
  });
  assert.equal(rejected.nextStepKey, 'rejected');
  assert.equal(rejected.steps[2].state, 'rejected');
  assert.equal(rejected.steps[3].state, 'skipped');
});
