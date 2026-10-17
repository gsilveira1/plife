/**
 * Round a number for display only. The domain keeps the full precision (section 8.1).
 * The function corrects the binary representation error, so `1.005` gives `1.01`.
 */
export function roundForDisplay(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`roundForDisplay: value is not finite: ${String(value)}`);
  }
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new RangeError(
      `roundForDisplay: decimals must be a whole number >= 0: ${String(decimals)}`,
    );
  }
  const sign = value < 0 ? -1 : 1;
  const magnitude = Math.abs(value);
  const shifted = Number(`${magnitude}e${decimals}`);
  const rounded = Number(`${Math.round(shifted)}e-${decimals}`);
  return sign * rounded;
}
