import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Inbox, Phone, Users, User, GitBranch, Play, Pause, Trash2, Clock, PhoneIncoming, ChevronRight, Volume2, Settings, Building2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/providers/AuthProvider";
import { formatDistanceToNow } from "date-fns";
import { Link } from "wouter";

type VoicemailBox = {
  id: string;
  name: string;
  description: string | null;
  boxType: "team" | "ivr" | "number" | "personal" | "general";
  teamId: string | null;
  ivrNodeId: string | null;
  phoneNumber: string | null;
  membershipId: string | null;
  createdAt: string;
};

const GENERAL_INBOX_BOX: VoicemailBox = {
  id: "general-inbox",
  name: "General Inbox",
  description: "Voicemails from the organization queue",
  boxType: "general",
  teamId: null,
  ivrNodeId: null,
  phoneNumber: null,
  membershipId: null,
  createdAt: "",
};

type Voicemail = {
  id: string;
  recordingSid: string;
  fromNumber: string;
  toNumber: string;
  recordingUrl: string;
  transcription: string | null;
  durationSeconds: number | null;
  isDeleted: boolean | null;
  timestamp: string;
  voicemailBoxId: string | null;
  contactName: string | null;
  contactCompany: string | null;
  hubspotContactId: string | null;
  hubspotUrl: string | null;
};

const boxTypeIcons: Record<string, React.ElementType> = {
  general: Building2,
  team: Users,
  ivr: GitBranch,
  number: Phone,
  personal: User,
};

const boxTypeLabels: Record<string, string> = {
  general: "Organization Queue",
  team: "Team",
  ivr: "IVR / Department",
  number: "Phone Number",
  personal: "Personal",
};

