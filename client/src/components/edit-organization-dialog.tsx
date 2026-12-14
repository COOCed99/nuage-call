import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Card, CardContent } from "@/components/ui/card";
import { toast } from "sonner";
import { Network, Users, Plus, Trash2, Pencil, Star } from "lucide-react";
import { Switch } from "@/components/ui/switch";

interface Portal {
  id: string;
  organizationId: string;
  name: string;
  hubspotPortalId: string;
  accessToken: string;
  status: string;
  isPrimary: boolean;
  createdAt: string;
  updatedAt: string;
}

interface Membership {
  id: string;
  organizationId: string;
  authUserId: string;
  role: 'platform_admin' | 'admin' | 'salesperson';
  createdAt: string;
  updatedAt: string;
  authUserEmail: string | null;
  authUserName: string | null;
}

interface OrganizationDetails {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
  portals: Portal[];
  memberships: Membership[];
}

interface EditOrganizationDialogProps {
  organizationId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function EditOrganizationDialog({
  organizationId,
  open,
  onOpenChange,
}: EditOrganizationDialogProps) {
  const [activeTab, setActiveTab] = useState("overview");
  const [orgName, setOrgName] = useState("");
  const [portalToDelete, setPortalToDelete] = useState<string | null>(null);
  const [memberToDelete, setMemberToDelete] = useState<string | null>(null);
  const [showCreatePortal, setShowCreatePortal] = useState(false);
  const [showAddMember, setShowAddMember] = useState(false);
  const [newPortalData, setNewPortalData] = useState({
    name: '',
    hubspotPortalId: '',
    clientId: '',
    clientSecret: '',
  });
  
  const queryClient = useQueryClient();

  const { data: organization, isLoading } = useQuery<OrganizationDetails>({
    queryKey: [`/api/org/organizations/${organizationId}`],
    enabled: !!organizationId && open,
  });

  // Update local state when organization data loads
  useEffect(() => {
    if (organization) {
      setOrgName(organization.name);
    }
  }, [organization]);

  const updateOrg = useMutation({
    mutationFn: async () => {
      const response = await fetch(`/api/org/organizations/${organizationId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: orgName }),
        credentials: "include",
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to update organization");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/org/all"] });
      queryClient.invalidateQueries({ queryKey: [`/api/org/organizations/${organizationId}`] });
      toast.success("Organization updated successfully");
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
        const error = await response.json();
        throw new Error(error.message || "Failed to delete portal");
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/org/organizations/${organizationId}`] });
      queryClient.invalidateQueries({ queryKey: ["/api/org/all"] });
      toast.success("Portal deleted successfully");
      setPortalToDelete(null);
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const createPortal = useMutation({
    mutationFn: async (data: { name: string; hubspotPortalId: string; clientId: string; clientSecret: string }) => {
      const response = await fetch(`/api/portals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          ...data, 
          organizationId: organizationId,
          status: 'disconnected',
          accessToken: '',
          refreshToken: '',
        }),
        credentials: "include",
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || error.message || "Failed to create portal");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/org/organizations/${organizationId}`] });
      queryClient.invalidateQueries({ queryKey: ["/api/org/all"] });
      toast.success("Portal created successfully. Use the Portals page to connect it via OAuth.");
      setShowCreatePortal(false);
      setNewPortalData({ name: '', hubspotPortalId: '', clientId: '', clientSecret: '' });
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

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
        throw new Error(error.message || "Failed to update portal");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/org/organizations/${organizationId}`] });
      queryClient.invalidateQueries({ queryKey: ["/api/org/all"] });
      toast.success("Primary portal updated");
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const deleteMember = useMutation({
    mutationFn: async (membershipId: string) => {
      const response = await fetch(`/api/platform-admin/memberships/${membershipId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to remove member");
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/org/organizations/${organizationId}`] });
      queryClient.invalidateQueries({ queryKey: ["/api/org/all"] });
      toast.success("Member removed successfully");
      setMemberToDelete(null);
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const handleUpdateOrg = () => {
    if (!orgName.trim()) {
      toast.error("Organization name is required");
      return;
    }
    updateOrg.mutate();
  };

  const getRoleBadgeVariant = (role: string) => {
    switch (role) {
      case 'platform_admin':
        return 'default';
      case 'admin':
        return 'secondary';
      case 'salesperson':
        return 'outline';
      default:
        return 'outline';
    }
  };

  const getRoleLabel = (role: string) => {
    switch (role) {
      case 'platform_admin':
        return 'Platform Admin';
      case 'admin':
        return 'Admin';
      case 'salesperson':
        return 'Salesperson';
      default:
        return role;
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Organization Settings</DialogTitle>
            <DialogDescription>
              Manage organization details, portals, and members
            </DialogDescription>
          </DialogHeader>

          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900"></div>
            </div>
          ) : organization ? (
            <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="overview" data-testid="tab-overview">
                  Overview
                </TabsTrigger>
                <TabsTrigger value="portals" data-testid="tab-portals">
                  Portals ({organization.portals.length})
                </TabsTrigger>
                <TabsTrigger value="members" data-testid="tab-members">
                  Members ({organization.memberships.length})
                </TabsTrigger>
              </TabsList>

              <TabsContent value="overview" className="space-y-4 mt-4">
                <Card>
                  <CardContent className="pt-6 space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="org-name">Organization Name</Label>
                      <Input
                        id="org-name"
                        value={orgName}
                        onChange={(e) => setOrgName(e.target.value)}
                        placeholder="Enter organization name"
                        data-testid="input-org-name"
                      />
                    </div>

                    <div className="space-y-2">
                      <Label>Organization Slug</Label>
                      <Input
                        value={organization.slug}
                        disabled
                        className="bg-muted"
                        data-testid="input-org-slug"
                      />
                      <p className="text-xs text-muted-foreground">
                        Auto-generated from organization name
                      </p>
                    </div>

                    <div className="space-y-2">
                      <Label>Created</Label>
                      <Input
                        value={new Date(organization.createdAt).toLocaleString()}
                        disabled
                        className="bg-muted"
                        data-testid="text-org-created"
                      />
                    </div>

                    <div className="flex justify-end gap-2 pt-4">
                      <Button
                        variant="outline"
                        onClick={() => onOpenChange(false)}
                        data-testid="button-cancel"
                      >
                        Cancel
                      </Button>
                      <Button
                        onClick={handleUpdateOrg}
                        disabled={updateOrg.isPending || orgName === organization.name}
                        data-testid="button-save-org"
                      >
                        {updateOrg.isPending ? "Saving..." : "Save Changes"}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="portals" className="space-y-4 mt-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-muted-foreground">
                    Manage HubSpot portals connected to this organization
                  </p>
                  <Button
                    size="sm"
                    onClick={() => setShowCreatePortal(true)}
                    data-testid="button-add-portal"
                  >
                    <Plus className="w-4 h-4 mr-2" />
                    Add Portal
                  </Button>
                </div>

                {showCreatePortal && (
                  <Card>
                    <CardContent className="pt-6 space-y-4">
                      <div className="space-y-2">
                        <Label htmlFor="portal-name">Portal Name</Label>
                        <Input
                          id="portal-name"
                          placeholder="e.g., Acme, Globex"
                          value={newPortalData.name}
                          onChange={(e) => setNewPortalData({ ...newPortalData, name: e.target.value })}
                          data-testid="input-portal-name"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="hubspot-portal-id">HubSpot Portal ID</Label>
                        <Input
                          id="hubspot-portal-id"
                          placeholder="12345678"
                          value={newPortalData.hubspotPortalId}
                          onChange={(e) => setNewPortalData({ ...newPortalData, hubspotPortalId: e.target.value })}
                          data-testid="input-hubspot-portal-id"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="client-id">HubSpot Client ID</Label>
                        <Input
                          id="client-id"
                          placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                          value={newPortalData.clientId}
                          onChange={(e) => setNewPortalData({ ...newPortalData, clientId: e.target.value })}
                          data-testid="input-client-id"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="client-secret">HubSpot Client Secret</Label>
                        <Input
                          id="client-secret"
                          type="password"
                          placeholder="••••••••••••••••"
                          value={newPortalData.clientSecret}
                          onChange={(e) => setNewPortalData({ ...newPortalData, clientSecret: e.target.value })}
                          data-testid="input-client-secret"
                        />
                      </div>
                      <div className="flex gap-2">
                        <Button
                          onClick={() => createPortal.mutate(newPortalData)}
                          disabled={
                            !newPortalData.name.trim() || 
                            !newPortalData.hubspotPortalId.trim() || 
                            !newPortalData.clientId.trim() || 
                            !newPortalData.clientSecret.trim() ||
                            createPortal.isPending
                          }
                          data-testid="button-create-portal"
                        >
                          {createPortal.isPending ? 'Creating...' : 'Create Portal'}
                        </Button>
                        <Button
                          variant="outline"
                          onClick={() => {
                            setShowCreatePortal(false);
                            setNewPortalData({ name: '', hubspotPortalId: '', clientId: '', clientSecret: '' });
                          }}
                          disabled={createPortal.isPending}
                          data-testid="button-cancel-create-portal"
                        >
                          Cancel
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                )}

                {organization.portals.length === 0 ? (
                  <Card>
                    <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                      <Network className="w-12 h-12 mb-3 opacity-50 text-muted-foreground" />
                      <p className="text-muted-foreground">No portals configured</p>
                      <p className="text-sm text-muted-foreground">
                        Add a HubSpot portal to get started
                      </p>
                    </CardContent>
                  </Card>
                ) : (
                  <Card>
                    <CardContent className="p-0">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Portal Name</TableHead>
                            <TableHead>HubSpot ID</TableHead>
                            <TableHead>Users</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead>Primary</TableHead>
                            <TableHead className="text-right">Actions</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {organization.portals.map((portal) => (
                            <TableRow key={portal.id} data-testid={`portal-row-${portal.id}`}>
                              <TableCell className="font-medium">
                                <div className="flex items-center gap-2">
                                  {portal.isPrimary && (
                                    <Star className="w-4 h-4 fill-yellow-400 text-yellow-400" data-testid={`primary-indicator-${portal.id}`} />
                                  )}
                                  {portal.name}
                                </div>
                              </TableCell>
                              <TableCell className="font-mono text-sm">
                                {portal.hubspotPortalId}
                              </TableCell>
                              <TableCell data-testid={`text-portal-users-${portal.id}`}>
                                <div className="flex items-center gap-1">
                                  <Users className="w-4 h-4 text-muted-foreground" />
                                  <span>{(portal as any).userCount || 0}</span>
                                </div>
                              </TableCell>
                              <TableCell>
                                <Badge
                                  variant={portal.status === "connected" ? "default" : "secondary"}
                                  data-testid={`status-${portal.id}`}
                                >
                                  {portal.status}
                                </Badge>
                              </TableCell>
                              <TableCell>
                                <Switch
                                  checked={portal.isPrimary}
                                  onCheckedChange={(checked) => {
                                    // Prevent toggling off the last primary portal
                                    const primaryCount = organization.portals.filter(p => p.isPrimary).length;
                                    if (!checked && portal.isPrimary && primaryCount === 1) {
                                      toast.error("Cannot remove primary status from the last primary portal");
                                      return;
                                    }
                                    setPrimaryPortal.mutate({ portalId: portal.id, isPrimary: checked });
                                  }}
                                  disabled={
                                    setPrimaryPortal.isPending || 
                                    (portal.isPrimary && organization.portals.filter(p => p.isPrimary).length === 1)
                                  }
                                  data-testid={`switch-primary-${portal.id}`}
                                />
                              </TableCell>
                              <TableCell className="text-right">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setPortalToDelete(portal.id)}
                                  data-testid={`button-delete-portal-${portal.id}`}
                                >
                                  <Trash2 className="w-4 h-4 text-destructive" />
                                </Button>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>
                )}
              </TabsContent>

              <TabsContent value="members" className="space-y-4 mt-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-muted-foreground">
                    Manage users who have access to this organization
                  </p>
                  <Button
                    size="sm"
                    onClick={() => setShowAddMember(true)}
                    data-testid="button-add-member"
                  >
                    <Plus className="w-4 h-4 mr-2" />
                    Add Member
                  </Button>
                </div>

                {organization.memberships.length === 0 ? (
                  <Card>
                    <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                      <Users className="w-12 h-12 mb-3 opacity-50 text-muted-foreground" />
                      <p className="text-muted-foreground">No members found</p>
                      <p className="text-sm text-muted-foreground">
                        Add members to grant access to this organization
                      </p>
                    </CardContent>
                  </Card>
                ) : (
                  <Card>
                    <CardContent className="p-0">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>User</TableHead>
                            <TableHead>Email</TableHead>
                            <TableHead>Role</TableHead>
                            <TableHead className="text-right">Actions</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {organization.memberships.map((member) => (
                            <TableRow key={member.id} data-testid={`member-row-${member.id}`}>
                              <TableCell className="font-medium">
                                {member.authUserName || "Unknown User"}
                              </TableCell>
                              <TableCell className="text-muted-foreground">
                                {member.authUserEmail || "—"}
                              </TableCell>
                              <TableCell>
                                <Badge
                                  variant={getRoleBadgeVariant(member.role)}
                                  data-testid={`role-${member.id}`}
                                >
                                  {getRoleLabel(member.role)}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-right">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setMemberToDelete(member.id)}
                                  data-testid={`button-delete-member-${member.id}`}
                                >
                                  <Trash2 className="w-4 h-4 text-destructive" />
                                </Button>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>
                )}
              </TabsContent>
            </Tabs>
          ) : (
            <div className="text-center py-8 text-muted-foreground">
              Organization not found
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!portalToDelete} onOpenChange={() => setPortalToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Portal</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this portal? This action cannot be undone and will
              remove all associated data including users, teams, and routing rules.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-portal">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => portalToDelete && deletePortal.mutate(portalToDelete)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="button-confirm-delete-portal"
            >
              Delete Portal
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!memberToDelete} onOpenChange={() => setMemberToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove Member</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to remove this member from the organization? They will lose
              access to all resources within this organization.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-member">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => memberToDelete && deleteMember.mutate(memberToDelete)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="button-confirm-delete-member"
            >
              Remove Member
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
