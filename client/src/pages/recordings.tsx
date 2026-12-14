import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Play, Pause, Download, PhoneIncoming, PhoneOutgoing, Clock, Volume2, Voicemail as VoicemailIcon } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { formatDistanceToNow } from "date-fns";
import { useState, useRef, useEffect, useMemo } from "react";

interface CallLog {
  id: string;
  callSid: string;
  callStatus: string;
  callDuration: number | null;
  recordingUrl: string | null;
  fromNumber: string;
  toNumber: string;
  direction: string | null;
  organizationId: string;
  portalId: string | null;
  userId: string | null;
  timestamp: string;
}

interface Voicemail {
  id: string;
  recordingSid: string;
  fromNumber: string;
  toNumber: string;
  recordingUrl: string;
  transcription: string | null;
  durationSeconds: number | null;
  timestamp: string;
  organizationId: string;
  portalId: string | null;
  userId: string | null;
}

type UnifiedRecording = {
  id: string;
  type: 'call' | 'voicemail';
  fromNumber: string;
  toNumber: string;
  duration: number | null;
  timestamp: string;
  recordingUrl: string;
  direction?: string | null;
  status?: string;
  uniqueId: string; // For audio ref tracking
};

export default function RecordingsPage() {
  const { activeOrgId } = useAuth();
  const queryClient = useQueryClient();
  const lastOrgIdRef = useRef<string | null>(null);
  const [playingRecording, setPlayingRecording] = useState<string | null>(null);
  const audioRefs = useRef<Map<string, HTMLAudioElement>>(new Map());
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);

  // Reset cache and stop audio playback when organization changes
  useEffect(() => {
    if (lastOrgIdRef.current !== activeOrgId) {
      setPlayingRecording(null);
      currentAudioRef.current?.pause();
      currentAudioRef.current = null;
      queryClient.invalidateQueries({ queryKey: ["/api/call-logs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/voicemails"] });
      lastOrgIdRef.current = activeOrgId;
    }
  }, [activeOrgId, queryClient]);

  // Fetch call logs
  const { data: callLogs = [], isLoading: isLoadingCallLogs } = useQuery<CallLog[]>({
    queryKey: ["/api/call-logs", activeOrgId],
    queryFn: async () => {
      const response = await fetch("/api/call-logs?limit=100");
      if (!response.ok) throw new Error("Failed to fetch call logs");
      return await response.json();
    },
    enabled: Boolean(activeOrgId),
    refetchInterval: 30000,
  });

  // Fetch voicemails
  const { data: voicemails = [], isLoading: isLoadingVoicemails } = useQuery<Voicemail[]>({
    queryKey: ["/api/voicemails", activeOrgId],
    queryFn: async () => {
      const response = await fetch("/api/voicemails?limit=100");
      if (!response.ok) throw new Error("Failed to fetch voicemails");
      return await response.json();
    },
    enabled: Boolean(activeOrgId),
    refetchInterval: 30000,
  });

  const isLoading = isLoadingCallLogs || isLoadingVoicemails;

  // Merge and sort recordings
  const unifiedRecordings: UnifiedRecording[] = useMemo(() => {
    const calls: UnifiedRecording[] = callLogs
      .map(log => ({
        id: log.id,
        type: 'call' as const,
        fromNumber: log.fromNumber,
        toNumber: log.toNumber,
        duration: log.callDuration,
        timestamp: log.timestamp,
        recordingUrl: log.recordingUrl ? `/api/recordings/${log.callSid}/audio` : '',
        direction: log.direction,
        status: log.callStatus,
        uniqueId: log.callSid,
      }));

    const vmails: UnifiedRecording[] = voicemails.map(vm => ({
      id: vm.id,
      type: 'voicemail' as const,
      fromNumber: vm.fromNumber,
      toNumber: vm.toNumber,
      duration: vm.durationSeconds,
      timestamp: vm.timestamp,
      recordingUrl: `/api/voicemails/${vm.recordingSid}/audio`,
      uniqueId: vm.recordingSid,
    }));

    return [...calls, ...vmails].sort((a, b) => 
      new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }, [callLogs, voicemails]);

  // Cleanup audio refs when component unmounts
  useEffect(() => {
    return () => {
      currentAudioRef.current?.pause();
      audioRefs.current.clear();
    };
  }, []);

  const formatDuration = (seconds: number | null) => {
    if (!seconds) return "0:00";
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const formatTimestamp = (timestamp: string) => {
    try {
      const date = new Date(timestamp);
      if (isNaN(date.getTime())) {
        return 'Unknown date';
      }
      return formatDistanceToNow(date, { addSuffix: true });
    } catch {
      return 'Unknown date';
    }
  };

  const getStatusColor = (status: string) => {
    switch (status?.toLowerCase()) {
      case 'completed':
        return 'default';
      case 'busy':
      case 'no-answer':
        return 'secondary';
      case 'failed':
      case 'canceled':
        return 'destructive';
      default:
        return 'outline';
    }
  };

  const handlePlayRecording = (recordingUrl: string, uniqueId: string) => {
    const audio = audioRefs.current.get(uniqueId);
    if (!audio) return;

    // If this recording is currently playing, pause it
    if (playingRecording === uniqueId) {
      audio.pause();
      setPlayingRecording(null);
      currentAudioRef.current = null;
    } else {
      // Pause any currently playing audio
      if (currentAudioRef.current) {
        currentAudioRef.current.pause();
      }

      // Play the new audio
      setPlayingRecording(uniqueId);
      currentAudioRef.current = audio;
      audio.play().catch((error) => {
        console.error('Error playing audio:', error);
        setPlayingRecording(null);
        currentAudioRef.current = null;
      });
    }
  };

  const handleAudioEnded = (uniqueId: string) => {
    if (playingRecording === uniqueId) {
      setPlayingRecording(null);
      currentAudioRef.current = null;
    }
  };

  const handleAudioPause = (uniqueId: string) => {
    if (playingRecording === uniqueId) {
      setPlayingRecording(null);
      currentAudioRef.current = null;
    }
  };

  const handleDownloadRecording = (recordingUrl: string) => {
    window.open(recordingUrl, '_blank');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2" data-testid="heading-recordings">
          <Volume2 className="w-8 h-8 text-blue-600" />
          Call Recordings
        </h1>
        <p className="text-muted-foreground mt-1">
          View and play back call recordings and voicemails for your organization
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recordings</CardTitle>
          <CardDescription>
            {unifiedRecordings.length} recording{unifiedRecordings.length !== 1 ? 's' : ''} available
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading && (
            <div className="text-center py-8 text-muted-foreground">
              Loading recordings...
            </div>
          )}

          {!isLoading && unifiedRecordings.length === 0 && (
            <div className="text-center py-8 text-muted-foreground">
              No recordings found. Recordings will appear here when calls are recorded or voicemails are left.
            </div>
          )}

          {!isLoading && unifiedRecordings.length > 0 && (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Type</TableHead>
                    <TableHead>From</TableHead>
                    <TableHead>To</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Duration</TableHead>
                    <TableHead>Time</TableHead>
                    <TableHead>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {unifiedRecordings.map((recording) => {
                    const isPlaying = playingRecording === recording.uniqueId;
                    const isInbound = recording.direction?.toLowerCase().includes('inbound');
                    const isVoicemail = recording.type === 'voicemail';

                    return (
                      <TableRow key={recording.id} data-testid={`row-recording-${recording.id}`}>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            {isVoicemail ? (
                              <>
                                <div className="p-1.5 rounded-full bg-purple-50">
                                  <VoicemailIcon className="w-4 h-4 text-purple-600" />
                                </div>
                                <span className="text-sm font-medium">
                                  Voicemail
                                </span>
                              </>
                            ) : (
                              <>
                                <div className={`p-1.5 rounded-full ${isInbound ? 'bg-blue-50' : 'bg-green-50'}`}>
                                  {isInbound ? (
                                    <PhoneIncoming className="w-4 h-4 text-blue-600" />
                                  ) : (
                                    <PhoneOutgoing className="w-4 h-4 text-green-600" />
                                  )}
                                </div>
                                <span className="text-sm font-medium">
                                  {isInbound ? 'Inbound' : 'Outbound'}
                                </span>
                              </>
                            )}
                          </div>
                        </TableCell>
                        <TableCell data-testid={`text-from-${recording.id}`}>
                          <span className="font-mono text-sm">
                            {recording.fromNumber}
                          </span>
                        </TableCell>
                        <TableCell data-testid={`text-to-${recording.id}`}>
                          <span className="font-mono text-sm">
                            {recording.toNumber}
                          </span>
                        </TableCell>
                        <TableCell>
                          {recording.status ? (
                            <Badge variant={getStatusColor(recording.status)} data-testid={`badge-status-${recording.id}`}>
                              {recording.status}
                            </Badge>
                          ) : (
                            <span className="text-sm text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell data-testid={`text-duration-${recording.id}`}>
                          <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                            <Clock className="w-4 h-4" />
                            {formatDuration(recording.duration)}
                          </div>
                        </TableCell>
                        <TableCell data-testid={`text-time-${recording.id}`}>
                          <span className="text-sm text-muted-foreground">
                            {formatTimestamp(recording.timestamp)}
                          </span>
                        </TableCell>
                        <TableCell>
                          {recording.recordingUrl ? (
                            <div className="flex items-center gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handlePlayRecording(recording.recordingUrl, recording.uniqueId)}
                                data-testid={`button-play-${recording.id}`}
                              >
                                {isPlaying ? (
                                  <Pause className="w-4 h-4" />
                                ) : (
                                  <Play className="w-4 h-4" />
                                )}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleDownloadRecording(recording.recordingUrl)}
                                data-testid={`button-download-${recording.id}`}
                              >
                                <Download className="w-4 h-4" />
                              </Button>
                              <audio
                                ref={(el) => {
                                  if (el) {
                                    audioRefs.current.set(recording.uniqueId, el);
                                  } else {
                                    audioRefs.current.delete(recording.uniqueId);
                                  }
                                }}
                                src={recording.recordingUrl}
                                onEnded={() => handleAudioEnded(recording.uniqueId)}
                                onPause={() => handleAudioPause(recording.uniqueId)}
                                className="hidden"
                              />
                            </div>
                          ) : (
                            <span className="text-sm text-muted-foreground">No recording</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
