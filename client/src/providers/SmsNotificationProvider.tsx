import { createContext, useContext, useState, useEffect, useRef, useCallback, ReactNode } from "react";
import { useAuth } from "@/providers/AuthProvider";
import { usePortals, useNumberAssignments } from "@/lib/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useLocation } from "wouter";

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

interface SmsMessage {
  id: string;
  conversationId: string;
  direction: 'inbound' | 'outbound';
  body: string;
  fromNumber: string;
  toNumber: string;
  timestamp: string;
  status: string;
}

interface SmsConversation {
  id: string;
  contactPhone: string;
  portalId: string;
  contactName?: string;
  lastMessage?: string;
  lastMessageTime?: string;
  unreadCount?: number;
}

interface NewSmsNotification {
  id: string;
  message: SmsMessage;
  conversation: SmsConversation;
  contact: HubSpotContact | null;
  timestamp: Date;
  dismissed: boolean;
}

interface SmsNotificationContextType {
  notifications: NewSmsNotification[];
  hasUnread: boolean;
  unreadCount: number;
  floatingChatOpen: boolean;
  floatingChatConversationId: string | null;
  dismissNotification: (id: string) => void;
  dismissAllNotifications: () => void;
  openFloatingChat: (conversationId: string) => void;
  closeFloatingChat: () => void;
  sendFloatingMessage: (text: string) => Promise<void>;
  floatingMessages: SmsMessage[];
  floatingConversation: SmsConversation | null;
  floatingContact: HubSpotContact | null;
}

const SmsNotificationContext = createContext<SmsNotificationContextType | null>(null);

export function useSmsNotification() {
  const context = useContext(SmsNotificationContext);
  if (!context) {
    throw new Error("useSmsNotification must be used within a SmsNotificationProvider");
  }
  return context;
}

