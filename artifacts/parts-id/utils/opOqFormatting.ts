/**
 * Format an OP/OQ integer for display without changing its stored or draft value.
 * Invalid editor text is returned unchanged so validation remains visible.
 */
export function formatOpOq(value: number | string): string {
  const text = String(value);
  const match = /^(-?)(\d+)$/.exec(text);
  if (!match) return text;

  const sign = match[1] ?? "";
  const digits = match[2] ?? "";
  return `${sign}${digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}
