/**
 * Shared helpers for the Nuage Call window inside HubSpot (calling widget).
 */
import { useQuery } from '@tanstack/react-query';

/** Last 10 digits, for comparing numbers written in different formats. */
export const digits = (p: string | null | undefined) => (p || '').replace(/\D/g, '').slice(-10);

/** "+12065550123" -> "(206) 555-0123"; anything else is returned as-is. */
export function formatPhone(p: string | null | undefined): string {
  const d = (p || '').replace(/\D/g, '');
  const ten = d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
  if (ten.length !== 10) return p || '';
  return `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`;
}

/** A HubSpot contact as returned by /api/contacts/search-all. */
export interface LookupContact {
  id: string;
  properties: {
    firstname?: string;
    lastname?: string;
    company?: string;
    email?: string;
    jobtitle?: string;
    phone?: string;
    mobilephone?: string;
  };
  hubspotPortalId?: string | number;
  portalName?: string;
}

export function contactDisplayName(c: LookupContact | null | undefined): string {
  if (!c) return '';
  return [c.properties?.firstname, c.properties?.lastname].filter(Boolean).join(' ').trim();
}

/**
 * Look a phone number up in the connected HubSpot portals, using the same
 * phone-aware search as inbound call routing (free-text search misses numbers
 * stored as "206.555.0100"). Cached per number.
 */
export function useContactLookup(phone: string | null | undefined) {
  const key = digits(phone);
  return useQuery<LookupContact | null>({
    queryKey: ['contact-lookup', key],
    enabled: key.length >= 7,
    staleTime: 5 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      const res = await fetch(`/api/hubspot/calling/contact-by-phone?phone=${encodeURIComponent(phone || '')}`);
      if (!res.ok) return null;
      const body = (await res.json()) as { contact: LookupContact | null };
      return body.contact || null;
    },
  });
}

/** Text search across HubSpot contacts (name, email, company, phone). */
export function useContactSearch(text: string) {
  const q = text.trim();
  const isPhone = q.replace(/\D/g, '').length >= 7 && /^[\d\s()+.-]+$/.test(q);
  return useQuery<LookupContact[]>({
    queryKey: ['contact-search', q],
    enabled: q.length >= 2,
    staleTime: 60 * 1000,
    retry: false,
    queryFn: async () => {
      if (isPhone) {
        const res = await fetch(`/api/hubspot/calling/contact-by-phone?phone=${encodeURIComponent(q)}`);
        if (!res.ok) return [];
        const body = (await res.json()) as { contact: LookupContact | null };
        return body.contact ? [body.contact] : [];
      }
      const res = await fetch(`/api/contacts/search-all?q=${encodeURIComponent(q)}`);
      return res.ok ? ((await res.json()) as LookupContact[]) : [];
    },
  });
}

/**
 * The contact this user has open in HubSpot right now, as reported by the
 * Nuage Call record card. `at` changes every time a record is opened.
 */
export function useViewingContact(enabled: boolean) {
  return useQuery<(LookupContact & { at: number }) | null>({
    queryKey: ['hubspot-viewing'],
    enabled,
    refetchInterval: 2500,
    refetchIntervalInBackground: true,
    retry: false,
    queryFn: async () => {
      const res = await fetch('/api/hubspot/calling/viewing');
      if (!res.ok) return null;
      const body = (await res.json()) as { contact: (LookupContact & { at: number }) | null };
      return body.contact || null;
    },
  });
}

/** Mobile first, then phone. */
export function contactPhone(c: LookupContact | null | undefined): string {
  return c?.properties?.mobilephone || c?.properties?.phone || '';
}

/** "just now", "5m", "3h", "Mon", "Nov 3" */
export function shortTime(value: string | number | Date): string {
  const t = new Date(value);
  const diff = Date.now() - t.getTime();
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`;
  if (diff < 6 * 86_400_000) return t.toLocaleDateString(undefined, { weekday: 'short' });
  return t.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatDuration(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
