import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2, Voicemail, Save, Clock, Mic, MessageSquare, Info, Users, Building2, CheckCircle2, Phone, Plus, Trash2, GitBranch, User, Inbox } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/providers/AuthProvider";

interface VoicemailSettingsData {
  id?: string;
  portalId: string;
  teamId?: string | null;
  voicemailEnabled: boolean;
  queueTimeoutSeconds: number;
  greetingTtsText: string;
  greetingVoice: string;
  maxRecordingSeconds: number;
  emailNotificationsEnabled: boolean;
  notificationRecipientEmails: string[];
  transcriptionEnabled: boolean;
}

interface PortalUser {
  id: string;
  hubspotOwnerId: string;
  hubspotOwnerName: string | null;
  membershipId: string | null;
}

type VoicemailBox = {
  id: string;
  name: string;
  description: string | null;
  boxType: "team" | "ivr" | "number" | "personal";
  teamId: string | null;
  ivrNodeId: string | null;
  phoneNumber: string | null;
  membershipId: string | null;
  createdAt: string;
};

const boxTypeIcons: Record<string, React.ElementType> = {
  team: Users,
  ivr: GitBranch,
  number: Phone,
  personal: User,
};

const boxTypeLabels: Record<string, string> = {
  team: "Team",
  ivr: "IVR / Department",
  number: "Phone Number",
  personal: "Personal",
};

const voiceOptions = [
  { value: 'alice', label: 'Alice (Basic)' },
  { value: 'Polly.Joanna', label: 'Joanna (Amazon Polly)' },
  { value: 'Polly.Matthew', label: 'Matthew (Amazon Polly)' },
];

const defaultSettings: Omit<VoicemailSettingsData, 'portalId'> = {
  teamId: null,
  voicemailEnabled: true,
  queueTimeoutSeconds: 30,
  greetingTtsText: "Please leave a message after the beep.",
  greetingVoice: "Polly.Joanna",
  maxRecordingSeconds: 180,
  emailNotificationsEnabled: false,
  notificationRecipientEmails: [],
  transcriptionEnabled: false,
};

