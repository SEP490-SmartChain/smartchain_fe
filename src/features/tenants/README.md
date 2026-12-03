# features/tenants

## ORCA-PLAN-SERVICES-001 included services

The plan editor loads the approved codes and bilingual names from commercial published
terms. Publishing requires that catalog and sends an array of codes. The latest version
of the selected plan provides the initial selection. Legacy descriptions remain visible
for reference. Each Seller view uses names from its own displayed plan version, including
an applied change in the quota panel. Selection only affects the displayed list.

## SS-1301 line disputes and immutable evidence

Statement detail reads full-statement open-dispute totals and the allowlisted
actual manual transfer from GET /v1/billing/statements/:id. These totals are
independent of line pagination. The original snapshot remains visible; corrections
show their ledger references and never edit issued invoices. Opening a dispute
advances the server statement version, so stale tabs must reload before another
review action. Existing Owner/Accountant/Admin policy and retry identities remain.
Older APIs may omit additive detail fields; the UI does not invent zero totals.
Backend contract: docs/SS-1301-STATEMENT-DISPUTES.md in smartchain_be.
Regression: tests/payout-workspace.test.mjs. No live bank transfer is initiated.

## SS-1299 Owner contract entry

The real Owner route, /settings/contract, mounts the quota/lifecycle panel for
ACCEPTED, CONFIRMED and TERMINATING current contracts through
SellerContractOnboarding. The existing contract.sign capability gates this
composition; Staff and other roles receive no new action or read authority.
Onboarding-only and terminated contracts do not load this panel. Plan changes
show the 00:00 Asia/Ho_Chi_Minh next-period boundary and the separate negotiated
Enterprise process. Existing backend approval and settlement checks remain
authoritative. Route composition regression: tests/contract-lifecycle-ui.test.mjs.

## SS-1022 invoice cycles

`CommercialBilling` now composes the fulfillment invoice workspace: seller/month/type
filters, cursor pagination, source-linked fee lines, deterministic PDF export and
read-only verified-bank-transfer instructions. It uses `/v1/billing/invoices` and
existing verified receipt endpoints; the browser never marks an invoice paid.
SERVICE documents summarize the operating ledger and cannot request the same fee
again. PLAN documents display as subscriptions. Accountant-only period closure
uses `invoice.period.close`, sourced from UC-123 and `finance.create`; issued
documents remain immutable. Seven-role/API regressions: `invoice-billing.test.mjs`.
Identity or selected seller/filter changes remount the workspace and cancel reads.
SePay initiation (S53), deposit-offset orchestration (S16) and email delivery (S19)
remain separate integrations; no mock success is shown for them.

The reviewed workspace uses semantic status badges, invoice totals for loaded
documents, Vietnamese/English fee labels, full references behind disclosures,
and invoice cards on small screens. The financial breadcrumb replaces the old
SaaS usage breadcrumb. Source evidence and full invoice numbers remain available
in detail; abbreviated list references are display only. Actual test API/DB
data, desktop and 390px mobile layouts were checked for SS-1022.

## SS-999 service tariffs

The service fees tab (`Phí dịch vụ`) on `/admin/tariffs` uses the shared `tariffs.manage`
policy for PLATFORM Admin/Accountant, with no additional seller or warehouse
access. Requests use `/v1/commercial/service-tariffs`; the backend rechecks live
roles and RLS. Service tariff authority does not grant plan publication.

Drafts use RHF/Zod, exact decimal-string prices, contiguous quantity tiers and
UTC input timestamps. Effective dates display in Vietnam time. Saving and
publishing require an audit reason and the server's `updatedAt` revision.
Published prices are read-only; closing their future window preserves content.
API failures retain the form; no local success is shown. Auth revision remounts
the manager and aborts pending reads/mutations.

Test contracts: `service-tariff-schema.test.mjs`, `service-tariff-api.test.mjs`.
The UI configures rates; it cannot post seller fees or calculate ledger balances.

## SS-990 ORCA commercial onboarding

