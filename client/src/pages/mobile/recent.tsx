import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PhoneIncoming, PhoneOutgoing, PhoneMissed, Phone } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { format } from "date-fns";
import { useMakeCall } from "@/lib/api";
import { toast } from "sonner";
import { useMemo } from "react";

type CallEvent = {
  id: string;
  direction: string;
  fromNumber: string;
  toNumber: string;
  status: string;
  timestamp: string;
  durationSeconds?: number;
};

type Conversation = {
  phoneNumber: string;
  contactName?: string;
};

export default function MobileRecent() {
  const { activeOrgId } = useAuth();
  const makeCall = useMakeCall();

  // Fetch call history
  const { data: calls = [], isLoading } = useQuery<CallEvent[]>({
    queryKey: ["/api/calls"],
    enabled: Boolean(activeOrgId),
  });

  // Fetch conversations to get contact names
  const { data: conversations = [] } = useQuery<Conversation[]>({
    queryKey: ["/api/conversations"],
    enabled: Boolean(activeOrgId),
  });

  // Build phone-to-name lookup map
  const contactNameMap = useMemo(() => {
    const map = new Map<string, string>();
    conversations.forEach(conv => {
      if (conv.contactName && conv.phoneNumber) {
        const normalized = conv.phoneNumber.replace(/\D/g, '');
        map.set(normalized, conv.contactName);
        map.set(conv.phoneNumber, conv.contactName);
      }
    });
    return map;
  }, [conversations]);

  // Fetch numbers for redialing
  const { data: numbers = [] } = useQuery<{ id: string; phoneNumber: string }[]>({
    queryKey: ["/api/numbers"],
    enabled: Boolean(activeOrgId),
  });

  const getCallIcon = (call: CallEvent) => {
    if (call.direction === "inbound") {
      if (call.status === "completed") {
        return <PhoneIncoming className="h-5 w-5 text-green-600" />;
      }
      return <PhoneMissed className="h-5 w-5 text-red-600" />;
    }
    return <PhoneOutgoing className="h-5 w-5 text-blue-600" />;
  };

  const getCallLabel = (call: CallEvent) => {
    if (call.direction === "inbound") {
      return call.status === "completed" ? "Incoming" : "Missed";
    }
    return "Outgoing";
  };

  const getDisplayNumber = (call: CallEvent) => {
    return call.direction === "inbound" ? call.fromNumber : call.toNumber;
  };

  const getDisplayName = (call: CallEvent) => {
    const phoneNumber = getDisplayNumber(call);
    const normalized = phoneNumber.replace(/\D/g, '');
    return contactNameMap.get(normalized) || contactNameMap.get(phoneNumber) || phoneNumber;
  };

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const handleCall = async (number: string) => {
    const fromNumber = numbers[0]?.phoneNumber;
    if (!fromNumber) {
      toast.error("No phone number available");
      return;
    }

    try {
      await makeCall.mutateAsync({
        to: number,
        from: fromNumber,
      });
      toast.success(`Calling ${number}`);
    } catch (error) {
      toast.error("Failed to make call");
    }
  };

  return (
    <div className="flex flex-col h-full bg-background" data-testid="page-mobile-recent">
      {/* Header */}
      <div className="p-4 border-b">
        <h2 className="text-xl font-semibold">Call History</h2>
        <p className="text-sm text-muted-foreground">Tap a call to dial back</p>
      </div>

      {/* Call List */}
      <div className="flex-1 overflow-y-auto">
        {isLoading && (
          <div className="flex items-center justify-center p-8">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
          </div>
        )}

        {!isLoading && calls.length === 0 && (
          <div className="flex flex-col items-center justify-center p-8 text-center">
            <Phone className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium mb-2">No call history</h3>
            <p className="text-sm text-muted-foreground">
              Your recent calls will appear here
            </p>
          </div>
        )}

        <div className="divide-y">
          {calls.map((call) => (
            <Card
              key={call.id}
              className="rounded-none border-0 border-b hover:bg-accent transition-colors cursor-pointer"
              onClick={() => handleCall(getDisplayNumber(call))}
              data-testid={`call-${call.id}`}
            >
              <div className="p-4">
                <div className="flex items-center gap-3">
                  <div>
                    {getCallIcon(call)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <h3 className="font-medium text-base truncate">
                        {getDisplayName(call)}
                      </h3>
                      <span className="text-xs text-muted-foreground whitespace-nowrap ml-2">
                        {format(new Date(call.timestamp), 'MMM d, h:mm a')}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <span>{getCallLabel(call)}</span>
                      {getDisplayName(call) !== getDisplayNumber(call) && (
                        <>
                          <span>•</span>
                          <span>{getDisplayNumber(call)}</span>
                        </>
                      )}
                      {call.durationSeconds !== undefined && call.durationSeconds > 0 && (
                        <>
                          <span>•</span>
                          <span>{formatDuration(call.durationSeconds)}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <Button
                    size="icon"
                    variant="default"
                    className="shrink-0 h-10 w-10 rounded-full bg-green-600 hover:bg-green-700"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCall(getDisplayNumber(call));
                    }}
                    disabled={makeCall.isPending}
                    data-testid={`button-call-${call.id}`}
                  >
                    <Phone className="h-5 w-5 text-white" />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
