import { useState, useEffect } from "react";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Building2, Pencil, Users, Network, Phone, Star, Plus, PhoneForwarded, Settings2, CheckCircle2, XCircle, AlertCircle, Loader2, MessageSquare, Edit, Trash2 } from "lucide-react";
import { EditPortalDialog } from "@/components/dialogs/edit-portal-dialog";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/providers/AuthProvider";
import { usePortals, useNumberAssignments } from "@/lib/api";

interface TwilioConfig {
  id?: string;
  organizationId: string;
  subaccountSid: string | null;
  subaccountAuthToken?: string | null; // Never returned from API for security
  twimlAppSid: string | null;
  messagingServiceSid: string | null;
  a2pCampaignSid: string | null;
  a2pBrandSid: string | null;
  voiceWebhookUrl: string | null;
  smsWebhookUrl: string | null;
  statusCallbackUrl: string | null;
  status: 'active' | 'pending' | 'error' | 'disabled';
  usesMasterAccount: boolean;
  lastValidatedAt: string | null;
  lastError: string | null;
}

interface Organization {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  _count?: {
    memberships: number;
    portals: number;
  };
  portals?: Portal[];
}

interface Portal {
  id: string;
  name: string;
  status: string;
  isPrimary: boolean;
  organizationId: string;
}


