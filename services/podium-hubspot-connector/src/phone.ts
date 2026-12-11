/**
 * Normalize phone numbers for matching.
 * HubSpot docs recommend searching without country code (area + local).
 * We keep digits-only national forms and E.164 when a country code is present.
 */

export function digitsOnly(input: string | null | undefined): string {
  if (!input) return "";
  return input.replace(/\D/g, "");
}

/** Prefer last 10 digits for US/CA HubSpot searchable phone matching. */
export function nationalSearchDigits(
  input: string | null | undefined,
): string | null {
  const digits = digitsOnly(input);
  if (!digits) return null;
  if (digits.length === 11 && digits.startsWith("1")) {
    return digits.slice(1);
  }
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return digits.length >= 7 ? digits : null;
}

export function phonesLikelyMatch(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const left = nationalSearchDigits(a);
  const right = nationalSearchDigits(b);
  if (!left || !right) return false;
  return left === right;
}
