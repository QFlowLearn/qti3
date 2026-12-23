export interface Decimal {
  coefficient: bigint;
  exponent: number;
}

// Use the shortest round-tripping decimal representation of each finite operand.
export function decimal(value: number): Decimal {
  const [mantissa, exponent] = value.toExponential().split("e");
  const fractionDigits = mantissa!.split(".")[1]?.length ?? 0;
  return {
    coefficient: BigInt(mantissa!.replace(".", "")),
    exponent: Number(exponent) - fractionDigits,
  };
}

export function decimalUnits(value: Decimal, exponent: number): bigint {
  return value.coefficient * 10n ** BigInt(value.exponent - exponent);
}

/** Sum authored decimal weights before converting the total back to a QTI float.
 * Intermediate binary rounding can change a later tolerance or rounding decision.
 */
export function sumDecimals(values: readonly number[]): number {
  if (values.length < 2) return values[0] ?? 0;
  if (!values.every(Number.isFinite)) return values.reduce((sum, value) => sum + value, 0);
  let coefficient = 0n;
  let exponent = 0;
  for (const value of values) {
    if (value === 0) continue;
    const term = decimal(value);
    if (term.exponent < exponent) {
      coefficient = decimalUnits({ coefficient, exponent }, term.exponent);
      exponent = term.exponent;
    }
    coefficient += decimalUnits(term, exponent);
  }
  return Number(`${coefficient}e${exponent}`);
}

/** Accumulate moments in common decimal units. Rounding a mean before subtracting
 * it from each observation can change a grade even for a two-value container. */
export function decimalStatistics(
  values: readonly number[],
  operation: "mean" | "variance" | "sd",
  sample = false,
): number {
  let exponent = 0;
  let sum = 0n;
  let squares = 0n;
  for (const value of values) {
    if (value === 0) continue;
    const term = decimal(value);
    if (term.exponent < exponent) {
      const scale = 10n ** BigInt(exponent - term.exponent);
      sum *= scale;
      squares *= scale * scale;
      exponent = term.exponent;
    }
    const units = decimalUnits(term, exponent);
    sum += units;
    if (operation !== "mean") squares += units * units;
  }
  const count = BigInt(values.length);
  if (operation === "mean") return decimalQuotient(sum, count, exponent);
  // n * sum(x²) - sum(x)² is exact here, including for large common offsets.
  const numerator = count * squares - sum * sum;
  const denominator = count * (sample ? count - 1n : count);
  if (operation === "variance") return decimalQuotient(numerator, denominator, 2 * exponent);
  if (numerator === 0n) return 0;
  // Scale before taking the root. The variance can overflow or underflow
  // even when the standard deviation is representable.
  const shift = Math.floor((numerator.toString().length - denominator.toString().length) / 2);
  const root = Math.sqrt(decimalQuotient(numerator, denominator, -2 * shift));
  return Number(`${root}e${exponent + shift}`);
}

function decimalQuotient(numerator: bigint, denominator: bigint, exponent: number): number {
  // At most 20 digits in the squared array length. Keep at least 20 significant
  // digits even for a unit numerator before converting the quotient to a float.
  const scaled = (numerator * 10n ** 40n) / denominator;
  return Number(`${scaled}e${exponent - 40}`);
}