export default function Settings() {
  const { activeOrgId, memberships } = useAuth();
  const [isEditNameDialogOpen, setIsEditNameDialogOpen] = useState(false);
  const [newOrgName, setNewOrgName] = useState("");
  const [showCreatePortal, setShowCreatePortal] = useState(false);
  const [newPortalData, setNewPortalData] = useState({
    name: "",
    hubspotPortalId: "",
    clientId: "",
    clientSecret: "",
    accessToken: "",
    refreshToken: "",
  });
  const [forwardingNumber, setForwardingNumber] = useState("");
  const [forwardingAlertsEnabled, setForwardingAlertsEnabled] = useState(true);
  const [cellOnlyMode, setCellOnlyMode] = useState(false);
  const [isEditingForwarding, setIsEditingForwarding] = useState(false);
  const [smsForwardingEnabled, setSmsForwardingEnabled] = useState(false);
  const [smsForwardingNumber, setSmsForwardingNumber] = useState("");
  const [isEditingSmsForwarding, setIsEditingSmsForwarding] = useState(false);
  const [isEditingTwilioConfig, setIsEditingTwilioConfig] = useState(false);
  const [editingPortal, setEditingPortal] = useState<any>(null);
  const [twilioFormData, setTwilioFormData] = useState({
    subaccountSid: "",
    subaccountAuthToken: "",
    twimlAppSid: "",
    messagingServiceSid: "",
    a2pCampaignSid: "",
    a2pBrandSid: "",
    voiceWebhookUrl: "",
    smsWebhookUrl: "",
    statusCallbackUrl: "",
  });
  const queryClient = useQueryClient();

  // Check if user is admin for the active org
  const currentMembership = memberships.find(m => m.organizationId === activeOrgId);
  const isOrgAdmin = currentMembership?.role === 'admin' || currentMembership?.role === 'platform_admin';

  const { data: organization, isLoading } = useQuery<Organization>({
    queryKey: ["/api/org/organizations", activeOrgId],
    queryFn: async () => {
      if (!activeOrgId) throw new Error("No active organization");
      const response = await fetch(`/api/org/organizations/${activeOrgId}`, {
        credentials: "include",
      });
      if (!response.ok) throw new Error("Failed to fetch organization");
      return response.json();
    },
    enabled: Boolean(activeOrgId),
  });

  const { data: portals = [] } = usePortals(activeOrgId);
  const { data: numberAssignments = [] } = useNumberAssignments(activeOrgId);

  // Fetch user's forwarding number
  const { data: forwardingData } = useQuery({
    queryKey: ["/api/me/forwarding"],
    queryFn: async () => {
      const response = await fetch("/api/me/forwarding", { credentials: "include" });
      if (!response.ok) throw new Error("Failed to fetch forwarding number");
      return response.json();
    },
  });

  // Initialize forwarding settings when data loads
  useEffect(() => {
    if (forwardingData?.forwardingPhoneNumber) {
      setForwardingNumber(forwardingData.forwardingPhoneNumber);
    }
    if (forwardingData?.forwardingAlertsEnabled !== undefined) {
      setForwardingAlertsEnabled(forwardingData.forwardingAlertsEnabled);
    }
    if (forwardingData?.cellOnlyMode !== undefined) {
      setCellOnlyMode(forwardingData.cellOnlyMode);
    }
  }, [forwardingData]);

  // Fetch user's SMS forwarding settings
  const { data: smsForwardingData } = useQuery({
    queryKey: ["/api/me/sms-forwarding"],
    queryFn: async () => {
      const response = await fetch("/api/me/sms-forwarding", { credentials: "include" });
      if (!response.ok) throw new Error("Failed to fetch SMS forwarding settings");
      return response.json();
    },
  });

  // Initialize SMS forwarding settings when data loads
  useEffect(() => {
    if (smsForwardingData) {
      setSmsForwardingEnabled(smsForwardingData.enabled || false);
      setSmsForwardingNumber(smsForwardingData.number || "");
    }
  }, [smsForwardingData]);

  // Fetch Twilio config for org admins
  const { data: twilioConfig, isLoading: twilioConfigLoading } = useQuery<TwilioConfig>({
    queryKey: ["/api/org/twilio-config", activeOrgId],
    queryFn: async () => {
      if (!activeOrgId) throw new Error("No active organization");
      const response = await fetch(`/api/org/${activeOrgId}/twilio-config`, {
        credentials: "include",
      });
      if (!response.ok) throw new Error("Failed to fetch Twilio config");
      return response.json();
    },
    enabled: Boolean(activeOrgId) && isOrgAdmin,
  });

  // Initialize Twilio form data when config loads
  useEffect(() => {
    if (twilioConfig) {
      setTwilioFormData({
        subaccountSid: twilioConfig.subaccountSid || "",
        subaccountAuthToken: "", // Never pre-fill auth token for security
        twimlAppSid: twilioConfig.twimlAppSid || "",
        messagingServiceSid: twilioConfig.messagingServiceSid || "",
        a2pCampaignSid: twilioConfig.a2pCampaignSid || "",
        a2pBrandSid: twilioConfig.a2pBrandSid || "",
        voiceWebhookUrl: twilioConfig.voiceWebhookUrl || "",
        smsWebhookUrl: twilioConfig.smsWebhookUrl || "",
        statusCallbackUrl: twilioConfig.statusCallbackUrl || "",
      });
    }
  }, [twilioConfig]);

  // Update Twilio config mutation
  const updateTwilioConfig = useMutation({
    mutationFn: async (data: Partial<TwilioConfig>) => {
      const response = await fetch(`/api/org/${activeOrgId}/twilio-config`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        credentials: "include",
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to update Twilio configuration");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/org/twilio-config", activeOrgId] });
      toast.success("Twilio configuration updated successfully");
      setIsEditingTwilioConfig(false);
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  // Validate Twilio config mutation
  const validateTwilioConfig = useMutation({
    mutationFn: async () => {
      const response = await fetch(`/api/org/${activeOrgId}/twilio-config/validate`, {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to validate Twilio configuration");
      }
      return response.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/org/twilio-config", activeOrgId] });
      if (data.valid) {
        toast.success("Twilio configuration validated successfully");
      } else {
        toast.error(data.error || "Validation failed");
      }
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const handleSaveTwilioConfig = () => {
    // Only include auth token if it was actually entered (not empty)
    const dataToSave: Record<string, any> = {
      ...twilioFormData,
      usesMasterAccount: !twilioFormData.subaccountSid,
    };
    
    // Don't send empty auth token (preserves existing token if not changed)
    if (!dataToSave.subaccountAuthToken) {
      delete dataToSave.subaccountAuthToken;
    }
    
    updateTwilioConfig.mutate(dataToSave);
  };

  const updateForwardingNumber = useMutation({
    mutationFn: async (phoneNumber: string) => {
      const response = await fetch("/api/me/forwarding", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forwardingPhoneNumber: phoneNumber || null }),
        credentials: "include",
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to update forwarding number");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/me/forwarding"] });
      toast.success("Call forwarding number updated successfully");
      setIsEditingForwarding(false);
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const updateForwardingAlerts = useMutation({
    mutationFn: async (alertsEnabled: boolean) => {
      const response = await fetch("/api/me/forwarding", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forwardingAlertsEnabled: alertsEnabled }),
        credentials: "include",
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to update forwarding alerts");
      }
      return response.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/me/forwarding"] });
      toast.success(data.forwardingAlertsEnabled ? "Call alerts enabled" : "Call alerts disabled");
    },
    onError: (error: Error) => {
      toast.error(error.message);
      // Revert the toggle on error
      setForwardingAlertsEnabled(!forwardingAlertsEnabled);
    },
  });

  const updateCellOnlyMode = useMutation({
    mutationFn: async (enabled: boolean) => {
      const response = await fetch("/api/me/forwarding", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cellOnlyMode: enabled }),
        credentials: "include",
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to update cell only mode");
      }
      return response.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/me/forwarding"] });
      toast.success(data.cellOnlyMode ? "Cell Only Mode enabled - calls will go directly to your phone" : "Cell Only Mode disabled - browser softphone enabled");
    },
    onError: (error: Error) => {
      toast.error(error.message);
      // Revert the toggle on error
      setCellOnlyMode(!cellOnlyMode);
    },
  });

  const updateSmsForwarding = useMutation({
    mutationFn: async ({ enabled, number }: { enabled: boolean; number: string }) => {
      const response = await fetch("/api/me/sms-forwarding", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled, number: number || null }),
        credentials: "include",
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to update SMS forwarding settings");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/me/sms-forwarding"] });
      toast.success("SMS forwarding settings updated successfully");
      setIsEditingSmsForwarding(false);
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const updateOrgName = useMutation({
    mutationFn: async (name: string) => {
      const response = await fetch(`/api/org/organizations/${activeOrgId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
        credentials: "include",
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to update organization");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/org/organizations", activeOrgId] });
      toast.success("Organization name updated successfully");
      setIsEditNameDialogOpen(false);
      setNewOrgName("");
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const handleUpdateName = () => {
    if (!newOrgName.trim()) {
      toast.error("Organization name is required");
      return;
    }
    updateOrgName.mutate(newOrgName.trim());
  };

  const setPrimaryPortal = useMutation({
    mutationFn: async ({ portalId, isPrimary }: { portalId: string; isPrimary: boolean }) => {
      const response = await fetch(`/api/portals/${portalId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPrimary }),
        credentials: "include",
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to update primary portal");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["portals"] });
      toast.success("Primary portal updated");
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const testPortalConnection = useMutation({
    mutationFn: async (portalId: string) => {
      const response = await fetch(`/api/portals/${portalId}/health`, {
        credentials: "include",
      });
      if (!response.ok) {
        throw new Error("Failed to test connection");
      }
      return response.json();
    },
    onSuccess: (data) => {
      if (data.healthy) {
        toast.success(`Connected to HubSpot! Found ${data.ownersCount} owners.`);
        queryClient.invalidateQueries({ queryKey: ["portals"] });
      } else {
        toast.error(data.error || "Connection failed");
      }
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const deletePortal = useMutation({
    mutationFn: async (portalId: string) => {
      const response = await fetch(`/api/portals/${portalId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: "Failed to delete portal" }));
        throw new Error(error.error || "Failed to delete portal");
      }
      return true;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["portals"] });
      queryClient.invalidateQueries({ queryKey: ["/api/org/organizations", activeOrgId] });
      toast.success("Portal deleted successfully");
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const handleDeletePortal = (portal: Portal) => {
    if (confirm(`Are you sure you want to delete the portal "${portal.name}"? This cannot be undone.`)) {
      deletePortal.mutate(portal.id);
    }
  };

  const createPortal = useMutation({
    mutationFn: async (data: typeof newPortalData) => {
      if (!activeOrgId) throw new Error("No active organization");
      const response = await fetch("/api/portals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, organizationId: activeOrgId, status: "connected" }),
        credentials: "include",
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to create portal");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["portals"] });
      queryClient.invalidateQueries({ queryKey: ["/api/org/organizations", activeOrgId] });
      toast.success("Portal created successfully");
      setShowCreatePortal(false);
      setNewPortalData({
        name: "",
        hubspotPortalId: "",
        clientId: "",
        clientSecret: "",
        accessToken: "",
        refreshToken: "",
      });
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const handleCreatePortal = () => {
    if (!newPortalData.name.trim() || !newPortalData.hubspotPortalId.trim()) {
      toast.error("Portal name and HubSpot Portal ID are required");
      return;
    }
    createPortal.mutate(newPortalData);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900"></div>
      </div>
    );
  }

  if (!organization) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        <Building2 className="w-12 h-12 mx-auto mb-3 opacity-50" />
        <p>Organization not found</p>
      </div>
    );
  }

  const primaryPortal = portals.find((p: Portal) => p.isPrimary);

  return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Organization Overview</h1>
          <p className="text-muted-foreground mt-1">
            View and manage your organization details
          </p>
        </div>

        {/* Organization Overview */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>Organization Details</CardTitle>
                <CardDescription>Basic information about your organization</CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setNewOrgName(organization.name);
                  setIsEditNameDialogOpen(true);
                }}
                data-testid="button-edit-org-name"
              >
                <Pencil className="w-4 h-4 mr-2" />
                Edit Name
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <div>
                <p className="text-sm text-muted-foreground mb-1">Organization Name</p>
                <p className="text-lg font-semibold" data-testid="text-org-name">{organization.name}</p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground mb-1">Members</p>
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-muted-foreground" />
                  <p className="text-lg font-semibold" data-testid="text-members-count">
                    {(organization as any).memberships?.length || 0}
                  </p>
                </div>
              </div>
              <div>
                <p className="text-sm text-muted-foreground mb-1">Portals</p>
                <div className="flex items-center gap-2">
                  <Network className="w-4 h-4 text-muted-foreground" />
                  <p className="text-lg font-semibold" data-testid="text-portals-count">
                    {portals.length}
                  </p>
                </div>
              </div>
              <div>
                <p className="text-sm text-muted-foreground mb-1">Phone Numbers</p>
                <div className="flex items-center gap-2">
                  <Phone className="w-4 h-4 text-muted-foreground" />
                  <p className="text-lg font-semibold" data-testid="text-numbers-count">
                    {numberAssignments.length}
                  </p>
                </div>
              </div>
            </div>
            <Separator className="my-4" />
            <div>
              <p className="text-sm text-muted-foreground mb-1">Created</p>
              <p className="text-sm">{new Date(organization.createdAt).toLocaleString()}</p>
            </div>
          </CardContent>
        </Card>

        {/* Call Forwarding Settings */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <PhoneForwarded className="w-5 h-5" />
                  Call Forwarding
                </CardTitle>
                <CardDescription>
                  Set your personal phone number to receive calls when the mobile app is not active
                </CardDescription>
              </div>
              {!isEditingForwarding && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsEditingForwarding(true)}
                  data-testid="button-edit-forwarding"
                >
                  <Pencil className="w-4 h-4 mr-2" />
                  {forwardingNumber ? "Edit" : "Set Up"}
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {isEditingForwarding ? (
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="forwarding-number">Forwarding Phone Number</Label>
                  <Input
                    id="forwarding-number"
                    type="tel"
                    placeholder="+15551234567"
                    value={forwardingNumber}
                    onChange={(e) => setForwardingNumber(e.target.value)}
                    data-testid="input-forwarding-number"
                  />
                  <p className="text-sm text-muted-foreground">
                    Enter your cell phone number in E.164 format (e.g., +15551234567). Calls will forward here when you're not using the app.
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    onClick={() => updateForwardingNumber.mutate(forwardingNumber)}
                    disabled={updateForwardingNumber.isPending}
                    data-testid="button-save-forwarding"
                  >
                    {updateForwardingNumber.isPending ? "Saving..." : "Save"}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setForwardingNumber(forwardingData?.forwardingPhoneNumber || "");
                      setIsEditingForwarding(false);
                    }}
                    data-testid="button-cancel-forwarding"
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {forwardingNumber ? (
                  <div className="flex items-center gap-2">
                    <Phone className="w-4 h-4 text-muted-foreground" />
                    <p className="text-lg font-semibold" data-testid="text-forwarding-number">
                      {forwardingNumber}
                    </p>
                  </div>
                ) : (
                  <p className="text-muted-foreground" data-testid="text-no-forwarding">
                    No forwarding number configured. Calls will go to voicemail when the app is not active.
                  </p>
                )}
                
                {/* Call Alert Toggle */}
                {forwardingNumber && (
                  <div className="flex items-center justify-between border-t pt-4">
                    <div className="space-y-0.5">
                      <Label htmlFor="forwarding-alerts" className="font-medium">
                        Work Call Alerts
                      </Label>
                      <p className="text-sm text-muted-foreground">
                        Get an SMS and audio announcement when work calls forward to your phone
                      </p>
                    </div>
                    <Switch
                      id="forwarding-alerts"
                      checked={forwardingAlertsEnabled}
                      onCheckedChange={(checked) => {
                        setForwardingAlertsEnabled(checked);
                        updateForwardingAlerts.mutate(checked);
                      }}
                      disabled={updateForwardingAlerts.isPending}
                      data-testid="switch-forwarding-alerts"
                    />
                  </div>
                )}

                {/* Cell Only Mode */}
                <div className="flex items-center justify-between py-3 border-t">
                  <div className="space-y-0.5">
                    <Label htmlFor="cell-only-mode" className="text-sm font-medium">
                      Cell Only Mode
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Skip the browser softphone and send calls directly to your cell phone
                    </p>
                  </div>
                  <Switch
                    id="cell-only-mode"
                    checked={cellOnlyMode}
                    onCheckedChange={(checked) => {
                      setCellOnlyMode(checked);
                      updateCellOnlyMode.mutate(checked);
                    }}
                    disabled={updateCellOnlyMode.isPending || !forwardingData?.forwardingPhoneNumber}
                    data-testid="switch-cell-only-mode"
                  />
                </div>
                {!forwardingData?.forwardingPhoneNumber && (
                  <p className="text-xs text-amber-600 mt-1">
                    Set a forwarding number above to enable Cell Only Mode
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* SMS Forwarding Settings */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <MessageSquare className="w-5 h-5" />
                  SMS Forwarding
                </CardTitle>
                <CardDescription>
                  Forward text messages to your personal phone and reply directly (Google Voice-style)
                </CardDescription>
              </div>
              {!isEditingSmsForwarding && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsEditingSmsForwarding(true)}
                  data-testid="button-edit-sms-forwarding"
                >
                  <Pencil className="w-4 h-4 mr-2" />
                  {smsForwardingEnabled ? "Edit" : "Set Up"}
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {isEditingSmsForwarding ? (
              <div className="space-y-4">
                <div className="flex items-center space-x-2">
                  <Switch
                    id="sms-forwarding-enabled"
                    checked={smsForwardingEnabled}
                    onCheckedChange={setSmsForwardingEnabled}
                    data-testid="switch-sms-forwarding"
                  />
                  <Label htmlFor="sms-forwarding-enabled">Enable SMS Forwarding</Label>
                </div>
                {smsForwardingEnabled && (
                  <div className="space-y-2">
                    <Label htmlFor="sms-forwarding-number">Forward to Phone Number</Label>
                    <Input
                      id="sms-forwarding-number"
                      type="tel"
                      placeholder="+15551234567"
                      value={smsForwardingNumber}
                      onChange={(e) => setSmsForwardingNumber(e.target.value)}
                      data-testid="input-sms-forwarding-number"
                    />
                    <p className="text-sm text-muted-foreground">
                      Messages will be forwarded with format: "[Nuage] Contact Name (Company): message". 
                      Reply directly from your phone to respond through Nuage Call.
                    </p>
                  </div>
                )}
                <div className="flex gap-2">
                  <Button
                    onClick={() => updateSmsForwarding.mutate({ enabled: smsForwardingEnabled, number: smsForwardingNumber })}
                    disabled={updateSmsForwarding.isPending || (smsForwardingEnabled && !smsForwardingNumber)}
                    data-testid="button-save-sms-forwarding"
                  >
                    {updateSmsForwarding.isPending ? "Saving..." : "Save"}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setSmsForwardingEnabled(smsForwardingData?.enabled || false);
                      setSmsForwardingNumber(smsForwardingData?.number || "");
                      setIsEditingSmsForwarding(false);
                    }}
                    data-testid="button-cancel-sms-forwarding"
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <div>
                {smsForwardingEnabled ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="default" className="bg-green-500">Enabled</Badge>
                    </div>
                    <div className="flex items-center gap-2">
                      <MessageSquare className="w-4 h-4 text-muted-foreground" />
                      <p className="text-lg font-semibold" data-testid="text-sms-forwarding-number">
                        {smsForwardingNumber}
                      </p>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Messages are forwarded to your phone. Reply directly to respond through Nuage Call.
                    </p>
                  </div>
                ) : (
                  <p className="text-muted-foreground" data-testid="text-no-sms-forwarding">
                    SMS forwarding is disabled. Enable it to receive text messages on your personal phone.
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Telephony Settings - Admin Only */}
        {isOrgAdmin && (
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Settings2 className="w-5 h-5" />
                    Telephony Settings
                  </CardTitle>
                  <CardDescription>
                    Configure Twilio telephony settings for your organization
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => validateTwilioConfig.mutate()}
                    disabled={validateTwilioConfig.isPending}
                    data-testid="button-validate-twilio"
                  >
                    {validateTwilioConfig.isPending ? (
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 mr-2" />
                    )}
                    Validate
                  </Button>
                  {!isEditingTwilioConfig && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setIsEditingTwilioConfig(true)}
                      data-testid="button-edit-twilio"
                    >
                      <Pencil className="w-4 h-4 mr-2" />
                      Configure
                    </Button>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {twilioConfigLoading ? (
                <div className="flex items-center justify-center py-4">
                  <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                </div>
              ) : isEditingTwilioConfig ? (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="subaccount-sid">Subaccount SID</Label>
                      <Input
                        id="subaccount-sid"
                        placeholder="AC... (leave empty to use master account)"
                        value={twilioFormData.subaccountSid}
                        onChange={(e) => setTwilioFormData({ ...twilioFormData, subaccountSid: e.target.value })}
                        data-testid="input-subaccount-sid"
                      />
                      <p className="text-xs text-muted-foreground">Leave empty to use the platform master Twilio account</p>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="subaccount-auth-token">Subaccount Auth Token</Label>
                      <Input
                        id="subaccount-auth-token"
                        type="password"
                        placeholder="Enter auth token (required if using subaccount)"
                        value={twilioFormData.subaccountAuthToken}
                        onChange={(e) => setTwilioFormData({ ...twilioFormData, subaccountAuthToken: e.target.value })}
                        data-testid="input-subaccount-auth-token"
                      />
                      <p className="text-xs text-muted-foreground">Required when using a dedicated subaccount</p>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="twiml-app-sid">TwiML App SID</Label>
                      <Input
                        id="twiml-app-sid"
                        placeholder="AP..."
                        value={twilioFormData.twimlAppSid}
                        onChange={(e) => setTwilioFormData({ ...twilioFormData, twimlAppSid: e.target.value })}
                        data-testid="input-twiml-app-sid"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="messaging-service-sid">Messaging Service SID</Label>
                      <Input
                        id="messaging-service-sid"
                        placeholder="MG..."
                        value={twilioFormData.messagingServiceSid}
                        onChange={(e) => setTwilioFormData({ ...twilioFormData, messagingServiceSid: e.target.value })}
                        data-testid="input-messaging-service-sid"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="a2p-campaign-sid">A2P Campaign SID</Label>
                      <Input
                        id="a2p-campaign-sid"
                        placeholder="QE..."
                        value={twilioFormData.a2pCampaignSid}
                        onChange={(e) => setTwilioFormData({ ...twilioFormData, a2pCampaignSid: e.target.value })}
                        data-testid="input-a2p-campaign-sid"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="a2p-brand-sid">A2P Brand SID</Label>
                      <Input
                        id="a2p-brand-sid"
                        placeholder="BN..."
                        value={twilioFormData.a2pBrandSid}
                        onChange={(e) => setTwilioFormData({ ...twilioFormData, a2pBrandSid: e.target.value })}
                        data-testid="input-a2p-brand-sid"
                      />
                    </div>
                  </div>

                  <Separator />

                  <div className="space-y-4">
                    <h4 className="font-medium">Webhook URLs</h4>
                    <div className="grid grid-cols-1 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="voice-webhook-url">Voice Webhook URL</Label>
                        <Input
                          id="voice-webhook-url"
                          placeholder="https://..."
                          value={twilioFormData.voiceWebhookUrl}
                          onChange={(e) => setTwilioFormData({ ...twilioFormData, voiceWebhookUrl: e.target.value })}
                          data-testid="input-voice-webhook-url"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="sms-webhook-url">SMS Webhook URL</Label>
                        <Input
                          id="sms-webhook-url"
                          placeholder="https://..."
                          value={twilioFormData.smsWebhookUrl}
                          onChange={(e) => setTwilioFormData({ ...twilioFormData, smsWebhookUrl: e.target.value })}
                          data-testid="input-sms-webhook-url"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="status-callback-url">Status Callback URL</Label>
                        <Input
                          id="status-callback-url"
                          placeholder="https://..."
                          value={twilioFormData.statusCallbackUrl}
                          onChange={(e) => setTwilioFormData({ ...twilioFormData, statusCallbackUrl: e.target.value })}
                          data-testid="input-status-callback-url"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex gap-2 pt-4">
                    <Button
                      onClick={handleSaveTwilioConfig}
                      disabled={updateTwilioConfig.isPending}
                      data-testid="button-save-twilio-config"
                    >
                      {updateTwilioConfig.isPending ? "Saving..." : "Save Configuration"}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => {
                        if (twilioConfig) {
                          setTwilioFormData({
                            subaccountSid: twilioConfig.subaccountSid || "",
                            subaccountAuthToken: "",
                            twimlAppSid: twilioConfig.twimlAppSid || "",
                            messagingServiceSid: twilioConfig.messagingServiceSid || "",
                            a2pCampaignSid: twilioConfig.a2pCampaignSid || "",
                            a2pBrandSid: twilioConfig.a2pBrandSid || "",
                            voiceWebhookUrl: twilioConfig.voiceWebhookUrl || "",
                            smsWebhookUrl: twilioConfig.smsWebhookUrl || "",
                            statusCallbackUrl: twilioConfig.statusCallbackUrl || "",
                          });
                        }
                        setIsEditingTwilioConfig(false);
                      }}
                      data-testid="button-cancel-twilio-config"
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-muted-foreground">Status:</span>
                      {twilioConfig?.status === 'active' ? (
                        <Badge variant="default" className="bg-green-100 text-green-800 border-green-300">
                          <CheckCircle2 className="w-3 h-3 mr-1" />
                          Active
                        </Badge>
                      ) : twilioConfig?.status === 'error' ? (
                        <Badge variant="destructive">
                          <XCircle className="w-3 h-3 mr-1" />
                          Error
                        </Badge>
                      ) : (
                        <Badge variant="secondary">
                          <AlertCircle className="w-3 h-3 mr-1" />
                          Pending
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-muted-foreground">Account:</span>
                      <Badge variant="outline">
                        {twilioConfig?.usesMasterAccount !== false ? "Master Account" : "Subaccount"}
                      </Badge>
                    </div>
                  </div>

                  {twilioConfig?.lastError && (
                    <div className="p-3 bg-red-50 border border-red-200 rounded-md">
                      <p className="text-sm text-red-800">{twilioConfig.lastError}</p>
                    </div>
                  )}

                  <Separator />

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
                    <div className="min-w-0">
                      <p className="text-muted-foreground">Subaccount SID</p>
                      <p className="font-mono text-xs truncate" title={twilioConfig?.subaccountSid || undefined}>
                        {twilioConfig?.subaccountSid || "Using master account"}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-muted-foreground">TwiML App SID</p>
                      <p className="font-mono text-xs truncate" title={twilioConfig?.twimlAppSid || undefined}>
                        {twilioConfig?.twimlAppSid || "Not configured"}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-muted-foreground">Messaging Service</p>
                      <p className="font-mono text-xs truncate" title={twilioConfig?.messagingServiceSid || undefined}>
                        {twilioConfig?.messagingServiceSid || "Not configured"}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-muted-foreground">A2P Campaign</p>
                      <p className="font-mono text-xs truncate" title={twilioConfig?.a2pCampaignSid || undefined}>
                        {twilioConfig?.a2pCampaignSid || "Not configured"}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-muted-foreground">A2P Brand</p>
                      <p className="font-mono text-xs truncate" title={twilioConfig?.a2pBrandSid || undefined}>
                        {twilioConfig?.a2pBrandSid || "Not configured"}
                      </p>
                    </div>
                    {twilioConfig?.lastValidatedAt && (
                      <div>
                        <p className="text-muted-foreground">Last Validated</p>
                        <p>{new Date(twilioConfig.lastValidatedAt).toLocaleString()}</p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Portals Section */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>HubSpot Portals</CardTitle>
                <CardDescription>
                  Manage your HubSpot portal connections
                </CardDescription>
              </div>
              <Button
                size="sm"
                onClick={() => setShowCreatePortal(true)}
                data-testid="button-add-portal"
              >
                <Plus className="w-4 h-4 mr-2" />
                Add Portal
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {showCreatePortal && (
              <Card>
                <CardContent className="pt-6 space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="portal-name">Portal Name *</Label>
                      <Input
                        id="portal-name"
                        placeholder="e.g., Acme, Globex"
                        value={newPortalData.name}
                        onChange={(e) => setNewPortalData({ ...newPortalData, name: e.target.value })}
                        data-testid="input-portal-name"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="hubspot-portal-id">HubSpot Portal ID *</Label>
                      <Input
                        id="hubspot-portal-id"
                        placeholder="e.g., 12345678"
                        value={newPortalData.hubspotPortalId}
                        onChange={(e) => setNewPortalData({ ...newPortalData, hubspotPortalId: e.target.value })}
                        data-testid="input-portal-id"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="client-id">Client ID</Label>
                      <Input
                        id="client-id"
                        placeholder="Optional"
                        value={newPortalData.clientId}
                        onChange={(e) => setNewPortalData({ ...newPortalData, clientId: e.target.value })}
                        data-testid="input-client-id"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="client-secret">Client Secret</Label>
                      <Input
                        id="client-secret"
                        type="password"
                        placeholder="Optional"
                        value={newPortalData.clientSecret}
                        onChange={(e) => setNewPortalData({ ...newPortalData, clientSecret: e.target.value })}
                        data-testid="input-client-secret"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="access-token">Access Token</Label>
                      <Input
                        id="access-token"
                        type="password"
                        placeholder="Optional"
                        value={newPortalData.accessToken}
                        onChange={(e) => setNewPortalData({ ...newPortalData, accessToken: e.target.value })}
                        data-testid="input-access-token"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="refresh-token">Refresh Token</Label>
                      <Input
                        id="refresh-token"
                        type="password"
                        placeholder="Optional"
                        value={newPortalData.refreshToken}
                        onChange={(e) => setNewPortalData({ ...newPortalData, refreshToken: e.target.value })}
                        data-testid="input-refresh-token"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2 pt-4">
                    <Button
                      variant="outline"
                      onClick={() => {
                        setShowCreatePortal(false);
                        setNewPortalData({
                          name: "",
                          hubspotPortalId: "",
                          clientId: "",
                          clientSecret: "",
                          accessToken: "",
                          refreshToken: "",
                        });
                      }}
                      disabled={createPortal.isPending}
                      data-testid="button-cancel-portal"
                    >
                      Cancel
                    </Button>
                    <Button
                      onClick={handleCreatePortal}
                      disabled={createPortal.isPending}
                      data-testid="button-save-portal"
                    >
                      {createPortal.isPending ? "Creating..." : "Create Portal"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}
            
            {portals.length === 0 && !showCreatePortal ? (
              <div className="text-center py-8 text-muted-foreground">
                <Network className="w-12 h-12 mx-auto mb-3 opacity-50" />
                <p>No portals configured</p>
                <p className="text-sm mt-2">
                  Click "Add Portal" to create your first HubSpot portal connection
                </p>
              </div>
            ) : portals.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Portal Name</TableHead>
                    <TableHead>Users</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Primary</TableHead>
                    <TableHead>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {portals.map((portal: Portal) => (
                    <TableRow key={portal.id} data-testid={`portal-row-${portal.id}`}>
                      <TableCell className="font-medium">{portal.name}</TableCell>
                      <TableCell data-testid={`text-portal-users-${portal.id}`}>
                        <div className="flex items-center gap-1">
                          <Users className="w-4 h-4 text-muted-foreground" />
                          <span>{(portal as any).userCount || 0}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={portal.status === "connected" ? "default" : "destructive"}
                          data-testid={`badge-status-${portal.id}`}
                        >
                          {portal.status}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          {portal.isPrimary ? (
                            <Badge variant="secondary" className="bg-yellow-100 text-yellow-800 border-yellow-300">
                              <Star className="w-3 h-3 mr-1 fill-current" />
                              Primary
                            </Badge>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setPrimaryPortal.mutate({ portalId: portal.id, isPrimary: true })}
                              disabled={setPrimaryPortal.isPending}
                              data-testid={`button-set-primary-${portal.id}`}
                            >
                              Set as Primary
                            </Button>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => testPortalConnection.mutate(portal.id)}
                            disabled={testPortalConnection.isPending}
                            data-testid={`button-test-portal-${portal.id}`}
                          >
                            {testPortalConnection.isPending ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-4 h-4 mr-1" />
                            )}
                            Test
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setEditingPortal(portal)}
                            data-testid={`button-edit-portal-${portal.id}`}
                          >
                            <Edit className="w-4 h-4 mr-1" />
                            Edit
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="text-destructive hover:bg-destructive/10"
                            onClick={() => handleDeletePortal(portal)}
                            disabled={deletePortal.isPending}
                            data-testid={`button-delete-portal-${portal.id}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : null}
          </CardContent>
        </Card>


        {/* Edit Name Dialog */}
        <Dialog open={isEditNameDialogOpen} onOpenChange={setIsEditNameDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Edit Organization Name</DialogTitle>
              <DialogDescription>
                Update the name of your organization
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="org-name">Organization Name</Label>
                <Input
                  id="org-name"
                  value={newOrgName}
                  onChange={(e) => setNewOrgName(e.target.value)}
                  placeholder="Enter organization name"
                  data-testid="input-org-name"
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setIsEditNameDialogOpen(false)}
                data-testid="button-cancel-edit"
              >
                Cancel
              </Button>
              <Button
                onClick={handleUpdateName}
                disabled={updateOrgName.isPending}
                data-testid="button-save-org-name"
              >
                {updateOrgName.isPending ? "Saving..." : "Save Changes"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Edit Portal Dialog */}
        {editingPortal && (
          <EditPortalDialog
            portal={editingPortal}
            open={!!editingPortal}
            onOpenChange={(open) => !open && setEditingPortal(null)}
          />
        )}
      </div>
  );
}
