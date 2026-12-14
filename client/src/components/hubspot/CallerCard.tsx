/**
 * Who is on the line: HubSpot contact name, company, email and a button to open
 * the record. Falls back to the formatted number while the lookup runs or when
 * nobody in HubSpot has that number.
 */
import { Building2, ExternalLink, Mail, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { contactDisplayName, formatPhone, LookupContact } from './widget-helpers';

interface Props {
  phone: string;
  contact: LookupContact | null | undefined;
  loading?: boolean;
  status?: React.ReactNode;
  onOpenRecord?: (contact: LookupContact) => void;
}

export function CallerCard({ phone, contact, loading, status, onOpenRecord }: Props) {
  const name = contactDisplayName(contact);
  const company = contact?.properties?.company;
  const email = contact?.properties?.email;
  const title = contact?.properties?.jobtitle;

  return (
    <div className="rounded-lg border bg-card p-3" data-testid="card-caller">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted">
          <User className="h-5 w-5 text-muted-foreground" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold" data-testid="text-caller-name">
            {name || formatPhone(phone) || 'Unknown caller'}
          </div>
          {name && <div className="text-xs text-muted-foreground">{formatPhone(phone)}</div>}
          {!name && loading && <div className="text-xs text-muted-foreground">Looking up in HubSpot…</div>}
          {!name && !loading && phone && (
            <div className="text-xs text-muted-foreground">Not in HubSpot</div>
          )}
          {(title || company) && (
            <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
              <Building2 className="h-3 w-3 shrink-0" />
              <span className="truncate">{[title, company].filter(Boolean).join(' · ')}</span>
            </div>
          )}
          {email && (
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              <Mail className="h-3 w-3 shrink-0" />
              <span className="truncate">{email}</span>
            </div>
          )}
          {status && <div className="mt-1 text-sm">{status}</div>}
        </div>
      </div>
      {contact && onOpenRecord && (
        <Button
          variant="outline"
          size="sm"
          className="mt-3 w-full"
          onClick={() => onOpenRecord(contact)}
          data-testid="button-open-record"
        >
          <ExternalLink className="mr-2 h-3.5 w-3.5" /> Open in HubSpot
        </Button>
      )}
    </div>
  );
}
