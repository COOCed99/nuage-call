import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Phone, PhoneOff, X, Delete, Mic, MicOff, Loader2, Grid3X3, Volume2 } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { useSoftphone } from "@/providers/SoftphoneProvider";
import { toast } from "sonner";
import { useLocation, useSearch } from "wouter";

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export default function MobileDialer() {
  const { activeOrgId, memberships } = useAuth();
  const [number, setNumber] = useState("");
  const [showDtmfPad, setShowDtmfPad] = useState(false);
  const [pendingContact, setPendingContact] = useState<any>(null);
  const [, setLocation] = useLocation();
  const searchString = useSearch();
  
  const {
    deviceReady,
    callState,
    callDuration,
    isMuted,
    selectedFromNumber,
    remoteNumber,
    makeCall,
    hangUp,
    toggleMute,
    acceptCall,
    rejectCall,
    incomingCallerNumber,
    isOutbound,
    activeCall,
    isSpeakerOn,
    toggleSpeaker,
    selectedPortal,
    remoteContact,
    setPendingCallContact,
  } = useSoftphone();

  const currentMembership = memberships.find((m: any) => m.organizationId === activeOrgId);

  // Handle incoming call params from contacts page
  useEffect(() => {
    if (searchString) {
      const params = new URLSearchParams(searchString);
      const callNumber = params.get('call');
      const contactData = params.get('contact');
      
      if (callNumber) {
        setNumber(callNumber);
        
        if (contactData) {
          try {
            const contact = JSON.parse(contactData);
            setPendingContact(contact);
            setPendingCallContact(contact);
          } catch (e) {
            console.error('Failed to parse contact data:', e);
          }
        }
        
        // Clear the URL params after reading them
        setLocation('/mobile', { replace: true });
      }
    }
  }, [searchString, setLocation]);

  const handleDigit = (digit: string) => {
    if (callState === 'active' && activeCall) {
      activeCall.sendDigits(digit);
      toast.info(`Sent: ${digit}`);
    } else {
      setNumber(prev => prev + digit);
    }
  };

  const handleBackspace = () => {
    setNumber(prev => prev.slice(0, -1));
  };

  const handleClear = () => {
    setNumber("");
  };

  const handleCall = async () => {
    if (!number) {
      toast.error("Please enter a phone number");
      return;
    }
    if (!deviceReady) {
      toast.error("Phone not ready. Please wait...");
      return;
    }

    try {
      await makeCall(number);
      setNumber("");
    } catch (error: any) {
      toast.error(error.message || "Failed to make call");
    }
  };

  const keypadButtons = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
    ['*', '0', '#'],
  ];

  const isInCall = callState === 'connecting' || callState === 'ringing' || callState === 'active';
  const isIncomingRinging = callState === 'ringing' && !isOutbound;
  const isOutboundConnecting = (callState === 'connecting' || callState === 'ringing') && isOutbound;
  const displayNumber = remoteNumber || incomingCallerNumber || number || 'Unknown';

  return (
    <div className="flex flex-col h-full bg-background p-4" data-testid="page-mobile-dialer">
      {/* Call Status Display */}
      {isInCall && (
        <div className="mb-4 p-4 rounded-lg bg-muted text-center">
          <div className="text-lg font-medium mb-1">
            {callState === 'connecting' && 'Connecting...'}
            {callState === 'ringing' && (isOutbound ? 'Ringing...' : 'Incoming call')}
            {callState === 'active' && 'Connected'}
          </div>
          <div className="text-xl font-bold">
            {displayNumber}
          </div>
          {callState === 'active' && (
            <div className="text-sm text-muted-foreground mt-1">
              {formatDuration(callDuration)}
            </div>
          )}
        </div>
      )}

      {/* Incoming Call Actions - show for any incoming ringing state */}
      {isIncomingRinging && (
        <div className="flex gap-4 mb-4">
          <Button
            size="lg"
            className="flex-1 h-14 bg-green-600 hover:bg-green-700"
            onClick={acceptCall}
            data-testid="button-accept"
          >
            <Phone className="mr-2 h-5 w-5" />
            Accept
          </Button>
          <Button
            size="lg"
            variant="destructive"
            className="flex-1 h-14"
            onClick={rejectCall}
            data-testid="button-reject"
          >
            <PhoneOff className="mr-2 h-5 w-5" />
            Decline
          </Button>
        </div>
      )}

      {/* Outbound Connecting/Ringing - Cancel button */}
      {isOutboundConnecting && (
        <div className="flex gap-4 mb-4">
          <Button
            size="lg"
            variant="destructive"
            className="flex-1 h-14"
            onClick={hangUp}
            data-testid="button-cancel"
          >
            <PhoneOff className="mr-2 h-5 w-5" />
            Cancel
          </Button>
        </div>
      )}

      {/* Active Call Controls */}
      {callState === 'active' && (
        <div className="flex flex-col gap-3 mb-4">
          {/* Call Controls Row 1 - Mute, Speaker, Keypad */}
          <div className="flex gap-3">
            <Button
              size="lg"
              variant={isMuted ? "default" : "outline"}
              className="flex-1 h-14"
              onClick={toggleMute}
              data-testid="button-mute"
            >
              {isMuted ? <MicOff className="mr-2 h-5 w-5" /> : <Mic className="mr-2 h-5 w-5" />}
              {isMuted ? 'Unmute' : 'Mute'}
            </Button>
            <Button
              size="lg"
              variant={isSpeakerOn ? "default" : "outline"}
              className="flex-1 h-14"
              onClick={toggleSpeaker}
              data-testid="button-speaker"
            >
              <Volume2 className="mr-2 h-5 w-5" />
              Speaker
            </Button>
            <Button
              size="lg"
              variant={showDtmfPad ? "default" : "outline"}
              className="flex-1 h-14"
              onClick={() => setShowDtmfPad(!showDtmfPad)}
              data-testid="button-keypad-toggle"
            >
              <Grid3X3 className="mr-2 h-5 w-5" />
              Keypad
            </Button>
          </div>
          
          {/* Call Controls Row 2 - End Call */}
          <div className="flex">
            <Button
              size="lg"
              variant="destructive"
              className="flex-1 h-14"
              onClick={hangUp}
              data-testid="button-hangup"
            >
              <PhoneOff className="mr-2 h-5 w-5" />
              End Call
            </Button>
          </div>
        </div>
      )}

      {/* DTMF Keypad during active call */}
      {callState === 'active' && showDtmfPad && (
        <div className="mb-6">
          <div className="grid grid-cols-3 gap-3 max-w-xs mx-auto">
            {keypadButtons.flat().map((digit) => (
              <Button
                key={digit}
                variant="outline"
                size="lg"
                className="h-14 text-xl font-medium"
                onClick={() => handleDigit(digit)}
                data-testid={`dtmf-${digit}`}
              >
                {digit}
              </Button>
            ))}
          </div>
        </div>
      )}

      {/* Number Display and Keypad when not in call */}
      {!isInCall && (
        <>
          <div className="flex-1 flex items-center justify-center mb-8">
            <div className="w-full">
              <div className="text-center mb-4">
                <div className="text-3xl font-light tracking-wider min-h-[48px] flex items-center justify-center">
                  {number || <span className="text-muted-foreground">Enter number</span>}
                </div>
              </div>
              
              {/* Controls */}
              <div className="flex justify-center gap-4 mb-4">
                {number && (
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleBackspace}
                      data-testid="button-backspace"
                    >
                      <Delete className="h-5 w-5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleClear}
                      data-testid="button-clear"
                    >
                      <X className="h-5 w-5" />
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Keypad */}
          <div className="mb-6">
            <div className="grid grid-cols-3 gap-4 max-w-sm mx-auto">
              {keypadButtons.flat().map((digit) => (
                <Button
                  key={digit}
                  variant="outline"
                  size="lg"
                  className="h-16 text-2xl font-light"
                  onClick={() => handleDigit(digit)}
                  data-testid={`digit-${digit}`}
                >
                  {digit}
                </Button>
              ))}
            </div>
          </div>

          {/* Call Button */}
          <div className="mb-4">
            <Button
              size="lg"
              className="w-full h-14 text-lg bg-green-600 hover:bg-green-700"
              onClick={handleCall}
              disabled={!number || !deviceReady || callState !== 'idle'}
              data-testid="button-call"
            >
              {!deviceReady ? (
                <>
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                  Initializing...
                </>
              ) : (
                <>
                  <Phone className="mr-2 h-5 w-5" />
                  Call
                </>
              )}
            </Button>
          </div>

          {/* From Number Display */}
          {selectedFromNumber && (
            <div className="text-center text-sm text-muted-foreground">
              Calling from: {selectedFromNumber}
            </div>
          )}
          
          {!deviceReady && !selectedFromNumber && (
            <div className="text-center text-sm text-amber-600">
              No phone number assigned. Contact your admin.
            </div>
          )}
        </>
      )}

    </div>
  );
}
