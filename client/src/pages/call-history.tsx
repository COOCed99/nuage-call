import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { History, PhoneIncoming, PhoneOutgoing, PhoneMissed, Clock, Phone } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { useNotifications } from "@/providers/NotificationProvider";
import { formatDistanceToNow } from "date-fns";
import { useEffect, useRef, useState, useMemo } from "react";

interface CallEvent {
  id: string;
  callSid: string;
  from: string;
  to: string;
  direction: string;
  status: string;
  duration: number;
  recordingUrl?: string;
  createdAt: string;
  contactName?: string;
  contactCompany?: string;
  hubspotContactId?: string;
}

type FilterType = "all" | "missed" | "inbound" | "outbound";

export default function CallHistoryPage() {
  const { activeOrgId } = useAuth();
  const queryClient = useQueryClient();
  const lastOrgIdRef = useRef<string | null>(null);
  const [, setLocation] = useLocation();
  const [filter, setFilter] = useState<FilterType>("all");
  const { counts } = useNotifications();

  useEffect(() => {
    if (lastOrgIdRef.current !== activeOrgId) {
      queryClient.invalidateQueries({ queryKey: ["/api/calls"] });
      lastOrgIdRef.current = activeOrgId;
    }
  }, [activeOrgId, queryClient]);

  const { data: calls = [], isLoading } = useQuery<CallEvent[]>({
    queryKey: ["/api/calls", activeOrgId],
    queryFn: async () => {
      const response = await fetch("/api/calls");
      if (!response.ok) throw new Error("Failed to fetch calls");
      // The API returns call_events rows: timestamp / fromNumber / toNumber.
      const rows: any[] = await response.json();
      return rows.map((c) => ({
        ...c,
        from: c.from ?? c.fromNumber,
        to: c.to ?? c.toNumber,
        createdAt: c.createdAt ?? c.timestamp,
        duration: c.durationSeconds ?? c.duration ?? 0,
      }));
    },
    enabled: Boolean(activeOrgId),
    refetchInterval: 10000,
  });

  const filteredCalls = useMemo(() => {
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    
    return calls.filter((call) => {
      switch (filter) {
        case "missed":
          return (
            call.direction === "inbound" &&
            ["no-answer", "busy", "canceled"].includes(call.status) &&
            new Date(call.createdAt) > oneDayAgo
          );
        case "inbound":
          return call.direction === "inbound";
        case "outbound":
          return call.direction === "outbound";
        default:
          return true;
      }
    });
  }, [calls, filter]);

  const missedCount = useMemo(() => {
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    return calls.filter(
      (call) =>
        call.direction === "inbound" &&
        ["no-answer", "busy", "canceled"].includes(call.status) &&
        new Date(call.createdAt) > oneDayAgo
    ).length;
  }, [calls]);

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "completed":
        return "text-green-600 bg-green-50";
      case "busy":
      case "no-answer":
        return "text-yellow-600 bg-yellow-50";
      case "failed":
      case "canceled":
        return "text-red-600 bg-red-50";
      default:
        return "text-gray-600 bg-gray-50";
    }
  };

  const formatTimestamp = (timestamp: string) => {
    try {
      const date = new Date(timestamp);
      if (isNaN(date.getTime())) {
        return "Unknown date";
      }
      return formatDistanceToNow(date, { addSuffix: true });
    } catch {
      return "Unknown date";
    }
  };

  const isMissedCall = (call: CallEvent) => {
    return (
      call.direction === "inbound" &&
      ["no-answer", "busy", "canceled"].includes(call.status)
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2">
          <History className="w-8 h-8 text-blue-600" />
          Call History
        </h1>
        <p className="text-muted-foreground mt-1">
          View all calls for your organization
        </p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <CardTitle>Recent Calls</CardTitle>
              <CardDescription>
                {filteredCalls.length} call{filteredCalls.length !== 1 ? "s" : ""}{" "}
                {filter !== "all" && `(filtered from ${calls.length} total)`}
              </CardDescription>
            </div>
            <Tabs value={filter} onValueChange={(v) => setFilter(v as FilterType)}>
              <TabsList>
                <TabsTrigger value="all" data-testid="filter-all">
                  All
                </TabsTrigger>
                <TabsTrigger value="missed" className="relative" data-testid="filter-missed">
                  <PhoneMissed className="w-4 h-4 mr-1" />
                  Missed
                  {missedCount > 0 && (
                    <span className="ml-1.5 flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-bold text-white bg-red-500 rounded-full">
                      {missedCount > 99 ? "99+" : missedCount}
                    </span>
                  )}
                </TabsTrigger>
                <TabsTrigger value="inbound" data-testid="filter-inbound">
                  <PhoneIncoming className="w-4 h-4 mr-1" />
                  Inbound
                </TabsTrigger>
                <TabsTrigger value="outbound" data-testid="filter-outbound">
                  <PhoneOutgoing className="w-4 h-4 mr-1" />
                  Outbound
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading && (
            <div className="text-center py-8 text-muted-foreground">
              Loading call history...
            </div>
          )}

          {!isLoading && filteredCalls.length === 0 && (
            <div className="text-center py-8 text-muted-foreground">
              {filter === "missed"
                ? "No missed calls in the last 24 hours"
                : filter === "inbound"
                ? "No inbound calls found"
                : filter === "outbound"
                ? "No outbound calls found"
                : "No calls found"}
            </div>
          )}

          <div className="space-y-2">
            {filteredCalls.map((call) => (
              <Card
                key={call.id}
                className={isMissedCall(call) ? "border-red-200 bg-red-50/30" : ""}
                data-testid={`card-call-${call.id}`}
              >
                <CardContent className="p-4">
                  <div className="flex items-start justify-between">
                    <div className="flex items-start gap-3 flex-1">
                      <div
                        className={`p-2 rounded-full ${
                          isMissedCall(call)
                            ? "bg-red-100"
                            : call.direction === "inbound"
                            ? "bg-blue-50"
                            : "bg-purple-50"
                        }`}
                      >
                        {isMissedCall(call) ? (
                          <PhoneMissed className="w-5 h-5 text-red-600" />
                        ) : call.direction === "inbound" ? (
                          <PhoneIncoming className="w-5 h-5 text-blue-600" />
                        ) : (
                          <PhoneOutgoing className="w-5 h-5 text-purple-600" />
                        )}
                      </div>
                      <div className="flex-1 space-y-1">
                        <div className="flex items-center gap-2">
                          <span
                            className="font-semibold"
                            data-testid={`text-call-from-${call.id}`}
                          >
                            {call.contactName || (call.direction === "inbound" ? call.from : call.to)}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-xs font-medium ${getStatusColor(
                              call.status
                            )}`}
                          >
                            {call.status}
                          </span>
                          {isMissedCall(call) && (
                            <span className="px-2 py-0.5 rounded text-xs font-medium text-red-600 bg-red-100">
                              Missed
                            </span>
                          )}
                        </div>
                        <div className="text-sm text-muted-foreground">
                          {call.contactName 
                            ? (call.direction === "inbound" ? call.from : call.to)
                            : (call.direction === "inbound"
                              ? `To: ${call.to}`
                              : `From: ${call.from}`)}
                        </div>
                        <div className="flex items-center gap-4 text-xs text-muted-foreground">
                          <div className="flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            <span>{formatDuration(call.duration)}</span>
                          </div>
                          <span>{formatTimestamp(call.createdAt)}</span>
                        </div>
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const phoneNumber =
                          call.direction === "inbound" ? call.from : call.to;
                        setLocation(
                          `/softphone?call=${encodeURIComponent(phoneNumber)}`
                        );
                      }}
                      data-testid={`button-callback-${call.id}`}
                    >
                      <Phone className="w-4 h-4 mr-1" />
                      Call Back
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