Admin rows show the plan version, published bilateral agreement reference and signing availability. Initial publication lists available Basic or Standard versions without published terms. Replacement loads the published tariffs, commercial amounts, layout and SignNow configuration for that plan version, with a new agreement reference required. Superseded plan versions remain visible in the table for review.

Baseline: UC-08–UC-13 and BR-59; existing identity UC-01–UC-05 is reused.
Historical FE identifiers below are not the SS-990 requirement mapping.

- Owner `/settings/contract`: standard plans, prepared PDF, signNow embedded
  signing/window fallback, server polling, signed evidence and invoices.
- All new Owners see the same published Basic/Standard choices until they create
  a personal contract. Once a current contract exists, choices are hidden. Basic
  is 4,000,000 VND/month (1 warehouse, 500 parent orders, 10 m³) and Standard is
  12,000,000 VND/month (3 warehouses, 1,500 parent orders, 30 m³), with default
  3,000,000 VND deposit and 5,000,000 VND credit limit per SRS BR-52; historical
  contracts keep their original plan fee. Monthly fee, deposit and permitted
  service debt are distinct.
- New `BUSINESS_PROFILE_V1` terms require RHF/Zod contracting party declarations
  and explicit review before preparation. PDF previews are read-only; ORCA locks
  the declared details and server commercial data before opening signNow. Sample
  and prepared PDF windows have distinct names and instructions. Authenticated
  email, tenant, price and role cannot be supplied through this form.
- Admin Plans, Quotas and tenant Contract tab: immutable publication, custom
  inquiry/draft/PDF/confirmation, scheduled changes and guarded lifecycle.
- `/billing`: Owner own invoices/quotas; Accountant bank evidence/receipt;
  Admin financial read. Staff and warehouse roles have no financial actions.
- All HTTP uses `apiClient` and schemas; multipart uses `uploadForm`. Auth
  revisions/unmount cancel pending work. Signing URLs stay in memory;
  ReturnUrl cannot accept a contract or credit payment.

The seller shell reads live service status from the allowlisted auth profile and
shows pending/suspended/closed instructions across seller pages. New order/import
and ASN create/submit controls require ACTIVE service; read, profile, contract,
payment and eligible cancellation remain available. Backend gates are authoritative.
Navigation, browser focus and the status refresh action recheck the profile.

While the seller is pending activation and has no current contract, custom
inquiries load their persisted own-seller history from
`GET /v1/commercial/custom-inquiries`, including after a page reload. A pending
inquiry replaces the new-request form with its history. The entire inquiry panel
is hidden once the seller has a current contract. Dates use Asia/Ho_Chi_Minh;
failed loads show a retry without enabling an unverified duplicate request. The
API serializes concurrent fresh references.
Regression coverage: `tests/seller-subscription.test.mjs`, plus backend PostgreSQL
custom-inquiry concurrency and ASN service-state integration suites.

HTTP, localhost and IP-address deployments use the separate signing window so
the provider's return navigation does not hit local-network iframe restrictions.
Public HTTPS deployments retain the embedded view and window fallback. In both
cases, only fresh worker/provider verification closes the pending signing state.

Agreement/prepared PDF previews open inside the Owner portal without popups.
The viewer renders one page at a time and uses the bundled PDF worker; closing
releases the document. Failed/expired downloads show a retry instruction. Private
URLs stay in memory and are invalidated when the auth revision changes. Configure
storage CORS GET/HEAD for the actual web origin (`AUTH_WEB_ORIGIN`); a different
local Vite port also needs a matching test download endpoint.

Forms use RHF/Zod, Common controls, semantic tokens and en/vi resources. Enterprise
needs negotiated inputs. The reference PDF has draft legal placeholders and needs
approval before real contracts. Final signature is a human action.

Backend handoff: `orca_be/docs/SS-990-IMPLEMENTATION-STATUS.md`. SePay (S53),
recurring/storage billing (S17), refunds/settlement (S16), notifications (S19/S52)
and intake quota consumers are separate dependencies; no fake completion is shown.

