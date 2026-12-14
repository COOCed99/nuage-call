/**
 * Recent calls and voicemails for the Nuage Call window in HubSpot, newest
 * first, with call back / text / play voicemail.
 */
import { useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  MessageSquare, Pause, Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Play, Voicemail,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCallEvents, useConversations } from '@/lib/api';
import { digits, formatDuration, formatPhone, shortTime } from './widget-helpers';

interface Props {
  activeOrgId: string | null | undefined;
  myNumbers: string[];
  onCall: (phone: string) => void;
  onText: (phone: string) => void;
  canCall: boolean;
}

type Row =
  | { kind: 'call'; id: string; at: number; other: string; direction: 'in' | 'out'; missed: boolean; seconds: number }
  | { kind: 'voicemail'; id: string; at: number; other: string; seconds: number; recordingSid: string; transcription?: string | null };

export function RecentList({ activeOrgId, myNumbers, onCall, onText, canCall }: Props) {
  const { data: calls, isLoading: callsLoading } = useCallEvents(activeOrgId, 40);
  const { data: voicemails, isLoading: vmLoading } = useQuery<any[]>({
    queryKey: ['voicemails', 'widget', activeOrgId],
    enabled: Boolean(activeOrgId),
    queryFn: async () => {
      const res = await fetch('/api/voicemails?limit=20');
      return res.ok ? res.json() : [];
    },
  });
  const { data: conversations } = useConversations();

  // Names we already know from text conversations (no extra HubSpot lookups).
  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of (conversations as any[]) || []) {
      if (c.contactName) map.set(digits(c.phoneNumber), c.contactName);
    }
    return map;
  }, [conversations]);

  const mine = useMemo(() => new Set(myNumbers.map(digits)), [myNumbers]);

  const rows: Row[] = useMemo(() => {
    const out: Row[] = [];
    for (const c of (calls as any[]) || []) {
      const inbound = String(c.direction || '').startsWith('inbound') || mine.has(digits(c.toNumber));
      const other = inbound ? c.fromNumber : c.toNumber;
      if (!other || other.startsWith('client:')) continue;
      const seconds = c.durationSeconds ?? c.duration ?? 0;
      out.push({
        kind: 'call',
        id: c.id,
        at: new Date(c.timestamp).getTime(),
        other,
        direction: inbound ? 'in' : 'out',
        missed: inbound && (c.status !== 'completed' || seconds === 0),
        seconds,
      });
    }
    for (const v of voicemails || []) {
      if (v.isDeleted) continue;
      out.push({
        kind: 'voicemail',
        id: v.id,
        at: new Date(v.timestamp).getTime(),
        other: v.fromNumber,
        seconds: v.durationSeconds ?? 0,
        recordingSid: v.recordingSid,
        transcription: v.transcription,
      });
    }
    return out.sort((a, b) => b.at - a.at).slice(0, 40);
  }, [calls, voicemails, mine]);

  if ((callsLoading || vmLoading) && rows.length === 0) {
    return <p className="p-2 text-sm text-muted-foreground">Loading…</p>;
  }
  if (rows.length === 0) {
    return <p className="p-2 text-sm text-muted-foreground">No calls or voicemails yet.</p>;
  }

  return (
    <ul className="divide-y" data-testid="list-recent">
      {rows.map((row) => (
        <RecentRow
          key={`${row.kind}-${row.id}`}
          row={row}
          name={names.get(digits(row.other))}
          onCall={onCall}
          onText={onText}
          canCall={canCall}
        />
      ))}
    </ul>
  );
}

function RecentRow({
  row, name, onCall, onText, canCall,
}: { row: Row; name?: string; onCall: (p: string) => void; onText: (p: string) => void; canCall: boolean }) {
  const icon =
    row.kind === 'voicemail' ? <Voicemail className="h-4 w-4 text-blue-600" />
    : row.missed ? <PhoneMissed className="h-4 w-4 text-red-600" />
    : row.direction === 'in' ? <PhoneIncoming className="h-4 w-4 text-green-600" />
    : <PhoneOutgoing className="h-4 w-4 text-muted-foreground" />;

  const label =
    row.kind === 'voicemail' ? `Voicemail${row.seconds ? ` · ${formatDuration(row.seconds)}` : ''}`
    : row.missed ? 'Missed'
    : `${row.direction === 'in' ? 'Incoming' : 'Outgoing'}${row.seconds ? ` · ${formatDuration(row.seconds)}` : ''}`;

  return (
    <li className="py-2">
      <div className="flex items-center gap-2">
        {icon}
        <div className="min-w-0 flex-1">
          <div className={`truncate text-sm ${row.kind === 'call' && row.missed ? 'text-red-600' : ''}`}>
            {name || formatPhone(row.other)}
          </div>
          <div className="text-xs text-muted-foreground">
            {label} · {shortTime(row.at)}
          </div>
        </div>
        <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Text"
          onClick={() => onText(row.other)} data-testid="button-recent-text">
          <MessageSquare className="h-4 w-4" />
        </Button>
        <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Call back" disabled={!canCall}
          onClick={() => onCall(row.other)} data-testid="button-recent-call">
          <Phone className="h-4 w-4" />
        </Button>
      </div>
      {row.kind === 'voicemail' && <VoicemailPlayer recordingSid={row.recordingSid} transcription={row.transcription} />}
    </li>
  );
}

/** The audio endpoint needs our auth header, so load it as a blob first. */
function VoicemailPlayer({ recordingSid, transcription }: { recordingSid: string; transcription?: string | null }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'playing' | 'paused' | 'error'>('idle');

  async function toggle() {
    if (state === 'playing') {
      audioRef.current?.pause();
      setState('paused');
      return;
    }
    if (audioRef.current) {
      await audioRef.current.play();
      setState('playing');
      return;
    }
    setState('loading');
    try {
      const res = await fetch(`/api/voicemails/${encodeURIComponent(recordingSid)}/audio`);
      if (!res.ok) throw new Error(String(res.status));
      const url = URL.createObjectURL(await res.blob());
      const audio = new Audio(url);
      audio.onended = () => setState('paused');
      audioRef.current = audio;
      await audio.play();
      setState('playing');
    } catch {
      setState('error');
    }
  }

  return (
    <div className="ml-6 mt-1">
      <Button size="sm" variant="outline" className="h-7" onClick={toggle} disabled={state === 'loading'}
        data-testid="button-play-voicemail">
        {state === 'playing' ? <Pause className="mr-1 h-3 w-3" /> : <Play className="mr-1 h-3 w-3" />}
        {state === 'loading' ? 'Loading…' : state === 'playing' ? 'Pause' : 'Play'}
      </Button>
      {state === 'error' && <span className="ml-2 text-xs text-destructive">Couldn't load the recording</span>}
      {transcription && <p className="mt-1 text-xs text-muted-foreground">{transcription}</p>}
    </div>
  );
}
