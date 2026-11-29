export function catalogUnitPrice(declaredValue: string | number): string {
  // The catalog can serialize integer VND with a zero decimal scale.
  return /^(0|[1-9]\d{0,11})(?:\.0+)?$/.exec(String(declaredValue).trim())?.[1] ?? '';
}
