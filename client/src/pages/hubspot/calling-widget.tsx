/**
 * Nuage Call softphone running inside HubSpot's calling widget
 * (Calling Extensions SDK). Registered as the app's calling URL:
 *   {BASE_URL}/hubspot/calling
 *
 * HubSpot owns the call record: we tell it when calls start, are answered
 * and end, and it creates/updates the engagement and shows its own
 * notes/outcome UI. The Twilio Device and number selection are the same
 * SoftphoneProvider the standalone app uses.
 *
 * Tabs: Phone (dialer + keypad, caller lookup during calls), Contacts (HubSpot
 * search), Recent (calls and voicemails) and Texts (threads).
 *
 * The window follows the contact open in HubSpot: the Nuage Call record card
 * reports each contact the user opens, and the Phone tab shows it with a Call
 * button. Calling someone from search opens their record in HubSpot.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CallingExtensions from '@hubspot/calling-extensions-sdk';
import { useQueryClient } from '@tanstack/react-query';
import {
  Delete, ExternalLink, Grid3x3, LogIn, MessageSquare, Mic, MicOff, Phone, PhoneOff,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/providers/AuthProvider';
import { useSoftphone } from '@/providers/SoftphoneProvider';
import { useConversations, useNumberAssignments } from '@/lib/api';
import { signInWithHubSpotPopup, clearEmbedToken } from '@/lib/embed';
import { CallerCard } from '@/components/hubspot/CallerCard';
import { ContactSearch } from '@/components/hubspot/ContactSearch';
import { Keypad } from '@/components/hubspot/Keypad';
import { MessagesPanel } from '@/components/hubspot/MessagesPanel';
import { RecentList } from '@/components/hubspot/RecentList';
import {
  contactDisplayName, contactPhone, formatDuration, formatPhone, LookupContact, useContactLookup,
  useViewingContact,
} from '@/components/hubspot/widget-helpers';

type EndStatus = 'COMPLETED' | 'FAILED' | 'CANCELED' | 'BUSY' | 'NO_ANSWER' | 'REJECTED' | 'MISSED';
type Tab = 'phone' | 'contacts' | 'recent' | 'messages';

const CALL_OUTCOMES: { value: string; label: string }[] = [
  { value: 'CONNECTED', label: 'Connected' },
  { value: 'LEFT_VOICEMAIL', label: 'Left voicemail' },
  { value: 'LEFT_LIVE_MESSAGE', label: 'Left live message' },
  { value: 'NO_ANSWER', label: 'No answer' },
  { value: 'BUSY', label: 'Busy' },
  { value: 'WRONG_NUMBER', label: 'Wrong number' },
];

interface TrackedCall {
  externalCallId: string;
  direction: 'OUTBOUND' | 'INBOUND';
  fromNumber: string;
  toNumber: string;
  startedAt: number;
  answeredAt?: number;
  engagementId?: number;
  rejected?: boolean;
}

interface HubSpotContext {
  /** 'window' = HubSpot's separate calling window; 'remote' = the in-page panel. */
  iframeLocation?: string;
  usesCallingWindow?: boolean;
  portalId?: number;
  userId?: number;
  ownerId?: number;
}

/** First contact HubSpot matched to the caller ID, in our lookup shape. */
function fromHubSpotMatch(data: any, portalId?: number): LookupContact | null {
  const m = data?.callerIdMatches?.find((x: any) => x?.objectCoordinates?.objectTypeId === '0-1')
    || data?.callerIdMatches?.[0];
  if (!m?.objectCoordinates?.objectId) return null;
  return {
    id: String(m.objectCoordinates.objectId),
    properties: { firstname: m.firstName, lastname: m.lastName, email: m.email },
    hubspotPortalId: m.objectCoordinates.portalId ?? portalId,
  };
}

const noop = () => {};

/** Lets HubSpot's in-page copy and calling-window copy agree on who runs the phone. */
const PHONE_CHANNEL = 'nuage-call-phone';

