import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { useUsers, useDeleteUser } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Trash2, Mail, Edit, Settings, Link as LinkIcon, Phone, MessageSquare } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { AddUserDialog } from "@/components/dialogs/add-user-dialog";
import { EditUserDialog } from "@/components/dialogs/edit-user-dialog";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { useAuth } from "@/providers/AuthProvider";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

interface Portal {
  id: string;
  name: string;
  organizationId: string;
  status?: string;
}

interface HubSpotOwner {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
}

interface PortalMapping {
  id: string;
  portalId: string;
  hubspotOwnerId: string;
  hubspotOwnerName?: string;
  portalName: string;
}

export default function Users() {
  const { activeOrgId } = useAuth();
  const { data: users, isLoading } = useUsers(activeOrgId);
  const deleteUser = useDeleteUser();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [editingUser, setEditingUser] = useState<any>(null);
  const [managingCrmUser, setManagingCrmUser] = useState<any>(null);
  const [editingForwardingUser, setEditingForwardingUser] = useState<any>(null);
  const [forwardingNumber, setForwardingNumber] = useState<string>('');
  const [editingSmsForwardingUser, setEditingSmsForwardingUser] = useState<any>(null);
  const [smsForwardingEnabled, setSmsForwardingEnabled] = useState<boolean>(false);
  const [smsForwardingNumber, setSmsForwardingNumber] = useState<string>('');
  const [selectedPortalId, setSelectedPortalId] = useState<string>('');
  const [selectedOwnerId, setSelectedOwnerId] = useState<string>('');

  // Fetch org portals for CRM mapping
  const { data: portals = [] } = useQuery<Portal[]>({
    queryKey: ["/api/portals"],
    enabled: Boolean(activeOrgId),
  });

  const { data: owners = [], isLoading: isLoadingOwners, isError: isOwnersError, refetch: refetchOwners } = useQuery<HubSpotOwner[]>({
    queryKey: [`/api/portals/${selectedPortalId}/owners`],
    enabled: !!selectedPortalId,
    retry: 2,
    retryDelay: 500,
    staleTime: 30000,
    refetchOnMount: true,
  });

  // Filter to only show connected portals (those with valid HubSpot connection)
  const connectedPortals = portals.filter(p => p.status === 'connected');

  const createCrmMappingMutation = useMutation({
    mutationFn: async ({ userId, portalId, hubspotOwnerId, hubspotOwnerName }: { userId: string; portalId: string; hubspotOwnerId: string; hubspotOwnerName?: string }) => {
      const response = await fetch(`/api/users/${userId}/portal-mappings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ portalId, hubspotOwnerId, hubspotOwnerName }),
      });
      if (!response.ok) throw new Error(await response.text());
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/org/members", activeOrgId] });
      queryClient.invalidateQueries({ queryKey: ["portals"] });
      toast({
        title: "CRM Mapping Added",
        description: "Successfully mapped user to HubSpot owner",
      });
      setSelectedPortalId('');
      setSelectedOwnerId('');
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const deleteCrmMappingMutation = useMutation({
    mutationFn: async ({ userId, mappingId }: { userId: string; mappingId: string }) => {
      const response = await fetch(`/api/users/${userId}/portal-mappings/${mappingId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!response.ok) throw new Error(await response.text());
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/org/members", activeOrgId] });
      queryClient.invalidateQueries({ queryKey: ["portals"] });
      toast({
        title: "CRM Mapping Removed",
        description: "Successfully removed portal mapping",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });
  
  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to delete user "${name}"?`)) return;
    
    try {
      await deleteUser.mutateAsync(id);
      toast({
        title: "User deleted",
        description: `Successfully deleted ${name}`,
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to delete user",
        variant: "destructive",
      });
    }
  };

  const updateForwardingMutation = useMutation({
    mutationFn: async ({ userId, forwardingPhoneNumber }: { userId: string; forwardingPhoneNumber: string | null }) => {
      const response = await fetch(`/api/users/${userId}/forwarding`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ forwardingPhoneNumber }),
      });
      if (!response.ok) {
        const error = await response.text();
        throw new Error(error);
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/org/members", activeOrgId] });
      toast({
        title: "Forwarding Number Updated",
        description: "Successfully updated user's forwarding number",
      });
      setEditingForwardingUser(null);
      setForwardingNumber('');
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleUpdateForwarding = () => {
    if (editingForwardingUser) {
      updateForwardingMutation.mutate({
        userId: editingForwardingUser.authUserId,
        forwardingPhoneNumber: forwardingNumber.trim() || null,
      });
    }
  };

  const updateSmsForwardingMutation = useMutation({
    mutationFn: async ({ userId, enabled, number }: { userId: string; enabled: boolean; number: string | null }) => {
      const response = await fetch(`/api/users/${userId}/sms-forwarding`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ enabled, number }),
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to update SMS forwarding');
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/org/members", activeOrgId] });
      toast({
        title: "SMS Forwarding Updated",
        description: "Successfully updated user's SMS forwarding settings",
      });
      setEditingSmsForwardingUser(null);
      setSmsForwardingEnabled(false);
      setSmsForwardingNumber('');
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleUpdateSmsForwarding = () => {
    if (editingSmsForwardingUser) {
      updateSmsForwardingMutation.mutate({
        userId: editingSmsForwardingUser.authUserId,
        enabled: smsForwardingEnabled,
        number: smsForwardingNumber.trim() || null,
      });
    }
  };

  const handleAddCrmMapping = () => {
    if (!managingCrmUser || !selectedPortalId || !selectedOwnerId) {
      toast({
        title: "Error",
        description: "Please select both portal and owner",
        variant: "destructive",
      });
      return;
    }

    // Find the selected owner's name from the owners list
    const selectedOwner = owners.find(o => o.id === selectedOwnerId);
    const hubspotOwnerName = selectedOwner 
      ? `${selectedOwner.firstName} ${selectedOwner.lastName}`.trim()
      : undefined;

    createCrmMappingMutation.mutate({
      userId: managingCrmUser.id,
      portalId: selectedPortalId,
      hubspotOwnerId: selectedOwnerId,
      hubspotOwnerName,
    });
  };

  const handleDeleteCrmMapping = (userId: string, mappingId: string, portalName: string) => {
    if (confirm(`Remove CRM mapping for ${portalName}?`)) {
      deleteCrmMappingMutation.mutate({ userId, mappingId });
    }
  };
  
  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
       <div className="flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-foreground to-foreground/70 bg-clip-text" data-testid="heading-users">Users</h2>
          <p className="text-muted-foreground mt-1">Map internal users to HubSpot owners.</p>
        </div>
        <PermissionGuard action="create" resource="users">
          <AddUserDialog />
        </PermissionGuard>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Active Users</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : users && users.length > 0 ? (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Assigned Numbers</TableHead>
                    <TableHead>Forwarding Number</TableHead>
                    <TableHead>SMS Forwarding</TableHead>
                    <TableHead>CRM Mappings</TableHead>
                    <TableHead className="w-[180px]">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((user: any) => (
                    <TableRow key={user.id} data-testid={`row-user-${user.id}`}>
                      <TableCell className="font-medium" data-testid={`text-name-${user.id}`}>
                        {user.name}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Mail className="w-4 h-4 text-muted-foreground" />
                          <span className="text-sm" data-testid={`text-email-${user.id}`}>{user.email}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={user.role === 'admin' ? 'default' : 'secondary'} data-testid={`badge-role-${user.id}`}>
                          {user.role}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {user.assignedNumbers && user.assignedNumbers.length > 0 ? (
                          <div className="flex flex-col gap-1">
                            {user.assignedNumbers.map((assignment: any, idx: number) => (
                              <Badge key={idx} variant="outline" className="text-xs font-mono">
                                {assignment.phoneNumber}
                                {assignment.isTeamNumber && <span className="ml-1 text-muted-foreground">(Team)</span>}
                              </Badge>
                            ))}
                          </div>
                        ) : (
                          <span className="text-sm text-muted-foreground">No numbers</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {user.forwardingPhoneNumber ? (
                          <div className="flex items-center gap-2">
                            <Phone className="w-4 h-4 text-muted-foreground" />
                            <span className="text-sm font-mono" data-testid={`text-forwarding-${user.id}`}>
                              {user.forwardingPhoneNumber}
                            </span>
                          </div>
                        ) : (
                          <span className="text-sm text-muted-foreground">Not set</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {user.forwardingSmsEnabled && user.forwardingSmsNumber ? (
                          <div className="flex items-center gap-2">
                            <MessageSquare className="w-4 h-4 text-green-500" />
                            <span className="text-sm font-mono" data-testid={`text-sms-forwarding-${user.id}`}>
                              {user.forwardingSmsNumber}
                            </span>
                          </div>
                        ) : (
                          <span className="text-sm text-muted-foreground">Disabled</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {user.portalMappings && user.portalMappings.length > 0 ? (
                          <div className="flex flex-col gap-1">
                            {user.portalMappings.map((mapping: PortalMapping) => (
                              <Badge key={mapping.id} variant="outline" className="text-xs">
                                {mapping.portalName}
                              </Badge>
                            ))}
                          </div>
                        ) : (
                          <span className="text-sm text-muted-foreground">No mappings</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <PermissionGuard action="update" resource="users">
                          <div className="flex gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setEditingForwardingUser(user);
                                setForwardingNumber(user.forwardingPhoneNumber || '');
                              }}
                              title="Manage call forwarding"
                              data-testid={`button-forwarding-${user.id}`}
                            >
                              <Phone className="w-4 h-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setEditingSmsForwardingUser(user);
                                setSmsForwardingEnabled(user.forwardingSmsEnabled || false);
                                // Default to call forwarding number if SMS forwarding number not set
                                setSmsForwardingNumber(user.forwardingSmsNumber || user.forwardingPhoneNumber || '');
                              }}
                              title="Manage SMS forwarding"
                              data-testid={`button-sms-forwarding-${user.id}`}
                            >
                              <MessageSquare className="w-4 h-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setManagingCrmUser(user)}
                              title="Manage CRM mappings"
                              data-testid={`button-crm-${user.id}`}
                            >
                              <Settings className="w-4 h-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setEditingUser(user)}
                              data-testid={`button-edit-${user.id}`}
                            >
                              <Edit className="w-4 h-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDelete(user.id, user.name)}
                              disabled={deleteUser.isPending}
                              data-testid={`button-delete-${user.id}`}
                            >
                              <Trash2 className="w-4 h-4 text-destructive" />
                            </Button>
                          </div>
                        </PermissionGuard>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div className="p-8 text-center text-muted-foreground">
              No users found. Click "Add User" to get started.
            </div>
          )}
        </CardContent>
      </Card>
      
      {editingUser && (
        <EditUserDialog
          user={editingUser}
          open={!!editingUser}
          onOpenChange={(open) => !open && setEditingUser(null)}
        />
      )}

      <Dialog open={!!managingCrmUser} onOpenChange={(open) => !open && setManagingCrmUser(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Manage CRM Mappings</DialogTitle>
            <DialogDescription>
              Map {managingCrmUser?.name} to HubSpot owners across different portals
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {/* Existing Mappings */}
            {managingCrmUser && managingCrmUser.portalMappings && managingCrmUser.portalMappings.length > 0 && (
              <div className="space-y-2">
                <Label>Current Mappings</Label>
                <div className="border rounded-md">
                  {managingCrmUser.portalMappings.map((mapping: PortalMapping) => (
                    <div key={mapping.id} className="flex items-center justify-between p-3 border-b last:border-b-0">
                      <div className="flex-1">
                        <div className="font-medium text-sm">{mapping.portalName}</div>
                        <div className="text-sm text-muted-foreground">
                          {mapping.hubspotOwnerName || `Owner ID: ${mapping.hubspotOwnerId}`}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDeleteCrmMapping(managingCrmUser.id, mapping.id, mapping.portalName)}
                      >
                        <Trash2 className="w-4 h-4 text-destructive" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Add New Mapping */}
            <div className="space-y-4 pt-4 border-t">
              <Label>Add New CRM Mapping</Label>
              <div className="space-y-3">
                <div className="space-y-2">
                  <Label htmlFor="portal">Portal</Label>
                  <Select 
                    value={selectedPortalId} 
                    onValueChange={(value) => {
                      setSelectedPortalId(value);
                      setSelectedOwnerId('');
                    }}
                  >
                    <SelectTrigger id="portal" data-testid="select-portal">
                      <SelectValue placeholder="Select portal" />
                    </SelectTrigger>
                    <SelectContent>
                      {connectedPortals.length === 0 ? (
                        <div className="py-6 text-center text-sm text-muted-foreground">
                          No connected portals available
                        </div>
                      ) : (
                        connectedPortals
                          .filter(p => !managingCrmUser?.portalMappings?.some((m: PortalMapping) => m.portalId === p.id && m.hubspotOwnerId))
                          .map(portal => (
                            <SelectItem key={portal.id} value={portal.id}>
                              {portal.name}
                            </SelectItem>
                          ))
                      )}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="owner">HubSpot Owner</Label>
                  {!selectedPortalId ? (
                    <div className="text-sm text-muted-foreground">Select a portal first</div>
                  ) : isLoadingOwners ? (
                    <div className="text-sm text-muted-foreground">Loading owners...</div>
                  ) : isOwnersError ? (
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-destructive">Failed to load owners.</span>
                      <Button variant="outline" size="sm" onClick={() => refetchOwners()}>
                        Retry
                      </Button>
                    </div>
                  ) : owners.length === 0 ? (
                    <div className="text-sm text-muted-foreground">No owners found for this portal</div>
                  ) : (
                    <Select value={selectedOwnerId} onValueChange={setSelectedOwnerId}>
                      <SelectTrigger id="owner" data-testid="select-owner">
                        <SelectValue placeholder="Select HubSpot owner" />
                      </SelectTrigger>
                      <SelectContent>
                        {owners.map(owner => (
                          <SelectItem key={owner.id} value={owner.id}>
                            {owner.firstName} {owner.lastName} ({owner.email})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
                <Button 
                  onClick={handleAddCrmMapping} 
                  className="w-full"
                  disabled={!selectedPortalId || !selectedOwnerId}
                  data-testid="button-add-mapping"
                >
                  <LinkIcon className="w-4 h-4 mr-2" />
                  Add CRM Mapping
                </Button>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => {
              setManagingCrmUser(null);
              setSelectedPortalId('');
              setSelectedOwnerId('');
            }}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Forwarding Number Dialog */}
      <Dialog open={!!editingForwardingUser} onOpenChange={(open) => !open && setEditingForwardingUser(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Manage Forwarding Number</DialogTitle>
            <DialogDescription>
              Set the cell phone number to forward calls to for {editingForwardingUser?.name}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="forwarding">Cell Phone Number</Label>
              <div className="flex gap-2">
                <input
                  id="forwarding"
                  type="tel"
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  placeholder="+1 555 123 4567"
                  value={forwardingNumber}
                  onChange={(e) => setForwardingNumber(e.target.value)}
                  data-testid="input-forwarding"
                />
              </div>
              <p className="text-sm text-muted-foreground">
                Use E.164 format (e.g., +15551234567). International numbers supported.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => {
              setEditingForwardingUser(null);
              setForwardingNumber('');
            }}>
              Cancel
            </Button>
            <Button 
              onClick={handleUpdateForwarding}
              disabled={updateForwardingMutation.isPending}
              data-testid="button-save-forwarding"
            >
              {updateForwardingMutation.isPending ? 'Saving...' : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* SMS Forwarding Dialog */}
      <Dialog open={!!editingSmsForwardingUser} onOpenChange={(open) => !open && setEditingSmsForwardingUser(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Manage SMS Forwarding</DialogTitle>
            <DialogDescription>
              Forward text messages to {editingSmsForwardingUser?.name}'s personal phone (Google Voice-style)
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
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
                <input
                  id="sms-forwarding-number"
                  type="tel"
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  placeholder="+1 555 123 4567"
                  value={smsForwardingNumber}
                  onChange={(e) => setSmsForwardingNumber(e.target.value)}
                  data-testid="input-sms-forwarding-number"
                />
                <p className="text-sm text-muted-foreground">
                  Messages will be forwarded with format: "[Nuage] Contact Name (Company): message". 
                  Reply directly from this phone to respond through Nuage Call.
                </p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => {
              setEditingSmsForwardingUser(null);
              setSmsForwardingEnabled(false);
              setSmsForwardingNumber('');
            }}>
              Cancel
            </Button>
            <Button 
              onClick={handleUpdateSmsForwarding}
              disabled={updateSmsForwardingMutation.isPending || (smsForwardingEnabled && !smsForwardingNumber.trim())}
              data-testid="button-save-sms-forwarding"
            >
              {updateSmsForwardingMutation.isPending ? 'Saving...' : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
