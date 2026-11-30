export function clampLowerPriceHandle(value: number, upper: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, Math.min(value, upper)));
}

export function clampUpperPriceHandle(value: number, lower: number, minimum: number, maximum: number) {
  return Math.max(minimum, Math.min(maximum, Math.max(value, lower)));
}

export function normalizePriceRangeSelection(low: number, high: number, minimum: number, maximum: number) {
  const boundedMinimum = Math.max(minimum, Math.min(maximum, low));
  const boundedMaximum = Math.max(boundedMinimum, Math.min(maximum, high));
  return { minimum: boundedMinimum, maximum: boundedMaximum };
}
