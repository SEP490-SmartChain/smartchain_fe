import { useState } from 'react';

import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { Alert } from '@/components/Common/Alert/Alert';
import { Badge } from '@/components/Common/Badge/Badge';
import { Button } from '@/components/Common/Button/Button';
import { Card } from '@/components/Common/Card/Card';
import DataTable, { type ColumnDef } from '@/components/Common/DataTable/DataTable';
import { Input } from '@/components/Common/Input/Input';
import { PageHeader } from '@/components/Common/PageHeader/PageHeader';
import { useRealtimeSync } from '@/features/realtime-notifications';
import { useAccess } from '@/hooks/useAccess';
import { useAuthStore } from '@/stores/authStore';

import { CustomInquiryInbox } from './CustomInquiryInbox';
import { PlatformDashboardOverview } from './PlatformDashboardOverview';
import { TenantDetailModal } from './TenantDetailModal';
import { TenantStatusModal } from './TenantStatusModal';
import { useTenantManagement } from '../hooks/useTenantManagement';
import { tenantCsvExport } from '../lib/tenantCsvExport';

import type { TenantStatus, TenantSummary } from '../types/tenant.types';

export function TenantDirectory() {
  const revision = useAuthStore((state) => state.revision);
  return <ScopedTenantDirectory key={revision} />;
}

