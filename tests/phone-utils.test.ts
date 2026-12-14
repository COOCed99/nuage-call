/**
 * Unit tests for phone number utility functions.
 *
 * These cover the core logic that drives:
 *  - Conversation deduplication (normalizePhoneForComparison, toE164)
 *  - HubSpot contact lookup (generatePhoneVariants)
 *
 * If any of these break, inbound contact names will be wrong,
 * conversations will split, and HubSpot logging will fail silently.
 */

import { describe, it, expect } from 'vitest';
import {
  normalizePhoneForComparison,
  toE164,
  generatePhoneVariants,
} from '../server/phone-utils';

// ---------------------------------------------------------------------------
// normalizePhoneForComparison
// ---------------------------------------------------------------------------

describe('normalizePhoneForComparison', () => {
  it('strips parentheses, spaces, dashes', () => {
    expect(normalizePhoneForComparison('(206) 555-0199')).toBe('2065550199');
  });

  it('strips dots', () => {
    expect(normalizePhoneForComparison('206.555.0199')).toBe('2065550199');
  });

  it('strips leading +1 E.164 to 10 digits', () => {
    expect(normalizePhoneForComparison('+12065550199')).toBe('2065550199');
  });

  it('strips leading 1 from 11-digit string', () => {
    expect(normalizePhoneForComparison('12065550199')).toBe('2065550199');
  });

  it('returns 10-digit number unchanged', () => {
    expect(normalizePhoneForComparison('2065550199')).toBe('2065550199');
  });

  it('two different formats of the same number produce identical output', () => {
    const formatted = normalizePhoneForComparison('(206) 555-0199');
    const e164      = normalizePhoneForComparison('+12065550199');
    const plain     = normalizePhoneForComparison('2065550199');
    expect(formatted).toBe(e164);
    expect(e164).toBe(plain);
  });

  it('does not strip leading 1 from non-US 11-digit numbers that do not start with 1', () => {
    // e.g. a number starting with 2 – unlikely but guard against over-stripping
    const result = normalizePhoneForComparison('20655501991');
    expect(result).toBe('20655501991');
  });
});

// ---------------------------------------------------------------------------
// toE164
// ---------------------------------------------------------------------------

describe('toE164', () => {
  it('converts plain 10-digit to +1 E.164', () => {
    expect(toE164('2065550199')).toBe('+12065550199');
  });

  it('converts formatted number to E.164', () => {
    expect(toE164('(206) 555-0199')).toBe('+12065550199');
  });

  it('is idempotent on an already-E.164 number', () => {
    expect(toE164('+12065550199')).toBe('+12065550199');
  });

  it('converts 11-digit string to E.164', () => {
    expect(toE164('12065550199')).toBe('+12065550199');
  });

  it('two reps with different phone formats produce the same E.164 key', () => {
    expect(toE164('(206) 555-0199')).toBe(toE164('+12065550199'));
  });
});

// ---------------------------------------------------------------------------
// generatePhoneVariants
// ---------------------------------------------------------------------------

describe('generatePhoneVariants — HubSpot search', () => {
  const variants = (phone: string) => generatePhoneVariants(phone);

  it('produces exactly 3 variants for a standard 10-digit US number', () => {
    expect(variants('2065550199')).toHaveLength(3);
  });

  it('first variant is dotted format (most common HubSpot entry)', () => {
    expect(variants('2065550199')[0]).toBe('206.555.0199');
  });

  it('second variant is plain 10-digit', () => {
    expect(variants('2065550199')[1]).toBe('2065550199');
  });

  it('third variant is 11-digit without + (covers E.164-stored contacts)', () => {
    expect(variants('2065550199')[2]).toBe('12065550199');
  });

  it('handles E.164 input (+1xxxxxxxxxx) correctly', () => {
    const v = variants('+12065550199');
    expect(v).toEqual(['206.555.0199', '2065550199', '12065550199']);
  });

  it('handles formatted input ((206) 555-0199) correctly', () => {
    const v = variants('(206) 555-0199');
    expect(v).toEqual(['206.555.0199', '2065550199', '12065550199']);
  });

  it('handles 11-digit string input (12065550199) correctly', () => {
    const v = variants('12065550199');
    expect(v).toEqual(['206.555.0199', '2065550199', '12065550199']);
  });

  it('all three input styles produce identical variants', () => {
    const fromE164     = variants('+12065550199');
    const from10digit  = variants('2065550199');
    const from11digit  = variants('12065550199');
    const fromFormatted = variants('(206) 555-0199');
    expect(fromE164).toEqual(from10digit);
    expect(from10digit).toEqual(from11digit);
    expect(from11digit).toEqual(fromFormatted);
  });

  it('does not exceed 3 variants (HubSpot 5-filterGroup limit requires ≤3)', () => {
    const v = variants('9165550142');
    expect(v.length).toBeLessThanOrEqual(3);
  });

  it('returns single-element fallback for non-US length numbers', () => {
    const v = variants('123456');
    expect(v).toHaveLength(1);
    expect(v[0]).toBe('123456');
  });
});

// ---------------------------------------------------------------------------
// Regression: conversation deduplication
// Two inbound SMS from the same contact with different number formats
// must resolve to the same normalized key so they land in the same thread.
// ---------------------------------------------------------------------------

describe('Regression: conversation thread deduplication', () => {
  it('same contact, different format → same normalized key', () => {
    const inboundE164    = toE164('+19165550142'); // an agent number
    const inboundFormatted = toE164('(916) 555-0142');
    expect(inboundE164).toBe(inboundFormatted);
  });

  it('same contact, 10-digit vs 11-digit → same normalized key', () => {
    const a = toE164('9165550142');
    const b = toE164('19165550142');
    expect(a).toBe(b);
  });
});

// ---------------------------------------------------------------------------
// Regression: HubSpot lookup covers "missing" contacts
// The 11-digit variant must be present — this was the root cause of
// contacts (Jill, Dominique) not being found and logging failing silently.
// ---------------------------------------------------------------------------

describe('Regression: HubSpot E.164 stored contacts found via 11-digit variant', () => {
  it('11-digit variant is always the third element', () => {
    const v = generatePhoneVariants('+19165550142');
    expect(v[2]).toBe('19165550142');
  });

  it('third variant matches HubSpot CONTAINS_TOKEN for E.164 stored number', () => {
    // HubSpot tokenizes "+19165550142" as ["1","9165550142"]
    // CONTAINS_TOKEN "19165550142" would NOT match because the + splits it.
    // But CONTAINS_TOKEN "9165550142" matches the second token.
    // The plain 10-digit (variant[1]) covers this case.
    const v = generatePhoneVariants('+19165550142');
    expect(v[1]).toBe('9165550142'); // covers the second token
    expect(v[2]).toBe('19165550142'); // fallback for contacts entered as 1-xxx
  });
});
