import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCreateUser, useCreatePortalUser, usePortals } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { Plus } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";

export function AddUserDialog() {
  const { activeOrgId } = useAuth();
  const [open, setOpen] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    role: 'agent' as 'admin' | 'agent',
  });
  const [portalMappings, setPortalMappings] = useState<Record<string, string>>({});
  
  const { data: portals } = usePortals(activeOrgId);
  const createUser = useCreateUser();
  const createPortalUser = useCreatePortalUser();
  const { toast } = useToast();
  
  useEffect(() => {
    if (portals && portals.length > 0) {
      const initialMappings: Record<string, string> = {};
      portals.forEach((portal: any) => {
        initialMappings[portal.id] = '';
      });
      setPortalMappings(initialMappings);
    }
  }, [portals]);
  
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!formData.name || !formData.email) {
      toast({
        title: "Validation Error",
        description: "Name and email are required",
        variant: "destructive",
      });
      return;
    }
    
    try {
      const newUser = await createUser.mutateAsync(formData);
      
      for (const [portalId, ownerId] of Object.entries(portalMappings)) {
        if (ownerId) {
          await createPortalUser.mutateAsync({
            internalUserId: newUser.id,
            portalId,
            hubspotOwnerId: ownerId,
          });
        }
      }
      
      toast({
        title: "User created",
        description: "User and portal mappings have been created successfully",
      });
      setOpen(false);
      setFormData({ name: '', email: '', role: 'agent' });
      setPortalMappings({});
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to create user",
        variant: "destructive",
      });
    }
  };
  
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button data-testid="button-add-user">
          <Plus className="w-4 h-4 mr-2" /> Add User
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[500px]" data-testid="dialog-add-user">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Add Internal User</DialogTitle>
            <DialogDescription>
              Create a new user and map them to HubSpot Owner IDs in each portal.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="name">Name</Label>
              <Input
                id="name"
                placeholder="e.g., Jane Doe"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                data-testid="input-user-name"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                placeholder="jane@example.com"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                data-testid="input-user-email"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="role">Role</Label>
              <Select value={formData.role} onValueChange={(value: 'admin' | 'agent') => setFormData({ ...formData, role: value })}>
                <SelectTrigger data-testid="select-user-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="agent">Agent</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            {portals && portals.length > 0 && (
              <div className="space-y-3 pt-2 border-t">
                <Label className="text-sm font-medium">HubSpot Owner ID Mappings</Label>
                {portals.map((portal: any) => (
                  <div key={portal.id} className="grid gap-2">
                    <Label htmlFor={`owner-${portal.id}`} className="text-xs text-muted-foreground">
                      {portal.name} (Portal {portal.hubspotPortalId})
                    </Label>
                    <Input
                      id={`owner-${portal.id}`}
                      placeholder="HubSpot Owner ID (optional)"
                      value={portalMappings[portal.id] || ''}
                      onChange={(e) => setPortalMappings({ ...portalMappings, [portal.id]: e.target.value })}
                      data-testid={`input-owner-${portal.id}`}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} data-testid="button-cancel-user">
              Cancel
            </Button>
            <Button type="submit" disabled={createUser.isPending} data-testid="button-submit-user">
              Create User
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
