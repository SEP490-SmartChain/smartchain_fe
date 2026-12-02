import { z } from 'zod';

const debtReference = /^(?:ORCA)?DBT-?([A-F0-9]{32})$/i;

export function debtBillReference(value: string): string | null {
  const match = value.trim().match(debtReference);
  return match ? 'DBT-' + match[1].toUpperCase() : null;
}

/** Mirrors the API contract: ORCA invoice numbers are letters, digits and hyphens. */
export const sepayMatchSchema = z.object({
  invoiceNo: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{3,64}$/)
    .refine((value) => !/^(?:ORCA)?DBT/i.test(value) || debtBillReference(value) !== null),
});

export type SepayMatchFormValues = z.infer<typeof sepayMatchSchema>;
