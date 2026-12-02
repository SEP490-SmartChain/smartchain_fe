import { z } from 'zod';

import { apiClient, type ApiResponse } from '@/services/apiClient';

const parcel = z
  .object({
    id: z.uuid(),
    status: z.string(),
    version: z.number().int(),
    sequenceNo: z.number().int(),
    orderCode: z.string(),
  })
  .strict();
const detail = parcel
  .extend({
    recipientName: z.string(),
    recipientPhone: z.string(),
    recipientAddress: z.string(),
    items: z.array(
      z
        .object({
          id: z.uuid(),
          qty: z.number().int(),
          pickedQty: z.number().int(),
          sku: z.string().nullable(),
          name: z.string().nullable(),
        })
        .strict(),
    ),
    packing: z.array(
      z
        .object({
          id: z.uuid(),
          actualWeightG: z.number().int(),
          actualLengthCm: z.string(),
          actualWidthCm: z.string(),
          actualHeightCm: z.string(),
        })
        .strict(),
    ),
    shipments: z.array(
      z
        .object({
          id: z.uuid(),
          trackingNumber: z.string().nullable(),
          bookingState: z.string(),
          carrierAccountId: z.uuid().nullable(),
        })
        .strict(),
    ),
  })
  .strict();
const list = z.object({ items: z.array(parcel), nextCursor: z.uuid().nullable() }).strict();
const operation = z.object({ id: z.uuid(), status: z.string() }).strict();
const options = z
  .object({
    shipments: z.array(
      z
        .object({
          id: z.uuid(),
          trackingNumber: z.string().nullable(),
          carrierAccountId: z.uuid().nullable(),
          fulfillmentOrderId: z.uuid(),
          carrierName: z.string().nullable().optional(),
          accountEnvironment: z.enum(['PRODUCTION', 'SANDBOX']).nullable().optional(),
          orderCode: z.string().nullable().optional(),
          sequenceNo: z.number().int().positive().nullable().optional(),
        })
        .strict(),
    ),
    manifests: z.array(
      z
        .object({
          id: z.uuid(),
          manifestCode: z.string(),
          status: z.string(),
          parcelCount: z.number().int(),
          hasOtherSellerParcels: z.boolean().optional(),
          carrierAccountId: z.uuid(),
          carrierAckRef: z.string().nullable(),
          signedAt: z.string().nullable(),
          carrierSignerName: z.string().nullable().optional().default(null),
          hasHandoverPhoto: z.boolean(),
          shipments: z.array(
            z
              .object({
                id: z.uuid(),
                trackingNumber: z.string().nullable(),
                status: z.string(),
                pickedUpAt: z.string().nullable(),
              })
              .strict(),
          ),
        })
        .strict(),
    ),
    nextShipmentCursor: z.uuid().nullable(),
    nextManifestCursor: z.uuid().nullable(),
  })
  .strict();
const putbackTask = z
  .object({
    id: z.uuid(),
    qty: z.number().int(),
    version: z.number().int(),
    lotCode: z.string(),
    sku: z.string(),
    binCode: z.string(),
  })
  .strict();
const putbacks = z
  .object({ items: z.array(putbackTask), nextCursor: z.uuid().nullable() })
  .strict();
export type PackingDetail = z.infer<typeof detail>;
export type PackingQueue = z.infer<typeof list>;
export type HandoverOptions = z.infer<typeof options>;
export type PutbackTask = z.infer<typeof putbackTask>;
export const packCommandSchema = z
  .object({
    operationId: z.uuid(),
    expectedVersion: z.number().int().positive(),
    actualWeightG: z.number().int().positive(),
    actualLengthCm: z.string().min(1),
    actualWidthCm: z.string().min(1),
    actualHeightCm: z.string().min(1),
    contents: z.array(z.object({ itemId: z.uuid(), qty: z.number().int().nonnegative() }).strict()),
    materials: z.array(
      z.object({ materialCode: z.string(), qty: z.string(), unit: z.string() }).strict(),
    ),
  })
  .strict();
export type PackCommand = z.infer<typeof packCommandSchema>;
export const manifestCommandSchema = z
  .object({ operationId: z.uuid(), shipmentIds: z.array(z.uuid()).min(1).max(50) })
  .strict();