export default function Voicemails() {
  const { activeOrgId, role } = useAuth();
  const isAdmin = role === "platform_admin" || role === "admin";
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState("all");
  const [selectedBox, setSelectedBox] = useState<VoicemailBox | null>(GENERAL_INBOX_BOX);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const { data: voicemailBoxes = [], isLoading: isLoadingBoxes } = useQuery<VoicemailBox[]>({
    queryKey: ["voicemail-boxes", activeOrgId],
    queryFn: async () => {
      const res = await fetch("/api/voicemail-boxes");
      if (!res.ok) throw new Error("Failed to fetch voicemail boxes");
      return res.json();
    },
    enabled: Boolean(activeOrgId),
  });

  const { data: selectedBoxVoicemails = [], isLoading: isLoadingVoicemails } = useQuery<Voicemail[]>({
    queryKey: ["voicemails-by-box", selectedBox?.id, activeOrgId],
    queryFn: async () => {
      const baseUrl = selectedBox?.id === "general-inbox" 
        ? "/api/voicemails/unassigned"
        : `/api/voicemail-boxes/${selectedBox!.id}/voicemails`;
      const url = `${baseUrl}?_t=${Date.now()}`;
      const res = await fetch(url, {
        headers: {
          'Cache-Control': 'no-cache, no-store',
          'Pragma': 'no-cache'
        }
      });
      if (!res.ok) throw new Error("Failed to fetch voicemails");
      const data = await res.json();
      console.log('[Voicemails] Fetched voicemails:', data.slice(0, 3).map((v: any) => ({ from: v.fromNumber, name: v.contactName, url: v.hubspotUrl })));
      return data;
    },
    enabled: Boolean(selectedBox) && Boolean(activeOrgId),
  });

  const deleteVoicemailMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/voicemails/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Failed to delete" }));
        throw new Error(err.error || "Failed to delete voicemail");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["voicemails-by-box"] });
      setDeleteConfirmId(null);
      toast.success("Voicemail deleted");
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });

  const filteredBoxes = voicemailBoxes.filter((box) => {
    if (activeTab === "all") return true;
    return box.boxType === activeTab;
  });

  const boxCounts = {
    all: voicemailBoxes.length,
    team: voicemailBoxes.filter((b) => b.boxType === "team").length,
    ivr: voicemailBoxes.filter((b) => b.boxType === "ivr").length,
    number: voicemailBoxes.filter((b) => b.boxType === "number").length,
    personal: voicemailBoxes.filter((b) => b.boxType === "personal").length,
  };

  const handlePlayPause = (voicemailId: string, audioUrl: string) => {
    const audioElements = document.querySelectorAll("audio");
    audioElements.forEach((audio) => audio.pause());

    if (playingId === voicemailId) {
      setPlayingId(null);
    } else {
      setPlayingId(voicemailId);
      const audio = document.getElementById(`audio-${voicemailId}`) as HTMLAudioElement;
      if (audio) {
        audio.play();
      }
    }
  };

  const formatDuration = (seconds: number | null) => {
    if (!seconds) return "0:00";
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  return (
    <div className="container mx-auto py-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold" data-testid="text-page-title">Voicemail Inbox</h1>
          <p className="text-muted-foreground">
            Listen to and manage voicemail messages
          </p>
        </div>
        {isAdmin && (
          <Link href="/voicemail-settings">
            <Button variant="outline" data-testid="button-manage-boxes">
              <Settings className="h-4 w-4 mr-2" />
              Manage Boxes
            </Button>
          </Link>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-1">
          <CardHeader className="pb-3">
            <CardTitle className="text-lg">Voicemail Boxes</CardTitle>
            <CardDescription>
              {voicemailBoxes.length} boxes configured
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <Tabs value={activeTab} onValueChange={setActiveTab}>
              <TabsList className="w-full grid grid-cols-5 rounded-none border-b">
                <TabsTrigger value="all" className="text-xs" data-testid="tab-all">
                  All ({boxCounts.all})
                </TabsTrigger>
                <TabsTrigger value="team" className="text-xs" data-testid="tab-team">
                  <Users className="h-3 w-3" />
                </TabsTrigger>
                <TabsTrigger value="ivr" className="text-xs" data-testid="tab-ivr">
                  <GitBranch className="h-3 w-3" />
                </TabsTrigger>
                <TabsTrigger value="number" className="text-xs" data-testid="tab-number">
                  <Phone className="h-3 w-3" />
                </TabsTrigger>
                <TabsTrigger value="personal" className="text-xs" data-testid="tab-personal">
                  <User className="h-3 w-3" />
                </TabsTrigger>
              </TabsList>

              <ScrollArea className="h-[400px]">
                {isLoadingBoxes ? (
                  <div className="p-4 text-center text-muted-foreground">
                    Loading...
                  </div>
                ) : (
                  <div className="divide-y">
                    {activeTab === "all" && (
                      <button
                        onClick={() => setSelectedBox(GENERAL_INBOX_BOX)}
                        className={`w-full flex items-center gap-3 p-3 text-left hover:bg-muted/50 transition-colors ${
                          selectedBox?.id === "general-inbox" ? "bg-muted" : ""
                        }`}
                        data-testid="box-item-general-inbox"
                      >
                        <div className="flex-shrink-0 h-10 w-10 rounded-lg bg-orange-100 dark:bg-orange-900/30 flex items-center justify-center">
                          <Building2 className="h-5 w-5 text-orange-600 dark:text-orange-400" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium truncate">General Inbox</p>
                          <p className="text-xs text-muted-foreground">
                            Organization Queue
                          </p>
                        </div>
                        <ChevronRight className="h-4 w-4 text-muted-foreground" />
                      </button>
                    )}
                    {filteredBoxes.length === 0 && activeTab !== "all" ? (
                      <div className="p-8 text-center text-muted-foreground">
                        <Inbox className="h-12 w-12 mx-auto mb-4 opacity-50" />
                        <p>No voicemail boxes found</p>
                        {isAdmin && (
                          <Link href="/voicemail-settings">
                            <Button variant="link" className="mt-2">
                              Create one in settings
                            </Button>
                          </Link>
                        )}
                      </div>
                    ) : (
                      filteredBoxes.map((box) => {
                        const Icon = boxTypeIcons[box.boxType] || Inbox;
                        const isSelected = selectedBox?.id === box.id;
                        return (
                          <button
                            key={box.id}
                            onClick={() => setSelectedBox(box)}
                            className={`w-full flex items-center gap-3 p-3 text-left hover:bg-muted/50 transition-colors ${
                              isSelected ? "bg-muted" : ""
                            }`}
                            data-testid={`box-item-${box.id}`}
                          >
                            <div className="flex-shrink-0 h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                              <Icon className="h-5 w-5 text-primary" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="font-medium truncate">{box.name}</p>
                              <p className="text-xs text-muted-foreground">
                                {boxTypeLabels[box.boxType]}
                                {box.phoneNumber && ` • ${box.phoneNumber}`}
                              </p>
                            </div>
                            <ChevronRight className="h-4 w-4 text-muted-foreground" />
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </ScrollArea>
            </Tabs>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  {selectedBox ? (
                    <>
                      {(() => {
                        const Icon = boxTypeIcons[selectedBox.boxType] || Inbox;
                        return <Icon className="h-5 w-5" />;
                      })()}
                      {selectedBox.name}
                    </>
                  ) : (
                    "Select a Voicemail Box"
                  )}
                </CardTitle>
                {selectedBox && (
                  <CardDescription>
                    {boxTypeLabels[selectedBox.boxType]}
                    {selectedBox.description && ` - ${selectedBox.description}`}
                  </CardDescription>
                )}
              </div>
              {selectedBox && (
                <Badge variant="secondary">
                  {selectedBoxVoicemails.length} messages
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {!selectedBox ? (
              <div className="text-center py-12 text-muted-foreground">
                <Volume2 className="h-16 w-16 mx-auto mb-4 opacity-30" />
                <p>Select a voicemail box to view messages</p>
              </div>
            ) : isLoadingVoicemails ? (
              <div className="text-center py-8 text-muted-foreground">
                Loading voicemails...
              </div>
            ) : selectedBoxVoicemails.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground">
                <Inbox className="h-16 w-16 mx-auto mb-4 opacity-30" />
                <p>No voicemails in this box</p>
              </div>
            ) : (
              <ScrollArea className="h-[400px]">
                <div className="space-y-3">
                  {selectedBoxVoicemails.map((vm) => (
                    <div
                      key={vm.id}
                      className="p-4 rounded-lg border"
                      data-testid={`voicemail-item-${vm.id}`}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center gap-2">
                            <PhoneIncoming className="h-4 w-4 text-muted-foreground" />
                            <div className="flex flex-col">
                              {vm.contactName && vm.hubspotUrl ? (
                                <a 
                                  href={vm.hubspotUrl} 
                                  target="_blank" 
                                  rel="noopener noreferrer"
                                  className="font-medium text-blue-600 hover:text-blue-800 hover:underline"
                                  data-testid={`link-hubspot-${vm.id}`}
                                >
                                  {vm.contactName}
                                </a>
                              ) : (
                                <span className="font-medium">
                                  {vm.contactName || vm.fromNumber}
                                </span>
                              )}
                              {vm.contactName && (
                                <span className="text-xs text-muted-foreground">
                                  {vm.fromNumber}
                                  {vm.contactCompany && ` • ${vm.contactCompany}`}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-3 text-xs text-muted-foreground">
                            <span className="flex items-center gap-1">
                              <Clock className="h-3 w-3" />
                              {formatDistanceToNow(new Date(vm.timestamp), { addSuffix: true })}
                            </span>
                            <span>{formatDuration(vm.durationSeconds)}</span>
                          </div>
                          {vm.transcription && (
                            <p className="text-sm text-muted-foreground line-clamp-2 mt-2">
                              {vm.transcription}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="icon"
                            onClick={() => handlePlayPause(vm.id, vm.recordingUrl)}
                            data-testid={`button-play-${vm.id}`}
                          >
                            {playingId === vm.id ? (
                              <Pause className="h-4 w-4" />
                            ) : (
                              <Play className="h-4 w-4" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-destructive hover:text-destructive"
                            onClick={() => setDeleteConfirmId(vm.id)}
                            data-testid={`button-delete-${vm.id}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                      <audio
                        id={`audio-${vm.id}`}
                        src={`/api/voicemails/${vm.recordingSid}/audio`}
                        onEnded={() => setPlayingId(null)}
                        className="hidden"
                      />
                    </div>
                  ))}
                </div>
              </ScrollArea>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={Boolean(deleteConfirmId)} onOpenChange={() => setDeleteConfirmId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Voicemail</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete this voicemail? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirmId(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteConfirmId && deleteVoicemailMutation.mutate(deleteConfirmId)}
              disabled={deleteVoicemailMutation.isPending}
              data-testid="button-confirm-delete"
            >
              {deleteVoicemailMutation.isPending ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
