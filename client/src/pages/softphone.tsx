import { useState, useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useNumberAssignments, usePortals, useSendSms, useCallEvents, useSmsEvents, getVoiceToken } from "@/lib/api";
import { Phone, MessageSquare, PhoneMissed, PhoneOff, Mic, MicOff, Volume2, VolumeX, Circle, User, Search, Check } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { toast } from "sonner";
import { format } from "date-fns";
import { Device, Call } from "@twilio/voice-sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/providers/AuthProvider";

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
}

export default function Softphone() {
  const [location] = useLocation();
  const [phoneNumber, setPhoneNumber] = useState("");
  const [selectedFromNumber, setSelectedFromNumber] = useState("");
  const [smsMessage, setSmsMessage] = useState("");
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(false);
  const [callState, setCallState] = useState<'idle' | 'connecting' | 'ringing' | 'active' | 'ending'>('idle');
  const [callDuration, setCallDuration] = useState(0);
  const [deviceReady, setDeviceReady] = useState(false);
  const [contactSearchOpen, setContactSearchOpen] = useState(false);
  const [contactQuery, setContactQuery] = useState("");
  const [debouncedContactQuery, setDebouncedContactQuery] = useState("");
  const [selectedContact, setSelectedContact] = useState<HubSpotContact | null>(null);
  const [screenPopOpen, setScreenPopOpen] = useState(false);
  const [incomingCallerNumber, setIncomingCallerNumber] = useState("");
  const [incomingContact, setIncomingContact] = useState<HubSpotContact | null>(null);
  const [phoneChoiceOpen, setPhoneChoiceOpen] = useState(false);
  const [pendingContact, setPendingContact] = useState<HubSpotContact | null>(null);
  
  // Call disposition modal state
  const [dispositionModalOpen, setDispositionModalOpen] = useState(false);
  const [dispositionData, setDispositionData] = useState({
    outcome: "",
    notes: "",
    duration: 0,
    contactId: "",
    contactName: "",
    phoneNumber: "",
    portalId: ""
  });
  const [isSavingDisposition, setIsSavingDisposition] = useState(false);

  const deviceRef = useRef<Device | null>(null);
  const activeCallRef = useRef<Call | null>(null);
  const durationIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const callStartTimeRef = useRef<number | null>(null);
  const lastOrgIdRef = useRef<string | null>(null);

  const { activeOrgId, memberships } = useAuth();
  const queryClient = useQueryClient();
  
  // Handle query parameters for deep linking (e.g., ?call=+1234567890&name=John%20Doe&email=john@example.com&company=Acme)
  const [shouldAutoDialRef] = useState({ current: false });
  const deepLinkProcessedRef = useRef(false);
  
  // Initialize lastOrgIdRef on first render to prevent false "org change" detection
  useEffect(() => {
    if (lastOrgIdRef.current === null && activeOrgId) {
      lastOrgIdRef.current = activeOrgId;
    }
  }, [activeOrgId]);
  
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const callParam = params.get('call');
    const nameParam = params.get('name');
    const emailParam = params.get('email');
    const companyParam = params.get('company');
    const contactIdParam = params.get('contactId');
    
    if (callParam && !deepLinkProcessedRef.current) {
      deepLinkProcessedRef.current = true;
      setPhoneNumber(decodeURIComponent(callParam));
      shouldAutoDialRef.current = true;
      
      // Set contact info if provided
      if (nameParam || emailParam || companyParam || contactIdParam) {
        const contact: HubSpotContact = {
          id: contactIdParam ? decodeURIComponent(contactIdParam) : '',
          properties: {
            firstname: nameParam ? decodeURIComponent(nameParam).split(' ')[0] : undefined,
            lastname: nameParam ? decodeURIComponent(nameParam).split(' ').slice(1).join(' ') : undefined,
            email: emailParam ? decodeURIComponent(emailParam) : undefined,
            phone: decodeURIComponent(callParam),
            company: companyParam ? decodeURIComponent(companyParam) : undefined,
          }
        };
        setSelectedContact(contact);
      }
      
      // Clear the query param from URL to avoid re-triggering
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [location]);

  // Reset state when organization changes (but not on initial mount)
  useEffect(() => {
    // Skip if this is the initial mount (lastOrgIdRef hasn't been set yet)
    // or if we just processed a deep link
    if (lastOrgIdRef.current === null) {
      return;
    }
    
    if (lastOrgIdRef.current !== activeOrgId) {
      // Only reset if org actually changed AND we didn't just process a deep link
      if (!deepLinkProcessedRef.current) {
        setPhoneNumber("");
        setContactQuery("");
        setDebouncedContactQuery("");
        setSelectedContact(null);
        queryClient.invalidateQueries({ queryKey: ['contacts'] });
      }
      lastOrgIdRef.current = activeOrgId;
      deepLinkProcessedRef.current = false;
    }
  }, [activeOrgId, queryClient]);

  const { data: numbers } = useNumberAssignments(activeOrgId);
  const { data: portals } = usePortals(activeOrgId);
  
  // Get current user's membership for active org
  const currentMembership = memberships.find(m => m.organizationId === activeOrgId);
  
  // Filter numbers to get user's assigned numbers (non-team numbers assigned to this membership)
  const userAssignedNumbers = numbers?.filter((num: any) => 
    !num.isTeamNumber && num.membershipId === currentMembership?.id
  ) || [];
  
  // Determine which numbers the user can access based on their role
  // Salespeople can only use their assigned numbers, admins can use all org numbers
  const isAdmin = currentMembership?.role === 'admin' || currentMembership?.role === 'platform_admin';
  const availableNumbers = isAdmin ? (numbers || []) : userAssignedNumbers;
  
  // Auto-select user's assigned number on load (always, not just for auto-dial)
  useEffect(() => {
    if (!selectedFromNumber) {
      // Select from available numbers based on role
      if (availableNumbers.length > 0) {
        setSelectedFromNumber(availableNumbers[0].phoneNumber);
      }
    }
  }, [availableNumbers, selectedFromNumber]);
  
  // Automatically select the portal for the active organization
  const selectedPortal = portals?.find((p: any) => p.organizationId === activeOrgId)?.id || "";
  const { data: callEvents, refetch: refetchCalls } = useCallEvents(activeOrgId);
  const { data: smsEvents, refetch: refetchSms } = useSmsEvents(activeOrgId);
  
  const sendSms = useSendSms();

  // Debounce contact search query
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedContactQuery(contactQuery);
    }, 500);

    return () => clearTimeout(timer);
  }, [contactQuery]);

  // Search HubSpot contacts across ALL portals
  const { data: contacts, isLoading: contactsLoading } = useQuery<any[]>({
    queryKey: ['contacts', 'search-all', debouncedContactQuery, activeOrgId],
    queryFn: async () => {
      if (!debouncedContactQuery || debouncedContactQuery.length < 2) {
        return [];
      }
      const response = await fetch(`/api/contacts/search-all?q=${encodeURIComponent(debouncedContactQuery)}`, {
        cache: 'no-store'
      });
      if (!response.ok) {
        throw new Error('Failed to search contacts');
      }
      const data = await response.json();
      console.log(`Frontend received ${data.length} contacts for query "${debouncedContactQuery}":`, data);
      return data;
    },
    enabled: debouncedContactQuery.length >= 2 && Boolean(activeOrgId),
    staleTime: 0,
    gcTime: 0,
  });

  // Debug: Log contacts data whenever it changes
  useEffect(() => {
    console.log('Contacts data updated:', { 
      contacts, 
      length: contacts?.length, 
      contactsLoading,
      debouncedContactQuery,
      selectedPortal 
    });
  }, [contacts, contactsLoading, debouncedContactQuery, selectedPortal]);


  useEffect(() => {
    initializeDevice();
    
    return () => {
      if (deviceRef.current) {
        deviceRef.current.destroy();
      }
      if (durationIntervalRef.current) {
        clearInterval(durationIntervalRef.current);
      }
    };
  }, [selectedFromNumber]);

  async function initializeDevice() {
    if (!selectedFromNumber) {
      setDeviceReady(false);
      return;
    }

    try {
      console.log('Fetching voice token for:', selectedFromNumber);
      const tokenData = await getVoiceToken(selectedFromNumber, selectedPortal || undefined);
      console.log('Received token data:', { identity: tokenData.identity, phoneNumber: tokenData.phoneNumber });
      
      if (deviceRef.current) {
        console.log('Destroying existing device');
        deviceRef.current.destroy();
      }

      console.log('Creating new Twilio Device...');
      const device = new Device(tokenData.token, {
        logLevel: 3,
        edge: 'ashburn'
      });

      device.on('registered', () => {
        console.log('✓ Device successfully registered!');
        setDeviceReady(true);
        toast.success('Ready to make calls');
      });

      device.on('error', (error) => {
        console.error('✗ Device error:', error);
        console.error('Error code:', error.code);
        console.error('Error message:', error.message);
        toast.error('Phone error: ' + error.message);
        setDeviceReady(false);
      });

      device.on('tokenWillExpire', () => {
        console.log('Token will expire, refreshing...');
        getVoiceToken(selectedFromNumber, selectedPortal || undefined)
          .then(data => {
            console.log('Updating device token');
            device.updateToken(data.token);
          })
          .catch(err => console.error('Failed to refresh token:', err));
      });

      device.on('incoming', async (call) => {
        console.log('Incoming call from:', call.parameters.From);
        activeCallRef.current = call;
        setCallState('ringing');
        setIncomingCallerNumber(call.parameters.From);
        toast.info(`Incoming call from ${call.parameters.From}`);
        
        // Fetch contact info for screen pop - search across ALL portals
        try {
          const response = await fetch(`/api/contacts/search-all?q=${encodeURIComponent(call.parameters.From)}`);
          if (response.ok) {
            const contacts = await response.json();
            if (contacts.length > 0) {
              setIncomingContact(contacts[0]);
            } else {
              setIncomingContact(null);
            }
          } else {
            setIncomingContact(null);
          }
        } catch (error) {
          console.error('Failed to fetch contact info:', error);
          setIncomingContact(null);
        }
        setScreenPopOpen(true);
        
        call.on('accept', () => {
          setCallState('active');
          startCallDuration();
        });

        call.on('disconnect', () => {
          handleCallEnded();
        });
      });

      console.log('Registering device...');
      await device.register();
      console.log('Device.register() completed');
      deviceRef.current = device;
    } catch (error: any) {
      console.error('✗ Failed to initialize device:', error);
      console.error('Error details:', error.message, error.stack);
      toast.error('Failed to initialize phone: ' + (error.message || 'Unknown error'));
      setDeviceReady(false);
    }
  }

  function startCallDuration() {
    callStartTimeRef.current = Date.now();
    setCallDuration(0);
    durationIntervalRef.current = setInterval(() => {
      setCallDuration(prev => prev + 1);
    }, 1000);
  }

  function handleCallEnded() {
    // Calculate actual duration from ref (more reliable than state)
    const finalDuration = callStartTimeRef.current 
      ? Math.floor((Date.now() - callStartTimeRef.current) / 1000)
      : callDuration;
    
    const currentContact = selectedContact || incomingContact;
    const currentPhoneNumber = phoneNumber || incomingCallerNumber;
    
    // Reset call state
    setCallState('idle');
    setIsMuted(false);
    activeCallRef.current = null;
    setScreenPopOpen(false);
    callStartTimeRef.current = null;
    
    if (durationIntervalRef.current) {
      clearInterval(durationIntervalRef.current);
      durationIntervalRef.current = null;
    }
    
    // Show disposition modal if call was accepted and a portal is configured
    // Even short calls (1+ seconds) should be logged
    if (finalDuration >= 1 && selectedPortal) {
      const contactName = currentContact?.properties?.firstname && currentContact?.properties?.lastname 
        ? `${currentContact.properties.firstname} ${currentContact.properties.lastname}`.trim()
        : currentContact?.properties?.firstname || "Unknown Contact";
      
      setDispositionData({
        outcome: "",
        notes: "",
        duration: finalDuration,
        contactId: currentContact?.id || "",
        contactName: contactName,
        phoneNumber: currentPhoneNumber,
        portalId: selectedPortal
      });
      setDispositionModalOpen(true);
    } else {
      // Reset everything if no disposition needed
      setCallDuration(0);
      setIncomingCallerNumber("");
      setIncomingContact(null);
      refetchCalls();
    }
  }
  
  async function handleSaveDisposition() {
    if (!dispositionData.outcome) {
      toast.error("Please select a call outcome");
      return;
    }
    
    setIsSavingDisposition(true);
    
    try {
      const response = await fetch(`/api/portals/${dispositionData.portalId}/calls/log`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contactId: dispositionData.contactId,
          phoneNumber: dispositionData.phoneNumber,
          duration: dispositionData.duration,
          outcome: dispositionData.outcome,
          notes: dispositionData.notes
        })
      });
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to log call');
      }
      
      toast.success("Call logged to HubSpot successfully");
      setDispositionModalOpen(false);
    } catch (error: any) {
      console.error('Failed to log call:', error);
      toast.error(error.message || 'Failed to log call to HubSpot');
    } finally {
      setIsSavingDisposition(false);
      // Clean up state
      setCallDuration(0);
      setIncomingCallerNumber("");
      setIncomingContact(null);
      refetchCalls();
    }
  }
  
  function handleSkipDisposition() {
    setDispositionModalOpen(false);
    setCallDuration(0);
    setIncomingCallerNumber("");
    setIncomingContact(null);
    refetchCalls();
  }

  const handleDigitClick = (digit: string) => {
    if (callState === 'active' && activeCallRef.current) {
      activeCallRef.current.sendDigits(digit);
    } else {
      setPhoneNumber(prev => prev + digit);
    }
  };

  const handleBackspace = () => {
    setPhoneNumber(prev => prev.slice(0, -1));
  };

  async function handleCall() {
    if (!selectedPortal) {
      toast.error("No portal configured for this organization");
      return;
    }

    if (!phoneNumber || !selectedFromNumber) {
      toast.error("Please enter a phone number and select a caller ID");
      return;
    }

    if (!deviceRef.current || !deviceReady) {
      toast.error("Phone not ready. Please select a caller ID.");
      return;
    }

    try {
      setCallState('connecting');
      
      const call = await deviceRef.current.connect({
        params: {
          To: phoneNumber,
          From: selectedFromNumber
        }
      });

      activeCallRef.current = call;

      call.on('accept', () => {
        setCallState('active');
        startCallDuration();
        toast.success(`Connected to ${phoneNumber}`);
      });

      call.on('disconnect', () => {
        handleCallEnded();
        toast.info('Call ended');
      });

      call.on('error', (error) => {
        console.error('Call error:', error);
        toast.error('Call failed: ' + error.message);
        handleCallEnded();
      });

      call.on('reject', () => {
        toast.error('Call rejected');
        handleCallEnded();
      });

    } catch (error) {
      console.error('Failed to make call:', error);
      toast.error("Failed to make call");
      setCallState('idle');
    }
  }

  // Auto-dial effect - triggers after device is ready and phone number is populated from query param
  useEffect(() => {
    if (phoneNumber && deviceReady && selectedFromNumber && callState === 'idle' && shouldAutoDialRef.current) {
      shouldAutoDialRef.current = false; // Prevent re-triggering
      handleCall();
    }
  }, [phoneNumber, deviceReady, selectedFromNumber, callState]);

  function handleHangup() {
    if (activeCallRef.current) {
      activeCallRef.current.disconnect();
    }
  }

  function toggleMute() {
    if (activeCallRef.current && callState === 'active') {
      const newMutedState = !isMuted;
      activeCallRef.current.mute(newMutedState);
      setIsMuted(newMutedState);
      toast.info(newMutedState ? 'Muted' : 'Unmuted');
    }
  }

  function getContactPhoneNumbers(contact: HubSpotContact) {
    const numbers: { type: string; number: string }[] = [];
    if (contact.properties.phone) {
      numbers.push({ type: "Main", number: contact.properties.phone });
    }
    if (contact.properties.mobilephone) {
      numbers.push({ type: "Mobile", number: contact.properties.mobilephone });
    }
    return numbers;
  }

  function handleSelectContact(contact: HubSpotContact) {
    const phones = getContactPhoneNumbers(contact);
    
    if (phones.length > 1) {
      setPendingContact(contact);
      setPhoneChoiceOpen(true);
      setContactSearchOpen(false);
      setContactQuery('');
    } else {
      setSelectedContact(contact);
      const phone = phones[0]?.number || '';
      setPhoneNumber(phone);
      setContactSearchOpen(false);
      setContactQuery('');
      
      const name = [contact.properties.firstname, contact.properties.lastname].filter(Boolean).join(' ');
      toast.success(`Selected: ${name || contact.properties.email || 'Contact'}`);
    }
  }

  function handlePhoneChoice(contact: HubSpotContact, phone: string) {
    setSelectedContact(contact);
    setPhoneNumber(phone);
    setPhoneChoiceOpen(false);
    setPendingContact(null);
    
    const name = [contact.properties.firstname, contact.properties.lastname].filter(Boolean).join(' ');
    toast.success(`Selected: ${name || contact.properties.email || 'Contact'}`);
  }

  const handleSendSms = async () => {
    if (!phoneNumber || !selectedFromNumber || !smsMessage) {
      toast.error("Please fill in all fields");
      return;
    }

    if (!selectedPortal) {
      toast.error("No portal configured for this organization");
      return;
    }

    try {
      await sendSms.mutateAsync({
        to: phoneNumber,
        from: selectedFromNumber,
        message: smsMessage,
        portalId: selectedPortal,
      });

      toast.success(`SMS sent to ${phoneNumber}`);
      setSmsMessage("");
      setPhoneNumber("");
      refetchSms();
    } catch (error) {
      toast.error("Failed to send SMS");
    }
  };

  const dialPadButtons = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
    ['*', '0', '#']
  ];

  const recentCalls = callEvents?.slice(0, 10) || [];
  const recentSms = smsEvents?.slice(0, 10) || [];

  // Get HubSpot portal URL for deep linking
  const getHubSpotContactUrl = (contactId: string) => {
    const portal = portals?.find((p: any) => p.id === selectedPortal);
    if (!portal?.hubspotPortalId) return null;
    return `https://app.hubspot.com/contacts/${portal.hubspotPortalId}/contact/${contactId}`;
  };

  return (
    <div className="space-y-8">
      {/* Screen Pop Dialog for Incoming Calls */}
      <Dialog open={screenPopOpen} onOpenChange={setScreenPopOpen}>
        <DialogContent className="sm:max-w-md" data-testid="dialog-screen-pop">
          <DialogHeader>
            <DialogTitle>Incoming Call</DialogTitle>
            <DialogDescription>
              Call from {incomingCallerNumber}
            </DialogDescription>
          </DialogHeader>
          
          {incomingContact ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <User className="w-4 h-4 text-muted-foreground" />
                  <Label>Contact Information</Label>
                </div>
                <div className="border rounded-lg p-4 space-y-3 bg-muted/50">
                  {(incomingContact.properties.firstname || incomingContact.properties.lastname) && (
                    <div>
                      <div className="text-sm text-muted-foreground">Name</div>
                      <div className="font-medium" data-testid="text-contact-name">
                        {`${incomingContact.properties.firstname || ''} ${incomingContact.properties.lastname || ''}`.trim()}
                      </div>
                    </div>
                  )}
                  {incomingContact.properties.company && (
                    <div>
                      <div className="text-sm text-muted-foreground">Company</div>
                      <div className="font-medium" data-testid="text-contact-company">
                        {incomingContact.properties.company}
                      </div>
                    </div>
                  )}
                  {incomingContact.properties.email && (
                    <div>
                      <div className="text-sm text-muted-foreground">Email</div>
                      <div className="font-medium" data-testid="text-contact-email">
                        {incomingContact.properties.email}
                      </div>
                    </div>
                  )}
                </div>
              </div>
              
              {getHubSpotContactUrl(incomingContact.id) && (
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => window.open(getHubSpotContactUrl(incomingContact.id)!, '_blank')}
                  data-testid="button-open-hubspot"
                >
                  Open in HubSpot
                </Button>
              )}
            </div>
          ) : (
            <div className="text-center py-4">
              <p className="text-muted-foreground" data-testid="text-no-contact">
                Contact not found in HubSpot
              </p>
              <p className="text-sm text-muted-foreground mt-2">
                {incomingCallerNumber}
              </p>
            </div>
          )}
          
          <div className="flex gap-2 mt-4">
            <Button
              variant="default"
              className="flex-1"
              onClick={() => {
                if (activeCallRef.current) {
                  activeCallRef.current.accept();
                }
              }}
              disabled={callState !== 'ringing'}
              data-testid="button-accept-call"
            >
              <Phone className="w-4 h-4 mr-2" />
              Accept
            </Button>
            <Button
              variant="destructive"
              className="flex-1"
              onClick={() => {
                if (activeCallRef.current) {
                  activeCallRef.current.reject();
                  handleCallEnded();
                }
              }}
              disabled={callState !== 'ringing'}
              data-testid="button-reject-call"
            >
              <PhoneOff className="w-4 h-4 mr-2" />
              Decline
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Phone Number Choice Dialog */}
      <Dialog open={phoneChoiceOpen} onOpenChange={setPhoneChoiceOpen}>
        <DialogContent className="sm:max-w-md" data-testid="dialog-phone-choice">
          <DialogHeader>
            <DialogTitle>Select Phone Number</DialogTitle>
            <DialogDescription>
              {pendingContact && (
                <>
                  {[pendingContact.properties.firstname, pendingContact.properties.lastname].filter(Boolean).join(' ') || pendingContact.properties.email || 'This contact'} has multiple phone numbers
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {pendingContact && getContactPhoneNumbers(pendingContact).map((phone) => (
              <Button
                key={phone.number}
                variant="outline"
                className="w-full justify-start"
                onClick={() => handlePhoneChoice(pendingContact, phone.number)}
                data-testid={`button-select-phone-${phone.type.toLowerCase()}`}
              >
                <Phone className="w-4 h-4 mr-2" />
                {phone.number}
                <Badge className="ml-auto">{phone.type}</Badge>
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <div>
        <h2 className="text-3xl font-bold tracking-tight" data-testid="heading-softphone">Softphone</h2>
        <p className="text-muted-foreground mt-1">Make calls and send messages.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Main Dialer/SMS Section */}
        <div className="lg:col-span-2">
          <Tabs defaultValue="dialer" className="space-y-4">
            <TabsList className="grid w-full grid-cols-1">
              <TabsTrigger value="dialer" data-testid="tab-dialer">
                <Phone className="w-4 h-4 mr-2" />
                Dialer
              </TabsTrigger>
            </TabsList>

            <TabsContent value="dialer" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>Make a Call</CardTitle>
                  <CardDescription>Enter a phone number and dial</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {/* Caller ID Selection */}
                  <div className="space-y-2">
                    <Label htmlFor="from-number">Your Number (Caller ID)</Label>
                    <Select value={selectedFromNumber} onValueChange={setSelectedFromNumber}>
                      <SelectTrigger id="from-number" data-testid="select-from-number">
                        <SelectValue placeholder="Select your number" />
                      </SelectTrigger>
                      <SelectContent>
                        {availableNumbers.map((num: any) => (
                          <SelectItem key={num.id} value={num.phoneNumber}>
                            {num.phoneNumber} ({num.brand})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>


                  {/* HubSpot Contact Search */}
                  {selectedPortal && (
                    <div className="space-y-2">
                      <Label>Search HubSpot Contact</Label>
                      <Popover open={contactSearchOpen} onOpenChange={setContactSearchOpen}>
                        <PopoverTrigger asChild>
                          <Button
                            variant="outline"
                            role="combobox"
                            aria-expanded={contactSearchOpen}
                            className="w-full justify-between"
                            data-testid="button-contact-search"
                          >
                            {selectedContact 
                              ? `${selectedContact.properties.firstname || ''} ${selectedContact.properties.lastname || ''}`.trim() || selectedContact.properties.email
                              : "Select contact..."}
                            <Search className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-full p-0" align="start">
                          <Command shouldFilter={false}>
                            <CommandInput 
                              placeholder="Search contacts..." 
                              value={contactQuery}
                              onValueChange={setContactQuery}
                              data-testid="input-contact-search"
                            />
                            <CommandList>
                              <CommandEmpty>
                                {contactsLoading ? 'Searching...' : contactQuery.length < 2 ? 'Type to search contacts' : 'No contacts found'}
                              </CommandEmpty>
                              {contacts && contacts.length > 0 && (
                                <CommandGroup>
                                  {contacts.map((contact) => {
                                    const name = [contact.properties.firstname, contact.properties.lastname].filter(Boolean).join(' ');
                                    const displayName = name || contact.properties.email || 'Unknown';
                                    const phones = getContactPhoneNumbers(contact);
                                    
                                    return (
                                      <CommandItem
                                        key={contact.id}
                                        value={contact.id}
                                        onSelect={() => handleSelectContact(contact)}
                                        data-testid={`contact-item-${contact.id}`}
                                      >
                                        <div className="flex items-center gap-2 flex-1">
                                          <User className="h-4 w-4 text-muted-foreground" />
                                          <div className="flex-1">
                                            <div className="font-medium flex items-center gap-2">
                                              {displayName}
                                              {contact.portalName && (
                                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">{contact.portalName}</span>
                                              )}
                                            </div>
                                            {contact.properties.email && (
                                              <div className="text-xs text-muted-foreground">{contact.properties.email}</div>
                                            )}
                                            {contact.properties.company && (
                                              <div className="text-xs text-muted-foreground">{contact.properties.company}</div>
                                            )}
                                            {phones.length > 0 && (
                                              <div className="text-xs text-muted-foreground flex gap-2 flex-wrap">
                                                {phones.map((p) => (
                                                  <span key={p.number}>{p.number} ({p.type})</span>
                                                ))}
                                              </div>
                                            )}
                                          </div>
                                          {selectedContact?.id === contact.id && <Check className="h-4 w-4" />}
                                        </div>
                                      </CommandItem>
                                    );
                                  })}
                                </CommandGroup>
                              )}
                            </CommandList>
                          </Command>
                        </PopoverContent>
                      </Popover>
                      {selectedContact && (
                        <div className="text-sm text-muted-foreground">
                          Selected: {[selectedContact.properties.firstname, selectedContact.properties.lastname].filter(Boolean).join(' ')}
                          {selectedContact.properties.company && ` • ${selectedContact.properties.company}`}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Phone Number Display */}
                  <div className="space-y-2">
                    <Label>Phone Number</Label>
                    <Input
                      value={phoneNumber}
                      onChange={(e) => {
                        setPhoneNumber(e.target.value);
                        setSelectedContact(null); // Clear selected contact if manual entry
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleCall();
                        }
                      }}
                      placeholder="+1234567890 (Press Enter to call)"
                      className="text-2xl h-14 text-center font-mono"
                      data-testid="input-phone-number"
                    />
                  </div>

                  {/* Dial Pad */}
                  <div className="grid grid-cols-3 gap-2 max-w-xs mx-auto">
                    {dialPadButtons.map((row, rowIndex) => (
                      row.map((digit) => (
                        <Button
                          key={digit}
                          variant="outline"
                          size="lg"
                          onClick={() => handleDigitClick(digit)}
                          className="h-16 text-xl font-semibold"
                          data-testid={`button-digit-${digit}`}
                        >
                          {digit}
                        </Button>
                      ))
                    ))}
                  </div>

                  {/* Control Buttons */}
                  <div className="flex gap-2 justify-center mt-4">
                    <Button
                      variant="outline"
                      size="lg"
                      onClick={handleBackspace}
                      className="w-20"
                      data-testid="button-backspace"
                    >
                      ←
                    </Button>
                    {callState === 'idle' ? (
                      <Button
                        size="lg"
                        onClick={handleCall}
                        disabled={!phoneNumber || !selectedFromNumber || !selectedPortal || !deviceReady}
                        className="bg-green-600 hover:bg-green-700 text-white w-full"
                        data-testid="button-call"
                      >
                        <Phone className="w-5 h-5 mr-2" />
                        {!deviceReady ? "Initializing..." : "Call"}
                      </Button>
                    ) : (
                      <Button
                        size="lg"
                        onClick={handleHangup}
                        className="bg-red-600 hover:bg-red-700 text-white w-full"
                        data-testid="button-hangup"
                      >
                        <PhoneOff className="w-5 h-5 mr-2" />
                        Hang Up
                      </Button>
                    )}
                  </div>

                  {/* Active Call Status */}
                  {callState !== 'idle' && (
                    <Alert className={`mt-4 ${callState === 'active' ? 'bg-green-50 border-green-200' : 'bg-yellow-50 border-yellow-200'}`}>
                      <Circle className={`h-4 w-4 ${callState === 'active' ? 'fill-green-600 text-green-600' : 'fill-yellow-600 text-yellow-600'}`} />
                      <AlertDescription>
                        <div className="flex items-center justify-between">
                          <div>
                            <strong>{callState === 'connecting' ? 'Connecting...' : callState === 'ringing' ? 'Ringing...' : 'Active Call:'}</strong> {phoneNumber}
                            <div className="text-sm text-muted-foreground mt-1">
                              Status: {callState} {callState === 'active' && `• Duration: ${Math.floor(callDuration / 60)}:${String(callDuration % 60).padStart(2, '0')}`}
                            </div>
                          </div>
                          {callState === 'active' && (
                            <div className="flex gap-2">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={toggleMute}
                                data-testid="button-mute"
                              >
                                {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                              </Button>
                            </div>
                          )}
                        </div>
                      </AlertDescription>
                    </Alert>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>

        {/* Recent Activity Section */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Recent Calls</CardTitle>
              <CardDescription>Latest call activity</CardDescription>
            </CardHeader>
            <CardContent>
              {recentCalls.length === 0 ? (
                <div className="text-center text-muted-foreground py-8">
                  <PhoneMissed className="w-12 h-12 mx-auto mb-2 opacity-50" />
                  <p>No recent calls</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {recentCalls.map((call: any) => (
                    <div
                      key={call.id}
                      className="flex items-start gap-3 p-3 rounded-lg hover:bg-muted cursor-pointer"
                      data-testid={`call-${call.id}`}
                    >
                      <div className={`p-2 rounded-full ${
                        call.direction === 'inbound' ? 'bg-blue-100' : 'bg-green-100'
                      }`}>
                        <Phone className={`w-4 h-4 ${
                          call.direction === 'inbound' ? 'text-blue-600' : 'text-green-600'
                        }`} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium truncate">
                          {call.contactName || (call.direction === 'inbound' ? call.fromNumber : call.toNumber)}
                        </p>
                        {call.contactName && (
                          <p className="text-xs text-muted-foreground truncate">
                            {call.direction === 'inbound' ? call.fromNumber : call.toNumber}
                          </p>
                        )}
                        <div className="flex items-center gap-2 mt-1">
                          <Badge variant="outline" className="text-xs">
                            {call.direction}
                          </Badge>
                          <Badge variant={call.status === 'completed' ? 'default' : 'secondary'} className="text-xs">
                            {call.status}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">
                          {call.timestamp ? format(new Date(call.timestamp), 'MMM d, h:mm a') : 'Just now'}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recent SMS</CardTitle>
              <CardDescription>Latest messages</CardDescription>
            </CardHeader>
            <CardContent>
              {recentSms.length === 0 ? (
                <div className="text-center text-muted-foreground py-8">
                  <MessageSquare className="w-12 h-12 mx-auto mb-2 opacity-50" />
                  <p>No recent messages</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {recentSms.map((sms: any) => (
                    <div
                      key={sms.id}
                      className="flex items-start gap-3 p-3 rounded-lg hover:bg-muted cursor-pointer"
                      data-testid={`sms-${sms.id}`}
                    >
                      <div className={`p-2 rounded-full ${
                        sms.direction === 'inbound' ? 'bg-purple-100' : 'bg-teal-100'
                      }`}>
                        <MessageSquare className={`w-4 h-4 ${
                          sms.direction === 'inbound' ? 'text-purple-600' : 'text-teal-600'
                        }`} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium truncate">
                          {sms.direction === 'inbound' ? sms.fromNumber : sms.toNumber}
                        </p>
                        <p className="text-sm text-muted-foreground truncate mt-1">
                          {sms.messageBody}
                        </p>
                        <p className="text-xs text-muted-foreground mt-1">
                          {sms.timestamp ? format(new Date(sms.timestamp), 'MMM d, h:mm a') : 'Just now'}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Call Disposition Modal */}
      <Dialog open={dispositionModalOpen} onOpenChange={setDispositionModalOpen}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Phone className="w-5 h-5 text-green-600" />
              Log Call
            </DialogTitle>
            <DialogDescription>
              Record the outcome of your call with {dispositionData.contactName || dispositionData.phoneNumber}
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 py-4">
            {/* Call Summary */}
            <div className="flex items-center justify-between p-3 bg-muted rounded-lg">
              <div>
                <p className="font-medium">{dispositionData.contactName || "Unknown"}</p>
                <p className="text-sm text-muted-foreground">{dispositionData.phoneNumber}</p>
              </div>
              <Badge variant="secondary">
                {Math.floor(dispositionData.duration / 60)}:{String(dispositionData.duration % 60).padStart(2, '0')}
              </Badge>
            </div>
            
            {/* Call Outcome */}
            <div className="space-y-2">
              <Label htmlFor="outcome">Call Outcome *</Label>
              <Select 
                value={dispositionData.outcome} 
                onValueChange={(value) => setDispositionData(prev => ({ ...prev, outcome: value }))}
              >
                <SelectTrigger id="outcome" data-testid="select-call-outcome">
                  <SelectValue placeholder="Select outcome" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CONNECTED">Connected - Spoke with contact</SelectItem>
                  <SelectItem value="LEFT_VOICEMAIL">Left Voicemail</SelectItem>
                  <SelectItem value="NO_ANSWER">No Answer</SelectItem>
                  <SelectItem value="BUSY">Busy</SelectItem>
                  <SelectItem value="WRONG_NUMBER">Wrong Number</SelectItem>
                  <SelectItem value="SCHEDULED_CALLBACK">Scheduled Callback</SelectItem>
                  <SelectItem value="NOT_INTERESTED">Not Interested</SelectItem>
                  <SelectItem value="QUALIFIED">Qualified Lead</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            {/* Notes */}
            <div className="space-y-2">
              <Label htmlFor="notes">Notes</Label>
              <Textarea 
                id="notes"
                placeholder="Add notes about the call..."
                value={dispositionData.notes}
                onChange={(e) => setDispositionData(prev => ({ ...prev, notes: e.target.value }))}
                className="min-h-[100px]"
                data-testid="input-call-notes"
              />
            </div>
          </div>
          
          <div className="flex justify-end gap-3">
            <Button 
              variant="outline" 
              onClick={handleSkipDisposition}
              data-testid="button-skip-disposition"
            >
              Skip
            </Button>
            <Button 
              onClick={handleSaveDisposition}
              disabled={isSavingDisposition || !dispositionData.outcome}
              data-testid="button-save-disposition"
            >
              {isSavingDisposition ? "Saving..." : "Log to HubSpot"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
