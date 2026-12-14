import { useSoftphone } from "@/providers/SoftphoneProvider";
import { Button } from "@/components/ui/button";
import { Phone, PhoneOff, Building2, Mail, ExternalLink, Mic, MicOff } from "lucide-react";
import { useLocation } from "wouter";
import { motion, AnimatePresence } from "framer-motion";

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function IncomingCallBanner() {
  const {
    callState,
    callDuration,
    isMuted,
    incomingCallerNumber,
    incomingContact,
    remoteNumber,
    remoteContact,
    isOutbound,
    acceptCall,
    rejectCall,
    hangUp,
    toggleMute,
    selectedPortalData,
  } = useSoftphone();
  
  const [, setLocation] = useLocation();

  const handleAccept = () => {
    acceptCall();
    setLocation('/softphone');
  };

  const activeContact = remoteContact || incomingContact;
  const activeNumber = remoteNumber || incomingCallerNumber;

  const handleViewInHubSpot = () => {
    // Use the URL from HubSpot API if available, otherwise construct it
    if (activeContact?.url) {
      window.open(activeContact.url, '_blank');
    } else if (activeContact?.id && selectedPortalData?.hubspotPortalId) {
      window.open(`https://app.hubspot.com/contacts/${selectedPortalData.hubspotPortalId}/contact/${activeContact.id}`, '_blank');
    }
  };
  
  // Check if we have a valid HubSpot URL
  const hasHubSpotUrl = !!(activeContact?.id && (activeContact?.url || selectedPortalData?.hubspotPortalId));

  const contactName = activeContact?.properties?.firstname 
    ? `${activeContact.properties.firstname} ${activeContact.properties.lastname || ''}`.trim()
    : null;

  const showRingingBanner = callState === 'ringing';
  const showActiveBanner = callState === 'active' || callState === 'connecting';

  return (
    <AnimatePresence>
      {showRingingBanner && (
        <motion.div
          initial={{ y: -100, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -100, opacity: 0 }}
          transition={{ type: "spring", damping: 25, stiffness: 300 }}
          className="fixed top-0 left-0 right-0 z-[9999] bg-gradient-to-r from-green-600 to-green-700 text-white shadow-2xl"
          data-testid="incoming-call-banner"
        >
          <div className="container mx-auto px-4 py-4">
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div className="flex items-center gap-4">
                <div className="relative">
                  <div className="w-14 h-14 rounded-full bg-white/20 flex items-center justify-center">
                    <Phone className="w-7 h-7 animate-pulse" />
                  </div>
                  <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 rounded-full animate-ping" />
                </div>
                
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium opacity-90">Incoming Call</p>
                    {selectedPortalData?.name && (
                      <span className="text-xs bg-white text-green-700 font-medium px-2 py-0.5 rounded border border-green-200">
                        {selectedPortalData.name}
                      </span>
                    )}
                  </div>
                  {contactName ? (
                    <div>
                      <p className="text-xl font-bold" data-testid="caller-name">{contactName}</p>
                      <p className="text-sm opacity-80" data-testid="caller-number">{incomingCallerNumber}</p>
                    </div>
                  ) : (
                    <p className="text-xl font-bold" data-testid="caller-number">{incomingCallerNumber || 'Unknown'}</p>
                  )}
                </div>

                {incomingContact && (
                  <div className="hidden md:flex items-center gap-4 ml-4 pl-4 border-l border-white/30">
                    {incomingContact.properties?.company && (
                      <div className="flex items-center gap-1 text-sm opacity-90">
                        <Building2 className="w-4 h-4" />
                        <span>{incomingContact.properties.company}</span>
                      </div>
                    )}
                    {incomingContact.properties?.email && (
                      <div className="flex items-center gap-1 text-sm opacity-90">
                        <Mail className="w-4 h-4" />
                        <span>{incomingContact.properties.email}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-3">
                {hasHubSpotUrl && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleViewInHubSpot}
                    className="bg-white/10 border-white/30 text-white hover:bg-white/20 hidden sm:flex"
                    data-testid="btn-view-hubspot"
                  >
                    <ExternalLink className="w-4 h-4 mr-1" />
                    HubSpot
                  </Button>
                )}
                
                <Button
                  onClick={rejectCall}
                  variant="destructive"
                  size="lg"
                  className="bg-red-600 hover:bg-red-700 gap-2 shadow-lg"
                  data-testid="btn-reject-call"
                >
                  <PhoneOff className="w-5 h-5" />
                  <span className="hidden sm:inline">Decline</span>
                </Button>
                
                <Button
                  onClick={handleAccept}
                  size="lg"
                  className="bg-white text-green-700 hover:bg-green-50 gap-2 shadow-lg font-semibold"
                  data-testid="btn-accept-call"
                >
                  <Phone className="w-5 h-5" />
                  <span>Answer</span>
                </Button>
              </div>
            </div>
          </div>
        </motion.div>
      )}

      {showActiveBanner && (
        <motion.div
          initial={{ y: -100, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -100, opacity: 0 }}
          transition={{ type: "spring", damping: 25, stiffness: 300 }}
          className="fixed top-0 left-0 right-0 z-[9999] bg-gradient-to-r from-blue-600 to-blue-700 text-white shadow-2xl"
          data-testid="active-call-banner"
        >
          <div className="container mx-auto px-4 py-3">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center">
                  <Phone className="w-5 h-5" />
                </div>
                
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium opacity-90">
                      {callState === 'connecting' ? (isOutbound ? 'Calling...' : 'Connecting...') : (isOutbound ? 'Outbound Call' : 'Call in Progress')}
                    </p>
                    {selectedPortalData?.name && (
                      <span className="text-xs bg-white text-blue-700 font-medium px-2 py-0.5 rounded border border-blue-200">
                        {selectedPortalData.name}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {contactName ? (
                      <span className="font-semibold">{contactName}</span>
                    ) : activeNumber ? (
                      <span className="font-semibold">{activeNumber}</span>
                    ) : null}
                    {callState === 'active' && (
                      <span className="text-sm opacity-80">• {formatDuration(callDuration)}</span>
                    )}
                  </div>
                </div>

                {activeContact && (
                  <div className="hidden md:flex items-center gap-4 ml-4 pl-4 border-l border-white/30">
                    {activeContact.properties?.company && (
                      <div className="flex items-center gap-1 text-sm opacity-90">
                        <Building2 className="w-4 h-4" />
                        <span>{activeContact.properties.company}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                {hasHubSpotUrl && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleViewInHubSpot}
                    className="bg-white/10 border-white/30 text-white hover:bg-white/20 hidden sm:flex"
                    data-testid="btn-view-hubspot-active"
                  >
                    <ExternalLink className="w-4 h-4 mr-1" />
                    HubSpot
                  </Button>
                )}

                <Button
                  onClick={toggleMute}
                  variant="outline"
                  size="sm"
                  className={`${isMuted ? 'bg-yellow-500/20 border-yellow-400' : 'bg-white/10 border-white/30'} text-white hover:bg-white/20`}
                  data-testid="btn-toggle-mute"
                >
                  {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </Button>
                
                <Button
                  onClick={hangUp}
                  variant="destructive"
                  size="sm"
                  className="bg-red-600 hover:bg-red-700 gap-2"
                  data-testid="btn-hangup-call"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>Hang Up</span>
                </Button>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
