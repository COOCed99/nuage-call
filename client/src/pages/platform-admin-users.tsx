import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Users, UserPlus, Trash2, Edit, Link as LinkIcon, Filter, Settings, Key } from "lucide-react";
import { useState } from "react";
import { Input } from "@/components/ui/input";

interface PortalMapping {
  id: string;
  organizationId: string;
  portalId: string;
  internalUserId: string | null;
  membershipId: string | null;
  hubspotOwnerId: string;
  createdAt: string;
  portalName: string;
  userName: string | null;
}

interface Membership {
  id: string;
  organizationId: string;
  authUserId: string;
  role: 'platform_admin' | 'admin' | 'salesperson';
  createdAt: string;
  updatedAt: string;
  organizationName: string;
}

interface User {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  profileImageUrl: string | null;
  createdAt: string;
  updatedAt: string;
  memberships: Membership[];
  portalMappings: PortalMapping[];
}

interface Organization {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
  _count: {
    memberships: number;
    portals: number;
  };
}

export default function PlatformAdminUsers() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [selectedMembership, setSelectedMembership] = useState<Membership | null>(null);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [selectedRole, setSelectedRole] = useState<'platform_admin' | 'admin' | 'salesperson'>('salesperson');
  const [selectedOrgId, setSelectedOrgId] = useState<string>('all');
  const [isAddMembershipDialogOpen, setIsAddMembershipDialogOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [newMembershipOrgId, setNewMembershipOrgId] = useState<string>('');
  const [newMembershipRole, setNewMembershipRole] = useState<'platform_admin' | 'admin' | 'salesperson'>('salesperson');
  const [isCrmMappingDialogOpen, setIsCrmMappingDialogOpen] = useState(false);
  const [selectedUserForCrm, setSelectedUserForCrm] = useState<User | null>(null);
  const [crmPortalId, setCrmPortalId] = useState<string>('');
  const [crmHubspotOwnerId, setCrmHubspotOwnerId] = useState<string>('');
  const [editingMappingId, setEditingMappingId] = useState<string | null>(null);
  const [isResetPasswordDialogOpen, setIsResetPasswordDialogOpen] = useState(false);
  const [selectedUserForPassword, setSelectedUserForPassword] = useState<User | null>(null);
  const [newPassword, setNewPassword] = useState('');

  interface HubSpotOwner {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
  }

  const { data: hubspotOwners = [], isLoading: isLoadingOwners, isError: isOwnersError } = useQuery<HubSpotOwner[]>({
    queryKey: [`/api/portals/${crmPortalId}/owners`],
    enabled: !!crmPortalId,
    retry: false,
  });

  const { data: users = [], isLoading: isLoadingUsers } = useQuery<User[]>({
    queryKey: ["/api/platform-admin/users"],
  });

  const { data: organizations = [] } = useQuery<Organization[]>({
    queryKey: ["/api/org/all"],
  });

  interface Portal {
    id: string;
    name: string;
    organizationId: string;
    status?: string;
  }

  const { data: allPortals = [] } = useQuery<Portal[]>({
    queryKey: ["/api/platform-admin/portals"],
  });

  // Filter to only show connected portals (those with valid HubSpot connection)
  const connectedPortals = allPortals.filter(p => p.status === 'connected');

  const updateMembershipMutation = useMutation({
    mutationFn: async ({ membershipId, role }: { membershipId: string; role: string }) => {
      const response = await fetch(`/api/platform-admin/memberships/${membershipId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ role }),
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }

      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/platform-admin/users"] });
      toast({
        title: "Role Updated",
        description: "User role has been updated successfully.",
      });
      setIsEditDialogOpen(false);
      setSelectedMembership(null);
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const deleteMembershipMutation = useMutation({
    mutationFn: async (membershipId: string) => {
      const response = await fetch(`/api/platform-admin/memberships/${membershipId}`, {
        method: 'DELETE',
        credentials: 'include',
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/platform-admin/users"] });
      toast({
        title: "Membership Removed",
        description: "User membership has been removed from the organization.",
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

  const addMembershipMutation = useMutation({
    mutationFn: async ({ userId, organizationId, role }: { userId: string; organizationId: string; role: string }) => {
      const response = await fetch(`/api/platform-admin/users/${userId}/memberships`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ organizationId, role }),
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }

      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/platform-admin/users"] });
      toast({
        title: "Membership Added",
        description: "User has been added to the organization.",
      });
      setIsAddMembershipDialogOpen(false);
      setSelectedUserId('');
      setNewMembershipOrgId('');
      setNewMembershipRole('salesperson');
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const createCrmMappingMutation = useMutation({
    mutationFn: async ({ userId, portalId, hubspotOwnerId }: { userId: string; portalId: string; hubspotOwnerId: string }) => {
      const response = await fetch(`/api/users/${userId}/portal-mappings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ portalId, hubspotOwnerId }),
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }

      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/platform-admin/users"] });
      toast({
        title: "CRM Mapping Created",
        description: "User has been mapped to HubSpot owner.",
      });
      setCrmPortalId('');
      setCrmHubspotOwnerId('');
      setEditingMappingId(null);
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const updateCrmMappingMutation = useMutation({
    mutationFn: async ({ id, hubspotOwnerId }: { id: string; hubspotOwnerId: string }) => {
      const response = await fetch(`/api/portal-users/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ hubspotOwnerId }),
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }

      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/platform-admin/users"] });
      toast({
        title: "CRM Mapping Updated",
        description: "HubSpot owner ID has been updated.",
      });
      setEditingMappingId(null);
      setCrmHubspotOwnerId('');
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
    mutationFn: async (id: string) => {
      const response = await fetch(`/api/portal-users/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/platform-admin/users"] });
      toast({
        title: "CRM Mapping Deleted",
        description: "User has been unmapped from HubSpot owner.",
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

  const resetPasswordMutation = useMutation({
    mutationFn: async ({ userId, newPassword }: { userId: string; newPassword: string }) => {
      const response = await fetch(`/api/admin/users/${userId}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ newPassword }),
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }

      return response.json();
    },
    onSuccess: (data) => {
      toast({
        title: "Password Reset",
        description: `Password has been reset for ${data.email}`,
      });
      setIsResetPasswordDialogOpen(false);
      setSelectedUserForPassword(null);
      setNewPassword('');
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleEditRole = (membership: Membership) => {
    setSelectedMembership(membership);
    setSelectedRole(membership.role);
    setIsEditDialogOpen(true);
  };

  const handleSaveRole = () => {
    if (selectedMembership) {
      updateMembershipMutation.mutate({
        membershipId: selectedMembership.id,
        role: selectedRole,
      });
    }
  };

  const handleDeleteMembership = (membership: Membership) => {
    if (confirm(`Remove ${membership.organizationName} access from this user?`)) {
      deleteMembershipMutation.mutate(membership.id);
    }
  };

  const handleAddMembership = (userId: string) => {
    setSelectedUserId(userId);
    setIsAddMembershipDialogOpen(true);
  };

  const handleSaveMembership = () => {
    if (!selectedUserId || !newMembershipOrgId) {
      toast({
        title: "Error",
        description: "Please select an organization",
        variant: "destructive",
      });
      return;
    }

    addMembershipMutation.mutate({
      userId: selectedUserId,
      organizationId: newMembershipOrgId,
      role: newMembershipRole,
    });
  };

  const handleManageCrmMappings = (user: User) => {
    setSelectedUserForCrm(user);
    setIsCrmMappingDialogOpen(true);
  };

  const handleAddCrmMapping = () => {
    if (!selectedUserForCrm || !crmPortalId || !crmHubspotOwnerId.trim()) {
      toast({
        title: "Error",
        description: "Please fill in all fields",
        variant: "destructive",
      });
      return;
    }

    // Find the portal and its organization
    const portal = allPortals.find(p => p.id === crmPortalId);
    
    if (!portal) {
      toast({
        title: "Error",
        description: "Selected portal not found",
        variant: "destructive",
      });
      return;
    }
    
    const membership = selectedUserForCrm.memberships.find(m => m.organizationId === portal.organizationId);
    
    if (!membership) {
      toast({
        title: "Error",
        description: "User must be a member of the portal's organization first",
        variant: "destructive",
      });
      return;
    }

    createCrmMappingMutation.mutate({
      userId: selectedUserForCrm.id,
      portalId: crmPortalId,
      hubspotOwnerId: crmHubspotOwnerId.trim(),
    });
  };

  const handleUpdateCrmMapping = (mappingId: string) => {
    if (!crmHubspotOwnerId.trim()) {
      toast({
        title: "Error",
        description: "Please enter a HubSpot owner ID",
        variant: "destructive",
      });
      return;
    }

    updateCrmMappingMutation.mutate({
      id: mappingId,
      hubspotOwnerId: crmHubspotOwnerId.trim(),
    });
  };

  const handleDeleteCrmMapping = (mappingId: string, portalName: string) => {
    if (confirm(`Remove CRM mapping for ${portalName}?`)) {
      deleteCrmMappingMutation.mutate(mappingId);
    }
  };

  const handleResetPassword = (user: User) => {
    setSelectedUserForPassword(user);
    setNewPassword('');
    setIsResetPasswordDialogOpen(true);
  };

  const handleSavePassword = () => {
    if (!selectedUserForPassword || !newPassword) {
      toast({
        title: "Error",
        description: "Please enter a new password",
        variant: "destructive",
      });
      return;
    }

    if (newPassword.length < 8) {
      toast({
        title: "Error",
        description: "Password must be at least 8 characters",
        variant: "destructive",
      });
      return;
    }

    resetPasswordMutation.mutate({
      userId: selectedUserForPassword.id,
      newPassword,
    });
  };

  const getRoleBadgeVariant = (role: string) => {
    switch (role) {
      case 'platform_admin':
        return 'default';
      case 'admin':
        return 'secondary';
      default:
        return 'outline';
    }
  };

  // Filter organizations based on selection
  const filteredOrganizations = selectedOrgId === 'all' 
    ? organizations 
    : organizations.filter(org => org.id === selectedOrgId);

  // Group users by organization
  const usersByOrg = filteredOrganizations.reduce((acc, org) => {
    const orgUsers = users.filter(user =>
      user.memberships.some(m => m.organizationId === org.id)
    ).map(user => ({
      ...user,
      membership: user.memberships.find(m => m.organizationId === org.id)!,
    }));

    if (orgUsers.length > 0) {
      acc[org.id] = {
        organization: org,
        users: orgUsers,
      };
    }

    return acc;
  }, {} as Record<string, { organization: Organization; users: (User & { membership: Membership })[] }>);

  // Calculate total users count
  const totalUsersCount = Object.values(usersByOrg).reduce((sum, { users }) => sum + users.length, 0);

  if (isLoadingUsers) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2">
            <Users className="w-8 h-8" />
            All Users
          </h1>
          <p className="text-muted-foreground mt-1">
            Comprehensive user management across all organizations with CRM integration mapping
          </p>
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold">{totalUsersCount}</div>
          <div className="text-sm text-muted-foreground">
            {selectedOrgId === 'all' ? 'Total Users' : 'Users in Organization'}
          </div>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Filter className="w-4 h-4" />
            Filter Organizations
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-4">
            <Label htmlFor="org-filter" className="min-w-fit">Organization:</Label>
            <Select value={selectedOrgId} onValueChange={setSelectedOrgId}>
              <SelectTrigger id="org-filter" className="w-full max-w-md" data-testid="select-organization-filter">
                <SelectValue placeholder="Select organization" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Organizations ({organizations.length})</SelectItem>
                {organizations.map(org => (
                  <SelectItem key={org.id} value={org.id}>
                    {org.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {Object.entries(usersByOrg).length === 0 ? (
        <Card>
          <CardContent className="flex items-center justify-center h-48 text-muted-foreground">
            No users found
          </CardContent>
        </Card>
      ) : (
        Object.entries(usersByOrg).map(([orgId, { organization, users: orgUsers }]) => (
          <Card key={orgId} data-testid={`org-users-${organization.slug}`}>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    {organization.name}
                    <Badge variant="outline" className="ml-2">
                      {orgUsers.length} {orgUsers.length === 1 ? 'user' : 'users'}
                    </Badge>
                  </CardTitle>
                  <CardDescription className="mt-1">
                    {organization._count.portals} portal{organization._count.portals !== 1 ? 's' : ''} configured
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>User</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>CRM Mappings</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orgUsers.map(user => (
                    <TableRow key={`${orgId}-${user.id}`} data-testid={`user-row-${user.id}`}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          {user.profileImageUrl ? (
                            <img
                              src={user.profileImageUrl}
                              alt={user.email || 'User'}
                              className="w-8 h-8 rounded-full"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center">
                              <Users className="w-4 h-4 text-gray-500" />
                            </div>
                          )}
                          <div>
                            <div className="font-medium">
                              {user.firstName && user.lastName
                                ? `${user.firstName} ${user.lastName}`
                                : user.email || 'Unknown User'}
                            </div>
                            <div className="text-sm text-muted-foreground">{user.email}</div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={getRoleBadgeVariant(user.membership.role)} data-testid={`badge-role-${user.id}`}>
                          {user.membership.role.replace('_', ' ')}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {user.portalMappings.length > 0 ? (
                          <div className="space-y-1">
                            {user.portalMappings.map(mapping => (
                              <div key={mapping.id} className="flex items-center gap-2 text-sm">
                                <LinkIcon className="w-3 h-3 text-muted-foreground" />
                                <span className="font-medium">{mapping.portalName}</span>
                                <span className="text-muted-foreground">→</span>
                                <span className="text-muted-foreground">
                                  {mapping.userName || `Owner ID: ${mapping.hubspotOwnerId}`}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="text-sm text-muted-foreground">No CRM mappings</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleResetPassword(user)}
                            title="Reset password"
                            data-testid={`button-reset-password-${user.id}`}
                          >
                            <Key className="w-4 h-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleManageCrmMappings(user)}
                            title="Manage CRM mappings"
                            data-testid={`button-crm-${user.id}`}
                          >
                            <Settings className="w-4 h-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleAddMembership(user.id)}
                            title="Add to another organization"
                            data-testid={`button-add-org-${user.id}`}
                          >
                            <UserPlus className="w-4 h-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleEditRole(user.membership)}
                            title="Edit role"
                            data-testid={`button-edit-${user.id}`}
                          >
                            <Edit className="w-4 h-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDeleteMembership(user.membership)}
                            title="Remove from organization"
                            data-testid={`button-delete-${user.id}`}
                          >
                            <Trash2 className="w-4 h-4 text-destructive" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        ))
      )}

      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit User Role</DialogTitle>
            <DialogDescription>
              Change the user's role in {selectedMembership?.organizationName}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="role">Role</Label>
              <Select
                value={selectedRole}
                onValueChange={(value: 'platform_admin' | 'admin' | 'salesperson') => setSelectedRole(value)}
              >
                <SelectTrigger id="role" data-testid="select-role">
                  <SelectValue placeholder="Select role" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="platform_admin">Platform Admin</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                  <SelectItem value="salesperson">Salesperson</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsEditDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSaveRole} data-testid="button-save-role">
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isAddMembershipDialogOpen} onOpenChange={setIsAddMembershipDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add User to Organization</DialogTitle>
            <DialogDescription>
              Grant this user access to another organization
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="new-org">Organization</Label>
              <Select value={newMembershipOrgId} onValueChange={setNewMembershipOrgId}>
                <SelectTrigger id="new-org" data-testid="select-new-org">
                  <SelectValue placeholder="Select organization" />
                </SelectTrigger>
                <SelectContent>
                  {(() => {
                    const user = users.find(u => u.id === selectedUserId);
                    const availableOrgs = organizations.filter(org => 
                      !user?.memberships.some(m => m.organizationId === org.id)
                    );
                    
                    if (availableOrgs.length === 0) {
                      return <div className="px-2 py-6 text-center text-sm text-muted-foreground">User is already a member of all organizations</div>;
                    }
                    
                    return availableOrgs.map(org => (
                      <SelectItem key={org.id} value={org.id}>
                        {org.name}
                      </SelectItem>
                    ));
                  })()}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-role">Role</Label>
              <Select
                value={newMembershipRole}
                onValueChange={(value: 'platform_admin' | 'admin' | 'salesperson') => setNewMembershipRole(value)}
              >
                <SelectTrigger id="new-role" data-testid="select-new-role">
                  <SelectValue placeholder="Select role" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="platform_admin">Platform Admin</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                  <SelectItem value="salesperson">Salesperson</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddMembershipDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSaveMembership} data-testid="button-save-membership">
              Add to Organization
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isCrmMappingDialogOpen} onOpenChange={setIsCrmMappingDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Manage CRM Mappings</DialogTitle>
            <DialogDescription>
              Map {selectedUserForCrm?.email} to HubSpot owners across different portals
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {/* Existing Mappings */}
            {selectedUserForCrm && selectedUserForCrm.portalMappings.length > 0 && (
              <div className="space-y-2">
                <Label>Current Mappings</Label>
                <div className="border rounded-md">
                  {selectedUserForCrm.portalMappings.map(mapping => (
                    <div key={mapping.id} className="flex items-center justify-between p-3 border-b last:border-b-0">
                      <div className="flex-1">
                        <div className="font-medium text-sm">{mapping.portalName}</div>
                        <div className="text-sm text-muted-foreground">
                          Owner ID: {editingMappingId === mapping.id ? (
                            <Input
                              value={crmHubspotOwnerId}
                              onChange={(e) => setCrmHubspotOwnerId(e.target.value)}
                              placeholder="Enter owner ID"
                              className="inline-block w-32 h-6 text-xs"
                            />
                          ) : mapping.hubspotOwnerId}
                        </div>
                      </div>
                      <div className="flex gap-2">
                        {editingMappingId === mapping.id ? (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleUpdateCrmMapping(mapping.id)}
                            >
                              Save
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setEditingMappingId(null);
                                setCrmHubspotOwnerId('');
                              }}
                            >
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setEditingMappingId(mapping.id);
                                setCrmHubspotOwnerId(mapping.hubspotOwnerId);
                              }}
                            >
                              <Edit className="w-4 h-4" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleDeleteCrmMapping(mapping.id, mapping.portalName)}
                            >
                              <Trash2 className="w-4 h-4 text-destructive" />
                            </Button>
                          </>
                        )}
                      </div>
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
                  <Label htmlFor="crm-portal">Portal</Label>
                  <Select 
                    value={crmPortalId} 
                    onValueChange={(value) => {
                      setCrmPortalId(value);
                      setCrmHubspotOwnerId('');
                    }}
                  >
                    <SelectTrigger id="crm-portal" data-testid="select-crm-portal">
                      <SelectValue placeholder="Select portal" />
                    </SelectTrigger>
                    <SelectContent>
                      {selectedUserForCrm?.portalMappings.length === 0 ? (
                        selectedUserForCrm?.memberships.flatMap(membership => {
                          const orgs = organizations.filter(o => o.id === membership.organizationId);
                          return orgs.flatMap(org => 
                            allPortals
                              .filter(p => p.organizationId === org.id)
                              .map(portal => (
                                <SelectItem key={portal.id} value={portal.id}>
                                  {org.name} - {portal.name}
                                </SelectItem>
                              ))
                          );
                        })
                      ) : (
                        selectedUserForCrm?.memberships.flatMap(membership => {
                          const mappedPortalIds = selectedUserForCrm.portalMappings.map(m => m.portalId);
                          const orgs = organizations.filter(o => o.id === membership.organizationId);
                          return orgs.flatMap(org => 
                            connectedPortals
                              .filter(p => p.organizationId === org.id && !mappedPortalIds.includes(p.id))
                              .map(portal => (
                                <SelectItem key={portal.id} value={portal.id}>
                                  {org.name} - {portal.name}
                                </SelectItem>
                              ))
                          );
                        })
                      )}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="crm-owner-id">HubSpot Owner</Label>
                  {!crmPortalId ? (
                    <div className="text-sm text-muted-foreground">Select a portal first</div>
                  ) : isLoadingOwners ? (
                    <div className="text-sm text-muted-foreground">Loading owners...</div>
                  ) : isOwnersError ? (
                    <div className="text-sm text-destructive">Failed to load owners. The portal may need to be reconnected to HubSpot.</div>
                  ) : hubspotOwners.length === 0 ? (
                    <div className="text-sm text-muted-foreground">No owners found for this portal</div>
                  ) : (
                    <Select 
                      value={crmHubspotOwnerId} 
                      onValueChange={setCrmHubspotOwnerId}
                    >
                      <SelectTrigger id="crm-owner-id" data-testid="select-crm-owner">
                        <SelectValue placeholder="Select HubSpot owner" />
                      </SelectTrigger>
                      <SelectContent>
                        {hubspotOwners.map(owner => (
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
                  disabled={!crmPortalId || !crmHubspotOwnerId}
                  data-testid="button-add-crm-mapping"
                >
                  <LinkIcon className="w-4 h-4 mr-2" />
                  Add CRM Mapping
                </Button>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => {
              setIsCrmMappingDialogOpen(false);
              setSelectedUserForCrm(null);
              setCrmPortalId('');
              setCrmHubspotOwnerId('');
              setEditingMappingId(null);
            }}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isResetPasswordDialogOpen} onOpenChange={setIsResetPasswordDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset Password</DialogTitle>
            <DialogDescription>
              Set a new password for {selectedUserForPassword?.email}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="new-password">New Password</Label>
              <Input
                id="new-password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter new password (min 8 characters)"
                data-testid="input-new-password"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => {
              setIsResetPasswordDialogOpen(false);
              setSelectedUserForPassword(null);
              setNewPassword('');
            }}>
              Cancel
            </Button>
            <Button 
              onClick={handleSavePassword} 
              disabled={resetPasswordMutation.isPending}
              data-testid="button-save-password"
            >
              {resetPasswordMutation.isPending ? 'Resetting...' : 'Reset Password'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
