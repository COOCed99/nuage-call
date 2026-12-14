import { useState, useEffect, useRef, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { MessageSquare, Send, ArrowLeft, ImageOff, Plus, X, Search, Heart, User, RefreshCw, MailOpen } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { format } from "date-fns";
import { useSendSms, useMarkConversationAsRead, useMarkConversationAsUnread } from "@/lib/api";
import { toast } from "sonner";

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

type Conversation = {
  id: string;
  phoneNumber: string;
  contactName?: string;
  hubspotUrl?: string;
  lastMessageAt: string;
  lastMessageBody?: string;
  lastMessagePreview?: string;
  unreadCount: number;
  contactPortalId?: string;
  contactPortalName?: string;
  portalId?: string;
};

type MessageMedia = {
  id: string;
  contentType: string;
  url: string;
};

type Message = {
  id: string;
  direction: string;
  body: string;
  timestamp: string;
  status: string;
  media?: MessageMedia[];
};

export default function MobileMessages() {
  const { activeOrgId } = useAuth();
  const queryClient = useQueryClient();
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [messageText, setMessageText] = useState("");
  const draftsRef = useRef<Record<string, string>>(
    (() => { try { return JSON.parse(localStorage.getItem('sms_drafts') || '{}'); } catch { return {}; } })()
  );
  const [selectedPortal, setSelectedPortal] = useState("");
  const [showCompose, setShowCompose] = useState(false);
  const [composePhone, setComposePhone] = useState("");
  const [composeMessage, setComposeMessage] = useState("");
  const [contactSearchQuery, setContactSearchQuery] = useState("");
  const [contactResults, setContactResults] = useState<{ id: string; name: string; phone: string; email?: string }[]>([]);
  const [isSearchingContacts, setIsSearchingContacts] = useState(false);
  const [selectedContact, setSelectedContact] = useState<{ name: string; phone: string } | null>(null);
  const [likedMessages, setLikedMessages] = useState<Set<string>>(new Set());
  const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [pendingMedia, setPendingMedia] = useState<{ url: string; preview: string }[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [conversationSearch, setConversationSearch] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const sendSms = useSendSms();
  const markAsRead = useMarkConversationAsRead();
  const markAsUnread = useMarkConversationAsUnread();

  // Fetch portals
  const { data: portals = [] } = useQuery<{ id: string; name: string }[]>({
    queryKey: ["/api/portals"],
    enabled: Boolean(activeOrgId),
  });

  // Fetch numbers
  const { data: numbers = [] } = useQuery<{ id: string; phoneNumber: string }[]>({
    queryKey: ["/api/numbers"],
    enabled: Boolean(activeOrgId),
  });

  // Auto-select first portal
  useEffect(() => {
    if (portals.length > 0 && !selectedPortal) {
      setSelectedPortal(portals[0].id);
    }
  }, [portals, selectedPortal]);

  // Fetch ALL conversations regardless of portal selection
  // Conversations are tied to phone number pairs, not portals
  // Portal info is just metadata showing which CRM the contact belongs to
  const { data: conversations = [], isLoading: conversationsLoading } = useQuery<Conversation[]>({
    queryKey: ["conversations", activeOrgId],
    queryFn: async () => {
      const response = await fetch(`/api/conversations?_t=${Date.now()}`, {
        headers: {
          'Cache-Control': 'no-cache, no-store',
          'Pragma': 'no-cache'
        }
      });
      if (!response.ok) throw new Error("Failed to fetch conversations");
      const data = await response.json();
      console.log('[Mobile Messages] Fetched conversations:', data.slice(0, 3).map((c: any) => ({ phone: c.phoneNumber, name: c.contactName, portal: c.contactPortalName })));
      return data;
    },
    enabled: Boolean(activeOrgId),
    refetchInterval: 60000,
    staleTime: 30000,
  });

  // Fetch messages for selected conversation
  const { data: messages = [], isLoading: messagesLoading } = useQuery<Message[]>({
    queryKey: ["messages", selectedConversationId, activeOrgId],
    queryFn: async () => {
      if (!selectedConversationId) return [];
      const response = await fetch(`/api/conversations/${selectedConversationId}/messages`, {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error("Failed to fetch messages");
      return response.json();
    },
    enabled: Boolean(selectedConversationId) && Boolean(activeOrgId),
    refetchInterval: selectedConversationId ? 30000 : false,
    staleTime: 15000,
  });

  // Mark conversation as read when opened
  useEffect(() => {
    if (selectedConversationId) {
      markAsRead.mutate(selectedConversationId);
    }
  }, [selectedConversationId]);

  // Load/save per-conversation drafts
  useEffect(() => {
    const draft = selectedConversationId ? (draftsRef.current[selectedConversationId] || '') : '';
    setMessageText(draft);
  }, [selectedConversationId]);

  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await queryClient.invalidateQueries({ queryKey: ["conversations"] });
    await queryClient.refetchQueries({ queryKey: ["conversations"] });
    setTimeout(() => setIsRefreshing(false), 500);
  }, [queryClient]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    
    setIsUploading(true);
    try {
      for (const file of Array.from(files)) {
        if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
          toast.error(`${file.name} is not an image or video`);
          continue;
        }
        
        if (file.size > 10 * 1024 * 1024) {
          toast.error(`${file.name} is too large. Max 10MB.`);
          continue;
        }
        
        const uploadRes = await fetch('/api/objects/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
        });
        if (!uploadRes.ok) throw new Error('Failed to get upload URL');
        const { uploadURL, objectId, objectPath } = await uploadRes.json();
        
        const putRes = await fetch(uploadURL, {
          method: 'PUT',
          headers: { 'Content-Type': file.type },
          body: file,
        });
        if (!putRes.ok) throw new Error('Failed to upload file');
        
        const aclRes = await fetch('/api/objects/acl', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ objectId }),
        });
        if (!aclRes.ok) throw new Error('Failed to set file permissions');
        
        const url = `${window.location.origin}${objectPath}`;
        const preview = URL.createObjectURL(file);
        setPendingMedia(prev => [...prev, { url, preview }]);
      }
    } catch (error) {
      console.error('Upload error:', error);
      toast.error('Failed to upload media');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };
  
  const searchContacts = useCallback((query: string) => {
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }
    
    if (!query.trim() || query.trim().length < 2) {
      setContactResults([]);
      setIsSearchingContacts(false);
      return;
    }
    
    setIsSearchingContacts(true);
    searchTimeoutRef.current = setTimeout(async () => {
      try {
        const response = await fetch(`/api/contacts/search-all?q=${encodeURIComponent(query.trim())}`, {
          credentials: 'include',
        });
        
        if (!response.ok) throw new Error('Search failed');
        
        const data = await response.json();
        const results = (Array.isArray(data) ? data : data.results || [])
          .filter((c: any) => c.properties?.phone || c.properties?.mobilephone)
          .map((c: any) => ({
            id: c.id,
            name: [c.properties?.firstname, c.properties?.lastname].filter(Boolean).join(' ') || 'Unknown',
            phone: c.properties?.mobilephone || c.properties?.phone,
            email: c.properties?.email,
            portalName: c.portalName,
            portalId: c.portalId,
          }))
          .slice(0, 10);
        
        setContactResults(results);
      } catch (err) {
        console.error('[ContactSearch] Error:', err);
        setContactResults([]);
      } finally {
        setIsSearchingContacts(false);
      }
    }, 300);
  }, []);

  const handleSelectContact = (contact: { name: string; phone: string }) => {
    setSelectedContact(contact);
    setComposePhone(contact.phone);
    setContactSearchQuery("");
    setContactResults([]);
  };

  const handleClearContact = () => {
    setSelectedContact(null);
    setComposePhone("");
    setContactSearchQuery("");
    setContactResults([]);
  };

  const toggleLike = (messageId: string) => {
    setLikedMessages(prev => {
      const next = new Set(prev);
      if (next.has(messageId)) {
        next.delete(messageId);
      } else {
        next.add(messageId);
      }
      return next;
    });
  };

  const removePendingMedia = (index: number) => {
    setPendingMedia(prev => {
      const item = prev[index];
      if (item?.preview) {
        URL.revokeObjectURL(item.preview);
      }
      return prev.filter((_, i) => i !== index);
    });
  };

  const handleSendMessage = async () => {
    if ((!messageText.trim() && pendingMedia.length === 0) || !selectedConversationId) return;

    const conversation = conversations.find(c => c.id === selectedConversationId);
    if (!conversation) return;

    const fromNumber = numbers[0]?.phoneNumber;
    if (!fromNumber) {
      toast.error("No phone number available");
      return;
    }

    try {
      const mediaUrl = pendingMedia.length > 0 ? pendingMedia.map(m => m.url) : undefined;
      await sendSms.mutateAsync({
        to: conversation.phoneNumber,
        from: fromNumber,
        message: messageText || (pendingMedia.length > 0 ? '📷' : ''),
        portalId: conversation.portalId || selectedPortal,
        mediaUrl,
      });
      setMessageText("");
      if (selectedConversationId) {
        delete draftsRef.current[selectedConversationId];
        localStorage.setItem('sms_drafts', JSON.stringify(draftsRef.current));
      }
      pendingMedia.forEach(m => URL.revokeObjectURL(m.preview));
      setPendingMedia([]);
      queryClient.invalidateQueries({ queryKey: ["messages", selectedConversationId, activeOrgId] });
      queryClient.invalidateQueries({ queryKey: ["conversations", selectedPortal, activeOrgId] });
      toast.success("Message sent");
    } catch (error) {
      toast.error("Failed to send message");
    }
  };

  const handleComposeSubmit = async () => {
    if (!composePhone.trim() || !composeMessage.trim()) return;

    const fromNumber = numbers[0]?.phoneNumber;
    if (!fromNumber) {
      toast.error("No phone number available");
      return;
    }

    try {
      await sendSms.mutateAsync({
        to: composePhone.trim(),
        from: fromNumber,
        message: composeMessage,
        portalId: selectedPortal,
      });
      
      setShowCompose(false);
      setComposePhone("");
      setComposeMessage("");
      queryClient.invalidateQueries({ queryKey: ["conversations", selectedPortal, activeOrgId] });
      toast.success("Message sent");
    } catch (error) {
      toast.error("Failed to send message");
    }
  };

  const selectedConversation = conversations.find(c => c.id === selectedConversationId);

  if (selectedConversationId && selectedConversation) {
    // Thread View - full screen overlay covering header and nav
    return (
      <div className="fixed inset-0 z-[100] flex flex-col bg-background" data-testid="page-mobile-messages-thread">
        {/* Thread Header */}
        <div className="bg-primary text-primary-foreground p-3 flex items-center gap-3 shadow-md" style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}>
          <Button
            variant="ghost"
            size="icon"
            className="h-10 w-10 rounded-full text-primary-foreground hover:bg-primary-foreground/20 shrink-0"
            onClick={() => setSelectedConversationId(null)}
            data-testid="button-back"
          >
            <ArrowLeft className="h-6 w-6" />
          </Button>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-semibold truncate text-primary-foreground">
                {selectedConversation.contactName || selectedConversation.phoneNumber}
              </h2>
              {selectedConversation.contactPortalName && portals.length > 1 && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary-foreground/20 text-primary-foreground font-medium shrink-0">
                  {selectedConversation.contactPortalName}
                </span>
              )}
            </div>
            <p className="text-xs text-primary-foreground/70">
              {selectedConversation.phoneNumber}
            </p>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messagesLoading && (
            <div className="flex items-center justify-center p-8">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
            </div>
          )}

          {messages.map((message) => {
            const isOutbound = message.direction === "outbound";
            const hasMedia = message.media && message.media.length > 0;
            const hasBody = message.body && message.body.trim().length > 0;
            const isLiked = likedMessages.has(message.id);
            
            return (
              <div
                key={message.id}
                className={`flex ${isOutbound ? 'justify-end' : 'justify-start'}`}
                data-testid={`message-${message.id}`}
              >
                <div className="relative max-w-[75%]">
                  <div
                    className={`rounded-2xl px-4 py-2 ${
                      isOutbound
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted'
                    }`}
                  >
                    {hasMedia && (
                      <div className="space-y-2 mb-2">
                        {message.media!.map((m, idx) => (
                          <AuthenticatedMedia
                            key={m.id || `media-${idx}`}
                            url={m.url}
                            contentType={m.contentType}
                            isOutbound={isOutbound}
                          />
                        ))}
                      </div>
                    )}
                    {hasBody && (
                      <p className="text-sm whitespace-pre-wrap break-words">{message.body}</p>
                    )}
                    {!hasBody && !hasMedia && (
                      <p className="text-sm italic text-muted-foreground">(Empty message)</p>
                    )}
                    <p className={`text-xs mt-1 ${isOutbound ? 'text-primary-foreground/70' : 'text-muted-foreground'}`}>
                      {format(new Date(message.timestamp), 'h:mm a')}
                    </p>
                  </div>
                  {!isOutbound && (
                    <button
                      onClick={() => toggleLike(message.id)}
                      className={`absolute -bottom-2 ${isOutbound ? '-left-2' : '-right-2'} p-1 rounded-full border bg-background shadow-sm transition-all ${
                        isLiked ? 'text-red-500 border-red-200 scale-110' : 'text-muted-foreground border-muted hover:text-red-400'
                      }`}
                      data-testid={`button-like-${message.id}`}
                    >
                      <Heart className={`h-3.5 w-3.5 ${isLiked ? 'fill-current' : ''}`} />
                    </button>
                  )}
                  {isLiked && (
                    <div className={`absolute -bottom-1 ${isOutbound ? '-left-1' : '-right-1'} text-xs`}>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <div ref={messagesEndRef} />
        </div>

        {/* Message Input */}
        <div className="bg-background border-t p-4" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)' }}>
          {pendingMedia.length > 0 && (
            <div className="flex gap-2 mb-2 overflow-x-auto pb-2">
              {pendingMedia.map((media, index) => (
                <div key={index} className="relative flex-shrink-0">
                  <img 
                    src={media.preview} 
                    alt="Pending" 
                    className="w-16 h-16 object-cover rounded-lg border"
                  />
                  <button
                    onClick={() => removePendingMedia(index)}
                    className="absolute -top-2 -right-2 bg-destructive text-destructive-foreground rounded-full p-0.5"
                    data-testid={`button-remove-media-${index}`}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="flex gap-2 items-end">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*"
              multiple
              onChange={handleFileUpload}
              className="hidden"
              data-testid="input-file"
            />
            <Button
              variant="outline"
              size="icon"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading || sendSms.isPending}
              data-testid="button-attach"
            >
              {isUploading ? (
                <div className="animate-spin rounded-full h-5 w-5 border-2 border-current border-t-transparent" />
              ) : (
                <Plus className="h-5 w-5" />
              )}
            </Button>
            <Textarea
              placeholder={sendSms.isPending ? "Sending..." : "Type a message..."}
              value={messageText}
              onChange={(e) => {
                setMessageText(e.target.value);
                if (selectedConversationId) {
                  draftsRef.current[selectedConversationId] = e.target.value;
                  localStorage.setItem('sms_drafts', JSON.stringify(draftsRef.current));
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !sendSms.isPending) {
                  e.preventDefault();
                  handleSendMessage();
                }
              }}
              disabled={sendSms.isPending}
              className="min-h-[44px] max-h-[120px] resize-none flex-1 flex-shrink-0 text-[16px]"
              style={{ fontSize: '16px' }}
              data-testid="textarea-message"
            />
            <Button
              size="lg"
              onClick={handleSendMessage}
              disabled={(!messageText.trim() && pendingMedia.length === 0) || sendSms.isPending}
              data-testid="button-send"
            >
              {sendSms.isPending ? (
                <div className="animate-spin rounded-full h-5 w-5 border-2 border-current border-t-transparent" />
              ) : (
                <Send className="h-5 w-5" />
              )}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // Conversations List View
  return (
    <div className="flex flex-col h-full bg-background" data-testid="page-mobile-messages">
      {/* Header */}
      <div className="p-4 border-b space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-semibold">Messages</h2>
            <p className="text-sm text-muted-foreground">SMS conversations</p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleRefresh}
            disabled={isRefreshing}
            data-testid="button-refresh-messages"
          >
            <RefreshCw className={`h-5 w-5 ${isRefreshing ? 'animate-spin' : ''}`} />
          </Button>
        </div>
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

      {/* Conversations List */}
      <div className="flex-1 overflow-y-auto">
        {conversationsLoading && (
          <div className="flex items-center justify-center p-8">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
          </div>
        )}

        {!conversationsLoading && conversations.length === 0 && (
          <div className="flex flex-col items-center justify-center p-8 text-center">
            <MessageSquare className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium mb-2">No conversations</h3>
            <p className="text-sm text-muted-foreground">
              Your SMS conversations will appear here
            </p>
          </div>
        )}

        <div className="divide-y">
          {conversations
            .filter((conversation) => {
              if (!conversationSearch.trim()) return true;
              const search = conversationSearch.toLowerCase();
              return (
                (conversation.contactName?.toLowerCase().includes(search)) ||
                (conversation.phoneNumber?.includes(search)) ||
                (conversation.lastMessagePreview?.toLowerCase().includes(search))
              );
            })
            .map((conversation) => (
            <Card
              key={conversation.id}
              className="rounded-none border-0 border-b hover:bg-accent transition-colors cursor-pointer"
              onClick={() => setSelectedConversationId(conversation.id)}
              data-testid={`conversation-${conversation.id}`}
            >
              <div className="p-4">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    {conversation.contactName && conversation.hubspotUrl ? (
                      <a 
                        href={conversation.hubspotUrl} 
                        target="_blank" 
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="font-medium text-base text-blue-600 hover:text-blue-800 hover:underline"
                      >
                        {conversation.contactName}
                      </a>
                    ) : (
                      <h3 className="font-medium text-base">
                        {conversation.contactName || conversation.phoneNumber}
                      </h3>
                    )}
                    {conversation.contactPortalName && portals.length > 1 && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium">
                        {conversation.contactPortalName}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0 text-muted-foreground hover:text-blue-600"
                      onClick={(e) => {
                        e.stopPropagation();
                        markAsUnread.mutate(conversation.id);
                        toast.success('Marked as unread');
                      }}
                      title="Mark as unread"
                      data-testid={`button-unread-${conversation.id}`}
                    >
                      <MailOpen className="w-3.5 h-3.5" />
                    </Button>
                    <span className="text-xs text-muted-foreground">
                      {format(new Date(conversation.lastMessageAt), 'MMM d')}
                    </span>
                  </div>
                </div>
                {(conversation.lastMessagePreview || conversation.lastMessageBody) && (
                  <p className="text-sm text-muted-foreground truncate">
                    {conversation.lastMessagePreview || conversation.lastMessageBody}
                  </p>
                )}
                {conversation.unreadCount > 0 && (
                  <div className="mt-2">
                    <span className="inline-flex items-center justify-center w-6 h-6 text-xs font-medium bg-primary text-primary-foreground rounded-full">
                      {conversation.unreadCount}
                    </span>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      </div>

      {/* Floating Compose Button */}
      <Button
        size="lg"
        className="fixed bottom-24 right-4 h-14 w-14 rounded-full shadow-lg z-20"
        onClick={() => setShowCompose(true)}
        data-testid="button-compose-new"
      >
        <Plus className="h-6 w-6" />
      </Button>

      {/* Compose New Message Sheet */}
      {showCompose && (
        <div className="fixed inset-0 z-[60] bg-background flex flex-col" data-testid="compose-sheet">
          {/* Header */}
          <div className="p-4 border-b flex items-center gap-3 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setShowCompose(false);
                setComposePhone("");
                setComposeMessage("");
                setSelectedContact(null);
                setContactSearchQuery("");
                setContactResults([]);
              }}
              data-testid="button-close-compose"
            >
              <X className="h-5 w-5" />
            </Button>
            <h2 className="font-semibold text-lg">New Message</h2>
          </div>

          {/* Form - scrollable to ensure visibility when keyboard is open */}
          <div className="flex-1 p-4 space-y-4 overflow-y-auto">
            <div>
              <label className="text-sm font-medium mb-2 block">To</label>
              {selectedContact ? (
                <div className="flex items-center gap-2 p-3 rounded-xl border bg-muted/50">
                  <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
                    <User className="h-4 w-4 text-primary" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{selectedContact.name}</p>
                    <p className="text-xs text-muted-foreground">{selectedContact.phone}</p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleClearContact}
                    className="h-8 w-8 p-0"
                    data-testid="button-clear-contact"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <div className="relative">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Search contacts or enter number..."
                      value={contactSearchQuery || composePhone}
                      onChange={(e) => {
                        const val = e.target.value;
                        const isPhoneChar = /^[\d\s\+\-\(\)]+$/.test(val);
                        if (isPhoneChar || val === '') {
                          setComposePhone(val);
                          setContactSearchQuery("");
                          setContactResults([]);
                          if (searchTimeoutRef.current) {
                            clearTimeout(searchTimeoutRef.current);
                            searchTimeoutRef.current = null;
                          }
                          setIsSearchingContacts(false);
                        } else {
                          setContactSearchQuery(val);
                          setComposePhone("");
                          searchContacts(val);
                        }
                      }}
                      className="pl-9"
                      data-testid="input-compose-contact-search"
                    />
                  </div>
                  {isSearchingContacts && (
                    <div className="absolute top-full left-0 right-0 mt-1 p-3 bg-background border rounded-xl shadow-lg z-10">
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <div className="animate-spin rounded-full h-4 w-4 border-2 border-primary border-t-transparent" />
                        Searching contacts...
                      </div>
                    </div>
                  )}
                  {!isSearchingContacts && contactResults.length > 0 && (
                    <div className="absolute top-full left-0 right-0 mt-1 bg-background border rounded-xl shadow-lg z-10 max-h-60 overflow-y-auto">
                      {contactResults.map((contact) => (
                        <button
                          key={contact.id}
                          onClick={() => handleSelectContact(contact)}
                          className="w-full flex items-center gap-3 p-3 hover:bg-muted/50 transition-colors text-left first:rounded-t-xl last:rounded-b-xl"
                          data-testid={`contact-result-${contact.id}`}
                        >
                          <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                            <User className="h-4 w-4 text-primary" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-medium truncate">{contact.name}</p>
                              {contact.portalName && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap flex-shrink-0">
                                  {contact.portalName}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground">{contact.phone}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div>
              <label className="text-sm font-medium mb-2 block">Message</label>
              <Textarea
                placeholder="Type your message..."
                value={composeMessage}
                onChange={(e) => setComposeMessage(e.target.value)}
                className="min-h-[120px] text-[16px]"
                style={{ fontSize: '16px' }}
                data-testid="textarea-compose-message"
              />
            </div>
          </div>

          {/* Send Button - sticky at bottom, above keyboard */}
          <div className="p-4 border-t shrink-0 bg-background" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
            <Button
              className="w-full"
              size="lg"
              onClick={handleComposeSubmit}
              disabled={!composePhone.trim() || !composeMessage.trim() || sendSms.isPending}
              data-testid="button-send-compose"
            >
              {sendSms.isPending ? (
                <div className="animate-spin rounded-full h-5 w-5 border-2 border-current border-t-transparent mr-2" />
              ) : (
                <Send className="h-5 w-5 mr-2" />
              )}
              Send Message
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