function ScopedTenantDirectory() {
  const t = useTranslations('AdminTenants');
  const common = useTranslations('Common');
  const notifications = useTranslations('Notifications');
  const [copyErrorSlug, setCopyErrorSlug] = useState('');
  const { can } = useAccess();
  const {
    query,
    setQuery,
    selectedPlan,
    setSelectedPlan,
    tenants,
    overview,
    selectedTenant,
    setSelectedTenant,
    selectTenant,
    detailErrorRef,
    updateStatus,
    isLoading,
    isUpdatingStatus,
    error,
    currentPage,
    hasNextPage,
    goToNextPage,
    goToPreviousPage,
    refetch,
  } = useTenantManagement();

  const [searchInput, setSearchInput] = useState(query.search || '');
  const [openContract, setOpenContract] = useState(false);
  const [statusModalTenant, setStatusModalTenant] = useState<TenantSummary | null>(null);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  useRealtimeSync(['commercial.onboarding'], () => {
    refetch();
  });

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setQuery((prev) => ({ ...prev, search: searchInput }));
  };

  const handleClearSearch = () => {
    setSearchInput('');
    setQuery((prev) => ({ ...prev, search: '' }));
  };

  const handleStatusFilter = (status: TenantStatus | '') => {
    setQuery((prev) => ({ ...prev, status }));
  };

  const copyToClipboard = async (text: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setCopyErrorSlug('');
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      setCopiedSlug(null);
      setCopyErrorSlug(text);
      return;
    }
    setCopiedSlug(text);
    toast.success(`Đã sao chép mã: ${text}`);
    setTimeout(() => setCopiedSlug(null), 2000);
  };

  const matchesFailedDetail = (tenant: (typeof tenants)[number]) =>
    detailErrorRef === tenant.id || detailErrorRef === tenant.slug;

  const [exportError, setExportError] = useState('');
  const handleExportCSV = () => {
    setExportError('');
    // Recheck the current principal at click time, including a just-revoked role.
    const user = useAuthStore.getState().user;
    if (!can('platform.tenants.manage') || !user) {
      setExportError(t('exportDenied'));
      return;
    }
    if (tenants.length === 0) {
      setExportError(t('exportEmpty'));
      return;
    }
    const headers = [
      'id',
      'name',
      'slug',
      'email',
      'plan',
      'status',
      'used',
      'total',
      'created',
    ].map((key) => t(`exportHeaders.${key}`));
    let csvContent: string;
    try {
      csvContent = tenantCsvExport(tenants, user, headers);
    } catch {
      setExportError(t('exportDenied'));
      return;
    }
    const encodedUri = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `orca-tenants-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success(t('exportSuccess'));
  };

  const columns: ColumnDef<TenantSummary>[] = [
    {
      key: 'name',
      label: t('col_workspace'),
      render: (tenant) => (
        <div className="flex items-center gap-3 py-1">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--sc-primary-lighter)] text-xs font-semibold text-[var(--sc-primary-dark)]">
            {tenant.name.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0 max-w-[240px]">
            <div
              className="truncate text-sm font-semibold text-[var(--sc-text-primary)]"
              title={tenant.name}
            >
              {tenant.name}
            </div>
            {matchesFailedDetail(tenant) && (
              <Alert variant="error" compact>
                {t('detailLoadFailed')}
              </Alert>
            )}
            <div className="mt-1 flex items-center gap-1.5">
              <button
                type="button"
                onClick={(e) => void copyToClipboard(tenant.slug, e)}
                title={`Sao chép mã: ${tenant.slug}`}
                className="inline-flex max-w-[190px] items-center gap-1 rounded-md border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--sc-text-secondary)] transition-colors hover:border-[var(--sc-primary)] hover:text-[var(--sc-primary)]"
              >
                <span className="truncate">{tenant.slug}</span>
                <span className="shrink-0">
                  {copiedSlug === tenant.slug ? (
                    <Check size={11} className="text-[var(--sc-success)]" />
                  ) : (
                    <Copy size={11} className="opacity-50" />
                  )}
                </span>
              </button>
              {copyErrorSlug === tenant.slug && (
                <Alert variant="error" compact>
                  {notifications('copyFailed')}
                </Alert>
              )}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'adminEmail',
      label: t('col_admin_email'),
      render: (tenant) => (
        <span
          className="truncate text-xs text-[var(--sc-text-secondary)]"
          title={tenant.adminEmail || ''}
        >
          {tenant.adminEmail || '—'}
        </span>
      ),
    },
    {
      key: 'subscription',
      label: t('col_subscription'),
      render: (tenant) => {
        const plan = tenant.subscription.planCode;
        const status = plan === 'ENTERPRISE' ? 'info' : plan === 'PRO' ? 'success' : 'default';
        return <Badge status={status} label={plan ?? t('noSubscription')} />;
      },
    },
    {
      key: 'serviceStatus',
      label: t('colServiceStatus'),
      render: (tenant) =>
        tenant.serviceStatus ? (
          <Badge
            status={
              tenant.serviceStatus === 'ACTIVE'
                ? 'success'
                : tenant.serviceStatus === 'PENDING_ACTIVATION'
                  ? 'warning'
                  : 'default'
            }
            label={t(`serviceStatus.${tenant.serviceStatus}`)}
          />
        ) : (
          '—'
        ),
    },
    {
      key: 'quota',
      label: t('col_order_quota'),
      render: (tenant) => {
        const total = tenant.quota?.ordersTotal ?? 0;
        const used = tenant.quota?.ordersUsed ?? 0;

        if (!total || total === 0) {
          return (
            <span className="text-xs font-medium text-[var(--sc-text-tertiary)]">
              Chưa thiết lập
            </span>
          );
        }

        const percent = Math.min(Math.round((used / total) * 100), 100);
        const isCritical = percent >= 90;
        return (
          <div className="w-36 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-[var(--sc-text-secondary)]">
              <span>
                <strong>{used.toLocaleString()}</strong> / {total.toLocaleString()}
              </span>
              <span
                className={
                  isCritical
                    ? 'font-medium text-[var(--sc-error-dark)]'
                    : 'font-medium text-[var(--sc-text-primary)]'
                }
              >
                {percent}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--sc-bg-muted)]">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  isCritical ? 'bg-[var(--sc-error)]' : 'bg-[var(--sc-primary)]'
                }`}
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>
        );
      },
    },
    {
      key: 'status',
      label: t('col_status'),
      render: (tenant) => (
        <Badge
          status={tenant.status === 'ACTIVE' ? 'success' : 'error'}
          label={tenant.status === 'ACTIVE' ? t('status_active') : t('status_suspended')}
        />
      ),
    },
    {
      key: 'createdAt',
      label: t('col_created_at'),
      render: (tenant) => (
        <span className="whitespace-nowrap text-xs text-[var(--sc-text-secondary)]">
          {new Date(tenant.createdAt).toLocaleDateString('vi-VN')}
        </span>
      ),
    },
    {
      key: 'actions',
      label: t('col_actions'),
      render: (tenant) => (
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setOpenContract(false);
              void selectTenant(tenant.slug);
            }}
            title={t('view_detail')}
          >
            <Eye size={13} className="mr-1 text-[var(--sc-primary)]" />
            {t('detail')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className={
              tenant.status === 'ACTIVE'
                ? 'border-red-200 text-red-600 hover:bg-red-50 hover:border-red-300 dark:border-red-900/40 dark:text-red-400 dark:hover:bg-red-950/30'
                : 'border-emerald-200 text-emerald-600 hover:bg-emerald-50 hover:border-emerald-300 dark:border-emerald-900/40 dark:text-emerald-400 dark:hover:bg-emerald-950/30'
            }
            onClick={() => setStatusModalTenant(tenant)}
          >
            {tenant.status === 'ACTIVE' ? (
              <>
                <ShieldAlert size={13} className="mr-1" />
                {t('suspend')}
              </>
            ) : (
              <>
                <ShieldCheck size={13} className="mr-1" />
                {t('activate')}
              </>
            )}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('page_title')}
        description={t('page_description')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {can('platform.tenants.manage') && (
              <Button variant="outline" size="sm" disabled={isLoading} onClick={handleExportCSV}>
                <Download size={14} className="mr-1.5" />
                {t('exportCsv')}
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => refetch()} isLoading={isLoading}>
              <RefreshCw size={14} className={`mr-1.5 ${isLoading ? 'animate-spin' : ''}`} />
              {t('refresh')}
            </Button>
          </div>
        }
      />

      {exportError && <Alert variant="error">{exportError}</Alert>}
      {detailErrorRef && !tenants.some(matchesFailedDetail) && (
        <Alert variant="error">{t('detailLoadFailed')}</Alert>
      )}
      {error && (
        <Alert variant="error" title="Lỗi tải dữ liệu">
          {error.message}
        </Alert>
      )}

      {can('platform.tenants.manage') && (
        <CustomInquiryInbox
          key={selectedTenant?.id ?? 'directory'}
          onSelect={(id) => {
            setOpenContract(true);
            void selectTenant(id);
          }}
        />
      )}

      {/* 4 Connected Metric Cards */}
      <PlatformDashboardOverview
        overview={overview}
        isLoading={isLoading}
        onSelectTenant={(id) => {
          setOpenContract(false);
          void selectTenant(id);
        }}
      />

      {/* Toolbar: Search and Filter Tabs */}
      <Card className="p-4">
        <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
          <form onSubmit={handleSearchSubmit} className="relative flex-1 lg:max-w-md">
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('search_placeholder')}
              className="pl-9 pr-8 text-sm"
            />
            <Search
              size={16}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--sc-text-tertiary)]"
            />
            {searchInput && (
              <button
                type="button"
                onClick={handleClearSearch}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-1 text-[var(--sc-text-tertiary)] hover:text-[var(--sc-text-primary)]"
              >
                <X size={14} />
              </button>
            )}
          </form>

          <div className="flex flex-wrap items-center gap-2">
            {/* Subscription Plan Filter */}
            <div className="flex flex-wrap items-center rounded-xl bg-[var(--sc-bg-secondary)] p-1 text-xs">
              {(['ALL', 'UNASSIGNED', 'BASIC', 'STANDARD', 'PRO', 'ENTERPRISE'] as const).map(
                (plan) => (
                  <button
                    key={plan}
                    type="button"
                    onClick={() => setSelectedPlan(plan)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-all ${
                      selectedPlan === plan
                        ? 'bg-[var(--sc-bg-surface)] text-[var(--sc-text-primary)] shadow-[var(--sc-shadow-button)]'
                        : 'text-[var(--sc-text-secondary)] hover:text-[var(--sc-text-primary)]'
                    }`}
                  >
                    {plan === 'ALL'
                      ? t('allPlans')
                      : plan === 'UNASSIGNED'
                        ? t('noSubscription')
                        : plan}
                  </button>
                ),
              )}
            </div>
            <Button
              size="sm"
              variant={query.serviceStatus === 'PENDING_ACTIVATION' ? 'primary' : 'outline'}
              aria-pressed={query.serviceStatus === 'PENDING_ACTIVATION'}
              onClick={() =>
                setQuery((current) => ({
                  ...current,
                  cursor: undefined,
                  serviceStatus:
                    current.serviceStatus === 'PENDING_ACTIVATION' ? '' : 'PENDING_ACTIVATION',
                }))
              }
            >
              {t('serviceStatus.PENDING_ACTIVATION')}
            </Button>

            {/* Status Filter */}
            <div className="flex items-center rounded-xl bg-[var(--sc-bg-secondary)] p-1 text-xs">
              <button
                type="button"
                onClick={() => handleStatusFilter('')}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition-all ${
                  !query.status
                    ? 'bg-[var(--sc-bg-surface)] text-[var(--sc-text-primary)] shadow-[var(--sc-shadow-button)]'
                    : 'text-[var(--sc-text-secondary)] hover:text-[var(--sc-text-primary)]'
                }`}
              >
                {t('filter_all')}
                {overview && ` (${overview.tenants.total})`}
              </button>
              <button
                type="button"
                onClick={() => handleStatusFilter('ACTIVE')}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition-all ${
                  query.status === 'ACTIVE'
                    ? 'bg-[var(--sc-bg-surface)] text-[var(--sc-success-dark)] shadow-[var(--sc-shadow-button)]'
                    : 'text-[var(--sc-text-secondary)] hover:text-[var(--sc-text-primary)]'
                }`}
              >
                {t('status_active')}
                {overview && ` (${overview.tenants.active})`}
              </button>
              <button
                type="button"
                onClick={() => handleStatusFilter('SUSPENDED')}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition-all ${
                  query.status === 'SUSPENDED'
                    ? 'bg-[var(--sc-bg-surface)] text-[var(--sc-error-dark)] shadow-[var(--sc-shadow-button)]'
                    : 'text-[var(--sc-text-secondary)] hover:text-[var(--sc-text-primary)]'
                }`}
              >
                {t('status_suspended')}
                {overview && ` (${overview.tenants.suspended})`}
              </button>
            </div>
          </div>
        </div>
      </Card>

      {/* Tenant Data Table Card */}
      <Card padding="none" className="overflow-hidden">
        {!error && tenants.length === 0 && !isLoading ? (
          <div className="p-12 text-center">
            <p className="text-sm font-medium text-[var(--sc-text-primary)]">
              Không tìm thấy doanh nghiệp phù hợp
            </p>
            <p className="mt-1 text-xs text-[var(--sc-text-tertiary)]">
              Hãy thử tìm kiếm với từ khóa khác hoặc bỏ các bộ lọc đang chọn.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSearchInput('');
                setSelectedPlan('ALL');
                setQuery((current) => ({ ...current, search: '', status: '', serviceStatus: '' }));
              }}
              className="mt-4"
            >
              Đặt lại bộ lọc
            </Button>
          </div>
        ) : (
          <DataTable
            ariaLabel={t('page_title')}
            columns={columns}
            data={tenants}
            dense
            getRowKey={(tenant) => tenant.id}
            isLoading={isLoading}
          />
        )}
        <nav
          aria-label={t('directoryPagination')}
          className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--sc-border-default)] px-4 py-3"
        >
          <span className="text-xs font-medium text-[var(--sc-text-secondary)]">
            {t('newestFirst')}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={common('previous_page')}
              disabled={isLoading || currentPage === 1}
              onClick={goToPreviousPage}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </Button>
            <span aria-current="page" className="px-1 text-sm tabular-nums" aria-live="polite">
              {t('directoryPage', { page: currentPage })}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={common('next_page')}
              disabled={isLoading || !hasNextPage}
              onClick={goToNextPage}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
          </div>
        </nav>
      </Card>

      {/* Tenant Detail Modal */}
      <TenantDetailModal
        key={`${selectedTenant?.id ?? ''}:${openContract}`}
        isOpen={Boolean(selectedTenant)}
        onClose={() => setSelectedTenant(null)}
        tenant={selectedTenant}
        initialTab={openContract ? 'contract' : 'overview'}
        onToggleStatusClick={() => {
          if (selectedTenant) {
            setStatusModalTenant(selectedTenant);
          }
        }}
      />

      {/* Status Change Confirmation Modal */}
      <TenantStatusModal
        isOpen={Boolean(statusModalTenant)}
        onClose={() => setStatusModalTenant(null)}
        tenant={statusModalTenant}
        onConfirm={updateStatus}
        isSubmitting={isUpdatingStatus}
      />
    </div>
  );
}
