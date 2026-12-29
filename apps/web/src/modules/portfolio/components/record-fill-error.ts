export function errorAfterDefaults(
  current: string | null,
  refusedQuantity: boolean,
  quantityError: string,
): string | null {
  if (refusedQuantity) return quantityError;
  return current === quantityError ? null : current;
}
