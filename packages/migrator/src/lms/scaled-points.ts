// Multiply the decimal operands before converting back to a QTI float.
// Binary multiplication can otherwise leave residual credit after a deduction.
export function scaledPoints(points: number, weight: number): number {
  function decimal(value: number) {
    const [mantissa, exponent] = value.toExponential().split("e");
    const [whole, digits = ""] = mantissa!.split(".");
    return { units: BigInt(whole + digits), exponent: Number(exponent) - digits.length };
  }
  const mark = decimal(points);
  const share = decimal(weight);
  return Number(`${mark.units * share.units}e${mark.exponent + share.exponent}`);
}
