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
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { Users, UserPlus, Trash2, Edit, Filter, Eye } from "lucide-react";
import { useState } from "react";
import { PermissionGuard } from "@/components/auth/PermissionGuard";

interface Portal {
  id: string;
  name: string;
  organizationId: string;
  hubspotPortalId: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  connectedAt: string | null;
}

interface Team {
  id: string;
  organizationId: string;
  portalId: string;
  name: string;
  description: string | null;
  isAllContactsTeam: boolean;
  createdAt: string;
  updatedAt: string;
  portalName?: string;
}

interface TeamMembership {
  id: string;
  teamId: string;
  membershipId: string;
  createdAt: string;
  userName?: string;
  userEmail?: string;
}

interface User {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
}

interface Membership {
  id: string;
  organizationId: string;
  authUserId: string;
  role: 'platform_admin' | 'admin' | 'salesperson';
  user?: User;
}

interface PortalUser {
  id: string;
  organizationId: string;
  portalId: string;
  membershipId: string;
  hubspotOwnerId: string;
}

export default function Teams() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [selectedPortalId, setSelectedPortalId] = useState<string>('all');
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [isMembersDialogOpen, setIsMembersDialogOpen] = useState(false);
  const [selectedTeam, setSelectedTeam] = useState<Team | null>(null);
  const [teamName, setTeamName] = useState('');
  const [teamDescription, setTeamDescription] = useState('');
  const [teamPortalId, setTeamPortalId] = useState('');
  const [isAllContactsTeam, setIsAllContactsTeam] = useState(false);

  const { data: portals = [] } = useQuery<Portal[]>({
    queryKey: ["/api/portals"],
  });

  const { data: allTeams = [] } = useQuery<Team[]>({
    queryKey: ["/api/teams"],
  });

  const { data: allMemberships = [] } = useQuery<Membership[]>({
    queryKey: ["/api/users"],
  });

  const { data: portalUsers = [] } = useQuery<PortalUser[]>({
    queryKey: ["/api/portal-users"],
  });

  const { data: teamMembers = [] } = useQuery<TeamMembership[]>({
    queryKey: ["/api/teams", selectedTeam?.id, "members"],
    enabled: !!selectedTeam && isMembersDialogOpen,
  });

  const filteredTeams = selectedPortalId === 'all' 
    ? allTeams 
    : allTeams.filter(t => t.portalId === selectedPortalId);

  const createTeamMutation = useMutation({
    mutationFn: async (data: { name: string; description: string; portalId: string; isAllContactsTeam: boolean }) => {
      const response = await fetch('/api/teams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(data),
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to create team');
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/teams"] });
      toast({ title: "Team created successfully" });
      setIsCreateDialogOpen(false);
      resetForm();
    },
    onError: (error: Error) => {
      toast({ 
        title: "Failed to create team", 
        description: error.message,
        variant: "destructive" 
      });
    },
  });

  const updateTeamMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: { name: string; description: string; isAllContactsTeam: boolean } }) => {
      const response = await fetch(`/api/teams/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(data),
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to update team');
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/teams"] });
      toast({ title: "Team updated successfully" });
      setIsEditDialogOpen(false);
      resetForm();
    },
    onError: (error: Error) => {
      toast({ 
        title: "Failed to update team", 
        description: error.message,
        variant: "destructive" 
      });
    },
  });

  const deleteTeamMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(`/api/teams/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to delete team');
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/teams"] });
      toast({ title: "Team deleted successfully" });
    },
    onError: (error: Error) => {
      toast({ 
        title: "Failed to delete team", 
        description: error.message,
        variant: "destructive" 
      });
    },
  });

  const addMemberMutation = useMutation({
    mutationFn: async ({ teamId, membershipId }: { teamId: string; membershipId: string }) => {
      const response = await fetch(`/api/teams/${teamId}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ membershipId }),
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to add member');
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/teams", selectedTeam?.id, "members"] });
      toast({ title: "Member added successfully" });
    },
    onError: (error: Error) => {
      toast({ 
        title: "Failed to add member", 
        description: error.message,
        variant: "destructive" 
      });
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: async ({ teamId, membershipId }: { teamId: string; membershipId: string }) => {
      const response = await fetch(`/api/teams/${teamId}/members/${membershipId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to remove member');
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/teams", selectedTeam?.id, "members"] });
      toast({ title: "Member removed successfully" });
    },
    onError: (error: Error) => {
      toast({ 
        title: "Failed to remove member", 
        description: error.message,
        variant: "destructive" 
      });
    },
  });

  const resetForm = () => {
    setTeamName('');
    setTeamDescription('');
    setTeamPortalId('');
    setIsAllContactsTeam(false);
    setSelectedTeam(null);
  };

  const handleCreateTeam = () => {
    if (!teamName || !teamPortalId) {
      toast({ 
        title: "Validation error", 
        description: "Team name and portal are required",
        variant: "destructive" 
      });
      return;
    }
    createTeamMutation.mutate({ 
      name: teamName, 
      description: teamDescription, 
      portalId: teamPortalId,
      isAllContactsTeam 
    });
  };

  const handleUpdateTeam = () => {
    if (!selectedTeam || !teamName) {
      toast({ 
        title: "Validation error", 
        description: "Team name is required",
        variant: "destructive" 
      });
      return;
    }
    updateTeamMutation.mutate({ 
      id: selectedTeam.id, 
      data: { name: teamName, description: teamDescription, isAllContactsTeam } 
    });
  };

  const handleDeleteTeam = (team: Team) => {
    if (confirm(`Are you sure you want to delete "${team.name}"? This will remove all team members.`)) {
      deleteTeamMutation.mutate(team.id);
    }
  };

  const handleEditTeam = (team: Team) => {
    setSelectedTeam(team);
    setTeamName(team.name);
    setTeamDescription(team.description || '');
    setIsAllContactsTeam(team.isAllContactsTeam || false);
    setIsEditDialogOpen(true);
  };

  const handleManageMembers = (team: Team) => {
    setSelectedTeam(team);
    setIsMembersDialogOpen(true);
  };

  const handleAddMember = (membershipId: string) => {
    if (!selectedTeam) return;
    addMemberMutation.mutate({ teamId: selectedTeam.id, membershipId });
  };

  const handleRemoveMember = (membershipId: string) => {
    if (!selectedTeam) return;
    if (confirm('Are you sure you want to remove this member from the team?')) {
      removeMemberMutation.mutate({ teamId: selectedTeam.id, membershipId });
    }
  };

  const getAvailableMembers = () => {
    if (!selectedTeam) return [];
    
    const currentMemberIds = new Set(teamMembers.map(tm => tm.membershipId));
    const portalMappedMembershipIds = new Set(
      portalUsers
        .filter(pu => pu.portalId === selectedTeam.portalId)
        .map(pu => pu.membershipId)
    );
    
    return allMemberships.filter(m => 
      !currentMemberIds.has(m.id) && 
      portalMappedMembershipIds.has(m.id)
    );
  };

  return (
    <div className="container mx-auto p-6 space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-foreground to-foreground/70 bg-clip-text" data-testid="text-page-title">Teams</h1>
          <p className="text-muted-foreground mt-1">
            Manage teams to control contact visibility for salespeople
          </p>
        </div>
        <PermissionGuard action="create" resource="teams">
          <Button 
            onClick={() => setIsCreateDialogOpen(true)} 
            data-testid="button-create-team"
          >
            <UserPlus className="h-4 w-4 mr-2" />
            Create Team
          </Button>
        </PermissionGuard>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Teams</CardTitle>
              <CardDescription>
                {filteredTeams.length} team{filteredTeams.length !== 1 ? 's' : ''}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-muted-foreground" />
              <Select value={selectedPortalId} onValueChange={setSelectedPortalId}>
                <SelectTrigger className="w-48" data-testid="select-portal-filter">
                  <SelectValue placeholder="Filter by portal" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Portals</SelectItem>
                  {portals.map(portal => (
                    <SelectItem key={portal.id} value={portal.id}>
                      {portal.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {filteredTeams.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Users className="h-12 w-12 mx-auto mb-2 opacity-50" />
              <p>No teams found</p>
              <PermissionGuard action="create" resource="teams">
                <Button 
                  variant="outline" 
                  className="mt-4" 
                  onClick={() => setIsCreateDialogOpen(true)}
                  data-testid="button-create-first-team"
                >
                  Create your first team
                </Button>
              </PermissionGuard>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Portal</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredTeams.map(team => {
                  const portal = portals.find(p => p.id === team.portalId);
                  return (
                    <TableRow key={team.id} data-testid={`row-team-${team.id}`}>
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-2">
                          {team.name}
                          {team.isAllContactsTeam && (
                            <Badge variant="secondary" className="text-xs" data-testid={`badge-all-contacts-${team.id}`}>
                              <Eye className="h-3 w-3 mr-1" />
                              All Contacts
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{portal?.name || 'Unknown'}</Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {team.description || '—'}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {new Date(team.createdAt).toLocaleDateString()}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleManageMembers(team)}
                            data-testid={`button-manage-members-${team.id}`}
                          >
                            <Users className="h-4 w-4 mr-1" />
                            Members
                          </Button>
                          <PermissionGuard action="update" resource="teams">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleEditTeam(team)}
                              data-testid={`button-edit-team-${team.id}`}
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                          </PermissionGuard>
                          <PermissionGuard action="delete" resource="teams">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDeleteTeam(team)}
                              data-testid={`button-delete-team-${team.id}`}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </PermissionGuard>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
        <DialogContent data-testid="dialog-create-team">
          <DialogHeader>
            <DialogTitle>Create Team</DialogTitle>
            <DialogDescription>
              Create a new team for a specific portal. Only users with CRM mappings for this portal can join.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label htmlFor="team-name">Team Name</Label>
              <Input
                id="team-name"
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="e.g., Sales Team East"
                data-testid="input-team-name"
              />
            </div>
            <div>
              <Label htmlFor="team-portal">Portal</Label>
              <Select value={teamPortalId} onValueChange={setTeamPortalId}>
                <SelectTrigger data-testid="select-team-portal">
                  <SelectValue placeholder="Select portal" />
                </SelectTrigger>
                <SelectContent>
                  {portals.map(portal => (
                    <SelectItem key={portal.id} value={portal.id}>
                      {portal.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="team-description">Description (optional)</Label>
              <Input
                id="team-description"
                value={teamDescription}
                onChange={(e) => setTeamDescription(e.target.value)}
                placeholder="e.g., East coast sales representatives"
                data-testid="input-team-description"
              />
            </div>
            <div className="flex items-center justify-between rounded-lg border p-3 shadow-sm">
              <div className="space-y-0.5">
                <Label htmlFor="all-contacts-team" className="text-sm font-medium">All Contacts Team</Label>
                <p className="text-xs text-muted-foreground">
                  Members can see ALL contacts, not just their own
                </p>
              </div>
              <Switch
                id="all-contacts-team"
                checked={isAllContactsTeam}
                onCheckedChange={setIsAllContactsTeam}
                data-testid="switch-all-contacts-team"
              />
            </div>
          </div>
          <DialogFooter>
            <Button 
              variant="outline" 
              onClick={() => {
                setIsCreateDialogOpen(false);
                resetForm();
              }}
              data-testid="button-cancel-create"
            >
              Cancel
            </Button>
            <Button 
              onClick={handleCreateTeam}
              disabled={createTeamMutation.isPending}
              data-testid="button-confirm-create"
            >
              {createTeamMutation.isPending ? 'Creating...' : 'Create Team'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent data-testid="dialog-edit-team">
          <DialogHeader>
            <DialogTitle>Edit Team</DialogTitle>
            <DialogDescription>
              Update team details
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label htmlFor="edit-team-name">Team Name</Label>
              <Input
                id="edit-team-name"
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="e.g., Sales Team East"
                data-testid="input-edit-team-name"
              />
            </div>
            <div>
              <Label htmlFor="edit-team-description">Description (optional)</Label>
              <Input
                id="edit-team-description"
                value={teamDescription}
                onChange={(e) => setTeamDescription(e.target.value)}
                placeholder="e.g., East coast sales representatives"
                data-testid="input-edit-team-description"
              />
            </div>
            <div className="flex items-center justify-between rounded-lg border p-3 shadow-sm">
              <div className="space-y-0.5">
                <Label htmlFor="edit-all-contacts-team" className="text-sm font-medium">All Contacts Team</Label>
                <p className="text-xs text-muted-foreground">
                  Members can see ALL contacts, not just their own
                </p>
              </div>
              <Switch
                id="edit-all-contacts-team"
                checked={isAllContactsTeam}
                onCheckedChange={setIsAllContactsTeam}
                data-testid="switch-edit-all-contacts-team"
              />
            </div>
          </div>
          <DialogFooter>
            <Button 
              variant="outline" 
              onClick={() => {
                setIsEditDialogOpen(false);
                resetForm();
              }}
              data-testid="button-cancel-edit"
            >
              Cancel
            </Button>
            <Button 
              onClick={handleUpdateTeam}
              disabled={updateTeamMutation.isPending}
              data-testid="button-confirm-edit"
            >
              {updateTeamMutation.isPending ? 'Updating...' : 'Update Team'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isMembersDialogOpen} onOpenChange={setIsMembersDialogOpen}>
        <DialogContent className="max-w-2xl" data-testid="dialog-manage-members">
          <DialogHeader>
            <DialogTitle>Manage Team Members: {selectedTeam?.name}</DialogTitle>
            <DialogDescription>
              Add or remove team members. Only users with CRM mappings for this portal can be added.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-6">
            <PermissionGuard action="update" resource="teams">
              <div>
                <Label>Add Member</Label>
                <Select onValueChange={handleAddMember}>
                  <SelectTrigger data-testid="select-add-member">
                    <SelectValue placeholder="Select user to add" />
                  </SelectTrigger>
                  <SelectContent>
                    {getAvailableMembers().map(membership => (
                      <SelectItem key={membership.id} value={membership.id}>
                        {membership.user?.email || 'Unknown User'} ({membership.role})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {getAvailableMembers().length === 0 && (
                  <p className="text-sm text-muted-foreground mt-2">
                    No users available. Users need a CRM mapping for this portal to join the team.
                  </p>
                )}
              </div>
            </PermissionGuard>
            
            <div>
              <Label>Current Members ({teamMembers.length})</Label>
              {teamMembers.length === 0 ? (
                <p className="text-sm text-muted-foreground mt-2">No members yet</p>
              ) : (
                <div className="border rounded-md mt-2">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>User</TableHead>
                        <TableHead>Joined</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {teamMembers.map(member => {
                        const membership = allMemberships.find(m => m.id === member.membershipId);
                        return (
                          <TableRow key={member.id} data-testid={`row-member-${member.id}`}>
                            <TableCell>
                              <div>
                                <div className="font-medium">
                                  {membership?.user?.email || 'Unknown User'}
                                </div>
                                <div className="text-sm text-muted-foreground">
                                  {membership?.role}
                                </div>
                              </div>
                            </TableCell>
                            <TableCell className="text-sm text-muted-foreground">
                              {member.createdAt ? new Date(member.createdAt).toLocaleDateString() : 'N/A'}
                            </TableCell>
                            <TableCell className="text-right">
                              <PermissionGuard action="delete" resource="teams">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleRemoveMember(member.membershipId)}
                                  data-testid={`button-remove-member-${member.id}`}
                                >
                                  <Trash2 className="h-4 w-4 text-destructive" />
                                </Button>
                              </PermissionGuard>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button 
              onClick={() => {
                setIsMembersDialogOpen(false);
                setSelectedTeam(null);
              }}
              data-testid="button-close-members"
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
