import { useEffect, useMemo, useRef, useState } from 'react';

import { useFieldArray, useForm } from 'react-hook-form';

import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';

import { Alert, Button, Input, Select } from '@/components/Common';
import Modal from '@/components/Common/Modal/Modal';
import { useProducts } from '@/features/catalog';
import { notifyInvalidForm } from '@/lib/errorNotifications';
import { createUuid } from '@/lib/uuid';
import { useAuthStore } from '@/stores/authStore';

import { OrderPaymentSummary } from './OrderPaymentSummary';
import {
  completeManualDraft,
  manualDraftSchema,
  normalizeOrderMoneyInput,
  calculateOrderPayment,
  ordersApi,
  type ManualDraft,
} from '../api/ordersApi';
import { useOrderLocations } from '../hooks/useOrderLocations';
import { catalogUnitPrice } from '../lib/catalogUnitPrice';
import { orderErrorKey } from '../lib/orderFeedback';
import { orderScope, sellerFreightAccess, sellerOrderAccess } from '../lib/orderScope';
import { OrderFormFreightSection } from '../seller-freight/form';
import {
  consumeFreightDraftSeed,
  type FreightDraftSeed,
  type QuickParcelSkuOption,
} from '../seller-freight/shared';

export function ManualOrderForm({
  scope,
  isOpen,
  initialSeed = null,
  onClose,
  onAccepted,
  onBusyChange,
}: {
  scope: string;
  isOpen: boolean;
  initialSeed?: FreightDraftSeed | null;
  onClose: () => void;
  onAccepted: (id: string, code: string) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const t = useTranslations('Orders');
  const tCommon = useTranslations('Common');
  const canIntake = useAuthStore((state) => state.user?.serviceStatus === 'ACTIVE');
  const freightAccess = sellerFreightAccess();
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const filters = useMemo(
    () => ({ search: debouncedSearch, isActive: 'true' as const }),
    [debouncedSearch],
  );
  const products = useProducts(filters);
  const addresses = useOrderLocations(scope);
  const [cachedProducts, setCachedProducts] = useState<QuickParcelSkuOption[]>([]);
  useEffect(() => {
    if (products.products.length === 0) return;
    setCachedProducts((previous) => [
      ...new Map(
        [...previous, ...products.products].map((product) => [product.id, product]),
      ).values(),
    ]);
  }, [products.products]);
  const productsById = useMemo(
    () => new Map(cachedProducts.map((product) => [product.id, product])),
    [cachedProducts],
  );
  const automaticCode = useRef(
    `ORCA-${createUuid().replaceAll('-', '').slice(0, 12).toUpperCase()}`,
  );
  const operation = useRef<{ payload: string; key: string } | null>(null);
  const running = useRef(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    const unsubscribe = useAuthStore.subscribe(() => {
      if (orderScope() !== scope) controller.current?.abort();
    });
    return () => {
      unsubscribe();
      controller.current?.abort();
    };
  }, [scope]);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [interactedInOpen, setInteractedInOpen] = useState(false);
  const form = useForm<ManualDraft>({
    resolver: zodResolver(manualDraftSchema),
    mode: 'onTouched',
    defaultValues: {
      entryMode: 'DIRECT',
      collectionAmount: '',
      deliveryNote: '',
      deliveryTier: 'ECONOMY',
      goodsPaymentMode: 'COD',
      paymentBreakdown: {
        discountAmount: '0',
        goodsPaidAmount: '0',
        shippingChargeAmount: '0',
        shippingPaidAmount: '0',
      },
      externalOrderCode: '',
      sourceChannel: 'manual',
      recipientName: '',
      recipientPhone: '',
      recipientAddress: '',
      toProvinceCode: '',
      toWardCode: '',
      codAmount: '',
      declaredValue: '',
      customerShippingFee: '0',
      shippingFeePayer: 'SENDER',
      items: [{ productId: '', qty: 1, unitPrice: '' }],
    },
  });
  useEffect(() => {
    setConfirmDiscard(false);
    setError(null);
    if (!isOpen) {
      setInteractedInOpen(false);
      form.clearErrors();
    }
  }, [isOpen, form]);
  const lines = useFieldArray({ control: form.control, name: 'items' });
  const consumedSeeds = useRef<Set<string>>(new Set());
  useEffect(() => {
    consumedSeeds.current.clear();
  }, [scope]);
  useEffect(() => {
    if (!isOpen || !initialSeed) return;
    const seed = consumeFreightDraftSeed(scope, initialSeed, consumedSeeds.current);
    if (!seed) return;
    form.setValue('toProvinceCode', seed.toProvinceCode, { shouldDirty: true });
    form.setValue('toWardCode', seed.toWardCode, { shouldDirty: true });
    form.setValue('deliveryTier', seed.deliveryTier, { shouldDirty: true });
    if (!form.getValues('declaredValue') && seed.referenceDeclaredValueVnd) {
      form.setValue('declaredValue', seed.referenceDeclaredValueVnd, { shouldDirty: true });
    }
    if (
      form.getValues('entryMode') === 'DIRECT' &&
      !form.getValues('collectionAmount') &&
      seed.referenceCodVnd
    ) {
      form.setValue('collectionAmount', seed.referenceCodVnd, { shouldDirty: true });
    }
    if (seed.items.length > 0) {
      setCachedProducts((previous) => [
        ...new Map(
          [...previous, ...seed.items.map(({ product }) => product)].map((product) => [
            product.id,
            product,
          ]),
        ).values(),
      ]);
      form.setValue(
        'items',
        seed.items.map(({ productId, qty, product }) => ({
          productId,
          qty,
          unitPrice: catalogUnitPrice(product.declaredValue),
        })),
        { shouldDirty: true },
      );
    }
  }, [isOpen, initialSeed, scope, form]);
  const resetDraft = () => {
    form.reset();
    automaticCode.current = `ORCA-${createUuid().replaceAll('-', '').slice(0, 12).toUpperCase()}`;
    operation.current = null;
    setError(null);
    setSearch('');
    setDebouncedSearch('');
    setConfirmDiscard(false);
  };
  const province = form.watch('toProvinceCode');
  const draft = form.watch();
  const direct = draft.entryMode === 'DIRECT';
  const paymentMode = draft.goodsPaymentMode ?? 'COD';
  // RHF mutates watched values before registered onChange callbacks; snapshot the IDs.
  const selectedIds = draft.items.map((item) => item.productId);
  const payer =
    /^(0|[1-9]\d{0,11})$/.test(draft.paymentBreakdown?.shippingChargeAmount ?? '') &&
    BigInt(draft.paymentBreakdown?.shippingChargeAmount ?? '0') > BigInt(0)
      ? 'RECIPIENT'
      : 'SENDER';
  const searching = products.isLoading || search.trim() !== debouncedSearch;
  let goodsTotal: string | null = null;
  let paymentError = false;
  const paymentErrors: Record<string, string> = {};
  let paymentSummary: ReturnType<typeof calculateOrderPayment> | null = null;
  const isMoney = (value: string | undefined) => /^(0|[1-9]\d{0,11})$/.test(value ?? '');
  try {
    if (
      !direct &&
      draft.items.every(
        (item) =>
          Number.isInteger(item.qty) && item.qty > 0 && /^(0|[1-9]\d{0,11})$/.test(item.unitPrice),
      )
    ) {
      goodsTotal = draft.items
        .reduce((sum, item) => sum + BigInt(item.qty) * BigInt(item.unitPrice), BigInt(0))
        .toString();
      if (
        /^(|0|[1-9]\d{0,11})$/.test(draft.codAmount) &&
        /^(0|[1-9]\d{0,11})$/.test(draft.customerShippingFee) &&
        draft.paymentBreakdown
      ) {
        const p = draft.paymentBreakdown;
        if (isMoney(p.discountAmount)) {
          const net = BigInt(goodsTotal) - BigInt(p.discountAmount);
          if (net < BigInt(0)) {
            paymentErrors.discountAmount = t('discount_exceeds');
          } else if (
            paymentMode === 'PARTIAL' &&
            isMoney(p.goodsPaidAmount) &&
            BigInt(p.goodsPaidAmount) > net
          ) {
            paymentErrors.goodsPaidAmount = t('goods_paid_exceeds');
          }
        }
        if (
          isMoney(p.shippingChargeAmount) &&
          isMoney(p.shippingPaidAmount) &&
          BigInt(p.shippingPaidAmount) > BigInt(p.shippingChargeAmount)
        ) {
          paymentErrors.shippingPaidAmount = t('shipping_paid_exceeds');
        }
        if (
          isMoney(p.discountAmount) &&
          isMoney(p.goodsPaidAmount) &&
          isMoney(p.shippingChargeAmount) &&
          isMoney(p.shippingPaidAmount) &&
          Object.keys(paymentErrors).length === 0
        ) {
          paymentSummary = calculateOrderPayment(
            goodsTotal,
            draft.paymentBreakdown,
            payer,
            paymentMode,
          );
        }
      }
    }
  } catch {
    paymentError = true;
  }
  const options = cachedProducts
    .filter(
      ({ id }) =>
        selectedIds.includes(id) || products.products.some((current) => current.id === id),
    )
    .map(({ id, sku, name }) => ({ value: id, label: `${sku} · ${name}` }));
  const priceFor = (productId: string) =>
    catalogUnitPrice(productsById.get(productId)?.declaredValue ?? '');
  const addProduct = (productId: string) => {
    if (selectedIds.includes(productId)) return;
    const unitPrice = priceFor(productId);
    const emptyIndex = draft.items.findIndex((item) => !item.productId);
    if (emptyIndex >= 0) {
      form.setValue(`items.${emptyIndex}.productId`, productId, {
        shouldValidate: true,
        shouldDirty: true,
      });
      form.setValue(`items.${emptyIndex}.unitPrice`, unitPrice, { shouldDirty: true });
      form.clearErrors(`items.${emptyIndex}.unitPrice`);
      form.setFocus(`items.${emptyIndex}.qty`);
    } else if (draft.items.length < 100) {
      lines.append(
        { productId, qty: 1, unitPrice },
        {
          focusName: `items.${draft.items.length}.qty`,
        },
      );
    } else {
      return;
    }
    setSearch('');
    setDebouncedSearch('');
  };
  const itemGroupError =
    form.formState.errors.items?.root?.message || form.formState.errors.items?.message;
  const submit = form.handleSubmit(
    async (submittedDraft) => {
      if (
        running.current ||
        orderScope() !== scope ||
        !sellerOrderAccess().create ||
        !sellerOrderAccess().intake
      ) {
        return;
      }
      if (submittedDraft.entryMode !== 'DIRECT') {
        const invalidPriceIndices = submittedDraft.items
          .map((item, idx) => (isMoney(item.unitPrice) ? -1 : idx))
          .filter((idx) => idx >= 0);
        if (invalidPriceIndices.length > 0) {
          for (const idx of invalidPriceIndices) {
            form.setError(`items.${idx}.unitPrice`, {
              type: 'manual',
              message: t('invalid_field'),
            });
          }
          notifyInvalidForm();
          return;
        }
        if (Object.keys(paymentErrors).length > 0) {
          for (const [fieldKey, message] of Object.entries(paymentErrors)) {
            form.setError(
              `paymentBreakdown.${fieldKey as 'discountAmount' | 'goodsPaidAmount' | 'shippingPaidAmount'}`,
              { type: 'manual', message },
            );
          }
          notifyInvalidForm();
          return;
        }
      }
      let input;
      try {
        input = completeManualDraft(submittedDraft, automaticCode.current);
      } catch {
        setError(t('payment_breakdown_error'));
        return;
      }
      running.current = true;
      onBusyChange(true);
      controller.current = new AbortController();
      setError(null);
      const payload = JSON.stringify(input);
      if (operation.current?.payload !== payload) {
        operation.current = { payload, key: `manual.${createUuid()}` };
      }
      try {
        const accepted = await ordersApi.create(
          input,
          operation.current.key,
          controller.current.signal,
        );
        if (orderScope() === scope && sellerOrderAccess().create) {
          resetDraft();
          onAccepted(accepted.orderId, input.externalOrderCode);
        }
      } catch (failure) {
        if (orderScope() === scope && !controller.current?.signal.aborted) {
          setError(t(orderErrorKey(failure)));
        }
      } finally {
        running.current = false;
        if (orderScope() === scope) onBusyChange(false);
      }
    },
    () => notifyInvalidForm(),
  );
  const invalid = (field: keyof ManualDraft) =>
    form.formState.errors[field]
      ? t(
          field === 'recipientPhone'
            ? 'phone_error'
            : ['codAmount', 'customerShippingFee', 'declaredValue'].includes(field)
              ? 'money_error'
              : 'invalid_field',
        )
      : undefined;
  const collectionAmountError = form.formState.errors.collectionAmount
    ? (draft.collectionAmount ?? '').trim() === ''
      ? t('collectionRequired')
      : t('money_error')
    : undefined;
  const touchedBreakdown = form.formState.touchedFields.paymentBreakdown;
  const submittedOnce = form.formState.submitCount > 0;
  const visiblePaymentError = (
    key: 'discountAmount' | 'goodsPaidAmount' | 'shippingChargeAmount' | 'shippingPaidAmount',
  ) => {
    const schemaErr = form.formState.errors.paymentBreakdown?.[key] ? t('money_error') : undefined;
    if (schemaErr) return schemaErr;
    const compareErr = paymentErrors[key];
    if (compareErr && interactedInOpen && (touchedBreakdown?.[key] || submittedOnce)) {
      return compareErr;
    }
    return undefined;
  };
  return (
    <Modal isOpen={isOpen} title={t('create')} width="900px" onClose={onClose}>
      <form
        onSubmit={submit}
        onBlurCapture={() => setInteractedInOpen(true)}
        onSubmitCapture={() => setInteractedInOpen(true)}
        className="space-y-4"
      >
        <div className="space-y-3 rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)] p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm leading-5 text-[var(--sc-text-secondary)]">{t('manual_hint')}</p>
            {form.formState.isDirty && (
              <p className="text-xs text-[var(--sc-text-tertiary)]">{t('draft_kept_hint')}</p>
            )}
          </div>
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <Select
              label={t('entryMode')}
              {...form.register('entryMode', {
                onChange: (event: { target: { value: string } }) => {
                  // Hidden fields from the other entry mode must not block submission.
                  if (event.target.value === 'DIRECT') {
                    form.setValue('codAmount', '');
                    form.setValue('customerShippingFee', '0');
                    form.setValue('shippingFeePayer', 'SENDER');
                    for (const field of [
                      'discountAmount',
                      'goodsPaidAmount',
                      'shippingChargeAmount',
                      'shippingPaidAmount',
                    ] as const) {
                      if (!isMoney(form.getValues(`paymentBreakdown.${field}`))) {
                        form.setValue(`paymentBreakdown.${field}`, '0');
                      }
                    }
                    draft.items.forEach((item, index) => {
                      if (!/^(|0|[1-9]\d{0,11})$/.test(item.unitPrice)) {
                        form.setValue(`items.${index}.unitPrice`, '');
                      }
                    });
                  } else if (
                    !/^(|0|[1-9]\d{0,11})$/.test(form.getValues('collectionAmount') ?? '')
                  ) {
                    form.setValue('collectionAmount', '');
                  }
                  form.clearErrors();
                },
              })}
              error={form.formState.errors?.entryMode?.message}
              options={[
                { value: 'DIRECT', label: t('directEntry') },
                { value: 'CALCULATED', label: t('calculatedEntry') },
              ]}
            />
            <Select
              label={t('deliveryTier')}
              {...form.register('deliveryTier')}
              error={form.formState.errors?.deliveryTier?.message}
              options={[
                { value: 'ECONOMY', label: t('deliveryTierEconomy') },
                { value: 'BALANCED', label: t('deliveryTierBalanced') },
                { value: 'EXPRESS', label: t('deliveryTierExpress') },
              ]}
            />
          </div>
        </div>
        {error && <Alert variant="error">{error}</Alert>}
        <fieldset disabled={form.formState.isSubmitting} className="space-y-4">
          <section className="space-y-4 rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] p-4 sm:p-5">
            <h3 className="text-base font-semibold text-[var(--sc-text-primary)]">
              {t('recipient_section')}
            </h3>
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <Input
                label={t('fields.recipientName')}
                {...form.register('recipientName')}
                error={invalid('recipientName')}
                required
                autoComplete="name"
                placeholder={t('fields.recipientName')}
              />
              <Input
                label={t('fields.recipientPhone')}
                {...form.register('recipientPhone')}
                error={invalid('recipientPhone')}
                required
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="0901234567"
              />
              <Select
                label={t('fields.toProvinceCode')}
                {...form.register('toProvinceCode', {
                  onChange: () => form.setValue('toWardCode', ''),
                })}
                options={addresses.locations
                  .filter((l) => l.type === 'PROVINCE')
                  .map((l) => ({ value: l.code, label: l.name }))}
                required
                disabled={addresses.loading || addresses.error}
                error={invalid('toProvinceCode')}
              />
              <Select
                label={t('fields.toWardCode')}
                {...form.register('toWardCode')}
                placeholder={!province ? t('select_province_first') : undefined}
                options={addresses.locations
                  .filter((l) => l.type === 'WARD' && l.parentCode === province)
                  .map((l) => ({ value: l.code, label: l.name }))}
                required
                disabled={!province || addresses.loading || addresses.error}
                error={invalid('toWardCode')}
              />
              <div className="sm:col-span-2">
                <Input
                  label={t('fields.recipientAddress')}
                  {...form.register('recipientAddress')}
                  required
                  autoComplete="street-address"
                  helperText={t('street_hint')}
                  error={invalid('recipientAddress')}
                />
              </div>
            </div>
            {(addresses.error || (!addresses.loading && !addresses.locations.length)) && (
              <Alert variant="error">
                {t(addresses.error ? 'address_load_error' : 'address_error')}
                <Button type="button" variant="ghost" onClick={addresses.retry}>
                  {t('retry')}
                </Button>
              </Alert>
            )}
          </section>
          <section className="space-y-4 rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-[var(--sc-text-primary)]">
                {t('items_section')}
              </h3>
              {!direct && (
                <div className="rounded-md border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)] px-2.5 py-1 text-xs text-[var(--sc-text-secondary)]">
                  {t('goods_total')}:{' '}
                  <span className="font-semibold tabular-nums text-[var(--sc-text-primary)]">
                    {goodsTotal === null
                      ? t('enter_valid_prices')
                      : `${BigInt(goodsTotal).toLocaleString('vi-VN')} ₫`}
                  </span>
                </div>
              )}
            </div>
            <div className="space-y-2">
              <Input
                label={t('search_products')}
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t('search_products_hint')}
                helperText={t('search_products_help')}
              />
              {(searching || Boolean(search.trim())) && (
                <div className="flex flex-wrap items-center gap-3">
                  {searching && (
                    <p role="status" className="text-xs text-[var(--sc-text-secondary)]">
                      {t('searching_products')}
                    </p>
                  )}
                  {search.trim() && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => setSearch('')}>
                      {t('clear_product_search')}
                    </Button>
                  )}
                </div>
              )}
            </div>
            {products.error && (
              <Alert variant="error">
                {t('products_error')}
                <Button type="button" variant="ghost" onClick={() => void products.refetch()}>
                  {t('retry')}
                </Button>
              </Alert>
            )}
            {!searching && !products.error && !products.products.length && (
              <Alert>{t(search ? 'no_product_matches' : 'no_products')}</Alert>
            )}
            {search.trim() && !searching && !products.error && products.products.length > 0 && (
              <div className="space-y-2" aria-label={t('product_search_results')}>
                <p role="status" className="text-xs text-[var(--sc-text-secondary)]">
                  {t('product_search_count', { count: products.products.length })}
                </p>
                <ul className="max-h-48 space-y-2 overflow-y-auto">
                  {products.products.map((product) => (
                    <li
                      key={product.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)] p-3"
                    >
                      <div>
                        <p className="text-sm font-medium text-[var(--sc-text-primary)]">
                          {product.name}
                        </p>
                        <p className="text-xs text-[var(--sc-text-secondary)]">{product.sku}</p>
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        aria-label={t(
                          selectedIds.includes(product.id)
                            ? 'product_already_added_name'
                            : 'add_product_name',
                          { name: product.name },
                        )}
                        disabled={
                          selectedIds.includes(product.id) ||
                          (draft.items.length >= 100 &&
                            !draft.items.some((item) => !item.productId))
                        }
                        onClick={() => addProduct(product.id)}
                      >
                        {t(
                          selectedIds.includes(product.id)
                            ? 'product_already_added'
                            : 'add_product',
                        )}
                      </Button>
                    </li>
                  ))}
                </ul>
                {products.hasNextPage && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    isLoading={products.isLoadingMore}
                    onClick={() => void products.loadMore()}
                  >
                    {t('more_products')}
                  </Button>
                )}
              </div>
            )}
            <div className="space-y-3">
              {lines.fields.map((field, index) => {
                const rawUnitPrice = draft.items[index]?.unitPrice ?? '';
                const unitPriceInvalid =
                  Boolean(form.formState.errors.items?.[index]?.unitPrice) ||
                  Boolean(draft.items[index]?.productId && !isMoney(rawUnitPrice));
                const hasValidLineTotal =
                  isMoney(draft.items[index]?.unitPrice) &&
                  Number.isInteger(draft.items[index]?.qty) &&
                  draft.items[index]?.qty > 0;

                return (
                  <div
                    key={field.id}
                    className="space-y-2 rounded-lg border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)] p-3"
                  >
                    <div
                      className={`grid items-start gap-3 ${
                        direct
                          ? 'sm:grid-cols-[minmax(0,2fr)_120px_auto]'
                          : 'sm:grid-cols-[minmax(0,2fr)_110px_minmax(0,1.2fr)_auto]'
                      }`}
                    >
                      <Select
                        label={t('product')}
                        {...form.register(`items.${index}.productId`, {
                          onChange: (event: { target: { value: string } }) => {
                            if (event.target.value !== selectedIds[index]) {
                              form.setValue(
                                `items.${index}.unitPrice`,
                                priceFor(event.target.value),
                                { shouldDirty: true },
                              );
                              form.clearErrors(`items.${index}.unitPrice`);
                            }
                          },
                        })}
                        options={options.filter(
                          (option) =>
                            option.value === draft.items[index]?.productId ||
                            !selectedIds.includes(option.value),
                        )}
                        required
                        error={
                          form.formState.errors.items?.[index]?.productId
                            ? t('choose_product')
                            : undefined
                        }
                      />
                      <Input
                        label={t('quantity')}
                        type="number"
                        min={1}
                        max={1000000}
                        {...form.register(`items.${index}.qty`, { valueAsNumber: true })}
                        required
                        error={
                          form.formState.errors.items?.[index]?.qty
                            ? t('quantity_error')
                            : undefined
                        }
                      />
                      {!direct && (
                        <Input
                          label={t('unit_price')}
                          {...form.register(`items.${index}.unitPrice`)}
                          readOnly
                          error={unitPriceInvalid ? t('catalog_price_unavailable') : undefined}
                        />
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        className="h-[42px] sm:mt-7"
                        aria-label={t('remove_product_line', { number: index + 1 })}
                        onClick={() => lines.remove(index)}
                        disabled={lines.fields.length <= 1}
                      >
                        {t('remove')}
                      </Button>
                    </div>
                    {!direct && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--sc-text-secondary)]">
                        <span>{t('price_hint')}</span>
                        {hasValidLineTotal && (
                          <span className="font-medium tabular-nums text-[var(--sc-text-primary)]">
                            {t('line_total')}:{' '}
                            {(
                              BigInt(draft.items[index].qty) * BigInt(draft.items[index].unitPrice)
                            ).toLocaleString('vi-VN')}{' '}
                            ₫
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {itemGroupError && (
              <Alert variant="error" compact notify={false}>
                {t('items_error')}
              </Alert>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={lines.fields.length >= 100}
                onClick={() => lines.append({ productId: '', qty: 1, unitPrice: '' })}
              >
                {t('add_item')}
              </Button>
              {products.hasNextPage && !search.trim() && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  isLoading={products.isLoadingMore}
                  onClick={() => void products.loadMore()}
                >
                  {t('more_products')}
                </Button>
              )}
            </div>
          </section>
          <section className="space-y-4 rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] p-4 sm:p-5">
            <h3 className="text-base font-semibold text-[var(--sc-text-primary)]">
              {t('payment_section')}
            </h3>
            {direct ? (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Input
                    label={t('collectionAmount')}
                    inputMode="numeric"
                    placeholder="Ví dụ: 200000 (nhập 0 nếu không thu hộ)"
                    required
                    {...form.register('collectionAmount', { setValueAs: normalizeOrderMoneyInput })}
                    error={collectionAmountError}
                    helperText={t('collectionHint')}
                  />
                  {(draft.collectionAmount ?? '').trim() === '' && (
                    <button
                      type="button"
                      onClick={() =>
                        form.setValue('collectionAmount', '0', {
                          shouldDirty: true,
                          shouldValidate: true,
                        })
                      }
                      className="text-xs font-medium text-[var(--sc-primary)] underline-offset-2 hover:underline"
                    >
                      Không thu hộ (0 ₫)
                    </button>
                  )}
                </div>
                <Input
                  label={t('deliveryNote')}
                  {...form.register('deliveryNote')}
                  maxLength={500}
                  error={form.formState.errors.deliveryNote ? t('invalid_field') : undefined}
                />
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid items-start gap-4 sm:grid-cols-2">
                  <Select
                    label={t('payment_method')}
                    value={paymentMode}
                    onChange={(event) => {
                      const mode = event.target.value as 'COD' | 'PAID' | 'PARTIAL';
                      form.setValue('goodsPaymentMode', mode);
                      form.setValue('paymentBreakdown.goodsPaidAmount', '0');
                    }}
                    options={[
                      { value: 'COD', label: t('payment_cod') },
                      { value: 'PAID', label: t('payment_paid') },
                      { value: 'PARTIAL', label: t('payment_partial') },
                    ]}
                  />
                  <Input
                    label={t('deliveryNote')}
                    {...form.register('deliveryNote')}
                    maxLength={500}
                    error={form.formState.errors.deliveryNote ? t('invalid_field') : undefined}
                  />
                </div>
                <div className="grid items-start gap-4 sm:grid-cols-2">
                  <div className={paymentMode === 'PARTIAL' ? '' : 'sm:col-span-2'}>
                    <Input
                      label={t('discount')}
                      inputMode="numeric"
                      {...form.register('paymentBreakdown.discountAmount', {
                        setValueAs: normalizeOrderMoneyInput,
                      })}
                      helperText={t('discount_hint')}
                      error={visiblePaymentError('discountAmount')}
                    />
                  </div>
                  {paymentMode === 'PARTIAL' && (
                    <Input
                      label={t('goods_paid')}
                      {...form.register('paymentBreakdown.goodsPaidAmount', {
                        setValueAs: normalizeOrderMoneyInput,
                      })}
                      inputMode="numeric"
                      helperText={t('goods_paid_hint')}
                      error={visiblePaymentError('goodsPaidAmount')}
                    />
                  )}
                </div>
                <div className="grid items-start gap-4 sm:grid-cols-2">
                  <Input
                    label={t('shipping_charge')}
                    inputMode="numeric"
                    {...form.register('paymentBreakdown.shippingChargeAmount', {
                      setValueAs: normalizeOrderMoneyInput,
                    })}
                    helperText={t('shipping_charge_hint')}
                    error={visiblePaymentError('shippingChargeAmount')}
                  />
                  <Input
                    label={t('shipping_paid')}
                    inputMode="numeric"
                    {...form.register('paymentBreakdown.shippingPaidAmount', {
                      setValueAs: normalizeOrderMoneyInput,
                    })}
                    helperText={t('shipping_paid_hint')}
                    error={visiblePaymentError('shippingPaidAmount')}
                  />
                </div>
              </div>
            )}
            <OrderFormFreightSection
              scope={scope}
              isOpen={isOpen}
              canQuote={freightAccess.canQuoteFreight}
              draft={draft}
              products={cachedProducts}
              initialSeed={initialSeed}
              selectedTier={draft.deliveryTier ?? 'ECONOMY'}
              onSelectTier={(tier) => form.setValue('deliveryTier', tier, { shouldDirty: true })}
              onApplyCalculatedShippingCharge={(amountVnd) =>
                form.setValue('paymentBreakdown.shippingChargeAmount', amountVnd, {
                  shouldDirty: true,
                  shouldValidate: true,
                })
              }
            />
            {!direct && (
              <>
                {paymentError && (
                  <Alert variant="error" notify={false}>
                    {t('payment_breakdown_error')}
                  </Alert>
                )}
                {paymentSummary && goodsTotal !== null ? (
                  <div aria-live="polite">
                    <OrderPaymentSummary
                      payment={{
                        ...paymentSummary,
                        totalAmount: goodsTotal,
                        shippingFeePayer: payer,
                      }}
                    />
                  </div>
                ) : (
                  <div
                    role="status"
                    className="rounded-lg border border-dashed border-[var(--sc-border-strong)] bg-[var(--sc-bg-secondary)] px-3.5 py-2.5 text-xs text-[var(--sc-text-secondary)]"
                  >
                    {t(paymentError ? 'check_payment_amounts' : 'enter_valid_prices')}
                  </div>
                )}
              </>
            )}
          </section>
          <details className="rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] p-4">
            <summary className="cursor-pointer text-sm font-medium text-[var(--sc-text-primary)]">
              {t('optional_section')}
            </summary>
            <div className="mt-4 grid items-start gap-4 sm:grid-cols-2">
              <Input
                label={t('fields.externalOrderCode')}
                {...form.register('externalOrderCode')}
                helperText={t('automatic_code_hint')}
                error={invalid('externalOrderCode')}
              />
              <Input
                label={t('fields.declaredValue')}
                {...form.register('declaredValue', { setValueAs: normalizeOrderMoneyInput })}
                inputMode="numeric"
                helperText={t(direct ? 'declaredCatalogHint' : 'automatic_value_hint')}
                error={invalid('declaredValue')}
              />
            </div>
          </details>
          {confirmDiscard && (
            <Alert variant="warning">
              <p>{t(operation.current ? 'discard_sent_draft_hint' : 'discard_draft_hint')}</p>
              <div className="mt-3 flex gap-3">
                <Button type="button" variant="secondary" onClick={() => setConfirmDiscard(false)}>
                  {t('keep_draft')}
                </Button>
                <Button type="button" variant="danger" onClick={resetDraft}>
                  {t('discard_draft')}
                </Button>
              </div>
            </Alert>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--sc-border-default)] pt-4">
            <div>
              {form.formState.isDirty && !confirmDiscard && (
                <Button type="button" variant="ghost" onClick={() => setConfirmDiscard(true)}>
                  {t('discard_draft')}
                </Button>
              )}
            </div>
            <div className="ml-auto flex items-center gap-2.5">
              <Button type="button" variant="secondary" onClick={onClose}>
                {tCommon('close')}
              </Button>
              <Button
                type="submit"
                isLoading={form.formState.isSubmitting}
                disabled={
                  !canIntake ||
                  paymentError ||
                  products.isLoading ||
                  addresses.loading ||
                  addresses.error ||
                  !addresses.locations.length
                }
              >
                {t('submit')}
              </Button>
            </div>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
