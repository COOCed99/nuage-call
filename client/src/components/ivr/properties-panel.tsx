import { useState, useEffect } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { X, Plus, Inbox } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/providers/AuthProvider";
import { toast } from "sonner";

type VoicemailBox = {
  id: string;
  name: string;
  description: string | null;
  boxType: "team" | "ivr" | "number" | "personal";
};

type NodeType = "start" | "menu" | "prompt" | "forward" | "voicemail" | "queue" | "hangup" | "condition" | "directory";

interface PropertiesPanelProps {
  nodeId: string | null;
  nodeType: NodeType | null;
  nodeLabel: string;
  nodeConfig: Record<string, any>;
  onClose: () => void;
  onUpdate: (label: string, config: Record<string, any>) => void;
}

export function PropertiesPanel({
  nodeId,
  nodeType,
  nodeLabel,
  nodeConfig,
  onClose,
  onUpdate,
}: PropertiesPanelProps) {
  const { activeOrgId } = useAuth();
  const queryClient = useQueryClient();
  const [label, setLabel] = useState(nodeLabel);
  const [config, setConfig] = useState(nodeConfig);
  const [isCreateVmBoxOpen, setIsCreateVmBoxOpen] = useState(false);
  const [newVmBoxName, setNewVmBoxName] = useState("");
  const [newVmBoxDescription, setNewVmBoxDescription] = useState("");

  useEffect(() => {
    setLabel(nodeLabel);
    setConfig(nodeConfig);
  }, [nodeId, nodeLabel, nodeConfig]);

  const { data: voicemailBoxes = [] } = useQuery<VoicemailBox[]>({
    queryKey: ["voicemail-boxes", activeOrgId, "ivr"],
    queryFn: async () => {
      const res = await fetch("/api/voicemail-boxes?boxType=ivr");
      if (!res.ok) throw new Error("Failed to fetch voicemail boxes");
      return res.json();
    },
    enabled: nodeType === "voicemail" && Boolean(activeOrgId),
  });

  const createVmBoxMutation = useMutation({
    mutationFn: async (data: { name: string; description: string }) => {
      const res = await fetch("/api/voicemail-boxes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: data.name,
          description: data.description,
          boxType: "ivr",
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Failed to create" }));
        throw new Error(err.error || "Failed to create voicemail box");
      }
      return res.json();
    },
    onSuccess: (newBox: VoicemailBox) => {
      queryClient.invalidateQueries({ queryKey: ["voicemail-boxes"] });
      updateConfig("voicemailBoxId", newBox.id);
      updateConfig("voicemailBoxName", newBox.name);
      setIsCreateVmBoxOpen(false);
      setNewVmBoxName("");
      setNewVmBoxDescription("");
      toast.success(`Voicemail box "${newBox.name}" created`);
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });

  if (!nodeId || !nodeType) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Properties</CardTitle>
          <CardDescription>Select a node to edit its properties</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const handleSave = () => {
    onUpdate(label, config);
  };

  const updateConfig = (key: string, value: any) => {
    setConfig(prev => ({ ...prev, [key]: value }));
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between">
          <div>
            <CardTitle>Node Properties</CardTitle>
            <CardDescription className="capitalize">{nodeType} Node</CardDescription>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} data-testid="button-close-properties">
            <X className="w-4 h-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <Label htmlFor="label">Label</Label>
          <Input
            id="label"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Node label"
            data-testid="input-node-label"
          />
        </div>

        {nodeType === "start" && (
          <div>
            <Label htmlFor="message">Welcome Message (optional)</Label>
            <Textarea
              id="message"
              value={config.message || ""}
              onChange={(e) => updateConfig("message", e.target.value)}
              placeholder="Welcome to our IVR system..."
              rows={3}
              data-testid="input-start-message"
            />
          </div>
        )}

        {nodeType === "menu" && (
          <>
            <div>
              <Label htmlFor="prompt">Menu Prompt</Label>
              <Textarea
                id="prompt"
                value={config.prompt || ""}
                onChange={(e) => updateConfig("prompt", e.target.value)}
                placeholder="Press 1 for sales, 2 for support..."
                rows={3}
                data-testid="input-menu-prompt"
              />
            </div>
            <div>
              <Label htmlFor="numDigits">Number of Digits</Label>
              <Input
                id="numDigits"
                type="number"
                min="1"
                max="10"
                value={config.numDigits || 1}
                onChange={(e) => updateConfig("numDigits", parseInt(e.target.value))}
                data-testid="input-menu-digits"
              />
            </div>
            <div>
              <Label htmlFor="timeout">Timeout (seconds)</Label>
              <Input
                id="timeout"
                type="number"
                min="1"
                max="60"
                value={config.timeout || 5}
                onChange={(e) => updateConfig("timeout", parseInt(e.target.value))}
                data-testid="input-menu-timeout"
              />
            </div>
          </>
        )}

        {nodeType === "prompt" && (
          <>
            <div>
              <Label htmlFor="message">Message</Label>
              <Textarea
                id="message"
                value={config.message || ""}
                onChange={(e) => updateConfig("message", e.target.value)}
                placeholder="Your call is important to us..."
                rows={3}
                data-testid="input-prompt-message"
              />
            </div>
            <div>
              <Label htmlFor="voice">Voice</Label>
              <Select value={config.voice || "alice"} onValueChange={(v) => updateConfig("voice", v)}>
                <SelectTrigger data-testid="select-prompt-voice">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="alice">Alice</SelectItem>
                  <SelectItem value="man">Man</SelectItem>
                  <SelectItem value="woman">Woman</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </>
        )}

        {nodeType === "forward" && (
          <>
            <div>
              <Label htmlFor="phoneNumber">Phone Number</Label>
              <Input
                id="phoneNumber"
                value={config.phoneNumber || ""}
                onChange={(e) => updateConfig("phoneNumber", e.target.value)}
                placeholder="+1234567890"
                data-testid="input-forward-phone"
              />
            </div>
            <div>
              <Label htmlFor="timeout">Ring Timeout (seconds)</Label>
              <Input
                id="timeout"
                type="number"
                min="5"
                max="120"
                value={config.timeout || 30}
                onChange={(e) => updateConfig("timeout", parseInt(e.target.value))}
                data-testid="input-forward-timeout"
              />
            </div>
          </>
        )}

        {nodeType === "voicemail" && (
          <>
            <div>
              <Label htmlFor="voicemailBox">Voicemail Box</Label>
              <div className="flex gap-2">
                <Select
                  value={config.voicemailBoxId || "none"}
                  onValueChange={(v) => {
                    if (v === "none") {
                      updateConfig("voicemailBoxId", null);
                      updateConfig("voicemailBoxName", null);
                    } else {
                      const box = voicemailBoxes.find((b) => b.id === v);
                      updateConfig("voicemailBoxId", v);
                      updateConfig("voicemailBoxName", box?.name || null);
                    }
                  }}
                >
                  <SelectTrigger className="flex-1" data-testid="select-voicemail-box">
                    <SelectValue placeholder="Select voicemail box..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">
                      <span className="text-muted-foreground">No box (default routing)</span>
                    </SelectItem>
                    {voicemailBoxes.map((box) => (
                      <SelectItem key={box.id} value={box.id}>
                        <div className="flex items-center gap-2">
                          <Inbox className="h-3.5 w-3.5" />
                          {box.name}
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => setIsCreateVmBoxOpen(true)}
                  title="Create new voicemail box"
                  data-testid="button-create-vmbox"
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              {config.voicemailBoxName && (
                <p className="text-xs text-muted-foreground mt-1">
                  Messages will go to: {config.voicemailBoxName}
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="prompt">Voicemail Prompt</Label>
              <Textarea
                id="prompt"
                value={config.prompt || ""}
                onChange={(e) => updateConfig("prompt", e.target.value)}
                placeholder="Please leave a message after the beep..."
                rows={3}
                data-testid="input-voicemail-prompt"
              />
            </div>
            <div>
              <Label htmlFor="maxLength">Max Length (seconds)</Label>
              <Input
                id="maxLength"
                type="number"
                min="10"
                max="600"
                value={config.maxLength || 120}
                onChange={(e) => updateConfig("maxLength", parseInt(e.target.value))}
                data-testid="input-voicemail-maxlength"
              />
            </div>

            <Dialog open={isCreateVmBoxOpen} onOpenChange={setIsCreateVmBoxOpen}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Create IVR Voicemail Box</DialogTitle>
                  <DialogDescription>
                    Create a department voicemail box (e.g., Sales VM, Support VM) for this IVR node.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-4">
                  <div className="space-y-2">
                    <Label htmlFor="vmbox-name">Name</Label>
                    <Input
                      id="vmbox-name"
                      value={newVmBoxName}
                      onChange={(e) => setNewVmBoxName(e.target.value)}
                      placeholder="e.g., Sales Voicemail, Support VM"
                      data-testid="input-new-vmbox-name"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="vmbox-description">Description (optional)</Label>
                    <Textarea
                      id="vmbox-description"
                      value={newVmBoxDescription}
                      onChange={(e) => setNewVmBoxDescription(e.target.value)}
                      placeholder="Department voicemail for sales inquiries"
                      rows={2}
                      data-testid="input-new-vmbox-description"
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button
                    variant="outline"
                    onClick={() => setIsCreateVmBoxOpen(false)}
                    data-testid="button-cancel-vmbox"
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={() => {
                      if (!newVmBoxName.trim()) {
                        toast.error("Please enter a name for the voicemail box");
                        return;
                      }
                      createVmBoxMutation.mutate({
                        name: newVmBoxName.trim(),
                        description: newVmBoxDescription.trim(),
                      });
                    }}
                    disabled={createVmBoxMutation.isPending}
                    data-testid="button-confirm-vmbox"
                  >
                    {createVmBoxMutation.isPending ? "Creating..." : "Create"}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </>
        )}

        {nodeType === "queue" && (
          <>
            <div>
              <Label htmlFor="queueName">Queue Name</Label>
              <Input
                id="queueName"
                value={config.queueName || ""}
                onChange={(e) => updateConfig("queueName", e.target.value)}
                placeholder="support-queue"
                data-testid="input-queue-name"
              />
            </div>
            <div>
              <Label htmlFor="maxWaitTime">Max Wait Time (seconds)</Label>
              <Input
                id="maxWaitTime"
                type="number"
                min="30"
                max="3600"
                value={config.maxWaitTime || 300}
                onChange={(e) => updateConfig("maxWaitTime", parseInt(e.target.value))}
                data-testid="input-queue-maxwait"
              />
            </div>
          </>
        )}

        {nodeType === "hangup" && (
          <div>
            <Label htmlFor="message">Goodbye Message (optional)</Label>
            <Textarea
              id="message"
              value={config.message || ""}
              onChange={(e) => updateConfig("message", e.target.value)}
              placeholder="Thank you for calling. Goodbye!"
              rows={3}
              data-testid="input-hangup-message"
            />
          </div>
        )}

        {nodeType === "condition" && (
          <>
            <div>
              <Label htmlFor="variable">Variable</Label>
              <Select value={config.variable || "from"} onValueChange={(v) => updateConfig("variable", v)}>
                <SelectTrigger data-testid="select-condition-variable">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="from">Caller Number (from)</SelectItem>
                  <SelectItem value="to">Dialed Number (to)</SelectItem>
                  <SelectItem value="userInput">User Input</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="operator">Operator</Label>
              <Select value={config.operator || "equals"} onValueChange={(v) => updateConfig("operator", v)}>
                <SelectTrigger data-testid="select-condition-operator">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="equals">Equals</SelectItem>
                  <SelectItem value="contains">Contains</SelectItem>
                  <SelectItem value="greaterThan">Greater Than</SelectItem>
                  <SelectItem value="lessThan">Less Than</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="value">Value</Label>
              <Input
                id="value"
                value={config.value || ""}
                onChange={(e) => updateConfig("value", e.target.value)}
                placeholder="Comparison value"
                data-testid="input-condition-value"
              />
            </div>
          </>
        )}

        {nodeType === "directory" && (
          <>
            <div>
              <Label htmlFor="prompt">Directory Prompt</Label>
              <Textarea
                id="prompt"
                value={config.prompt || ""}
                onChange={(e) => updateConfig("prompt", e.target.value)}
                placeholder="Please say the name of the person you want to reach"
                rows={3}
                data-testid="input-directory-prompt"
              />
            </div>
            <div>
              <Label htmlFor="timeout">Input Timeout (seconds)</Label>
              <Input
                id="timeout"
                type="number"
                min="5"
                max="30"
                value={config.timeout || 10}
                onChange={(e) => updateConfig("timeout", parseInt(e.target.value))}
                data-testid="input-directory-timeout"
              />
            </div>
            <div>
              <Label htmlFor="retryPrompt">Retry Prompt (optional)</Label>
              <Textarea
                id="retryPrompt"
                value={config.retryPrompt || ""}
                onChange={(e) => updateConfig("retryPrompt", e.target.value)}
                placeholder="Sorry, we could not find that person. Please try again."
                rows={2}
                data-testid="input-directory-retry"
              />
            </div>
          </>
        )}

        <Button onClick={handleSave} className="w-full" data-testid="button-save-properties">
          Save Changes
        </Button>
      </CardContent>
    </Card>
  );
}
