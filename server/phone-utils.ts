/**
 * Phone number utility functions shared across the server.
 * Exported so they can be unit-tested independently.
 */

/**
 * Strips all non-digit characters and normalises to 10 digits for US numbers.
 * "+1 (206) 555-0199", "12065550199", "2065550199" → "2065550199"
 */
export function normalizePhoneForComparison(phone: string): string {
  let digits = phone.replace(/[^\d]/g, '');
  if (digits.length === 11 && digits.startsWith('1')) {
    digits = digits.slice(1);
  }
  return digits;
}

/**
 * Converts any US phone string to E.164 format.
 * "(206) 555-0199" → "+12065550199"
 */
export function toE164(phone: string): string {
  const digits = normalizePhoneForComparison(phone);
  if (digits.length === 10) {
    return `+1${digits}`;
  }
  return `+${digits}`;
}

/**
 * Generates the search variants used when querying HubSpot for a phone number.
 * HubSpot tokenizes phone numbers, so we need multiple formats.
 *
 * Returns up to 3 variants for a US number:
 *   "206.555.0199"  – dotted format (most common HubSpot entry)
 *   "2065550199"    – plain 10-digit
 *   "12065550199"   – 11-digit (covers contacts stored as +1xxxxxxxxxx)
 *
 * The caller is responsible for staying within HubSpot's 5 filterGroup limit.
 * Current usage: variant[0] + variant[1] on phone AND mobilephone (4 groups),
 * variant[2] on phone only (1 group) = 5 total.
 *
 * @param rawPhone - Any phone number string (E.164, formatted, 10-digit, etc.)
 */
export function generatePhoneVariants(rawPhone: string): string[] {
  const digitsOnly = normalizePhoneForComparison(rawPhone);

  let tenDigitPhone = digitsOnly;
  if (digitsOnly.length === 11 && digitsOnly.startsWith('1')) {
    tenDigitPhone = digitsOnly.slice(1);
  }

  if (tenDigitPhone.length !== 10) {
    return [digitsOnly];
  }

  const area   = tenDigitPhone.slice(0, 3);
  const prefix = tenDigitPhone.slice(3, 6);
  const line   = tenDigitPhone.slice(6, 10);

  return [
    `${area}.${prefix}.${line}`, // 206.555.0199  – formatted
    tenDigitPhone,               // 2065550199    – plain 10-digit
    `1${tenDigitPhone}`,         // 12065550199   – 11-digit E.164 without '+'
  ];
}