export function SmsNotificationProvider({ children }: { children: ReactNode }) {
  const [notifications, setNotifications] = useState<NewSmsNotification[]>([]);
  const [floatingChatOpen, setFloatingChatOpen] = useState(false);
  const [floatingChatConversationId, setFloatingChatConversationId] = useState<string | null>(null);
  const [floatingContact, setFloatingContact] = useState<HubSpotContact | null>(null);
  const [floatingConversation, setFloatingConversation] = useState<SmsConversation | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  const lastSeenMessageIds = useRef<Set<string>>(new Set());
  const initializedForPortal = useRef<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();

  const { activeOrgId, isAuthenticated, memberships } = useAuth();
  const { data: portals } = usePortals(activeOrgId);
  const { data: numbers } = useNumberAssignments(activeOrgId);

  const currentMembership = memberships.find(m => m.organizationId === activeOrgId);
  const userPhoneNumbers = currentMembership?.role === 'salesperson'
    ? (numbers?.filter((n: any) => !n.isTeamNumber && n.membershipId === currentMembership?.id)
        .map((n: any) => n.phoneNumber) || [])
    : [];

  const selectedPortal = portals?.find((p: any) => p.organizationId === activeOrgId);

  useEffect(() => {
    if (selectedPortal?.id !== initializedForPortal.current) {
      lastSeenMessageIds.current.clear();
      setNotifications([]);
      initializedForPortal.current = selectedPortal?.id || null;
    }
  }, [selectedPortal?.id]);

  const { data: conversations = [] } = useQuery({
    queryKey: ["sms-notifications-conversations", selectedPortal?.id, activeOrgId],
    queryFn: async () => {
      if (!selectedPortal?.id) return [];
      const response = await fetch(`/api/conversations?portalId=${selectedPortal.id}`, {
        cache: 'no-store'
      });
      if (!response.ok) return [];
      return response.json();
    },
    enabled: Boolean(selectedPortal?.id) && Boolean(activeOrgId) && isAuthenticated,
    refetchInterval: 60000,
    staleTime: 30000,
  });

  const { data: floatingMessages = [] } = useQuery({
    queryKey: ["floating-messages", floatingChatConversationId],
    queryFn: async () => {
      if (!floatingChatConversationId) return [];
      const response = await fetch(`/api/conversations/${floatingChatConversationId}/messages`, {
        cache: 'no-store'
      });
      if (!response.ok) return [];
      const data = await response.json();
      return data.sort((a: SmsMessage, b: SmsMessage) => 
        new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      );
    },
    enabled: Boolean(floatingChatConversationId) && floatingChatOpen,
    refetchInterval: 10000,
    staleTime: 5000,
  });

  const playNotificationSound = useCallback(() => {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.frequency.value = 880;
      gain.gain.value = 0.1;
      oscillator.start();
      setTimeout(() => {
        oscillator.stop();
        ctx.close();
      }, 200);
    } catch (e) {
      console.log('Audio not available');
    }
  }, []);

  const showBrowserNotification = useCallback((title: string, body: string) => {
    if ("Notification" in window && Notification.permission === "granted") {
      const notification = new Notification(title, {
        body,
        icon: "/favicon.ico",
        tag: "incoming-sms",
      });
      notification.onclick = () => {
        window.focus();
        notification.close();
      };
    }
  }, []);

  useEffect(() => {
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }
  }, []);

  // WebSocket connection for real-time SMS notifications
  const handleWsSmsNotification = useCallback((data: any) => {
    console.log('[SMS WebSocket] Received notification:', data);
    
    // Invalidate queries to refresh conversations list (desktop + mobile)
    queryClient.invalidateQueries({ queryKey: ['/api/conversations'] });
    queryClient.invalidateQueries({ queryKey: ['sms-notifications-conversations'] });
    queryClient.invalidateQueries({ queryKey: ['conversations'] });
    queryClient.invalidateQueries({ queryKey: ['messages'] });
    
    const contactName = data.contactName || data.fromNumber;
    const bodyPreview = data.body?.length > 50 ? data.body.substring(0, 50) + '...' : data.body;
    
    // Show browser notification
    showBrowserNotification(`New SMS from ${contactName}`, bodyPreview);
    
    // Play sound
    playNotificationSound();
    
    // Show toast with action
    toast.info(`New SMS from ${contactName}`, {
      description: bodyPreview,
      action: {
        label: "View",
        onClick: () => {
          if (data.conversationId) {
            setLocation(`/sms?conversation=${data.conversationId}`);
          } else {
            setLocation('/sms');
          }
        },
      },
      duration: 10000,
    });
  }, [queryClient, showBrowserNotification, playNotificationSound, setLocation]);

  const connectWebSocket = useCallback(async () => {
    if (!activeOrgId || !isAuthenticated) return;
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    // First, get an auth token from the API
    let authToken: string;
    try {
      const tokenResponse = await fetch('/api/ws/auth-token', {
        method: 'POST',
        credentials: 'include',
      });
      if (!tokenResponse.ok) {
        console.error('[SMS WebSocket] Failed to get auth token:', tokenResponse.status);
        return;
      }
      const tokenData = await tokenResponse.json();
      authToken = tokenData.token;
    } catch (error) {
      console.error('[SMS WebSocket] Error fetching auth token:', error);
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/notifications`;
    
    console.log('[SMS WebSocket] Connecting:', wsUrl);
    
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      console.log('[SMS WebSocket] Connected, sending auth token...');
      // Send auth token to authenticate the WebSocket connection
      ws.send(JSON.stringify({ type: 'authenticate', token: authToken }));
    };

    ws.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        if (message.type === 'sms_received') {
          handleWsSmsNotification(message.data);
        } else if (message.type === 'connected') {
          console.log('[SMS WebSocket] Server confirmed authentication');
          setWsConnected(true);
        } else if (message.type === 'ready') {
          console.log('[SMS WebSocket] Server ready for auth');
        } else if (message.type === 'error') {
          console.error('[SMS WebSocket] Server error:', message.message);
        }
      } catch (error) {
        console.error('[SMS WebSocket] Error parsing message:', error);
      }
    };

    ws.onclose = (event) => {
      console.log('[SMS WebSocket] Disconnected:', event.code, event.reason);
      setWsConnected(false);
      wsRef.current = null;
      
      if (event.code !== 4001 && isAuthenticated && activeOrgId) {
        reconnectTimeoutRef.current = setTimeout(() => {
          connectWebSocket();
        }, 3000);
      }
    };

    ws.onerror = (error) => {
      console.error('[SMS WebSocket] Error:', error);
    };
  }, [activeOrgId, isAuthenticated, handleWsSmsNotification]);

  useEffect(() => {
    if (isAuthenticated && activeOrgId) {
      connectWebSocket();
    }

    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [isAuthenticated, activeOrgId, connectWebSocket]);

  useEffect(() => {
    if (!conversations || conversations.length === 0) return;

    const isFirstLoad = lastSeenMessageIds.current.size === 0;
    
    conversations.forEach(async (conv: any) => {
      if (!conv.lastMessageTime) return;
      
      const messageKey = `${conv.id}-${conv.lastMessageTime}`;
      
      if (lastSeenMessageIds.current.has(messageKey)) return;
      
      lastSeenMessageIds.current.add(messageKey);
      
      if (isFirstLoad) return;
      
      if (conv.lastMessageDirection !== 'inbound') return;
      
      let contact: HubSpotContact | null = null;
      if (selectedPortal?.id && conv.contactPhone) {
        try {
          const response = await fetch(`/api/portals/${selectedPortal.id}/contacts/by-phone/${encodeURIComponent(conv.contactPhone)}`);
          if (response.ok) {
            contact = await response.json();
          }
        } catch (e) {
          console.error('Failed to fetch contact for SMS notification');
        }
      }

      const notification: NewSmsNotification = {
        id: messageKey,
        message: {
          id: messageKey,
          conversationId: conv.id,
          direction: 'inbound',
          body: conv.lastMessage || '',
          fromNumber: conv.contactPhone,
          toNumber: conv.twilioNumber || '',
          timestamp: conv.lastMessageTime,
          status: 'received',
        },
        conversation: conv,
        contact,
        timestamp: new Date(),
        dismissed: false,
      };

      setNotifications(prev => [notification, ...prev.slice(0, 9)]);
      playNotificationSound();
      
      const contactName = contact?.properties?.firstname 
        ? `${contact.properties.firstname} ${contact.properties.lastname || ''}`.trim()
        : conv.contactPhone;
      showBrowserNotification("New SMS", `${contactName}: ${conv.lastMessage?.substring(0, 50)}...`);
      toast.info(`New SMS from ${contactName}`, { duration: 10000 });
    });
  }, [conversations, selectedPortal?.id, playNotificationSound, showBrowserNotification]);

  const dismissNotification = useCallback((id: string) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
  }, []);

  const dismissAllNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  const openFloatingChat = useCallback(async (conversationId: string) => {
    const conv = conversations.find((c: any) => c.id === conversationId);
    if (conv) {
      setFloatingConversation(conv);
      
      if (selectedPortal?.id && conv.contactPhone) {
        try {
          const response = await fetch(`/api/portals/${selectedPortal.id}/contacts/by-phone/${encodeURIComponent(conv.contactPhone)}`);
          if (response.ok) {
            const contact = await response.json();
            setFloatingContact(contact);
          }
        } catch (e) {
          setFloatingContact(null);
        }
      }
    }
    
    setFloatingChatConversationId(conversationId);
    setFloatingChatOpen(true);
    
    const notificationToRemove = notifications.find(n => n.conversation.id === conversationId);
    if (notificationToRemove) {
      dismissNotification(notificationToRemove.id);
    }
  }, [conversations, selectedPortal?.id, notifications, dismissNotification]);

  const closeFloatingChat = useCallback(() => {
    setFloatingChatOpen(false);
    setFloatingChatConversationId(null);
    setFloatingContact(null);
    setFloatingConversation(null);
  }, []);

  const sendFloatingMessage = useCallback(async (text: string) => {
    if (!floatingConversation || !text.trim()) return;
    
    try {
      const response = await fetch(`/api/conversations/${floatingConversation.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: text }),
      });
      
      if (!response.ok) throw new Error('Failed to send message');
      
      queryClient.invalidateQueries({ queryKey: ["floating-messages", floatingChatConversationId] });
      queryClient.invalidateQueries({ queryKey: ["sms-notifications-conversations"] });
    } catch (error) {
      toast.error('Failed to send message');
    }
  }, [floatingConversation, floatingChatConversationId, queryClient]);

  const hasUnread = notifications.length > 0;
  const unreadCount = notifications.length;

  const value: SmsNotificationContextType = {
    notifications,
    hasUnread,
    unreadCount,
    floatingChatOpen,
    floatingChatConversationId,
    dismissNotification,
    dismissAllNotifications,
    openFloatingChat,
    closeFloatingChat,
    sendFloatingMessage,
    floatingMessages,
    floatingConversation,
    floatingContact,
  };

  return (
    <SmsNotificationContext.Provider value={value}>
      {children}
    </SmsNotificationContext.Provider>
  );
}