Quản lý tenant, người dùng, vai trò và quyền RBAC, workspace config, webhook đầu ra, Super Admin console. BE: `iam`. SRS: FE-02 → FE-07.

## ORCA directory contract

Seller account responses and filters use `SELLER_OWNER` / `SELLER_STAFF`; legacy
and platform role codes are rejected by the seller directory response validator.
Platform seller lists read `data` as the item array and `meta.pagination` as cursor
metadata, matching the backend envelope. Regression checks are included in
`tests/orca-api-contracts.test.mjs` and `tests/staff-accounts.test.mjs`.

## API Keys cho ERP (SS-473)

`ApiKeyManager` là tab `/settings/api-keys` (ORCA `SELLER_OWNER` theo D8 v3): tạo, xem và thu hồi API key để
ERP/POS/website gọi `POST /api/v1/ingest/products`. Key đầy đủ chỉ hiện một lần trong
`SecretRevealModal` (component dùng chung ở `components/Common`) và không lưu vào store hay
localStorage. API: `api/apiKeyApi.ts` gọi `/api/v1/iam/api-keys`; form dùng `schemas/apiKey.schemas.ts`.
Endpoint trong "Thông tin kết nối" lấy từ `VITE_PUBLIC_API_URL` qua `lib/publicApiUrl.ts`, chỉ
nhận HTTPS tới tên miền công khai (bỏ qua localhost, IP nội bộ, http://). Chưa có địa chỉ hợp lệ
thì hiện thông báo liên hệ quản trị, không suy ra từ origin của trang.

## Sprint 3 Orders (SS-1160/1165)

Scope `orders:write` cho `/api/v1/ingest/orders`; form mặc định chỉ chọn quyền này.
Hướng dẫn retry `X-Idempotency-Key` và xử lý 202 có cả vi/en. Màn hình được remount
khi user/tenant/scope đổi để xóa secret trong memory; request list cũ không ghi vào
component sau unmount. Mockup import được vào Figma:
[API Keys Sprint 3](../../../docs/design/sprint-3-api-keys.svg). Chưa xuất bản Figma
khi chưa có file đích.

## Demo payment after signing

The user-requested “Paid (mock)” action calls `POST /v1/commercial/mock-payments`
with the current contract ID. It appears only when the server catalog enables mock
payments and the contract is signed/confirmed. Backend receipt allocation and activation
are authoritative; the hook reloads invoices, service status and the auth profile state
after success. Errors remain visible and do not show a local success. Refreshing retains
the state saved by the backend. No real money transfer occurs. The backend switch defaults
to enabled in every environment, including production; set it false to hide and disable it.

## SS-1012 seller ledger and payout review

The Seller Owner reviews the ledger and statements at `/statements`. The
ledger and statements tab at `/billing` provides scoped Admin and Accountant
reads. Owner confirmation and line disputes use `statement.review`. The
Accountant can send statements and resolve line disputes using `payout.manage`.
Previously recorded statement transfers stay visible in their statement.

The Seller Owner registers receiving accounts and submits cash withdrawal
requests with `cashWithdrawal.request`. The Accountant uses `/payouts` to
verify accounts, approve or reject requests, and record the actual bank
reference and PDF receipt after transfer. These views use
`/v1/billing/cash-withdrawals` and display server-calculated amounts and
statuses. The Accountant detail response exposes the full receiving account
number during account verification or to the Accountant assigned to an approved
transfer. Identity changes cancel reads and discard forms. If a Seller
submission has an uncertain outcome, the form retries with the same command.

Regression: tests/payout-workspace.test.mjs checks seven-role scope, malformed
money, review deadline, timezone, retry identity and 403/409 session behavior.

The Owner reads the remaining closeout blockers. The Accountant records
approved deposit offsets and actual final refunds for the current terminating
contract with private evidence. The Admin closes the contract.

## SS-1299 contract lifecycle

The contract panel shows the effective plan, bounded plan-change history and
read-only usage. Owner requests require the current signed contract; a pending
request disables duplicate submissions. A suspended Owner may still request
termination. The terminating view explains debt clearance, withdrawal, final
charges and evidenced refund, linking to the existing /statements settlement
workspace. No client action transfers money or clears a balance.

Admin uses existing platform.plans.manage (UC-12, contract.update) to schedule or
reject a REQUESTED plan change. Rejection calls POST
/v1/commercial/tenants/:tenantId/plan-changes/:id/reject with the current contract
version and a reason. Scheduled/applied changes remain under the existing worker
flow. Staff and warehouse roles gain no financial capability. Backend enforces
current authority and seller-scoped RLS.

The panel remounts on auth revision/seller changes to discard prior data, form
state and operation references. Successful requests release their retry key;
uncertain attempts retain it. Read failures remain visible and do not fabricate
success. Regression: tests/contract-lifecycle.test.mjs; full frontend typecheck,
lint, tests and build. Isolated browser QA uses synthetic HTTP fixtures and does
not verify a real bank transfer or project database.

## SS-1035 notification links

Owner email links to `/billing?invoiceId=...` or `/statements?statementId=...`
select the existing scoped detail view after login. `/orders?orderId=...` reads
order detail under the existing Owner/Staff projection and cancels stale reads
on scope changes. A canonical single UUID is navigation only, never permission
or an automatic confirm/dispute/pay/cancel command. Existing API/role gates stay
in force. Regression: `tests/notification-links.test.mjs`; backend contract:
`smartchain_be/docs/SS-1035-SELLER-NOTIFICATIONS.md`.

## SS-1041 finance rehearsal

Owner financial views show the API-confirmed within-limit debt state, its contract
credit limit and age threshold. This does not grant order acceptance or override
service suspension. FREIGHT invoice lines have Vietnamese/English labels. The
screen-six rehearsal uses the backend disposable runner and synthetic sessions;
see `docs/SS-1041-FINANCE-REHEARSAL.md` in smartchain_be.

Invoice payment instructions may include an optional locally encoded VietQR for
outstanding onboarding obligations. The image is rendered inside the browser with
`qrcode`; receiving account/invoice details are never sent to a QR image service.
The contract screen links to `/billing?invoiceId=...`; signed PDF content is unchanged.
The Seller UI does not offer mock payment. Verified backend transaction status stays
authoritative; use Check payment status after transferring. Fully paid invoices do
not offer another payment QR. Missing bank setup keeps manual instructions available.

Seller staff invitation (UC-06/15)

Owner /iam/users exposes Invite staff using POST /v1/iam/users with fullName,
email and fixed SELLER_STAFF. The form validates with RHF/Zod and sends no tenant,
password, status or platform role. API creation returns PENDING; the existing
worker sends the password-setup email. Creation does not claim email delivery or
activate the staff account. Server errors retain the draft; closing is disabled
during submission and auth changes discard pending responses. Existing central
iam.users.manage capability remains Owner-only. No schema migration is required.

## ORCA-SELLER-WH-001 Seller warehouse selection

When the backend exposes `warehouseSelectionEnabled` on `GET /v1/commercial/plans`
(or the seller already has a configured warehouse list on their contract),
`CommercialPreparationForm` and `CommercialQuotaPanel` load active platform ORCA
warehouses and require an explicit confirmation checkbox before calling
`POST /v1/commercial/signing-requests` or `POST /v1/commercial/plan-changes` with a
sorted `warehouseIds` array: Basic requires exactly 1 active warehouse (`Radio`), and
Standard allows 1 to 3 (`Checkbox`). Enterprise (`CUSTOM`) and legacy contracts with
`selectedWarehouses === null` remain unrestricted. Uncertain 5xx/network retries
retain the `operationKey` and pre-check contract/quota state; 4xx rejections release
the retry key. Backend enforces role/stock/open-ASN validation and worker re-checks at
the `00:00 Asia/Ho_Chi_Minh` cycle boundary.
