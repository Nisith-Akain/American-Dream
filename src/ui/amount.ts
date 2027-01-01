/** Reads a sum of money somebody typed, in cents. Null when it is not one. */
export function readAmount(text: string): number | null {
  const plain = text.replace(/[\s$]/g, '');
  if (!/^(\d{1,12}|\d{1,3}(,\d{3}){1,3})(\.\d{0,2})?$/.test(plain)) return null;
  const cents = Math.round(Number(plain.replaceAll(',', '')) * 100);
  return cents > 0 ? cents : null;
}
