/**
 * Text messaging inside the Nuage Call window in HubSpot: conversation list,
 * a thread view with send, and "new message" to any number.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { ArrowLeft, Phone, Plus, Send } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useConversations, useMarkConversationAsRead, useMessages, useSendSms } from '@/lib/api';
import { digits, formatPhone, shortTime } from './widget-helpers';

interface Props {
  fromNumber: string;
  /** Open this number's thread (set from Recent or a caller card). */
  openPhone: string | null;
  onOpenPhoneHandled: () => void;
  onCall: (phone: string) => void;
  canCall: boolean;
}

export function MessagesPanel({ fromNumber, openPhone, onOpenPhoneHandled, onCall, canCall }: Props) {
  const { data: conversations, isLoading, error } = useConversations();
  const [threadPhone, setThreadPhone] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);

  useEffect(() => {
    if (openPhone) {
      setThreadPhone(openPhone);
      setComposing(false);
      onOpenPhoneHandled();
    }
  }, [openPhone, onOpenPhoneHandled]);

  const list = useMemo(
    () =>
      [...((conversations as any[]) || [])].sort(
        (a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime(),
      ),
    [conversations],
  );

  if (threadPhone) {
    const conv = list.find((c) => digits(c.phoneNumber) === digits(threadPhone));
    return (
      <Thread
        phone={threadPhone}
        conversation={conv}
        fromNumber={fromNumber}
        onBack={() => setThreadPhone(null)}
        onCall={onCall}
        canCall={canCall}
      />
    );
  }

  if (composing) {
    return <NewMessage onCancel={() => setComposing(false)} onStart={(p) => { setComposing(false); setThreadPhone(p); }} />;
  }

  return (
    <div className="flex h-full flex-col">
      <Button size="sm" variant="outline" className="mb-2" onClick={() => setComposing(true)} data-testid="button-new-message">
        <Plus className="mr-2 h-4 w-4" /> New message
      </Button>
      {isLoading && <p className="p-2 text-sm text-muted-foreground">Loading…</p>}
      {error && (
        <p className="p-2 text-sm text-destructive">
          {(error as any)?.message || 'Could not load messages.'}
        </p>
      )}
      {!isLoading && !error && list.length === 0 && (
        <p className="p-2 text-sm text-muted-foreground">No text conversations yet.</p>
      )}
      <ul className="divide-y overflow-y-auto" data-testid="list-conversations">
        {list.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              className="flex w-full items-center gap-2 py-2 text-left hover:bg-muted/50"
              onClick={() => setThreadPhone(c.phoneNumber)}
              data-testid={`conversation-${c.id}`}
            >
              <div className="min-w-0 flex-1">
                <div className={`truncate text-sm ${c.unreadCount ? 'font-semibold' : ''}`}>
                  {c.contactName || formatPhone(c.phoneNumber)}
                </div>
                <div className="truncate text-xs text-muted-foreground">{c.lastMessagePreview || ''}</div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <span className="text-[10px] text-muted-foreground">{shortTime(c.lastMessageAt)}</span>
                {c.unreadCount > 0 && <Badge className="h-4 px-1.5 text-[10px]">{c.unreadCount}</Badge>}
              </div>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function NewMessage({ onCancel, onStart }: { onCancel: () => void; onStart: (phone: string) => void }) {
  const [to, setTo] = useState('');
  const valid = to.replace(/\D/g, '').length >= 10;
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onStart(to.trim());
      }}
    >
      <div className="text-sm font-medium">New message</div>
      <Input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Phone number" inputMode="tel"
        autoFocus data-testid="input-new-message-to" />
      <div className="flex gap-2">
        <Button type="button" variant="outline" className="flex-1" onClick={onCancel}>Cancel</Button>
        <Button type="submit" className="flex-1" disabled={!valid}>Continue</Button>
      </div>
    </form>
  );
}

const FAILED = new Set(['failed', 'undelivered']);

function Thread({
  phone, conversation, fromNumber, onBack, onCall, canCall,
}: {
  phone: string;
  conversation: any;
  fromNumber: string;
  onBack: () => void;
  onCall: (p: string) => void;
  canCall: boolean;
}) {
  const queryClient = useQueryClient();
  const { data: messages, isLoading } = useMessages(conversation?.id || '', 50);
  const markRead = useMarkConversationAsRead();
  const sendSms = useSendSms();
  const [draft, setDraft] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (conversation?.id && conversation.unreadCount > 0) markRead.mutate(conversation.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation?.id]);

  const ordered = useMemo(
    () =>
      [...((messages as any[]) || [])].sort(
        (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
      ),
    [messages],
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [ordered.length]);

  async function send() {
    setSendError(null);
    try {
      await sendSms.mutateAsync({ to: phone, from: fromNumber, message: draft.trim() });
      setDraft('');
      await queryClient.invalidateQueries({ queryKey: ['messages'] });
      await queryClient.invalidateQueries({ queryKey: ['conversations'] });
    } catch (e: any) {
      setSendError(e?.message || 'Failed to send');
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="mb-2 flex items-center gap-2">
        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={onBack} aria-label="Back" data-testid="button-thread-back">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{conversation?.contactName || formatPhone(phone)}</div>
          {conversation?.contactName && <div className="text-xs text-muted-foreground">{formatPhone(phone)}</div>}
        </div>
        <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Call" disabled={!canCall}
          onClick={() => onCall(phone)} data-testid="button-thread-call">
          <Phone className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto pr-1" data-testid="list-thread-messages">
        {isLoading && conversation && <p className="text-sm text-muted-foreground">Loading…</p>}
        {!conversation && <p className="text-sm text-muted-foreground">No messages with {formatPhone(phone)} yet.</p>}
        {ordered.map((m: any) => {
          const outbound = m.direction === 'outbound';
          const failed = outbound && FAILED.has(m.status);
          return (
            <div key={m.id} className={outbound ? 'flex justify-end' : 'flex justify-start'}>
              <div
                className={`max-w-[80%] rounded-lg px-3 py-2 text-sm ${
                  failed ? 'border border-destructive bg-destructive/10'
                  : outbound ? 'bg-primary text-primary-foreground' : 'bg-muted'
                }`}
              >
                <div className="whitespace-pre-wrap break-words">{m.body}</div>
                <div className="mt-1 text-[10px] opacity-70">
                  {format(new Date(m.timestamp), 'MMM d, h:mm a')}
                  {failed && <span className="ml-1 font-medium text-destructive">· Not delivered</span>}
                </div>
                {failed && m.errorCode && (
                  <div className="mt-1 text-[10px] text-destructive">
                    {m.errorCode === '30034'
                      ? 'Blocked by carriers: this number is not registered for US texting yet (A2P 10DLC).'
                      : `Error ${m.errorCode}${m.errorMessage ? `: ${m.errorMessage}` : ''}`}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      <div className="mt-2 text-xs text-muted-foreground">
        From {fromNumber ? formatPhone(fromNumber) : 'no number assigned — ask your Nuage Call admin'}
      </div>
      <div className="mt-1 flex gap-2">
        <Textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && draft.trim() && fromNumber) {
              e.preventDefault();
              send();
            }
          }}
          placeholder="Type a message"
          rows={2}
          data-testid="input-thread-sms"
        />
        <Button onClick={send} disabled={!fromNumber || !draft.trim() || sendSms.isPending} aria-label="Send"
          data-testid="button-thread-send">
          <Send className="h-4 w-4" />
        </Button>
      </div>
      {sendError && <p className="mt-1 text-xs text-destructive">{sendError}</p>}
    </div>
  );
}
