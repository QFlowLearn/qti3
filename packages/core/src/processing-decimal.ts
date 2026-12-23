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
