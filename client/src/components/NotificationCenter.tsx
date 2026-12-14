import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Bell, PhoneMissed, MessageSquare, X, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useNotifications } from "@/providers/NotificationProvider";
import { useAuth } from "@/providers/AuthProvider";
import { formatDistanceToNow } from "date-fns";

interface CallEvent {
  id: string;
  callSid: string;
  from: string;
  to: string;
  direction: string;
  status: string;
  duration: number;
  createdAt: string;
  contactName?: string;
}

interface Conversation {
  id: string;
  phoneNumber: string;
  contactName: string | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
}

export function NotificationCenter() {
  const [open, setOpen] = useState(false);
  const [, setLocation] = useLocation();
  const { counts, refetch } = useNotifications();
  const { activeOrgId } = useAuth();
  const totalCount = counts.missedCalls + counts.unreadSms;

  const { data: missedCalls = [] } = useQuery<CallEvent[]>({
    queryKey: ["/api/calls", "missed", activeOrgId],
    queryFn: async () => {
      const response = await fetch("/api/calls?limit=50");
      if (!response.ok) return [];
      const calls = await response.json();
      const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      return calls.filter(
        (call: CallEvent) =>
          call.direction === "inbound" &&
          ["no-answer", "busy", "canceled"].includes(call.status) &&
          new Date(call.createdAt) > oneDayAgo
      );
    },
    enabled: open && Boolean(activeOrgId),
    staleTime: 30000,
  });

  const { data: unreadConversations = [] } = useQuery<Conversation[]>({
    queryKey: ["/api/conversations", "unread", activeOrgId],
    queryFn: async () => {
      const response = await fetch("/api/conversations");
      if (!response.ok) return [];
      const convs = await response.json();
      return convs.filter((conv: Conversation) => conv.unreadCount > 0);
    },
    enabled: open && Boolean(activeOrgId),
    staleTime: 30000,
  });

  const formatTimestamp = (timestamp: string) => {
    try {
      const date = new Date(timestamp);
      if (isNaN(date.getTime())) return "Unknown";
      return formatDistanceToNow(date, { addSuffix: true });
    } catch {
      return "Unknown";
    }
  };

  const handleCallClick = (call: CallEvent) => {
    setOpen(false);
    setLocation(`/softphone?call=${encodeURIComponent(call.from)}`);
  };

  const handleSmsClick = (conv: Conversation) => {
    setOpen(false);
    setLocation(`/sms?phone=${encodeURIComponent(conv.phoneNumber)}`);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative h-8 w-8 rounded-lg hover:bg-white/10"
          data-testid="notification-center-trigger"
          aria-label={`Notifications${totalCount > 0 ? `, ${totalCount} unread` : ""}`}
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          <Bell className="h-4 w-4 text-white/70" />
          {totalCount > 0 && (
            <span 
              className="absolute -top-0.5 -right-0.5 flex items-center justify-center min-w-[16px] h-4 px-1 text-[10px] font-bold text-white bg-red-500 rounded-full animate-pulse"
              aria-hidden="true"
            >
              {totalCount > 99 ? "99+" : totalCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-80 p-0"
        align="start"
        sideOffset={8}
      >
        <div className="flex items-center justify-between p-3 border-b">
          <h3 className="font-semibold text-sm">Notifications</h3>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={() => setOpen(false)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <Tabs defaultValue="calls" className="w-full">
          <TabsList className="w-full grid grid-cols-2 h-9 rounded-none border-b bg-transparent">
            <TabsTrigger
              value="calls"
              className="relative rounded-none data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-primary"
              data-testid="notification-tab-calls"
            >
              <PhoneMissed className="w-4 h-4 mr-1.5" />
              Missed
              {counts.missedCalls > 0 && (
                <span className="ml-1.5 px-1.5 py-0.5 text-[10px] bg-red-100 text-red-600 rounded-full font-medium">
                  {counts.missedCalls}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger
              value="sms"
              className="relative rounded-none data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-primary"
              data-testid="notification-tab-sms"
            >
              <MessageSquare className="w-4 h-4 mr-1.5" />
              Messages
              {counts.unreadSms > 0 && (
                <span className="ml-1.5 px-1.5 py-0.5 text-[10px] bg-red-100 text-red-600 rounded-full font-medium">
                  {counts.unreadSms}
                </span>
              )}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="calls" className="mt-0">
            <ScrollArea className="h-64">
              {missedCalls.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
                  <PhoneMissed className="h-8 w-8 mb-2 opacity-50" />
                  <p className="text-sm">No missed calls</p>
                </div>
              ) : (
                <div className="divide-y">
                  {missedCalls.slice(0, 10).map((call) => (
                    <button
                      key={call.id}
                      onClick={() => handleCallClick(call)}
                      className="w-full p-3 text-left hover:bg-muted/50 transition-colors"
                      data-testid={`notification-call-${call.id}`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="p-1.5 rounded-full bg-red-100">
                          <PhoneMissed className="w-4 h-4 text-red-600" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-sm truncate">{call.contactName || call.from}</p>
                          <div className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5">
                            <Clock className="w-3 h-3" />
                            <span>{formatTimestamp(call.createdAt)}</span>
                          </div>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </ScrollArea>
            <div className="p-2 border-t">
              <Button
                variant="ghost"
                className="w-full h-8 text-xs"
                onClick={() => {
                  setOpen(false);
                  setLocation("/call-history?filter=missed");
                }}
                data-testid="view-all-missed-calls"
              >
                View All Missed Calls
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="sms" className="mt-0">
            <ScrollArea className="h-64">
              {unreadConversations.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
                  <MessageSquare className="h-8 w-8 mb-2 opacity-50" />
                  <p className="text-sm">No unread messages</p>
                </div>
              ) : (
                <div className="divide-y">
                  {unreadConversations.slice(0, 10).map((conv) => (
                    <button
                      key={conv.id}
                      onClick={() => handleSmsClick(conv)}
                      className="w-full p-3 text-left hover:bg-muted/50 transition-colors"
                      data-testid={`notification-sms-${conv.id}`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="p-1.5 rounded-full bg-blue-100">
                          <MessageSquare className="w-4 h-4 text-blue-600" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between">
                            <p className="font-medium text-sm truncate">
                              {conv.contactName || conv.phoneNumber}
                            </p>
                            <span className="flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-bold text-white bg-blue-500 rounded-full">
                              {conv.unreadCount}
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground truncate mt-0.5">
                            {conv.lastMessage || "No messages"}
                          </p>
                          {conv.lastMessageAt && (
                            <div className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5">
                              <Clock className="w-3 h-3" />
                              <span>{formatTimestamp(conv.lastMessageAt)}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </ScrollArea>
            <div className="p-2 border-t">
              <Button
                variant="ghost"
                className="w-full h-8 text-xs"
                onClick={() => {
                  setOpen(false);
                  setLocation("/sms");
                }}
                data-testid="view-all-messages"
              >
                View All Messages
              </Button>
            </div>
          </TabsContent>
        </Tabs>
      </PopoverContent>
    </Popover>
  );
}