export default function VoicemailSettings() {
  const { activeOrgId } = useAuth();
  const queryClient = useQueryClient();
  const [selectedPortalId, setSelectedPortalId] = useState<string>("");
  const [formData, setFormData] = useState<VoicemailSettingsData>({
    portalId: "",
    ...defaultSettings,
  });
  const [activeTab, setActiveTab] = useState("settings");
  const [isCreateBoxOpen, setIsCreateBoxOpen] = useState(false);
  const [newBoxName, setNewBoxName] = useState("");
  const [newBoxDescription, setNewBoxDescription] = useState("");
  const [newBoxType, setNewBoxType] = useState<"team" | "ivr" | "number" | "personal">("ivr");
  const [deleteBoxId, setDeleteBoxId] = useState<string | null>(null);

  const { data: portalsData, isLoading: portalsLoading } = useQuery({
    queryKey: ["portals"],
    queryFn: async () => {
      const res = await fetch("/api/portals", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch portals");
      return res.json();
    },
  });
  const portals: any[] = Array.isArray(portalsData) ? portalsData : [];

  const { data: portalUsersData } = useQuery({
    queryKey: ["portal-users", selectedPortalId],
    queryFn: async () => {
      const res = await fetch(`/api/portals/${selectedPortalId}/users`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch portal users");
      return res.json();
    },
    enabled: Boolean(selectedPortalId),
  });
  const portalUsers: PortalUser[] = Array.isArray(portalUsersData) ? portalUsersData : [];

  const { data: settings, isLoading: settingsLoading, isFetched: settingsFetched } = useQuery<VoicemailSettingsData | null>({
    queryKey: ["voicemail-settings", selectedPortalId],
    queryFn: async () => {
      const res = await fetch(`/api/portals/${selectedPortalId}/voicemail-settings`, { credentials: "include" });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("Failed to fetch settings");
      return res.json();
    },
    enabled: Boolean(selectedPortalId),
  });

  const { data: voicemailBoxes = [], isLoading: isLoadingBoxes } = useQuery<VoicemailBox[]>({
    queryKey: ["voicemail-boxes", activeOrgId],
    queryFn: async () => {
      const res = await fetch("/api/voicemail-boxes");
      if (!res.ok) throw new Error("Failed to fetch voicemail boxes");
      return res.json();
    },
    enabled: Boolean(activeOrgId),
  });

  const createBoxMutation = useMutation({
    mutationFn: async (data: { name: string; description: string; boxType: string }) => {
      const res = await fetch("/api/voicemail-boxes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Failed to create" }));
        throw new Error(err.error || "Failed to create voicemail box");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["voicemail-boxes", activeOrgId] });
      setIsCreateBoxOpen(false);
      setNewBoxName("");
      setNewBoxDescription("");
      setNewBoxType("ivr");
      toast.success("Voicemail box created");
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });

  const deleteBoxMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/voicemail-boxes/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Failed to delete" }));
        throw new Error(err.error || "Failed to delete voicemail box");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["voicemail-boxes", activeOrgId] });
      setDeleteBoxId(null);
      toast.success("Voicemail box deleted");
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });

  useEffect(() => {
    if (settingsFetched) {
      if (settings) {
        setFormData({
          ...settings,
          notificationRecipientEmails: settings.notificationRecipientEmails || [],
        });
      } else {
        setFormData({
          portalId: selectedPortalId,
          teamId: null,
          ...defaultSettings,
        });
      }
    }
  }, [settings, settingsFetched, selectedPortalId]);

  useEffect(() => {
    if (portals.length > 0 && !selectedPortalId) {
      setSelectedPortalId(portals[0].id);
    }
  }, [portals, selectedPortalId]);

  const saveMutation = useMutation({
    mutationFn: async (data: VoicemailSettingsData) => {
      const payload = {
        ...data,
        portalId: selectedPortalId,
        teamId: null,
      };
      const res = await fetch(`/api/portals/${selectedPortalId}/voicemail-settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("Failed to save");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["voicemail-settings", selectedPortalId] });
    },
  });

  const selectedPortal = portals.find(p => p.id === selectedPortalId);
  const queueName = selectedPortal ? `team-queue-${selectedPortal.name}` : '';

  if (portalsLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2" data-testid="text-page-title">
            <Phone className="h-6 w-6" />
            Queue & Voicemail Settings
          </h1>
          <p className="text-muted-foreground mt-1">
            Configure call queues, voicemail settings, and manage voicemail boxes
          </p>
        </div>
        {activeTab === "settings" && (
          <Button 
            onClick={() => saveMutation.mutate(formData)} 
            disabled={saveMutation.isPending || !selectedPortalId}
            data-testid="button-save-settings"
          >
            {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Save className="h-4 w-4 mr-2" />}
            Save Settings
          </Button>
        )}
        {activeTab === "boxes" && (
          <Button onClick={() => setIsCreateBoxOpen(true)} data-testid="button-create-box">
            <Plus className="h-4 w-4 mr-2" />
            New Voicemail Box
          </Button>
        )}
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full grid-cols-2 mb-6">
          <TabsTrigger value="settings" data-testid="tab-settings">
            <Voicemail className="h-4 w-4 mr-2" />
            Queue Settings
          </TabsTrigger>
          <TabsTrigger value="boxes" data-testid="tab-boxes">
            <Inbox className="h-4 w-4 mr-2" />
            Voicemail Boxes
          </TabsTrigger>
        </TabsList>

        <TabsContent value="settings" className="space-y-6">
          <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5" />
            Select Portal
          </CardTitle>
          <CardDescription>
            Each portal has its own call queue
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label>Portal</Label>
            <Select value={selectedPortalId} onValueChange={setSelectedPortalId} data-testid="select-portal">
              <SelectTrigger>
                <SelectValue placeholder="Select a portal" />
              </SelectTrigger>
              <SelectContent>
                {portals.map((portal: any) => (
                  <SelectItem key={portal.id} value={portal.id}>{portal.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {selectedPortalId && (
        <Card className="border-green-200 bg-green-50">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-green-800">
              <CheckCircle2 className="h-5 w-5" />
              Queue Active
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="bg-white text-green-700 border-green-300">
                {queueName}
              </Badge>
              <span className="text-sm text-green-700">
                Inbound calls to this portal will be queued here
              </span>
            </div>

            <div className="border-t border-green-200 pt-4">
              <div className="flex items-center gap-2 mb-2">
                <Users className="h-4 w-4 text-green-700" />
                <span className="text-sm font-medium text-green-800">
                  Users who can answer this queue ({portalUsers.length}):
                </span>
              </div>
              {portalUsers.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {portalUsers.map((user) => (
                    <Badge key={user.id} variant="secondary" className="bg-white">
                      {user.hubspotOwnerName || `User ${user.hubspotOwnerId}`}
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-green-600">
                  No users mapped to this portal yet. Add CRM mappings in User Management.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {selectedPortalId && !settingsLoading && (
        <div className="grid gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock className="h-5 w-5" />
                Queue Behavior
              </CardTitle>
              <CardDescription>Configure how long calls wait in the queue</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div>
                <Label className="flex items-center gap-2">
                  Queue Timeout: {formData.queueTimeoutSeconds} seconds
                </Label>
                <p className="text-sm text-muted-foreground mb-2">
                  How long calls ring in the queue before going to voicemail (or hanging up if voicemail is disabled)
                </p>
                <Slider
                  value={[formData.queueTimeoutSeconds]}
                  onValueChange={([v]) => setFormData({ ...formData, queueTimeoutSeconds: v })}
                  min={10}
                  max={120}
                  step={5}
                  data-testid="slider-queue-timeout"
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Voicemail className="h-5 w-5" />
                Voicemail Settings
              </CardTitle>
              <CardDescription>Configure what happens when no one answers</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <Label>Enable Voicemail</Label>
                  <p className="text-sm text-muted-foreground">
                    When enabled, callers can leave a message if no one answers
                  </p>
                </div>
                <Switch
                  checked={formData.voicemailEnabled}
                  onCheckedChange={(v) => setFormData({ ...formData, voicemailEnabled: v })}
                  data-testid="switch-voicemail-enabled"
                />
              </div>

              {formData.voicemailEnabled && (
                <>
                  <div>
                    <Label className="flex items-center gap-2">
                      <Mic className="h-4 w-4" />
                      Max Recording Length: {formData.maxRecordingSeconds} seconds
                    </Label>
                    <p className="text-sm text-muted-foreground mb-2">
                      Maximum length for voicemail messages
                    </p>
                    <Slider
                      value={[formData.maxRecordingSeconds]}
                      onValueChange={([v]) => setFormData({ ...formData, maxRecordingSeconds: v })}
                      min={30}
                      max={600}
                      step={30}
                      data-testid="slider-max-recording"
                    />
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {formData.voicemailEnabled && (
            <>
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <MessageSquare className="h-5 w-5" />
                    Greeting Message
                  </CardTitle>
                  <CardDescription>
                    The message callers hear before they can leave a voicemail
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <Label>Greeting Text</Label>
                    <Textarea
                      value={formData.greetingTtsText}
                      onChange={(e) => setFormData({ ...formData, greetingTtsText: e.target.value })}
                      rows={3}
                      placeholder="Please leave a message after the beep..."
                      data-testid="input-greeting-text"
                    />
                  </div>
                  <div>
                    <Label>Voice</Label>
                    <Select value={formData.greetingVoice} onValueChange={(v) => setFormData({ ...formData, greetingVoice: v })}>
                      <SelectTrigger data-testid="select-voice">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {voiceOptions.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Transcription</CardTitle>
                  <CardDescription>
                    Automatically convert voicemail audio to text
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center justify-between">
                    <div>
                      <Label>Enable Transcription</Label>
                      <p className="text-sm text-muted-foreground">
                        Voicemails will be transcribed and the text will be available in the voicemail inbox
                      </p>
                    </div>
                    <Switch
                      checked={formData.transcriptionEnabled}
                      onCheckedChange={(v) => setFormData({ ...formData, transcriptionEnabled: v })}
                      data-testid="switch-transcription"
                    />
                  </div>
                </CardContent>
              </Card>
            </>
          )}

          {!formData.voicemailEnabled && (
            <Alert>
              <Info className="h-4 w-4" />
              <AlertTitle>Voicemail Disabled</AlertTitle>
              <AlertDescription>
                When voicemail is disabled, calls that aren't answered within {formData.queueTimeoutSeconds} seconds will be disconnected.
              </AlertDescription>
            </Alert>
          )}
        </div>
      )}

      {settingsLoading && selectedPortalId && (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      )}
        </TabsContent>

        <TabsContent value="boxes" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Inbox className="h-5 w-5" />
                Voicemail Boxes
              </CardTitle>
              <CardDescription>
                Manage voicemail boxes for your organization. Messages left in each box appear in the Voicemail Inbox.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoadingBoxes ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
              ) : voicemailBoxes.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground">
                  <Inbox className="h-16 w-16 mx-auto mb-4 opacity-30" />
                  <p>No voicemail boxes configured</p>
                  <Button
                    variant="outline"
                    onClick={() => setIsCreateBoxOpen(true)}
                    className="mt-4"
                    data-testid="button-create-first-box"
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    Create your first box
                  </Button>
                </div>
              ) : (
                <ScrollArea className="h-[400px]">
                  <div className="space-y-3">
                    {voicemailBoxes.map((box) => {
                      const Icon = boxTypeIcons[box.boxType] || Inbox;
                      return (
                        <div
                          key={box.id}
                          className="flex items-center justify-between p-4 rounded-lg border hover:bg-muted/50 transition-colors"
                          data-testid={`box-item-${box.id}`}
                        >
                          <div className="flex items-center gap-3">
                            <div className="flex-shrink-0 h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                              <Icon className="h-5 w-5 text-primary" />
                            </div>
                            <div>
                              <p className="font-medium">{box.name}</p>
                              <p className="text-sm text-muted-foreground">
                                {boxTypeLabels[box.boxType]}
                                {box.phoneNumber && ` • ${box.phoneNumber}`}
                              </p>
                              {box.description && (
                                <p className="text-xs text-muted-foreground mt-1">{box.description}</p>
                              )}
                            </div>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-destructive hover:text-destructive"
                            onClick={() => setDeleteBoxId(box.id)}
                            data-testid={`button-delete-box-${box.id}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                </ScrollArea>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={isCreateBoxOpen} onOpenChange={setIsCreateBoxOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Voicemail Box</DialogTitle>
            <DialogDescription>
              Create a new voicemail box for your organization.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="box-type">Box Type</Label>
              <Select value={newBoxType} onValueChange={(v: any) => setNewBoxType(v)}>
                <SelectTrigger data-testid="select-box-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ivr">
                    <div className="flex items-center gap-2">
                      <GitBranch className="h-4 w-4" />
                      IVR / Department
                    </div>
                  </SelectItem>
                  <SelectItem value="team">
                    <div className="flex items-center gap-2">
                      <Users className="h-4 w-4" />
                      Team (Shared)
                    </div>
                  </SelectItem>
                  <SelectItem value="number">
                    <div className="flex items-center gap-2">
                      <Phone className="h-4 w-4" />
                      Phone Number
                    </div>
                  </SelectItem>
                  <SelectItem value="personal">
                    <div className="flex items-center gap-2">
                      <User className="h-4 w-4" />
                      Personal
                    </div>
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="box-name">Name</Label>
              <Input
                id="box-name"
                value={newBoxName}
                onChange={(e) => setNewBoxName(e.target.value)}
                placeholder="e.g., Sales Voicemail, Support VM"
                data-testid="input-box-name"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="box-description">Description (optional)</Label>
              <Textarea
                id="box-description"
                value={newBoxDescription}
                onChange={(e) => setNewBoxDescription(e.target.value)}
                placeholder="What is this voicemail box for?"
                rows={2}
                data-testid="input-box-description"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsCreateBoxOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (!newBoxName.trim()) {
                  toast.error("Please enter a name");
                  return;
                }
                createBoxMutation.mutate({
                  name: newBoxName.trim(),
                  description: newBoxDescription.trim(),
                  boxType: newBoxType,
                });
              }}
              disabled={createBoxMutation.isPending}
              data-testid="button-confirm-create"
            >
              {createBoxMutation.isPending ? "Creating..." : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleteBoxId)} onOpenChange={() => setDeleteBoxId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Voicemail Box</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete this voicemail box? All voicemails in this box will be removed. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteBoxId(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteBoxId && deleteBoxMutation.mutate(deleteBoxId)}
              disabled={deleteBoxMutation.isPending}
              data-testid="button-confirm-delete-box"
            >
              {deleteBoxMutation.isPending ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
