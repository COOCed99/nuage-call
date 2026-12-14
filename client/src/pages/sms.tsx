import { useState, useEffect, useRef, useMemo, useDeferredValue } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { MessageSquare, Plus, Send, Search, Phone, Mail, User, Link as LinkIcon, Trash2, ImageOff, RefreshCcw } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { useNumberAssignments, useMarkConversationAsRead, useMarkConversationAsUnread, useSendSms } from "@/lib/api";
import { SmsReplyComposer } from "@/components/SmsReplyComposer";
import { toast } from "sonner";
import { format } from "date-fns";
import { FileUploadButton } from "@/components/FileUploadButton";
import { MailOpen, Image } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";

type HubSpotContact = {
  id: string;
  properties: {
    firstname?: string;
    lastname?: string;
    email?: string;
    phone?: string;
    mobilephone?: string;
    company?: string;
  };
};

function AuthenticatedMedia({ 
  url, 
  contentType, 
  isOutbound,
  className = ""
}: { 
  url: string; 
  contentType: string; 
  isOutbound: boolean;
  className?: string;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let mounted = true;
    let objectUrl: string | null = null;

    const loadMedia = async () => {
      try {
        setLoading(true);
        setError(false);
        
        const response = await fetch(url, {
          credentials: 'include',
        });
        
        if (!response.ok) {
          throw new Error(`Failed to load media: ${response.status}`);
        }
        
        const blob = await response.blob();
        objectUrl = URL.createObjectURL(blob);
        
        if (mounted) {
          setBlobUrl(objectUrl);
          setLoading(false);
        }
      } catch (err) {
        console.error('[AuthenticatedMedia] Error loading:', err);
        if (mounted) {
          setError(true);
          setLoading(false);
        }
      }
    };

    loadMedia();

    return () => {
      mounted = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [url]);

  if (loading) {
    return (
      <div className={`flex items-center justify-center bg-muted/50 rounded-lg h-32 ${className}`}>
        <div className="animate-spin rounded-full h-6 w-6 border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  if (error || !blobUrl) {
    return (
      <div className={`flex flex-col items-center justify-center bg-muted/50 rounded-lg h-32 gap-2 ${className}`}>
        <ImageOff className="h-6 w-6 text-muted-foreground" />
        <span className="text-xs text-muted-foreground">Failed to load</span>
      </div>
    );
  }

  if (contentType?.startsWith('image/')) {
    return (
      <a href={blobUrl} target="_blank" rel="noopener noreferrer" className="block">
        <img 
          src={blobUrl} 
          alt="MMS attachment" 
          className={`max-w-full rounded-lg max-h-64 object-contain ${className}`}
        />
      </a>
    );
  } else if (contentType?.startsWith('video/')) {
    return (
      <video 
        src={blobUrl} 
        controls 
        className={`max-w-full rounded-lg max-h-64 ${className}`}
      />
    );
  } else {
    return (
      <a 
        href={blobUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={`text-sm underline ${isOutbound ? 'text-primary-foreground' : 'text-blue-600'}`}
      >
        View attachment ({contentType || 'file'})
      </a>
    );
  }
}

export default function SmsPage() {
  const { activeOrgId } = useAuth();
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const searchString = useSearch();
  const lastOrgIdRef = useRef<string | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const lastHandledUrlConversation = useRef<string | null>(null);
  const [selectedFromNumber, setSelectedFromNumber] = useState("");
  const [isNewMessageDialogOpen, setIsNewMessageDialogOpen] = useState(false);
  const [newConvPhone, setNewConvPhone] = useState("");
  const [newConvMessage, setNewConvMessage] = useState("");
  const [newConvMediaUrl, setNewConvMediaUrl] = useState("");
  const [selectedPortal, setSelectedPortal] = useState<string>("");
  const [contactSearchQuery, setContactSearchQuery] = useState("");
  const [selectedContact, setSelectedContact] = useState<HubSpotContact | null>(null);
  
  // Personal mode toggle - admins can filter to show only their conversations
  const [personalMode, setPersonalMode] = useState<boolean>(false);
  const [conversationSearch, setConversationSearch] = useState("");
  const deferredConversationSearch = useDeferredValue(conversationSearch);
  const [visibleConversationCount, setVisibleConversationCount] = useState(100);
  
  // Refresh unknown contacts state
  const [isRefreshingNames, setIsRefreshingNames] = useState(false);

  const { data: numbers } = useNumberAssignments(activeOrgId);
  const sendSms = useSendSms();
  const markAsRead = useMarkConversationAsRead();
  const markAsUnread = useMarkConversationAsUnread();
  
  // Fetch user memberships for default number selection
  const { data: memberships = [] } = useQuery({
    queryKey: ["/api/org/memberships", activeOrgId],
    queryFn: async () => {
      const response = await fetch("/api/org/memberships");
      if (!response.ok) throw new Error("Failed to fetch memberships");
      return response.json();
    },
    enabled: Boolean(activeOrgId),
  });
  
  // Get current user's membership for active org
  const currentMembership = memberships.find((m: any) => m.organizationId === activeOrgId);
  
  // Check if user is admin or platform_admin (can toggle personal mode)
  const isAdmin = currentMembership?.role === 'admin' || currentMembership?.role === 'platform_admin';
  
  // Rehydrate personal mode preference from session storage when org changes
  useEffect(() => {
    if (activeOrgId) {
      try {
        const saved = sessionStorage.getItem(`sms_personal_mode_${activeOrgId}`);
        setPersonalMode(saved === 'true');
      } catch (e) {
        // sessionStorage not available
        setPersonalMode(false);
      }
    }
  }, [activeOrgId]);
  
  // Persist personal mode preference to session storage
  useEffect(() => {
    if (activeOrgId) {
      try {
        sessionStorage.setItem(`sms_personal_mode_${activeOrgId}`, personalMode.toString());
      } catch (e) {
        // sessionStorage not available
      }
    }
  }, [personalMode, activeOrgId]);
  
  // Filter numbers to get user's assigned numbers (non-team numbers assigned to this membership)
  const userAssignedNumbers = numbers?.filter((num: any) => 
    !num.isTeamNumber && num.membershipId === currentMembership?.id
  ) || [];
  
  // Determine which numbers the user can access based on their role
  // Salespeople can only use their assigned numbers, admins can use all org numbers
  const availableNumbers = isAdmin ? (numbers || []) : userAssignedNumbers;
  
  // Auto-select default from number on load
  useEffect(() => {
    if (!selectedFromNumber && availableNumbers.length > 0) {
      setSelectedFromNumber(availableNumbers[0].phoneNumber);
    }
  }, [availableNumbers, selectedFromNumber]);

  // Fetch portals for the active organization
  const { data: portals = [] } = useQuery({
    queryKey: ["/api/portals", activeOrgId],
    queryFn: async () => {
      const response = await fetch("/api/portals");
      if (!response.ok) throw new Error("Failed to fetch portals");
      return response.json();
    },
    enabled: Boolean(activeOrgId),
  });

  // Reset state when organization changes
  useEffect(() => {
    if (lastOrgIdRef.current !== activeOrgId) {
      setSelectedPortal("");
      setSelectedConversationId(null);
      setContactSearchQuery("");
      setSelectedContact(null);
      setSelectedFromNumber(""); // Reset so default number gets re-selected for new org
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      queryClient.invalidateQueries({ queryKey: ["messages"] });
      queryClient.invalidateQueries({ queryKey: ["/api/contacts/search"] });
      lastOrgIdRef.current = activeOrgId;
    }
  }, [activeOrgId, queryClient]);

  // Auto-select first portal when portals load for the correct org
  useEffect(() => {
    if (portals.length > 0 && !selectedPortal && portals[0]?.id && portals[0]?.organizationId === activeOrgId) {
      setSelectedPortal(portals[0].id);
    }
  }, [portals, selectedPortal, activeOrgId]);

  // Search contacts across ALL portals for new conversation dialog
  const { data: searchedContacts = [] } = useQuery<any[]>({
    queryKey: ["/api/contacts/search-all", contactSearchQuery, activeOrgId],
    queryFn: async () => {
      if (!contactSearchQuery || contactSearchQuery.length < 2) {
        return [];
      }
      const response = await fetch(`/api/contacts/search-all?q=${encodeURIComponent(contactSearchQuery)}`);
      if (!response.ok) throw new Error("Failed to search contacts");
      return response.json();
    },
    enabled: contactSearchQuery.length >= 2 && Boolean(activeOrgId),
  });

  const getContactName = (contact: HubSpotContact) => {
    const firstName = contact.properties.firstname || "";
    const lastName = contact.properties.lastname || "";
    return `${firstName} ${lastName}`.trim() || "No name";
  };

  const getContactPhone = (contact: HubSpotContact) => {
    return contact.properties.phone || contact.properties.mobilephone || "No phone";
  };

  const { data: conversations = [], isLoading: conversationsLoading } = useQuery({
    queryKey: ["conversations", selectedPortal, activeOrgId, personalMode],
    queryFn: async () => {
      if (!selectedPortal) return [];
      const scopeParam = personalMode ? '&scope=personal' : '';
      const timestamp = Date.now();
      const response = await fetch(`/api/conversations?portalId=${selectedPortal}${scopeParam}&_t=${timestamp}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
          'Pragma': 'no-cache'
        }
      });
      if (!response.ok) throw new Error("Failed to fetch conversations");
      const data = await response.json();
      console.log('[SMS] Fetched conversations:', data.slice(0, 3).map((c: any) => ({ phone: c.phoneNumber, name: c.contactName })));
      return data;
    },
    enabled: Boolean(selectedPortal) && Boolean(activeOrgId),
    refetchInterval: 60000,
    staleTime: 30000,
    gcTime: 120000,
  });
  
  const { data: messages = [], isLoading: messagesLoading } = useQuery({
    queryKey: ["messages", selectedConversationId, activeOrgId],
    queryFn: async () => {
      if (!selectedConversationId) return [];
      const response = await fetch(`/api/conversations/${selectedConversationId}/messages`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
          'Pragma': 'no-cache'
        }
      });
      if (!response.ok) throw new Error("Failed to fetch messages");
      return response.json();
    },
    enabled: Boolean(selectedConversationId) && Boolean(activeOrgId),
    refetchInterval: 30000,
    staleTime: 15000,
    gcTime: 60000,
  });

  // Sort messages oldest-to-newest (ascending timestamp) so new messages appear at bottom
  const sortedMessages = useMemo(() => {
    return [...messages]
      .filter((msg: any) => msg.timestamp)
      .sort((a: any, b: any) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  }, [messages]);

  // Auto-scroll to bottom when messages load or new messages arrive
  useEffect(() => {
    if (!messagesLoading && sortedMessages.length > 0 && messagesContainerRef.current) {
      messagesContainerRef.current.scrollTo({
        top: messagesContainerRef.current.scrollHeight,
        behavior: 'smooth'
      });
    }
  }, [sortedMessages.length, messagesLoading]);

  const selectedConversation = conversations?.find((c: any) => c.id === selectedConversationId);
  const matchingConversations = useMemo(() => {
    const search = deferredConversationSearch.trim().toLowerCase();
    if (!search) return conversations;
    return conversations.filter((conv: any) =>
      conv.contactName?.toLowerCase().includes(search) ||
      conv.phoneNumber?.includes(search) ||
      conv.lastMessagePreview?.toLowerCase().includes(search)
    );
  }, [conversations, deferredConversationSearch]);

  useEffect(() => {
    setVisibleConversationCount(100);
  }, [deferredConversationSearch, activeOrgId, selectedPortal, personalMode]);

  // Handle URL parameter for opening specific conversation
  useEffect(() => {
    if (!searchString || conversations.length === 0) return;
    
    const params = new URLSearchParams(searchString);
    const conversationId = params.get('conversation');
    
    // Skip if we've already handled this specific conversation ID
    if (conversationId && conversationId !== lastHandledUrlConversation.current) {
      const conversation = conversations.find((c: any) => c.id === conversationId);
      if (conversation) {
        setSelectedConversationId(conversationId);
        lastHandledUrlConversation.current = conversationId;
        // Clear the URL parameter after selecting
        setLocation('/sms', { replace: true });
      }
    }
  }, [searchString, conversations, setLocation]);

  // Delete conversation handler
  const handleDeleteConversation = async (conversationId: string) => {
    try {
      const response = await fetch(`/api/conversations/${conversationId}`, {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error('Failed to delete conversation');
      
      toast.success('Conversation deleted');
      if (selectedConversationId === conversationId) {
        setSelectedConversationId(null);
      }
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    } catch (error) {
      toast.error('Failed to delete conversation');
    }
  };

  // Refresh all unknown contact names from HubSpot
  const handleRefreshUnknownContacts = async () => {
    setIsRefreshingNames(true);
    try {
      const response = await fetch('/api/conversations/refresh-all-unknown', {
        method: 'POST',
        credentials: 'include',
      });
      if (!response.ok) throw new Error('Failed to refresh contacts');
      
      const result = await response.json();
      toast.success(`Updated ${result.updated} contact names`);
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    } catch (error) {
      toast.error('Failed to refresh contact names');
    } finally {
      setIsRefreshingNames(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2">
          <MessageSquare className="w-8 h-8 text-blue-600" />
          SMS Messages
        </h1>
        <p className="text-muted-foreground mt-1">
          View and manage SMS conversations for your organization
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-6">
        {/* Conversations List */}
        <Card className="lg:col-span-1 min-w-0">
          <CardHeader className="pb-3">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-lg">Conversations</CardTitle>
                <Dialog open={isNewMessageDialogOpen} onOpenChange={setIsNewMessageDialogOpen}>
                  <DialogTrigger asChild>
                    <Button size="sm" className="shrink-0" data-testid="button-new-conversation">
                      <Plus className="w-4 h-4 mr-1" />
                      New
                    </Button>
                  </DialogTrigger>
                <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>New Conversation</DialogTitle>
                    <DialogDescription>Search for a contact or enter a phone number</DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4">
                    {/* Contact Search */}
                    <div className="space-y-2">
                      <Label htmlFor="contact-search">Search CRM Contacts</Label>
                      <div className="relative">
                        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                        <Input
                          id="contact-search"
                          value={contactSearchQuery}
                          onChange={(e) => setContactSearchQuery(e.target.value)}
                          placeholder="Search by name, email, or phone..."
                          className="pl-10"
                          data-testid="input-contact-search"
                        />
                      </div>
                      {contactSearchQuery.length > 0 && contactSearchQuery.length < 2 && (
                        <p className="text-xs text-muted-foreground">Type at least 2 characters to search</p>
                      )}
                    </div>

                    {/* Contact Search Results */}
                    {contactSearchQuery.length >= 2 && searchedContacts.length === 0 && (
                      <div className="p-4 text-center text-sm text-muted-foreground border rounded-lg">
                        No contacts found matching "{contactSearchQuery}"
                      </div>
                    )}
                    {searchedContacts.length > 0 && (
                      <div className="space-y-2 max-h-[200px] overflow-y-auto border rounded-lg">
                        {searchedContacts.map((contact) => (
                          <div
                            key={contact.id}
                            className={`p-3 cursor-pointer hover:bg-muted transition-colors border-b last:border-b-0 ${
                              selectedContact?.id === contact.id ? 'bg-muted' : ''
                            }`}
                            onClick={() => {
                              setSelectedContact(contact);
                              const phone = getContactPhone(contact);
                              if (phone !== "No phone") {
                                setNewConvPhone(phone);
                              }
                              setContactSearchQuery("");
                            }}
                            data-testid={`contact-result-${contact.id}`}
                          >
                            <div className="flex items-start justify-between">
                              <div className="space-y-1 flex-1">
                                <div className="font-medium text-sm flex items-center gap-2">
                                  <User className="w-4 h-4 text-muted-foreground" />
                                  {getContactName(contact)}
                                  {contact.portalName && (
                                    <Badge variant="outline" className="text-[10px] bg-blue-50 text-blue-700 border-blue-200">
                                      {contact.portalName}
                                    </Badge>
                                  )}
                                </div>
                                <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                                  {(contact.properties.phone || contact.properties.mobilephone) && (
                                    <div className="flex items-center gap-1">
                                      <Phone className="w-3 h-3" />
                                      {getContactPhone(contact)}
                                    </div>
                                  )}
                                  {contact.properties.email && (
                                    <div className="flex items-center gap-1">
                                      <Mail className="w-3 h-3" />
                                      {contact.properties.email}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {selectedContact && (
                      <div className="p-3 bg-muted rounded-lg">
                        <div className="flex items-center justify-between">
                          <div>
                            <p className="text-sm font-medium">Selected Contact</p>
                            <p className="text-xs text-muted-foreground">{getContactName(selectedContact)}</p>
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setSelectedContact(null);
                              setNewConvPhone("");
                            }}
                            data-testid="button-clear-contact"
                          >
                            Clear
                          </Button>
                        </div>
                      </div>
                    )}

                    <Separator />

                    <div className="space-y-2">
                      <Label htmlFor="new-conv-from">Your Number</Label>
                      <Select value={selectedFromNumber} onValueChange={setSelectedFromNumber}>
                        <SelectTrigger id="new-conv-from" data-testid="select-new-conv-from">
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
                    <div className="space-y-2">
                      <Label htmlFor="new-conv-to">To Number</Label>
                      <Input
                        id="new-conv-to"
                        value={newConvPhone}
                        onChange={(e) => setNewConvPhone(e.target.value)}
                        placeholder="+1234567890"
                        data-testid="input-new-conv-to"
                      />
                      <p className="text-xs text-muted-foreground">
                        {selectedContact ? 'Auto-filled from selected contact' : 'Or enter manually'}
                      </p>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="new-conv-message">Message</Label>
                      <Textarea
                        id="new-conv-message"
                        value={newConvMessage}
                        onChange={(e) => setNewConvMessage(e.target.value)}
                        placeholder="Type your message..."
                        rows={4}
                        data-testid="textarea-new-conv-message"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Media Attachment (optional for MMS)</Label>
                      <Tabs defaultValue="upload" className="w-full">
                        <TabsList className="grid w-full grid-cols-2">
                          <TabsTrigger value="upload">Upload File</TabsTrigger>
                          <TabsTrigger value="url">Paste URL</TabsTrigger>
                        </TabsList>
                        <TabsContent value="upload" className="space-y-2">
                          <div className="flex items-center gap-2">
                            <FileUploadButton
                              onUploadComplete={(url) => {
                                setNewConvMediaUrl(url);
                                toast.success("File uploaded and ready to send");
                              }}
                              accept="image/*,video/*"
                              maxSizeMB={10}
                            />
                            {newConvMediaUrl && (
                              <span className="text-xs text-muted-foreground">
                                File uploaded ✓
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Upload an image or video (max 10MB)
                          </p>
                        </TabsContent>
                        <TabsContent value="url" className="space-y-2">
                          <Input
                            id="new-conv-media"
                            value={newConvMediaUrl}
                            onChange={(e) => setNewConvMediaUrl(e.target.value)}
                            placeholder="https://example.com/image.jpg"
                            data-testid="input-new-conv-media"
                          />
                          <p className="text-xs text-muted-foreground">
                            Paste a publicly accessible image or video URL
                          </p>
                        </TabsContent>
                      </Tabs>
                      {newConvMediaUrl && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setNewConvMediaUrl("")}
                          className="text-xs"
                        >
                          Clear attachment
                        </Button>
                      )}
                    </div>
                    <Button
                      onClick={async () => {
                        if (!selectedPortal) {
                          toast.error("No portal configured");
                          return;
                        }
                        if (!newConvPhone || !selectedFromNumber || !newConvMessage) {
                          toast.error("Please fill in all fields");
                          return;
                        }

                        try {
                          const payload: any = {
                            to: newConvPhone,
                            from: selectedFromNumber,
                            message: newConvMessage,
                            portalId: selectedPortal,
                          };
                          
                          if (newConvMediaUrl) {
                            payload.mediaUrl = [newConvMediaUrl];
                          }
                          
                          await sendSms.mutateAsync(payload);
                          toast.success(`Message sent to ${newConvPhone}`);
                          setIsNewMessageDialogOpen(false);
                          setNewConvMessage("");
                          setNewConvPhone("");
                          setNewConvMediaUrl("");
                          setContactSearchQuery("");
                          setSelectedContact(null);
                        } catch (error) {
                          toast.error("Failed to send message");
                        }
                      }}
                      disabled={!newConvPhone || !selectedFromNumber || !newConvMessage || !selectedPortal || sendSms.isPending}
                      className="w-full"
                      data-testid="button-send-new-conv"
                    >
                      <MessageSquare className="w-4 h-4 mr-2" />
                      {sendSms.isPending ? "Sending..." : "Send Message"}
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
              </div>
              {isAdmin && (
                <div className="flex items-center justify-between pt-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleRefreshUnknownContacts}
                    disabled={isRefreshingNames}
                    className="text-xs h-7 px-2"
                    title="Refresh all 'Unknown Contact' names from HubSpot"
                    data-testid="button-refresh-names"
                  >
                    <RefreshCcw className={`w-3 h-3 mr-1 ${isRefreshingNames ? 'animate-spin' : ''}`} />
                    {isRefreshingNames ? 'Refreshing...' : 'Refresh Names'}
                  </Button>
                  <div className="flex items-center gap-2" title="Toggle to show only your assigned phone number conversations">
                    <Label htmlFor="personal-mode" className="text-xs text-muted-foreground cursor-pointer">
                      {personalMode ? 'My messages' : 'All messages'}
                    </Label>
                    <Switch
                      id="personal-mode"
                      checked={personalMode}
                      onCheckedChange={setPersonalMode}
                      data-testid="switch-personal-mode"
                    />
                  </div>
                </div>
              )}
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className="px-3 pt-3">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search conversations..."
                  value={conversationSearch}
                  onChange={(e) => setConversationSearch(e.target.value)}
                  className="pl-9 h-9"
                  data-testid="input-search-conversations"
                />
              </div>
            </div>
            {conversationsLoading && (
              <div className="p-8 text-center text-muted-foreground">
                Loading conversations...
              </div>
            )}
            {!conversationsLoading && (
              <div className="p-3 space-y-2 max-h-[600px] overflow-y-auto">
                {matchingConversations.slice(0, visibleConversationCount).map((conv: any) => (
                <div
                  key={conv.id}
                  onClick={() => {
                    setSelectedConversationId(conv.id);
                    // Reset URL handler so same conversation can be opened again via notification
                    lastHandledUrlConversation.current = null;
                    markAsRead.mutate(conv.id);
                  }}
                  className={`p-4 cursor-pointer rounded-lg border-2 transition-all duration-200 ${
                    selectedConversationId === conv.id 
                      ? 'bg-blue-50 border-blue-300 shadow-sm' 
                      : 'bg-white border-gray-200 hover:border-blue-200 hover:bg-gray-50 hover:shadow-sm'
                  }`}
                  data-testid={`conversation-${conv.id}`}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        {conv.contactName && conv.hubspotUrl ? (
                          <a 
                            href={conv.hubspotUrl} 
                            target="_blank" 
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="text-base font-semibold truncate text-blue-600 hover:text-blue-800 hover:underline"
                          >
                            {conv.contactName}
                          </a>
                        ) : (
                          <p className="text-base font-semibold truncate">
                            {conv.contactName || conv.phoneNumber}
                          </p>
                        )}
                        {conv.contactPortalName && (
                          <Badge variant="outline" className="text-[10px] px-1.5 py-0 shrink-0 bg-blue-50 text-blue-700 border-blue-200">
                            {conv.contactPortalName}
                          </Badge>
                        )}
                        {conv.unreadCount > 0 && (
                          <Badge variant="default" className="text-xs">
                            {conv.unreadCount}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground font-medium">{conv.phoneNumber}</p>
                      <p className="text-sm text-muted-foreground truncate mt-1">
                        {conv.lastMessagePreview || 'No messages'}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1 ml-2">
                      <p className="text-xs text-muted-foreground whitespace-nowrap">
                        {conv.lastMessageAt && !isNaN(new Date(conv.lastMessageAt).getTime()) 
                          ? format(new Date(conv.lastMessageAt), 'MMM d') 
                          : ''}
                      </p>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0 text-muted-foreground hover:text-blue-600"
                        onClick={(e) => {
                          e.stopPropagation();
                          markAsUnread.mutate(conv.id);
                          toast.success('Marked as unread');
                        }}
                        title="Mark as unread"
                        data-testid={`button-unread-conversation-${conv.id}`}
                      >
                        <MailOpen className="w-3.5 h-3.5" />
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                            onClick={(e) => e.stopPropagation()}
                            data-testid={`button-delete-conversation-${conv.id}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Delete Conversation</AlertDialogTitle>
                            <AlertDialogDescription>
                              Are you sure you want to delete this conversation with {conv.contactName || conv.phoneNumber}? 
                              All messages will be permanently deleted. This action cannot be undone.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => handleDeleteConversation(conv.id)}
                              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            >
                              Delete
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </div>
                </div>
              ))}
                {matchingConversations.length > visibleConversationCount && (
                  <Button variant="outline" className="w-full"
                    onClick={() => setVisibleConversationCount(count => count + 100)}
                    data-testid="button-load-more-conversations">
                    Load more conversations ({matchingConversations.length - visibleConversationCount} remaining)
                  </Button>
                )}
                {conversations.length > 0 && matchingConversations.length === 0 && (
                  <p className="p-4 text-center text-muted-foreground">No matching conversations</p>
                )}
              {(!conversations || conversations.length === 0) && (
                <div className="p-8 text-center text-muted-foreground">
                  <MessageSquare className="w-12 h-12 mx-auto mb-2 opacity-50" />
                  <p>No conversations yet</p>
                  <p className="text-xs mt-1">Start a new conversation to get started</p>
                </div>
              )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Messages View */}
        <Card className="lg:col-span-2 min-w-0">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <CardTitle className="text-2xl">
                    {selectedConversationId
                      ? selectedConversation?.contactName || selectedConversation?.phoneNumber || 'Conversation'
                      : 'Select a conversation'}
                  </CardTitle>
                  {selectedConversationId && selectedConversation?.contactPortalName && (
                    <Badge variant="outline" className="text-xs bg-blue-50 text-blue-700 border-blue-200">
                      {selectedConversation.contactPortalName}
                    </Badge>
                  )}
                </div>
                {selectedConversationId && (
                  <CardDescription className="text-base mt-1">
                    {selectedConversation?.phoneNumber}
                  </CardDescription>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {selectedConversationId ? (
              <div className="space-y-4">
                {/* Messages Thread */}
                {messagesLoading && (
                  <div className="text-center py-8 text-muted-foreground">
                    Loading messages...
                  </div>
                )}
                {!messagesLoading && (
                  <div ref={messagesContainerRef} className="space-y-3 h-[600px] overflow-y-scroll border rounded-lg p-4 bg-muted/20 scroll-smooth">
                    {sortedMessages.map((msg: any) => (
                    <div
                      key={msg.id}
                      className={`flex ${msg.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}
                      data-testid={`message-${msg.id}`}
                    >
                      <div
                        className={`max-w-[70%] rounded-lg px-4 py-2 ${
                          msg.direction === 'outbound'
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-card border'
                        }`}
                      >
                        {msg.media && msg.media.length > 0 && (
                          <div className="mb-2 space-y-2">
                            {msg.media.map((m: any, idx: number) => (
                              <AuthenticatedMedia
                                key={m.id || `media-${idx}`}
                                url={m.url}
                                contentType={m.contentType}
                                isOutbound={msg.direction === 'outbound'}
                              />
                            ))}
                          </div>
                        )}
                        {msg.body && <p className="text-sm whitespace-pre-wrap">{msg.body}</p>}
                        {!msg.body && (!msg.media || msg.media.length === 0) && (
                          <p className="text-sm italic text-muted-foreground">(Empty message)</p>
                        )}
                        <div className="flex items-center gap-2 mt-1">
                          <p className="text-xs opacity-70">
                            {format(new Date(msg.timestamp), 'MMM d, h:mm a')}
                          </p>
                          {msg.direction === 'outbound' && (
                            <Badge variant="outline" className="text-xs py-0">
                              {msg.status}
                            </Badge>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                    {(!messages || messages.length === 0) && (
                      <p className="text-center text-muted-foreground py-8">No messages yet</p>
                    )}
                  </div>
                )}

                {/* Message Input */}
                <div className="space-y-2">
                  <Label htmlFor="reply-from">Send From</Label>
                  <Select value={selectedFromNumber} onValueChange={setSelectedFromNumber}>
                    <SelectTrigger id="reply-from" data-testid="select-reply-from">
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
                {selectedConversation && (
                  <SmsReplyComposer
                    key={`${activeOrgId}:${selectedConversationId}`}
                    conversationId={selectedConversationId}
                    phoneNumber={selectedConversation.phoneNumber}
                    contactName={selectedConversation.contactName}
                    fromNumber={selectedFromNumber}
                    portalId={selectedConversation.portalId || selectedPortal}
                  />
                )}
              </div>
            ) : (
              <div className="text-center text-muted-foreground py-16">
                <MessageSquare className="w-16 h-16 mx-auto mb-4 opacity-50" />
                <p>Select a conversation to view messages</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
