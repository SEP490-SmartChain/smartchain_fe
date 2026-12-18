import { z } from 'zod';

import { calendarDateSchema, DAY_MS } from '@/lib/dateValidation';

export const reportKindSchema = z.enum([
  'seller',
  'warehouse',
  'inventory',
  'carriers',
  'finance',
  'audit',
  'logs',
  'health',
]);
export type ReportKind = z.infer<typeof reportKindSchema>;
export const decimal = z.string().regex(/^-?\d+(\.\d+)?$/);
const baseReportSchema = z.object({
  schemaVersion: z.literal(1),
  kind: reportKindSchema,
  generatedAt: z.string().datetime(),
  from: z.string(),
  to: z.string(),
  timezone: z.literal('Asia/Ho_Chi_Minh'),
  sections: z.array(
    z.object({
      id: z.string(),
      status: z.enum(['AVAILABLE', 'UNAVAILABLE', 'PARTIAL']),
      metrics: z.array(
        z.object({
          key: z.string(),
          value: decimal.nullable(),
          unit: z.enum(['count', 'VND', 'percent', 'hours', 'ms', 'seconds']),
          basis: z.string(),
          href: z
            .string()
            .regex(/^\/(orders|inventory)$/)
            .optional(),
        }),
      ),
      groups: z.array(z.object({ key: z.string(), value: z.string().regex(/^-?\d+$/) })).optional(),
      evidence: z
        .array(
          z.object({
            id: z.string().uuid(),
            source: z.enum(['DISPATCH', 'OUTBOX', 'WEBHOOK']),
            businessId: z.string().uuid(),
            state: z.string(),
            attempts: z.number().int().nonnegative(),
            at: z.string().datetime(),
            nextAttemptAt: z.string().datetime().nullable(),
          }),
        )
        .optional(),
      series: z.array(z.object({ key: z.string(), value: z.string().regex(/^-?\d+$/) })).optional(),
    }),
  ),
});
export const reportSchema = baseReportSchema
  .extend({
    sandboxPreview: baseReportSchema.shape.sections.element
      .extend({ id: z.literal('carriers') })
      .optional(),
  })
  .refine(
    ({ kind, sections, sandboxPreview }) =>
      !sandboxPreview ||
      (kind === 'carriers' &&
        sections.length === 1 &&
        sections[0]?.id === 'carriers' &&
        sections[0].metrics.find(({ key }) => key === 'parcels')?.value === '0' &&
        sandboxPreview.metrics.some(
          ({ key, value }) => key === 'parcels' && value !== null && /^[1-9]\d*$/.test(value),
        )),
  );
export type ReportView = z.infer<typeof reportSchema>;
const reportBusinessDate = calendarDateSchema.refine(
  (date) => date >= '2000-01-01' && date <= '2100-12-31',
);

export const reportDateRangeSchema = z
  .object({
    from: reportBusinessDate,
    to: reportBusinessDate,
  })
  .refine(
    ({ from, to }) =>
      !reportBusinessDate.safeParse(from).success ||
      !reportBusinessDate.safeParse(to).success ||
      (from <= to && Date.parse(to) - Date.parse(from) < 92 * DAY_MS),
    { message: 'range', path: ['to'] },
  );

export const reportFilterSchema = reportDateRangeSchema.safeExtend({
  warehouseId: z.union([z.literal(''), z.string().uuid()]),
  actorId: z.union([z.literal(''), z.string().uuid()]),
  action: z
    .string()
    .max(80)
    .regex(/^[A-Za-z0-9_.:-]*$/),
  entityId: z.union([z.literal(''), z.string().uuid()]),
  kind: z.enum(['', 'API', 'SCAN']),
});
export type ReportFilters = z.infer<typeof reportFilterSchema>;
export const optionsSchema = z.object({
  views: z.array(reportKindSchema),
  warehouses: z.array(z.object({ id: z.string().uuid(), code: z.string(), name: z.string() })),
  warehouseRequired: z.boolean(),
  warehouseRequiredViews: z.array(reportKindSchema),
});
export type ReportOptions = z.infer<typeof optionsSchema>;
export const auditSchema = z.object({
  id: z.string(),
  at: z.string().datetime(),
  actorId: z.string().nullable(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string(),
  changes: z.array(
    z.object({ field: z.string(), before: z.string().nullable(), after: z.string().nullable() }),
  ),
  correlationId: z.string().nullable(),
});
export const technicalSchema = z.object({
  id: z.string(),
  createdAt: z.string().datetime(),
  actorId: z.string(),
  ownerScope: z.enum(['TENANT', 'PLATFORM']),
  tenantId: z.string().nullable(),
  warehouseId: z.string().nullable(),
  kind: z.enum(['API', 'SCAN']),
  route: z.string(),
  method: z.string(),
  outcome: z.enum(['ACCEPTED', 'REJECTED']),
  statusCode: z.number().int(),
  durationMs: z.number().nonnegative(),
  correlationId: z.string(),
});
export type AuditRow = z.infer<typeof auditSchema>;
export type TechnicalRow = z.infer<typeof technicalSchema>;
export const pagination = z.object({
  limit: z.number().int(),
  hasNext: z.boolean(),
  nextCursor: z.string().nullable(),
});
