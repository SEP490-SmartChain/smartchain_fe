import { z } from 'zod';

import { positiveStorageVolumeSchema } from '@/lib/volumeValidation';

const gramsPerKilogram = BigInt(1000);
const binWeightKgSchema = z
  .string()
  .trim()
  .regex(/^(?:0|[1-9]\d{0,14})(?:[.,]\d{1,3})?$/)
  .refine((value) => /[1-9]/.test(value))
  .transform((value) => {
    const [whole, fraction = ''] = value.split(/[.,]/);
    return BigInt(`${whole}${fraction.padEnd(3, '0')}`).toString();
  });

export function binWeightInKilograms(grams: string): string {
  if (!/^\d+$/.test(grams)) return '';
  const weight = BigInt(grams);
  const kilograms = weight / gramsPerKilogram;
  const fraction = (weight % gramsPerKilogram).toString().padStart(3, '0').replace(/0+$/, '');
  return fraction ? `${kilograms}.${fraction}` : kilograms.toString();
}

export const zoneFormSchema = z.object({
  code: z
    .string()
    .min(1)
    .max(20)
    .regex(/^[A-Z0-9_-]+$/),
  zoneType: z.enum(['RECEIVING', 'STORAGE', 'PACKING', 'QUARANTINE']),
  isActive: z.boolean(),
});
export type ZoneFormValues = z.infer<typeof zoneFormSchema>;
export const binFormSchema = z
  .object({
    code: z
      .string()
      .max(100)
      .regex(/^[A-Z0-9_-]*$/),
    maxWeightKg: binWeightKgSchema,
    maxVolumeM3: positiveStorageVolumeSchema,
    isActive: z.boolean(),
    mode: z.enum(['single', 'bulk']),
    aisleStart: z.number().int().min(1).max(99),
    aisleCount: z.number().int().min(1).max(99),
    rackStart: z.number().int().min(1).max(99),
    rackCount: z.number().int().min(1).max(99),
    levelStart: z.number().int().min(1).max(99),
    levelCount: z.number().int().min(1).max(99),
  })
  .superRefine((value, context) => {
    if (value.mode === 'single' && !value.code) {
      context.addIssue({ code: 'custom', path: ['code'], message: 'required' });
    }
    if (
      value.mode === 'bulk' &&
      (value.aisleCount * value.rackCount * value.levelCount > 200 ||
        value.aisleStart + value.aisleCount > 100 ||
        value.rackStart + value.rackCount > 100 ||
        value.levelStart + value.levelCount > 100)
    ) {
      context.addIssue({ code: 'custom', path: ['aisleCount'], message: 'bulkRange' });
    }
  })
  .transform(({ maxWeightKg, ...values }) => ({ ...values, maxWeightG: maxWeightKg }));
export type BinFormInput = z.input<typeof binFormSchema>;
export type BinFormValues = z.infer<typeof binFormSchema>;