export type ManifestCommand = z.infer<typeof manifestCommandSchema>;
const base = '/v1/warehouse/fulfillment';
export const packingApi = {
  async list(warehouseId: string, signal?: AbortSignal, cursor?: string, sellerId?: string) {
    const { data } = await apiClient.get<ApiResponse<unknown>>(`${base}/parcels`, {
      params: { warehouseId, ...(cursor ? { cursor } : {}), ...(sellerId ? { sellerId } : {}) },
      signal,
      silent: true,
    });
    return list.parse(data);
  },
  async detail(warehouseId: string, id: string, signal?: AbortSignal, sellerId?: string) {
    z.uuid().parse(id);
    const { data } = await apiClient.get<ApiResponse<unknown>>(`${base}/parcels/${id}`, {
      params: { warehouseId, ...(sellerId ? { sellerId } : {}) },
      signal,
      silent: true,
    });
    const parsed = detail.parse(data);
    if (parsed.id !== id) throw new Error('Parcel identity mismatch');
    return parsed;
  },
  async pack(warehouseId: string, id: string, input: PackCommand, signal?: AbortSignal) {
    const { data } = await apiClient.post<ApiResponse<unknown>>(
      `${base}/parcels/${id}/pack?warehouseId=${encodeURIComponent(warehouseId)}`,
      input,
      { signal, silent: true },
    );
    return operation.parse(data);
  },
  async options(
    warehouseId: string,
    signal?: AbortSignal,
    shipmentCursor?: string,
    manifestCursor?: string,
    sellerId?: string,
  ) {
    const { data } = await apiClient.get<ApiResponse<unknown>>(`${base}/handover`, {
      params: {
        warehouseId,
        displayContract: '2',
        ...(shipmentCursor ? { shipmentCursor } : {}),
        ...(manifestCursor ? { manifestCursor } : {}),
        ...(sellerId ? { sellerId } : {}),
      },
      signal,
      silent: true,
    });
    return options.parse(data);
  },
  async manifest(
    warehouseId: string,
    input: { operationId: string; shipmentIds: string[] },
    signal?: AbortSignal,
    sellerId?: string,
  ) {
    const { data } = await apiClient.post<ApiResponse<unknown>>(`${base}/manifests`, input, {
      params: { warehouseId, ...(sellerId ? { sellerId } : {}) },
      signal,
      silent: true,
    });
    return operation.parse(data);
  },
  async sign(
    warehouseId: string,
    id: string,
    input: {
      operationId: string;
      confirmedParcelCount: number;
      carrierAckRef?: string;
      carrierSignerName: string;
      evidenceKey: string;
    },
    signal?: AbortSignal,
    sellerId?: string,
  ) {
    const { data } = await apiClient.post<ApiResponse<unknown>>(
      `${base}/manifests/${id}/sign`,
      input,
      { params: { warehouseId, ...(sellerId ? { sellerId } : {}) }, signal, silent: true },
    );
    return operation.parse(data);
  },
  async removeDraftParcel(
    warehouseId: string,
    id: string,
    input: { operationId: string; shipmentId: string },
    signal?: AbortSignal,
    sellerId?: string,
  ) {
    const { data } = await apiClient.post<ApiResponse<unknown>>(
      `${base}/manifests/${id}/remove-parcel`,
      input,
      { params: { warehouseId, ...(sellerId ? { sellerId } : {}) }, signal, silent: true },
    );
    return operation.parse(data);
  },
  async putbacks(warehouseId: string, signal?: AbortSignal, cursor?: string, sellerId?: string) {
    const { data } = await apiClient.get<ApiResponse<unknown>>('/v1/warehouse/putbacks', {
      params: { warehouseId, ...(cursor ? { cursor } : {}), ...(sellerId ? { sellerId } : {}) },
      signal,
      silent: true,
    });
    return putbacks.parse(data);
  },
  async putback(
    warehouseId: string,
    id: string,
    input: {
      operationId: string;
      expectedVersion: number;
      binCode: string;
      sku: string;
      lotCode: string;
      qty: number;
    },
    signal?: AbortSignal,
  ) {
    const { data } = await apiClient.post<ApiResponse<unknown>>(
      `/v1/warehouse/putbacks/${id}/confirm?warehouseId=${encodeURIComponent(warehouseId)}`,
      input,
      { signal, silent: true },
    );
    return z
      .array(
        z
          .object({ stockId: z.uuid(), onHandQty: z.number().int(), reservedQty: z.number().int() })
          .strict(),
      )
      .parse(data);
  },
};