export default function HubSpotCallingWidget() {
  const queryClient = useQueryClient();
  const { isAuthenticated, isLoading, user, memberships, activeOrgId, role } = useAuth();
  const softphone = useSoftphone();
  const {
    deviceReady,
    callState,
    callDuration,
    isMuted,
    isOutbound,
    selectedFromNumber,
    setSelectedFromNumber,
    incomingCallerNumber,
    incomingContact,
    remoteNumber,
    remoteContact,
    makeCall,
    acceptCall,
    rejectCall,
    hangUp,
    toggleMute,
    activeCall,
  } = softphone;

  const [tab, setTab] = useState<Tab>('phone');
  const [dialValue, setDialValue] = useState('');
  const [showCallKeypad, setShowCallKeypad] = useState(false);
  const [dtmfSent, setDtmfSent] = useState('');
  const [messagesOpenPhone, setMessagesOpenPhone] = useState<string | null>(null);
  const [hubspotMatch, setHubspotMatch] = useState<LookupContact | null>(null);
  const [signInError, setSignInError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [pendingApproval, setPendingApproval] = useState(false);
  const [hubspotReady, setHubspotReady] = useState(false);
  // True for HubSpot's in-page copy when its separate calling window handles calls.
  const [isRemoteCopy, setIsRemoteCopy] = useState(false);
  // Post-call outcome form for the call that just ended.
  const [outcomeCall, setOutcomeCall] = useState<TrackedCall | null>(null);
  const [outcomeValue, setOutcomeValue] = useState('');
  const [outcomeNotes, setOutcomeNotes] = useState('');
  const [outcomeSaving, setOutcomeSaving] = useState(false);
  const [outcomeError, setOutcomeError] = useState<string | null>(null);
  const lastCallRef = useRef<TrackedCall | null>(null);

  const extRef = useRef<CallingExtensions | null>(null);
  const hubCtxRef = useRef<HubSpotContext>({});
  const callRef = useRef<TrackedCall | null>(null);
  const prevStateRef = useRef(callState);
  const callStateRef = useRef(callState);
  callStateRef.current = callState;
  const pendingDialRef = useRef<string | null>(null);

  // Handlers are registered once; read the latest softphone through a ref.
  const softphoneRef = useRef(softphone);
  softphoneRef.current = softphone;
  const authRef = useRef(isAuthenticated);
  authRef.current = isAuthenticated;

  // ---- One phone across HubSpot's two copies ----------------------------------
  const phoneChannelRef = useRef<BroadcastChannel | null>(null);
  const phoneTimersRef = useRef<number[]>([]);

  const startPhoneHeartbeat = () => {
    if (typeof BroadcastChannel === 'undefined' || phoneChannelRef.current) return;
    const ch = new BroadcastChannel(PHONE_CHANNEL);
    phoneChannelRef.current = ch;
    const beat = () => ch.postMessage({ type: 'calling-window-alive' });
    ch.onmessage = (e) => { if (e.data?.type === 'ping') beat(); };
    beat();
    phoneTimersRef.current.push(window.setInterval(beat, 2000));
  };

  const watchForCallingWindow = () => {
    if (typeof BroadcastChannel === 'undefined' || phoneChannelRef.current) return;
    const ch = new BroadcastChannel(PHONE_CHANNEL);
    phoneChannelRef.current = ch;
    let lastSeen = 0;
    const apply = () => {
      const windowOpen = Date.now() - lastSeen < 6000;
      setIsRemoteCopy(windowOpen);
      softphoneRef.current.setSuspended(windowOpen);
    };
    ch.onmessage = (e) => {
      if (e.data?.type !== 'calling-window-alive') return;
      const wasOpen = Date.now() - lastSeen < 6000;
      lastSeen = Date.now();
      if (!wasOpen) apply();
    };
    // Step aside while we check, so two phones never ring at once.
    softphoneRef.current.setSuspended(true);
    ch.postMessage({ type: 'ping' });
    phoneTimersRef.current.push(window.setTimeout(apply, 3000));
    phoneTimersRef.current.push(window.setInterval(() => {
      if (lastSeen && Date.now() - lastSeen >= 6000) { lastSeen = 0; apply(); }
    }, 2000));
  };

  useEffect(() => () => {
    phoneTimersRef.current.forEach((t) => { clearInterval(t); clearTimeout(t); });
    phoneChannelRef.current?.close();
  }, []);

  // ---- Talk to HubSpot -----------------------------------------------------
  useEffect(() => {
    const ext = new CallingExtensions({
      debugMode: import.meta.env.DEV,
      eventHandlers: {
        onReady: (data: HubSpotContext & { engagementId?: number }) => {
          hubCtxRef.current = data || {};
          // HubSpot can load this page twice: the in-page copy ("remote") and a
          // separate calling window. Only one may run a phone. The window copy
          // announces itself; the in-page copy steps aside only while it hears it.
          if (data?.iframeLocation === 'window') startPhoneHeartbeat();
          if (data?.iframeLocation === 'remote' && data?.usesCallingWindow) watchForCallingWindow();
          ext.initialized({ isLoggedIn: authRef.current, engagementId: data?.engagementId });
          setHubspotReady(true);
        },
        onDialNumber: (data: { phoneNumber?: string }) => {
          // Click-to-call from a HubSpot record.
          const number = data?.phoneNumber || '';
          setDialValue(number);
          setTab('phone');
          if (number) pendingDialRef.current = number;
        },
        onCreateEngagementSucceeded: (data: { engagementId?: number }) => {
          // The engagement can arrive after the call has already ended.
          const call = callRef.current || lastCallRef.current;
          if (!call || !data?.engagementId) return;
          call.engagementId = data.engagementId;
          if (call.direction === 'INBOUND') {
            // Stop /voice/status from logging a second copy of this call.
            fetch('/api/hubspot/calling/link-inbound', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ fromNumber: call.fromNumber, engagementId: data.engagementId }),
            }).catch(noop);
          }
        },
        onCreateEngagementFailed: (data: unknown) => console.warn('[HubSpot calling] engagement failed', data),
        onEndCall: () => softphoneRef.current.hangUp(),
        onCallerIdMatchFailed: () => setHubspotMatch(null),
        onCallerIdMatchSucceeded: (data: any) => setHubspotMatch(fromHubSpotMatch(data, hubCtxRef.current.portalId)),
        onEngagementCreated: noop,
        onInitiateCallIdFailed: noop,
        onInitiateCallIdSucceeded: noop,
        onNavigateToRecordFailed: noop,
        onPublishToChannelFailed: noop,
        onPublishToChannelSucceeded: noop,
        onFinalizeEngagementFailed: noop,
        onFinalizeEngagementSucceeded: noop,
        onSetCallState: noop,
        onSetWidgetUrlFailed: noop,
        onUpdateEngagementFailed: (data: unknown) => console.warn('[HubSpot calling] update failed', data),
        onUpdateEngagementSucceeded: noop,
        onVisibilityChanged: noop,
        onFailed: (data: unknown) => console.warn('[HubSpot calling] failed', data),
        defaultEventHandler: noop,
      },
    });
    extRef.current = ext;
  }, []);

  // Tell HubSpot when the Nuage Call login state changes.
  useEffect(() => {
    if (!hubspotReady || isLoading) return;
    if (isAuthenticated) extRef.current?.userLoggedIn();
    else extRef.current?.userLoggedOut();
  }, [hubspotReady, isAuthenticated, isLoading]);

  // Place a click-to-call once the phone is ready.
  useEffect(() => {
    const number = pendingDialRef.current;
    if (!number || !deviceReady || callState !== 'idle') return;
    pendingDialRef.current = null;
    startOutbound(number);
  }, [deviceReady, callState, dialValue]);

  // ---- Mirror softphone state into HubSpot ---------------------------------
  useEffect(() => {
    const prev = prevStateRef.current;
    prevStateRef.current = callState;
    const ext = extRef.current;
    if (prev === callState) return;

    // Any new call brings the Phone tab forward; a finished call resets the
    // in-call keypad and caller match.
    if (prev === 'idle' && callState !== 'idle') setTab('phone');
    if (callState === 'idle') {
      setShowCallKeypad(false);
      setDtmfSent('');
      setHubspotMatch(null);
    }
    if (!ext) return;

    // Inbound call started ringing
    if (callState === 'ringing' && !isOutbound && !callRef.current) {
      callRef.current = {
        externalCallId: crypto.randomUUID(),
        direction: 'INBOUND',
        fromNumber: incomingCallerNumber,
        toNumber: selectedFromNumber,
        startedAt: Date.now(),
      };
      ext.incomingCall({
        externalCallId: callRef.current.externalCallId,
        fromNumber: incomingCallerNumber,
        toNumber: selectedFromNumber,
        callStartTime: callRef.current.startedAt,
        createEngagement: true,
      });
    }

    // Answered (either direction)
    if (callState === 'active' && callRef.current && !callRef.current.answeredAt) {
      callRef.current.answeredAt = Date.now();
      ext.callAnswered({ externalCallId: callRef.current.externalCallId });
    }

    // Ended
    if (callState === 'idle' && prev !== 'idle' && callRef.current) {
      finishCall(callRef.current);
      callRef.current = null;
    }
  }, [callState]);

  function startOutbound(number: string) {
    if (!deviceReady || !selectedFromNumber) return;
    const ext = extRef.current;
    callRef.current = {
      externalCallId: crypto.randomUUID(),
      direction: 'OUTBOUND',
      fromNumber: selectedFromNumber,
      toNumber: number,
      startedAt: Date.now(),
    };
    ext?.outgoingCall({
      externalCallId: callRef.current.externalCallId,
      fromNumber: selectedFromNumber,
      toNumber: number,
      callStartTime: callRef.current.startedAt,
      createEngagement: true,
    });
    makeCall(number);
  }

  function finishCall(call: TrackedCall) {
    // Ask for the call outcome (missed inbound calls have nothing to log).
    lastCallRef.current = call;
    if (call.direction === 'OUTBOUND' || call.answeredAt) {
      setOutcomeCall(call);
      setOutcomeValue(call.answeredAt ? '' : 'NO_ANSWER');
      setOutcomeNotes('');
      setOutcomeError(null);
    }
    const ext = extRef.current;
    if (!ext) return;
    const endedAt = Date.now();
    const answered = !!call.answeredAt;
    const durationMs = answered ? endedAt - call.answeredAt! : 0;
    const endStatus: EndStatus = answered
      ? 'COMPLETED'
      : call.direction === 'INBOUND'
        ? call.rejected ? 'REJECTED' : 'MISSED'
        : 'NO_ANSWER';

    ext.callEnded({
      externalCallId: call.externalCallId,
      engagementId: call.engagementId as number,
      callEndStatus: endStatus,
    });
    ext.callCompleted({
      externalCallId: call.externalCallId,
      engagementId: call.engagementId,
      hideWidget: false,
      engagementProperties: {
        hs_timestamp: call.startedAt,
        hs_call_direction: call.direction,
        hs_call_from_number: call.fromNumber,
        hs_call_to_number: call.toNumber,
        hs_call_duration: String(durationMs),
        hs_call_status: endStatus,
        hs_call_source: 'INTEGRATIONS_PLATFORM',
      },
    });
  }

  /**
   * Open a contact record in HubSpot. Opening it in the current tab makes
   * HubSpot reload the whole page, which closes this window and drops any
   * call, so a new tab is used whenever a call is starting or in progress.
   */
  const openRecord = useCallback((contact: LookupContact, openIn?: 'CURRENT_TAB' | 'NEW_TAB') => {
    const portalId = Number(contact.hubspotPortalId ?? hubCtxRef.current.portalId);
    const objectId = Number(contact.id);
    if (!portalId || !objectId) return;
    // In HubSpot's separate calling window the call survives page changes,
    // so the record can open in the HubSpot tab itself.
    const inCallingWindow = hubCtxRef.current.iframeLocation === 'window';
    const target = inCallingWindow
      ? 'CURRENT_TAB'
      : openIn ?? (callStateRef.current === 'idle' ? 'CURRENT_TAB' : 'NEW_TAB');
    try {
      extRef.current?.navigateToRecord({
        objectCoordinates: { portalId, objectId, objectTypeId: '0-1' },
        openIn: target,
      });
    } catch {
      window.open(`https://app.hubspot.com/contacts/${portalId}/record/0-1/${objectId}`, '_blank', 'noopener');
    }
  }, []);

  const openThread = useCallback((phone: string) => {
    setMessagesOpenPhone(phone);
    setTab('messages');
  }, []);
  const clearOpenThread = useCallback(() => setMessagesOpenPhone(null), []);

  function callNumber(phone: string) {
    if (callState !== 'idle') return;
    setDialValue(phone);
    setTab('phone');
    startOutbound(phone);
  }

  /** Call a contact found in search and bring up their record in HubSpot. */
  function callContact(phone: string, contact: LookupContact) {
    if (callState !== 'idle') return;
    // Start the call here first, then show the record in a new tab so this
    // window (and the call) stays alive.
    callNumber(phone);
    openRecord(contact, 'NEW_TAB');
  }

  async function handleSignIn() {
    setSignInError(null);
    setSigningIn(true);
    const result = await signInWithHubSpotPopup();
    setSigningIn(false);
    if (!result.ok) {
      setSignInError(result.error);
      return;
    }
    setPendingApproval(result.pendingApproval);
    await queryClient.invalidateQueries();
  }

  function handleSignOut() {
    clearEmbedToken();
    queryClient.clear();
    window.location.reload();
  }

  // ---- Data for the tabs ---------------------------------------------------
  const { data: numbers } = useNumberAssignments(isAuthenticated ? activeOrgId : null);
  const membership = memberships.find((m) => m.organizationId === activeOrgId);
  const isAdmin = role === 'admin' || role === 'platform_admin';
  const myNumbers: string[] = useMemo(() => {
    const list = ((numbers as any[]) || []).filter(
      (n) => isAdmin || n.isTeamNumber || n.membershipId === membership?.id,
    );
    return Array.from(new Set(list.map((n) => n.phoneNumber as string)));
  }, [numbers, isAdmin, membership?.id]);

  const { data: conversations } = useConversations();
  const unread = useMemo(
    () => ((conversations as any[]) || []).reduce((sum, c) => sum + (c.unreadCount || 0), 0),
    [conversations],
  );

  // Who is on the line (or about to be dialed).
  const inCall = callState !== 'idle';
  const otherParty = inCall ? (isOutbound ? remoteNumber : incomingCallerNumber || remoteNumber) : '';
  const lookup = useContactLookup(inCall ? otherParty : null);
  const providerContact = (isOutbound ? remoteContact : incomingContact || remoteContact) as LookupContact | null;
  const callerContact = lookup.data || providerContact || hubspotMatch;

  const dialDigits = dialValue.replace(/\D/g, '');
  const dialLookup = useContactLookup(!inCall && dialDigits.length >= 10 ? dialValue : null);

  // Follow the contact open in HubSpot: each newly opened record brings the
  // Phone tab forward with their number ready (never during a call).
  const { data: viewing } = useViewingContact(isAuthenticated);
  const seenViewingRef = useRef<number | null>(null);
  useEffect(() => {
    if (!viewing) return;
    if (seenViewingRef.current === viewing.at) return;
    const first = seenViewingRef.current === null;
    seenViewingRef.current = viewing.at;
    if (inCall) return;
    // On first load only adopt a record opened in the last 10 minutes.
    if (first && Date.now() - viewing.at > 10 * 60 * 1000) return;
    const phone = contactPhone(viewing);
    setTab('phone');
    setDialValue(phone);
  }, [viewing?.at, inCall]);

  // ---- UI ------------------------------------------------------------------
  if (isRemoteCopy) {
    return (
      <Shell>
        <p className="text-sm" data-testid="text-remote-copy">
          Nuage Call is running in HubSpot's separate <strong>Calling Integration</strong> window.
          Use that window to make and receive calls. If you close it, the phone moves back here.
        </p>
      </Shell>
    );
  }

  if (isLoading) {
    return <Shell><p className="text-sm text-muted-foreground">Loading…</p></Shell>;
  }

  if (!isAuthenticated) {
    return (
      <Shell>
        <p className="text-sm text-muted-foreground mb-4">
          Sign in with your HubSpot account to place and receive calls with Nuage Call.
        </p>
        <Button className="w-full" onClick={handleSignIn} disabled={signingIn} data-testid="button-embed-signin">
          <LogIn className="mr-2 h-4 w-4" /> {signingIn ? 'Finish signing in in the pop-up…' : 'Sign in with HubSpot'}
        </Button>
        {signInError && <p className="mt-3 text-sm text-destructive">{signInError}</p>}
      </Shell>
    );
  }

  if (pendingApproval || memberships.length === 0) {
    return (
      <Shell>
        <p className="text-sm">Your Nuage Call access is waiting for an admin to approve it.</p>
        <Button variant="link" className="px-0 mt-2" onClick={handleSignOut}>Sign out</Button>
      </Shell>
    );
  }

  const canCall = deviceReady && !!selectedFromNumber && !inCall;
  const callStatusText =
    callState === 'ringing' && !isOutbound ? 'Incoming call…'
    : callState === 'active' ? formatDuration(callDuration)
    : callState === 'ending' ? 'Ending…'
    : 'Calling…';

  const callScreen = (
    <div className="space-y-3" data-testid="panel-call">
      <CallerCard
        phone={otherParty}
        contact={callerContact}
        loading={lookup.isLoading}
        status={<span className={callState === 'active' ? 'font-mono' : 'text-muted-foreground'}>{callStatusText}</span>}
        onOpenRecord={openRecord}
      />

      {callState === 'ringing' && !isOutbound ? (
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={acceptCall} className="bg-green-600 hover:bg-green-700" data-testid="button-answer">
            <Phone className="mr-2 h-4 w-4" /> Answer
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              if (callRef.current) callRef.current.rejected = true;
              rejectCall();
            }}
            data-testid="button-decline"
          >
            <PhoneOff className="mr-2 h-4 w-4" /> Decline
          </Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Button variant="outline" onClick={toggleMute} disabled={callState !== 'active'} data-testid="button-mute">
              {isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              <span className="ml-1 text-xs">{isMuted ? 'Unmute' : 'Mute'}</span>
            </Button>
            <Button variant={showCallKeypad ? 'secondary' : 'outline'} onClick={() => setShowCallKeypad((v) => !v)}
              disabled={callState !== 'active'} data-testid="button-call-keypad">
              <Grid3x3 className="h-4 w-4" /><span className="ml-1 text-xs">Keypad</span>
            </Button>
            <Button variant="outline" onClick={() => otherParty && openThread(otherParty)} disabled={!otherParty}
              data-testid="button-call-text">
              <MessageSquare className="h-4 w-4" /><span className="ml-1 text-xs">Text</span>
            </Button>
          </div>
          {showCallKeypad && callState === 'active' && (
            <div className="space-y-2">
              <div className="h-6 text-center font-mono text-lg tracking-widest">{dtmfSent}</div>
              <Keypad
                compact
                onKey={(key) => {
                  activeCall?.sendDigits(key);
                  setDtmfSent((s) => (s + key).slice(-20));
                }}
              />
            </div>
          )}
          <Button variant="destructive" className="w-full" onClick={hangUp} data-testid="button-hangup">
            <PhoneOff className="mr-2 h-4 w-4" /> Hang up
          </Button>
        </>
      )}
    </div>
  );

  const viewingPhone = contactPhone(viewing);
  const viewingName = contactDisplayName(viewing) || viewing?.properties?.email || formatPhone(viewingPhone);
  const viewingCard = viewing && (
    <div className="rounded-md border bg-muted/40 p-2" data-testid="card-viewing-contact">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Open in HubSpot</div>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium" data-testid="text-viewing-name">{viewingName}</div>
          <div className="truncate text-xs text-muted-foreground">
            {[formatPhone(viewingPhone) || 'No phone number', viewing.properties?.company].filter(Boolean).join(' · ')}
          </div>
        </div>
        <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Open in HubSpot"
          onClick={() => openRecord(viewing)} data-testid="button-viewing-open">
          <ExternalLink className="h-4 w-4" />
        </Button>
        <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Text" disabled={!viewingPhone}
          onClick={() => openThread(viewingPhone)} data-testid="button-viewing-text">
          <MessageSquare className="h-4 w-4" />
        </Button>
        <Button size="sm" className="h-8 bg-green-600 hover:bg-green-700" disabled={!viewingPhone || !canCall}
          onClick={() => callNumber(viewingPhone)} data-testid="button-viewing-call">
          <Phone className="mr-1 h-4 w-4" /> Call
        </Button>
      </div>
    </div>
  );

  async function saveOutcome() {
    const call = outcomeCall;
    if (!call || !outcomeValue) return;
    setOutcomeSaving(true);
    setOutcomeError(null);
    // HubSpot reports the logged call's id shortly after the call starts;
    // give it a few seconds if it hasn't arrived yet.
    for (let i = 0; i < 20 && !call.engagementId; i++) {
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!call.engagementId) {
      setOutcomeSaving(false);
      setOutcomeError('HubSpot has not logged this call yet. Try again in a moment.');
      return;
    }
    try {
      const res = await fetch('/api/hubspot/calling/outcome', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          engagementId: call.engagementId,
          hubspotPortalId: hubCtxRef.current.portalId,
          outcome: outcomeValue,
          notes: outcomeNotes,
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || 'Save failed');
      setOutcomeCall(null);
    } catch (err: any) {
      setOutcomeError(err?.message || 'Could not save the outcome');
    } finally {
      setOutcomeSaving(false);
    }
  }

  const outcomeCard = outcomeCall && callState === 'idle' && (
    <div className="space-y-2 rounded-md border border-primary/40 bg-primary/5 p-2" data-testid="card-call-outcome">
      <div className="text-xs font-medium">
        Log call outcome · {formatPhone(outcomeCall.direction === 'OUTBOUND' ? outcomeCall.toNumber : outcomeCall.fromNumber)}
      </div>
      <Select value={outcomeValue} onValueChange={setOutcomeValue}>
        <SelectTrigger className="h-8" data-testid="select-call-outcome">
          <SelectValue placeholder="Select outcome…" />
        </SelectTrigger>
        <SelectContent>
          {CALL_OUTCOMES.map((o) => (
            <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      <textarea
        value={outcomeNotes}
        onChange={(e) => setOutcomeNotes(e.target.value)}
        placeholder="Notes (optional)"
        rows={2}
        className="w-full resize-none rounded-md border bg-background px-2 py-1 text-sm"
        data-testid="input-call-notes"
      />
      {outcomeError && <p className="text-xs text-destructive">{outcomeError}</p>}
      <div className="flex gap-2">
        <Button type="button" size="sm" className="flex-1" disabled={!outcomeValue || outcomeSaving}
          onClick={saveOutcome} data-testid="button-save-outcome">
          {outcomeSaving ? 'Saving…' : 'Save'}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={outcomeSaving}
          onClick={() => setOutcomeCall(null)} data-testid="button-skip-outcome">
          Skip
        </Button>
      </div>
    </div>
  );

  const dialer = (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (dialValue.trim()) startOutbound(dialValue.trim());
      }}
    >
      {outcomeCard || viewingCard}
      <div className="flex items-center gap-1">
        <Input
          value={dialValue}
          onChange={(e) => setDialValue(e.target.value)}
          placeholder="Enter a number"
          inputMode="tel"
          className="text-center text-lg"
          data-testid="input-embed-dial"
        />
        <Button type="button" size="icon" variant="ghost" aria-label="Delete" disabled={!dialValue}
          onClick={() => setDialValue((v) => v.slice(0, -1))} data-testid="button-dial-backspace">
          <Delete className="h-4 w-4" />
        </Button>
      </div>
      <div className="h-4 text-center text-xs text-muted-foreground" data-testid="text-dial-contact">
        {contactDisplayName(dialLookup.data) && (
          <>{contactDisplayName(dialLookup.data)}{dialLookup.data?.properties?.company ? ` · ${dialLookup.data.properties.company}` : ''}</>
        )}
      </div>
      <Keypad onKey={(key) => setDialValue((v) => v + key)} />
      <Button type="submit" className="w-full bg-green-600 hover:bg-green-700" disabled={!canCall || !dialValue.trim()}
        data-testid="button-embed-call">
        <Phone className="mr-2 h-4 w-4" /> Call
      </Button>
      {dialDigits.length >= 10 && (
        <Button type="button" variant="outline" className="w-full" onClick={() => openThread(dialValue.trim())}
          data-testid="button-dial-text">
          <MessageSquare className="mr-2 h-4 w-4" /> Text {formatPhone(dialValue)}
        </Button>
      )}
    </form>
  );

  return (
    <Shell
      status={
        <span className={deviceReady ? 'text-green-600' : 'text-amber-600'} data-testid="text-device-status">
          ● {deviceReady ? 'Ready' : 'Connecting…'}
        </span>
      }
    >
      <div className="mb-3">
        <div className="mb-1 text-xs text-muted-foreground">Calling from</div>
        {myNumbers.length > 1 ? (
          <Select value={selectedFromNumber} onValueChange={setSelectedFromNumber} disabled={inCall}>
            <SelectTrigger className="h-8 font-mono text-sm" data-testid="select-from-number">
              <SelectValue placeholder="Choose a number" />
            </SelectTrigger>
            <SelectContent>
              {myNumbers.map((n) => (
                <SelectItem key={n} value={n} className="font-mono">{formatPhone(n)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <div className="font-mono text-sm" data-testid="text-from-number">
            {selectedFromNumber ? formatPhone(selectedFromNumber) : 'No number assigned — ask your Nuage Call admin'}
          </div>
        )}
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="flex min-h-0 flex-1 flex-col">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="phone" className="px-1 text-xs" data-testid="tab-phone">Phone</TabsTrigger>
          <TabsTrigger value="contacts" className="px-1 text-xs" data-testid="tab-contacts">Contacts</TabsTrigger>
          <TabsTrigger value="recent" className="px-1 text-xs" data-testid="tab-recent">Recent</TabsTrigger>
          <TabsTrigger value="messages" className="px-1 text-xs" data-testid="tab-messages">
            Texts
            {unread > 0 && <Badge className="ml-1 h-4 px-1 text-[10px]">{unread}</Badge>}
          </TabsTrigger>
        </TabsList>

        {/* Keep the call visible on other tabs. */}
        {inCall && tab !== 'phone' && (
          <button
            type="button"
            onClick={() => setTab('phone')}
            className="mt-2 flex items-center justify-between rounded-md bg-green-600 px-3 py-1.5 text-left text-xs text-white"
            data-testid="banner-on-call"
          >
            <span className="truncate">
              {callState === 'ringing' && !isOutbound ? 'Incoming: ' : 'On call: '}
              {contactDisplayName(callerContact) || formatPhone(otherParty)}
            </span>
            <span className="ml-2 shrink-0 font-mono">{callState === 'active' ? formatDuration(callDuration) : 'Tap to view'}</span>
          </button>
        )}

        <TabsContent value="phone" className="mt-3 min-h-0 flex-1 overflow-y-auto">
          {inCall ? callScreen : dialer}
        </TabsContent>
        <TabsContent value="contacts" className="mt-3 min-h-0 flex-1 overflow-hidden">
          <ContactSearch onCall={callContact} onText={openThread} onOpenRecord={openRecord} canCall={canCall} />
        </TabsContent>
        <TabsContent value="recent" className="mt-3 min-h-0 flex-1 overflow-y-auto">
          <RecentList
            activeOrgId={activeOrgId}
            myNumbers={myNumbers}
            onCall={callNumber}
            onText={openThread}
            canCall={canCall}
          />
        </TabsContent>
        <TabsContent value="messages" className="mt-3 min-h-0 flex-1 overflow-hidden">
          <MessagesPanel
            fromNumber={selectedFromNumber}
            openPhone={messagesOpenPhone}
            onOpenPhoneHandled={clearOpenThread}
            onCall={callNumber}
            canCall={canCall}
          />
        </TabsContent>
      </Tabs>

      <div className="mt-2 flex items-center justify-between border-t pt-2 text-xs text-muted-foreground">
        <span className="truncate">{user?.email}</span>
        <Button variant="link" className="h-auto p-0 text-xs" onClick={handleSignOut} data-testid="button-signout">
          Sign out
        </Button>
      </div>
    </Shell>
  );
}

function Shell({ children, status }: { children: React.ReactNode; status?: React.ReactNode }) {
  return (
    <div className="flex h-screen flex-col bg-background p-3">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-base font-semibold">Nuage Call</div>
        {status && <div className="text-xs">{status}</div>}
      </div>
      {children}
    </div>
  );
}
