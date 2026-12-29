/** Number formatting shared by the case dashboards and the archive checks. */
export const format = (value: number | null | undefined, digits = 1) =>
  value == null ? "—" : value.toLocaleString("en-US", { maximumFractionDigits: digits });
export const signed = (value: number, digits = 1) => (value > 0 ? "+" : value < 0 ? "−" : "") + format(Math.abs(value), digits);
export const mean = (values: (number | null | undefined)[]) => {
  const present = values.filter((value): value is number => value != null);
  return present.length ? present.reduce((sum, value) => sum + value, 0) / present.length : null;
};
