import { createContext, useContext, useState, useEffect, useRef, useCallback, ReactNode } from "react";
import { Device, Call } from "@twilio/voice-sdk";
import { useAuth } from "@/providers/AuthProvider";
import { useNumberAssignments, usePortals, getVoiceToken, getAllVoiceTokens } from "@/lib/api";
import { toast } from "sonner";

// One id so the "Incoming call" toast can be closed when the call is answered or ends.
const INCOMING_CALL_TOAST_ID = 'incoming-call';

// Diagnostics: every tab/window signed in as the same user shares one Twilio
// identity, so report device and call events (tagged with this page) to the
// server log. That shows which page answered, ignored or ended a call.
const VOICE_PAGE_ID = Math.random().toString(36).slice(2, 10);
function voiceLog(event: string, detail: Record<string, unknown> = {}) {
  try {
    fetch('/api/voice/client-log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pageId: VOICE_PAGE_ID, path: window.location.pathname, event, detail }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // never let logging break calling
  }
}

interface HubSpotContact {
  id: string;
  properties: {
    phone?: string;
    mobilephone?: string;
    firstname?: string;
    lastname?: string;
    email?: string;
    company?: string;
  };
  url?: string;
}

interface Portal {
  id: string;
  hubspotPortalId: string;
  name: string;
  organizationId: string;
}

interface SoftphoneContextType {
  deviceReady: boolean;
  callState: 'idle' | 'connecting' | 'ringing' | 'active' | 'ending';
  callDuration: number;
  isMuted: boolean;
  selectedFromNumber: string;
  incomingCallerNumber: string;
  incomingContact: HubSpotContact | null;
  remoteNumber: string;
  remoteContact: HubSpotContact | null;
  isOutbound: boolean;
  setSelectedFromNumber: (number: string) => void;
  makeCall: (to: string, contact?: HubSpotContact | null) => Promise<void>;
  acceptCall: () => void;
  rejectCall: () => void;
  hangUp: () => void;
  toggleMute: () => void;
  activeCall: Call | null;
  selectedPortal: string;
  selectedPortalData: Portal | null;
  isSpeakerOn: boolean;
  toggleSpeaker: () => void;
  pendingCallContact: HubSpotContact | null;
  setPendingCallContact: (contact: HubSpotContact | null) => void;
  /**
   * Stop (true) or allow (false) this page's Twilio devices. Used by the
   * HubSpot widget's in-page copy when HubSpot's separate calling window is
   * the one handling calls, so only one phone is registered.
   */
  setSuspended: (suspended: boolean) => void;
}

const SoftphoneContext = createContext<SoftphoneContextType | null>(null);

export function useSoftphone() {
  const context = useContext(SoftphoneContext);
  if (!context) {
    throw new Error("useSoftphone must be used within a SoftphoneProvider");
  }
  return context;
}

export function SoftphoneProvider({ children }: { children: ReactNode }) {
  const [deviceReady, setDeviceReady] = useState(false);
  const [callState, setCallState] = useState<'idle' | 'connecting' | 'ringing' | 'active' | 'ending'>('idle');
  const [callDuration, setCallDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [selectedFromNumber, setSelectedFromNumber] = useState("");
  const [incomingCallerNumber, setIncomingCallerNumber] = useState("");
  const [incomingContact, setIncomingContact] = useState<HubSpotContact | null>(null);
  const [remoteNumber, setRemoteNumber] = useState("");
  const [remoteContact, setRemoteContact] = useState<HubSpotContact | null>(null);
  const [isOutbound, setIsOutbound] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(false);
  const [pendingCallContact, setPendingCallContact] = useState<HubSpotContact | null>(null);

  const suspendedRef = useRef(false);

  // Map of all devices (identity -> Device) for multi-org inbound call support
  const devicesRef = useRef<Map<string, Device>>(new Map());
  // Primary device for outbound calls (current org's membership)
  const primaryDeviceRef = useRef<Device | null>(null);
  const activeCallRef = useRef<Call | null>(null);
  const durationIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const callStartTimeRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const callStateRef = useRef<'idle' | 'connecting' | 'ringing' | 'active' | 'ending'>('idle');
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  const audioInterruptedRef = useRef(false);

  const attemptAudioRecovery = useCallback(async () => {
    console.log('[SoftphoneProvider] Attempting audio recovery after interruption...');
    audioInterruptedRef.current = false;
    const recoveryPromises: Promise<void>[] = [];

    devicesRef.current.forEach((device, identity) => {
      const audioHelper = (device as any).audio;
      if (!audioHelper) return;
      const ctx: AudioContext | null =
        (audioHelper as any)._audioContext ||
        (audioHelper as any).audioContext ||
        null;
      if (ctx && ctx.state !== 'running') {
        console.log(
          `[SoftphoneProvider] Resuming AudioContext (state: ${ctx.state}) for ${identity}`
        );
        recoveryPromises.push(
          ctx.resume().catch((e) =>
            console.error('[SoftphoneProvider] ctx.resume failed:', e)
          )
        );
      }
    });

    await Promise.allSettled(recoveryPromises);

    document.querySelectorAll('audio').forEach((el) => {
      if (el.paused) el.play().catch(() => {});
    });

    if (activeCallRef.current) {
      const call = activeCallRef.current as any;
      const remoteStream =
        call._mediaHandler?.remoteStream || call._mediaHandler?._remoteStream;
      if (remoteStream) {
        document.querySelectorAll('audio').forEach((el) => {
          if (!el.srcObject || !(el.srcObject as MediaStream).active) {
            el.srcObject = remoteStream;
            el.play().catch(() => {});
          }
        });
      }
    }

    console.log('[SoftphoneProvider] Audio recovery complete');
  }, []);

  const monitorAudioContexts = useCallback(() => {
    devicesRef.current.forEach((device, identity) => {
      const audioHelper = (device as any).audio;
      if (!audioHelper) return;
      const ctx: AudioContext | null =
        (audioHelper as any)._audioContext ||
        (audioHelper as any).audioContext ||
        null;
      if (!ctx) return;

      const handleStateChange = () => {
        const state = ctx.state as string;
        console.log(
          `[SoftphoneProvider] AudioContext state → ${state} (${identity})`
        );

        if (
          (state === 'suspended' || state === 'interrupted') &&
          callStateRef.current !== 'idle'
        ) {
          audioInterruptedRef.current = true;
          console.log(
            '[SoftphoneProvider] Audio interrupted during active call — attempting auto-recovery...'
          );
          ctx.resume().then(() => {
            audioInterruptedRef.current = false;
            console.log('[SoftphoneProvider] Auto-recovery successful');
          }).catch(() => {
            toast.warning('Call audio interrupted — tap Restore to continue', {
              id: 'audio-interrupted',
              duration: 60000,
              action: {
                label: 'Restore',
                onClick: () => attemptAudioRecovery(),
              },
            });
          });
        } else if (state === 'running' && audioInterruptedRef.current) {
          audioInterruptedRef.current = false;
          toast.dismiss('audio-interrupted');
          console.log('[SoftphoneProvider] Audio restored automatically');
        }
      };

      ctx.removeEventListener('statechange', handleStateChange);
      ctx.addEventListener('statechange', handleStateChange);
    });
  }, [attemptAudioRecovery]);

  const requestWakeLock = useCallback(async () => {
    try {
      if (wakeLockRef.current && !wakeLockRef.current.released) return;
      if ('wakeLock' in navigator) {
        wakeLockRef.current = await navigator.wakeLock.request('screen');
        console.log('[SoftphoneProvider] Screen Wake Lock acquired - screen will stay on during call');
        wakeLockRef.current.addEventListener('release', () => {
          console.log('[SoftphoneProvider] Screen Wake Lock released');
        });
      }
    } catch (err) {
      console.log('[SoftphoneProvider] Wake Lock request failed:', err);
    }
  }, []);

  const releaseWakeLock = useCallback(() => {
    if (wakeLockRef.current) {
      wakeLockRef.current.release();
      wakeLockRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (callState === 'active' || callState === 'ringing' || callState === 'connecting') {
      requestWakeLock();
    } else {
      releaseWakeLock();
    }
  }, [callState, requestWakeLock, releaseWakeLock]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && callStateRef.current !== 'idle') {
        requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      releaseWakeLock();
    };
  }, [requestWakeLock, releaseWakeLock]);

  const { activeOrgId, isAuthenticated, memberships } = useAuth();
  const { data: numbers } = useNumberAssignments(activeOrgId);
  const { data: portals } = usePortals(activeOrgId);

  const currentMembership = memberships.find(m => m.organizationId === activeOrgId);
  const selectedPortalData: Portal | null = portals?.find((p: any) => p.organizationId === activeOrgId) || null;
  const selectedPortal = selectedPortalData?.id || "";

  const userAssignedNumbers = numbers?.filter((num: any) => 
    !num.isTeamNumber && num.membershipId === currentMembership?.id
  ) || [];

  const lastOrgIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (lastOrgIdRef.current !== null && lastOrgIdRef.current !== activeOrgId) {
      setSelectedFromNumber("");
      // Don't destroy devices on org switch - they handle inbound for all orgs
    }
    lastOrgIdRef.current = activeOrgId || null;
  }, [activeOrgId]);

  useEffect(() => {
    if (!selectedFromNumber) {
      if (userAssignedNumbers.length > 0) {
        setSelectedFromNumber(userAssignedNumbers[0].phoneNumber);
      } else if (numbers && numbers.length > 0) {
        setSelectedFromNumber(numbers[0].phoneNumber);
      }
    }
  }, [userAssignedNumbers, numbers, selectedFromNumber]);

  const playRingtone = useCallback(() => {
    if (!audioRef.current) {
      audioRef.current = new Audio("data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YVoGAACAgICAgICAgICAgICAgICAgICAgICAgICA..."); 
    }
    try {
      audioRef.current.loop = true;
      audioRef.current.play().catch(console.error);
    } catch (e) {
      console.error("Failed to play ringtone:", e);
    }
  }, []);

  const stopRingtone = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }, []);

  const requestNotificationPermission = useCallback(async () => {
    if ("Notification" in window && Notification.permission === "default") {
      await Notification.requestPermission();
    }
  }, []);

  const showBrowserNotification = useCallback((title: string, body: string) => {
    if ("Notification" in window && Notification.permission === "granted") {
      const notification = new Notification(title, {
        body,
        icon: "/favicon.ico",
        tag: "incoming-call",
        requireInteraction: true,
      });
      notification.onclick = () => {
        window.focus();
        window.history.pushState({}, '', '/softphone');
        window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
        notification.close();
      };
      return notification;
    }
    return null;
  }, []);

  const startCallDuration = useCallback(() => {
    callStartTimeRef.current = Date.now();
    setCallDuration(0);
    durationIntervalRef.current = setInterval(() => {
      setCallDuration(prev => prev + 1);
    }, 1000);
  }, []);

  const handleCallEnded = useCallback(() => {
    callStateRef.current = 'idle';
    setCallState('idle');
    setIsMuted(false);
    activeCallRef.current = null;
    setIncomingCallerNumber("");
    setIncomingContact(null);
    setRemoteNumber("");
    setRemoteContact(null);
    setIsOutbound(false);
    callStartTimeRef.current = null;
    stopRingtone();
    toast.dismiss(INCOMING_CALL_TOAST_ID);

    if (durationIntervalRef.current) {
      clearInterval(durationIntervalRef.current);
      durationIntervalRef.current = null;
    }
    setCallDuration(0);
  }, [stopRingtone]);

  const setupDeviceEventHandlers = useCallback((device: Device, identity: string) => {
    device.on('registered', () => {
      console.log(`[SoftphoneProvider] ✓ Device registered for ${identity}`);
      voiceLog('registered', { identity });
      // Mark ready when any device is registered (for receiving calls)
      // and request notification permission
      setDeviceReady(true);
      requestNotificationPermission();
    });

    device.on('error', (error) => {
      console.error(`[SoftphoneProvider] Device error for ${identity}:`, error);
      voiceLog('device-error', { identity, code: (error as any)?.code, message: (error as any)?.message });
    });

    device.on('unregistered', async () => {
      console.log(`[SoftphoneProvider] Device unregistered for ${identity}, attempting re-registration...`);
      voiceLog('unregistered', { identity });
      setDeviceReady(false);
      try {
        // Refresh all tokens and re-register
        const data = await getAllVoiceTokens();
        const tokenInfo = data.tokens.find(t => t.identity === identity);
        if (tokenInfo) {
          device.updateToken(tokenInfo.token);
          await device.register();
          console.log(`[SoftphoneProvider] Re-registration successful for ${identity}`);
        }
      } catch (err) {
        console.error(`[SoftphoneProvider] Failed to re-register ${identity}:`, err);
      }
    });

    device.on('tokenWillExpire', async () => {
      console.log(`[SoftphoneProvider] Token expiring for ${identity}, refreshing...`);
      try {
        const data = await getAllVoiceTokens();
        const tokenInfo = data.tokens.find(t => t.identity === identity);
        if (tokenInfo) {
          device.updateToken(tokenInfo.token);
          console.log(`[SoftphoneProvider] Token refreshed for ${identity}`);
        }
      } catch (err) {
        console.error(`[SoftphoneProvider] Failed to refresh token for ${identity}:`, err);
      }
    });

    device.on('incoming', async (call) => {
      console.log(`[SoftphoneProvider] Incoming call from ${call.parameters.From} to ${identity}`);
      voiceLog('incoming', {
        identity,
        callSid: call.parameters.CallSid,
        state: callStateRef.current,
        activeCall: activeCallRef.current ? activeCallRef.current.status() : null,
        visible: document.visibilityState,
      });
      call.on('error', (error: any) => voiceLog('call-error', { callSid: call.parameters.CallSid, code: error?.code, message: error?.message }));
      
      // Recover from a missed hang-up: if the call we think we're on has already
      // closed (or there is none), reset instead of rejecting the new caller.
      const current = activeCallRef.current;
      const stale = current
        ? current.status() === Call.State.Closed
        : callStateRef.current !== 'idle';
      if (stale) {
        console.log('[SoftphoneProvider] Clearing stale call state before new incoming call');
        voiceLog('stale-cleared', { callSid: call.parameters.CallSid });
        handleCallEnded();
      }

      // Already on a call or handling another incoming: ignore this one on this
      // device only. Every tab/window signed in to the same user shares one
      // Twilio identity, and reject() would end the call on all of them (the
      // caller goes straight to voicemail), so let the other devices keep ringing.
      if (activeCallRef.current || callStateRef.current !== 'idle') {
        console.log(`[SoftphoneProvider] Ignoring call on this device - already in ${callStateRef.current} state`);
        voiceLog('ignored-busy', { callSid: call.parameters.CallSid, state: callStateRef.current });
        call.ignore();
        return;
      }
      
      activeCallRef.current = call;
      callStateRef.current = 'ringing';
      setCallState('ringing');
      setIsOutbound(false);
      setIncomingCallerNumber(call.parameters.From);
      setRemoteNumber(call.parameters.From);
      
      // Listen before any await: a short call can be cancelled while the
      // contact lookup below is still running, and a missed 'cancel' leaves
      // the widget stuck on Answer/Decline.
      call.on('accept', () => {
        voiceLog('call-accept', { callSid: call.parameters.CallSid });
        callStateRef.current = 'active';
        setCallState('active');
        stopRingtone();
        toast.dismiss(INCOMING_CALL_TOAST_ID);
        startCallDuration();
      });

      call.on('disconnect', () => {
        voiceLog('call-disconnect', { callSid: call.parameters.CallSid });
        handleCallEnded();
      });

      call.on('cancel', () => {
        voiceLog('call-cancel', { callSid: call.parameters.CallSid });
        handleCallEnded();
      });

      call.on('reject', () => {
        voiceLog('call-reject', { callSid: call.parameters.CallSid });
        handleCallEnded();
      });

      playRingtone();

      const contactName = call.parameters.From;
      showBrowserNotification("Incoming Call", `Call from ${contactName}`);
      toast.info(`Incoming call from ${call.parameters.From}`, {
        id: INCOMING_CALL_TOAST_ID,
        duration: 30000,
      });

      // Try to look up contact across ALL portals
      try {
        const response = await fetch(`/api/contacts/search-all?q=${encodeURIComponent(call.parameters.From)}`);
        if (activeCallRef.current !== call) return; // call already ended
        if (response.ok) {
          const contacts = await response.json();
          if (contacts.length > 0) {
            const contact = contacts[0];
            setIncomingContact(contact);
            setRemoteContact(contact);
            const name = contact?.properties?.firstname 
              ? `${contact.properties.firstname} ${contact.properties.lastname || ''}`.trim()
              : call.parameters.From;
            showBrowserNotification("Incoming Call", `Call from ${name}`);
          } else {
            setIncomingContact(null);
            setRemoteContact(null);
          }
        } else {
          setIncomingContact(null);
          setRemoteContact(null);
        }
      } catch (error) {
        console.error('[SoftphoneProvider] Failed to fetch contact:', error);
        setIncomingContact(null);
        setRemoteContact(null);
      }

    });
  }, [currentMembership, playRingtone, stopRingtone, showBrowserNotification, startCallDuration, handleCallEnded, requestNotificationPermission, portals]);

  const initializeAllDevices = useCallback(async () => {
    if (suspendedRef.current) {
      setDeviceReady(false);
      return;
    }
    if (!isAuthenticated) {
      setDeviceReady(false);
      return;
    }

    try {
      console.log('[SoftphoneProvider] Fetching voice tokens for all memberships...');
      const data = await getAllVoiceTokens();
      
      console.log(`[SoftphoneProvider] Received ${data.tokens.length} tokens`);
      
      if (data.tokens.length === 0) {
        console.log('[SoftphoneProvider] No phone numbers assigned to any membership');
        setDeviceReady(false);
        return;
      }
      
      // Destroy all existing devices (destroy() rejects any call still ringing)
      if (devicesRef.current.size > 0) voiceLog('destroy-devices', { reason: 'reinit', state: callStateRef.current });
      devicesRef.current.forEach((device, identity) => {
        console.log(`[SoftphoneProvider] Destroying existing device for ${identity}`);
        device.destroy();
      });
      devicesRef.current.clear();
      primaryDeviceRef.current = null;

      // Create devices for each identity
      for (const tokenInfo of data.tokens) {
        console.log(`[SoftphoneProvider] Creating device for ${tokenInfo.identity}`);
        
        const device = new Device(tokenInfo.token, {
          logLevel: 1,
          edge: 'ashburn',
          disableAudioContextSounds: true
        });

        setupDeviceEventHandlers(device, tokenInfo.identity);

        await device.register();
        devicesRef.current.set(tokenInfo.identity, device);
        
        // Set primary device for current org's membership
        // Match either regular user identity or platform admin identity for current org
        const isMatchingIdentity = currentMembership && (
          tokenInfo.identity === `user_${currentMembership.id}` ||
          (tokenInfo.identity.startsWith('platform_admin_') && 
           tokenInfo.organizationId === currentMembership.organizationId)
        );
        if (isMatchingIdentity) {
          primaryDeviceRef.current = device;
          console.log(`[SoftphoneProvider] Primary device set for ${tokenInfo.identity}`);
        }
      }
      
      // If no primary device was set but we have devices, use the first one
      if (!primaryDeviceRef.current && devicesRef.current.size > 0) {
        primaryDeviceRef.current = devicesRef.current.values().next().value || null;
        console.log('[SoftphoneProvider] Primary device set to first available');
      }
      
      console.log(`[SoftphoneProvider] Initialized ${devicesRef.current.size} devices`);

      // Attach AudioContext interruption monitors so native phone calls don't silently drop the call
      monitorAudioContexts();
    } catch (error: any) {
      console.error('[SoftphoneProvider] Failed to initialize devices:', error);
      toast.error('Failed to initialize phone');
      setDeviceReady(false);
    }
  }, [isAuthenticated, currentMembership, setupDeviceEventHandlers, monitorAudioContexts]);

  // Initialize devices when authenticated
  useEffect(() => {
    initializeAllDevices();
    const onPageHide = () => voiceLog('pagehide', { state: callStateRef.current });
    window.addEventListener('pagehide', onPageHide);
    
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      if (devicesRef.current.size > 0) voiceLog('destroy-devices', { reason: 'unmount', state: callStateRef.current });
      devicesRef.current.forEach((device) => {
        device.destroy();
      });
      devicesRef.current.clear();
      if (durationIntervalRef.current) {
        clearInterval(durationIntervalRef.current);
      }
      stopRingtone();
    };
  }, [isAuthenticated]);

  // Update primary device when org changes
  useEffect(() => {
    if (currentMembership) {
      const identity = `user_${currentMembership.id}`;
      const device = devicesRef.current.get(identity);
      if (device) {
        primaryDeviceRef.current = device;
        setDeviceReady(true);
        console.log(`[SoftphoneProvider] Primary device switched to ${identity}`);
      } else {
        // This org doesn't have a device (no phone number assigned)
        // Keep any existing device ready for outbound but note the limitation
        console.log(`[SoftphoneProvider] No device for ${identity}, keeping previous primary`);
      }
    }
  }, [currentMembership]);

  // Registration watchdog: Twilio's signaling connection can drop (network
  // blip, sleep, background throttling) and a single re-register attempt can
  // fail with 31009. While no device is registered every inbound call is
  // answered "busy" and goes to voicemail, so keep retrying, and rebuild the
  // devices after repeated failures. Only runs while no call is in progress.
  const registerFailuresRef = useRef(0);
  useEffect(() => {
    if (!isAuthenticated) return;
    const check = async () => {
      if (callStateRef.current !== 'idle') return;
      const devices = Array.from(devicesRef.current.entries());
      const unhealthy = devices.filter(([, d]) => d.state !== 'registered');
      if (devices.length > 0 && unhealthy.length === 0) {
        registerFailuresRef.current = 0;
        setDeviceReady(true);
        return;
      }
      setDeviceReady(false);
      // Consecutive checks that found a device not registered.
      registerFailuresRef.current += 1;
      if (devices.length === 0 || registerFailuresRef.current > 3 ||
          unhealthy.some(([, d]) => d.state === 'destroyed')) {
        voiceLog('watchdog-reinit', { checks: registerFailuresRef.current, devices: devices.length });
        registerFailuresRef.current = 0;
        await initializeAllDevices();
        return;
      }
      for (const [identity, device] of unhealthy) {
        if (device.state === 'registering') continue; // already in progress
        try {
          voiceLog('watchdog-register', { identity, state: device.state, checks: registerFailuresRef.current });
          await device.register();
        } catch (err: any) {
          voiceLog('watchdog-register-failed', { identity, code: err?.code, message: err?.message });
        }
      }
    };
    const timer = setInterval(check, 15000);
    const onOnline = () => { voiceLog('online'); check(); };
    window.addEventListener('online', onOnline);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', onOnline);
    };
  }, [isAuthenticated, initializeAllDevices]);

  // Re-register devices when page becomes visible
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && isAuthenticated) {
        console.log('[SoftphoneProvider] Page became visible, checking device status...');
        
        if (callState !== 'idle') {
          console.log('[SoftphoneProvider] Call in progress, running audio recovery on visibility restore...');
          attemptAudioRecovery();
          return;
        }
        
        // Check if any device needs re-registration
        let needsReinit = false;
        devicesRef.current.forEach((device, identity) => {
          const state = device.state;
          if (state === 'unregistered' || state === 'destroyed') {
            console.log(`[SoftphoneProvider] Device ${identity} in ${state} state`);
            needsReinit = true;
          }
        });
        
        if (needsReinit || devicesRef.current.size === 0) {
          console.log('[SoftphoneProvider] Re-initializing devices...');
          initializeAllDevices();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isAuthenticated, callState, initializeAllDevices, attemptAudioRecovery]);

  const makeCall = useCallback(async (to: string, contact?: HubSpotContact | null) => {
    if (!primaryDeviceRef.current || !deviceReady) {
      toast.error("Phone not ready");
      return;
    }

    try {
      callStateRef.current = 'connecting';
      setCallState('connecting');
      setIsOutbound(true);
      setRemoteNumber(to);
      if (contact) {
        setRemoteContact(contact);
      }
      
      const call = await primaryDeviceRef.current.connect({
        params: {
          To: to,
          From: selectedFromNumber
        }
      });

      activeCallRef.current = call;

      call.on('accept', () => {
        callStateRef.current = 'active';
        setCallState('active');
        startCallDuration();
      });

      call.on('disconnect', () => {
        handleCallEnded();
      });

      call.on('cancel', () => {
        handleCallEnded();
      });
    } catch (error: any) {
      console.error('[SoftphoneProvider] Call failed:', error);
      toast.error('Failed to make call');
      callStateRef.current = 'idle';
      setCallState('idle');
    }
  }, [deviceReady, selectedFromNumber, startCallDuration, handleCallEnded]);

  const acceptCall = useCallback(() => {
    if (activeCallRef.current && callState === 'ringing') {
      activeCallRef.current.accept();
      stopRingtone();
    }
  }, [callState, stopRingtone]);

  const rejectCall = useCallback(() => {
    if (activeCallRef.current && callState === 'ringing') {
      voiceLog('user-decline', { callSid: activeCallRef.current.parameters.CallSid });
      activeCallRef.current.reject();
      stopRingtone();
      handleCallEnded();
    }
  }, [callState, stopRingtone, handleCallEnded]);

  const hangUp = useCallback(() => {
    if (activeCallRef.current) {
      activeCallRef.current.disconnect();
    }
  }, []);

  const toggleMute = useCallback(() => {
    if (activeCallRef.current) {
      const newMuted = !isMuted;
      activeCallRef.current.mute(newMuted);
      setIsMuted(newMuted);
    }
  }, [isMuted]);

  // Toggle speaker mode
  const toggleSpeaker = useCallback(async () => {
    const newSpeakerState = !isSpeakerOn;
    setIsSpeakerOn(newSpeakerState);
    console.log(`[SoftphoneProvider] Speaker mode: ${newSpeakerState ? 'ON' : 'OFF'}`);
    
    // Try to use Twilio's audio helper to switch output device
    try {
      const { Device } = await import('@twilio/voice-sdk');
      const availableDevices = await navigator.mediaDevices.enumerateDevices();
      const speakers = availableDevices.filter(d => d.kind === 'audiooutput');
      console.log('[SoftphoneProvider] Available speakers:', speakers.map(s => s.label));
      
      // On mobile browsers, setSinkId may not be supported
      // The audio will route through the device's default output
      if (activeCallRef.current && 'setSinkId' in HTMLAudioElement.prototype) {
        // Try to find speakerphone vs earpiece (device-specific)
        const speakerDevice = speakers.find(s => 
          s.label.toLowerCase().includes('speaker') || s.deviceId === 'default'
        );
        if (speakerDevice) {
          console.log('[SoftphoneProvider] Setting audio output to:', speakerDevice.label);
        }
      }
    } catch (e) {
      console.log('[SoftphoneProvider] Audio device switching not supported:', e);
    }
    
    toast.success(newSpeakerState ? 'Speaker ON' : 'Speaker OFF');
  }, [isSpeakerOn]);

  const setSuspended = useCallback((suspended: boolean) => {
    if (suspendedRef.current === suspended) return;
    suspendedRef.current = suspended;
    if (suspended) {
      voiceLog('destroy-devices', { reason: 'suspended', state: callStateRef.current });
      devicesRef.current.forEach((device) => device.destroy());
      devicesRef.current.clear();
      primaryDeviceRef.current = null;
      setDeviceReady(false);
    } else {
      initializeAllDevices();
    }
  }, [initializeAllDevices]);

  const value: SoftphoneContextType = {
    deviceReady,
    callState,
    callDuration,
    isMuted,
    selectedFromNumber,
    incomingCallerNumber,
    incomingContact,
    remoteNumber,
    remoteContact,
    isOutbound,
    setSelectedFromNumber,
    makeCall,
    acceptCall,
    rejectCall,
    hangUp,
    toggleMute,
    activeCall: activeCallRef.current,
    selectedPortal,
    selectedPortalData,
    isSpeakerOn,
    toggleSpeaker,
    pendingCallContact,
    setPendingCallContact,
    setSuspended,
  };

  return (
    <SoftphoneContext.Provider value={value}>
      {children}
    </SoftphoneContext.Provider>
  );
}
