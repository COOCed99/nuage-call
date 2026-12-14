/**
 * Compact SMS thread for one contact, opened by the Nuage Call card on a HubSpot
 * contact record (actions.openIframeModal):
 *   {BASE_URL}/hubspot/sms?phone=+15551234567&name=Jane%20Doe
 */
import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { LogIn, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/providers/AuthProvider';
import { useConversations, useMessages, useNumberAssignments, useSendSms } from '@/lib/api';
import { signInWithHubSpotPopup } from '@/lib/embed';

const digits = (p: string) => p.replace(/\D/g, '').slice(-10);

export default function HubSpotSmsThread() {
  const params = new URLSearchParams(window.location.search);
  const phone = params.get('phone') || '';
  const name = params.get('name') || phone;

  const queryClient = useQueryClient();
  const { isAuthenticated, isLoading, activeOrgId, memberships } = useAuth();
  const [signInError, setSignInError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);

  const { data: numbers } = useNumberAssignments(activeOrgId);
  const { data: conversations } = useConversations();
  const sendSms = useSendSms();

  const membership = memberships.find((m) => m.organizationId === activeOrgId);
  const fromNumber: string = useMemo(() => {
    const mine = (numbers || []).filter((n: any) => !n.isTeamNumber && n.membershipId === membership?.id);
    return mine[0]?.phoneNumber || numbers?.[0]?.phoneNumber || '';
  }, [numbers, membership?.id]);

  const conversation = useMemo(
    () => (conversations || []).find((c: any) => phone && digits(c.phoneNumber) === digits(phone)),
    [conversations, phone],
  );
  const { data: messages } = useMessages(conversation?.id || '', 50);

  if (isLoading) return <Shell title={name}><p className="text-sm text-muted-foreground">Loading…</p></Shell>;

  if (!isAuthenticated) {
    return (
      <Shell title={name}>
        <p className="text-sm text-muted-foreground mb-4">Sign in to Nuage Call to text this contact.</p>
        <Button
          onClick={async () => {
            const result = await signInWithHubSpotPopup();
            if (!result.ok) setSignInError(result.error);
            else await queryClient.invalidateQueries();
          }}
        >
          <LogIn className="mr-2 h-4 w-4" /> Sign in with HubSpot
        </Button>
        {signInError && <p className="mt-3 text-sm text-destructive">{signInError}</p>}
      </Shell>
    );
  }

  if (!phone) {
    return <Shell title="Text message"><p className="text-sm">This contact has no phone number.</p></Shell>;
  }

  const ordered = [...(messages || [])].sort(
    (a: any, b: any) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
  );

  async function send() {
    setSendError(null);
    try {
      await sendSms.mutateAsync({ to: phone, from: fromNumber, message: draft.trim() });
      setDraft('');
      await queryClient.invalidateQueries({ queryKey: ['messages'] });
    } catch (e: any) {
      setSendError(e?.message || 'Failed to send');
    }
  }

  return (
    <Shell title={name}>
      <div className="flex-1 overflow-y-auto space-y-2 mb-3" data-testid="list-embed-messages">
        {ordered.length === 0 && (
          <p className="text-sm text-muted-foreground">No messages with {phone} yet.</p>
        )}
        {ordered.map((m: any) => (
          <div key={m.id} className={m.direction === 'outbound' ? 'flex justify-end' : 'flex justify-start'}>
            <div
              className={`max-w-[80%] rounded-lg px-3 py-2 text-sm ${
                m.direction === 'outbound' ? 'bg-primary text-primary-foreground' : 'bg-muted'
              }`}
            >
              <div className="whitespace-pre-wrap break-words">{m.body}</div>
              <div className="mt-1 text-[10px] opacity-70">{format(new Date(m.timestamp), 'MMM d, h:mm a')}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="text-xs text-muted-foreground mb-1">
        From {fromNumber || 'no number assigned — ask your Nuage Call admin'}
      </div>
      <div className="flex gap-2">
        <Textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Type a message"
          rows={2}
          data-testid="input-embed-sms"
        />
        <Button
          onClick={send}
          disabled={!fromNumber || !draft.trim() || sendSms.isPending}
          aria-label="Send"
          data-testid="button-embed-sms-send"
        >
          <Send className="h-4 w-4" />
        </Button>
      </div>
      {sendError && <p className="mt-2 text-sm text-destructive">{sendError}</p>}
    </Shell>
  );
}

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="h-screen flex flex-col bg-background p-4">
      <div className="text-base font-semibold mb-3 truncate">{title}</div>
      {children}
    </div>
  );
}
