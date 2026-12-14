/**
 * Search HubSpot contacts from the Nuage Call window and call, text or open
 * them. Matches name, email, company or phone number.
 */
import { useEffect, useState } from 'react';
import { ExternalLink, MessageSquare, Phone, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  contactDisplayName, contactPhone, formatPhone, LookupContact, useContactSearch,
} from './widget-helpers';

interface Props {
  /** Calls the contact; the window also opens their record in HubSpot. */
  onCall: (phone: string, contact: LookupContact) => void;
  onText: (phone: string) => void;
  onOpenRecord: (contact: LookupContact) => void;
  canCall: boolean;
}

export function ContactSearch({ onCall, onText, onOpenRecord, canCall }: Props) {
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');

  // Search after the user pauses typing.
  useEffect(() => {
    const t = setTimeout(() => setQuery(text), 350);
    return () => clearTimeout(t);
  }, [text]);

  const { data: results, isFetching } = useContactSearch(query);

  return (
    <div className="flex h-full flex-col">
      <div className="relative mb-2">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Search HubSpot: name, email, company, phone"
          className="pl-8"
          autoFocus
          data-testid="input-contact-search"
        />
      </div>

      {query.trim().length < 2 && (
        <p className="p-2 text-sm text-muted-foreground">Type at least 2 characters to search your HubSpot contacts.</p>
      )}
      {query.trim().length >= 2 && isFetching && !results?.length && (
        <p className="p-2 text-sm text-muted-foreground">Searching…</p>
      )}
      {query.trim().length >= 2 && !isFetching && results && results.length === 0 && (
        <p className="p-2 text-sm text-muted-foreground">No contacts match "{query.trim()}".</p>
      )}

      <ul className="divide-y overflow-y-auto" data-testid="list-contact-results">
        {(results || []).slice(0, 30).map((c) => {
          const phone = contactPhone(c);
          const name = contactDisplayName(c) || c.properties?.email || formatPhone(phone) || 'Unnamed contact';
          return (
            <li key={`${c.hubspotPortalId}-${c.id}`} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{name}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {[formatPhone(phone) || 'No phone', c.properties?.company].filter(Boolean).join(' · ')}
                </div>
              </div>
              <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Open in HubSpot"
                onClick={() => onOpenRecord(c)} data-testid="button-contact-open">
                <ExternalLink className="h-4 w-4" />
              </Button>
              <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Text" disabled={!phone}
                onClick={() => onText(phone)} data-testid="button-contact-text">
                <MessageSquare className="h-4 w-4" />
              </Button>
              <Button size="icon" variant="ghost" className="h-8 w-8 text-green-700" aria-label="Call"
                disabled={!phone || !canCall} onClick={() => onCall(phone, c)} data-testid="button-contact-call">
                <Phone className="h-4 w-4" />
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
