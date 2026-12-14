import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCreatePortal } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { Plus } from "lucide-react";

export function AddPortalDialog() {
  const [open, setOpen] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    hubspotPortalId: '',
    clientId: '',
    clientSecret: '',
  });
  
  const createPortal = useCreatePortal();
  const { toast } = useToast();
  
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!formData.name || !formData.hubspotPortalId || (!!formData.clientId !== !!formData.clientSecret)) {
      toast({
        title: "Validation Error",
        description: "Name and HubSpot account ID are required. Client ID and secret go together (or leave both empty to use the Nuage Call app).",
        variant: "destructive",
      });
      return;
    }
    
    try {
      await createPortal.mutateAsync({
        name: formData.name,
        hubspotPortalId: formData.hubspotPortalId,
        // Empty = use the app-level HubSpot app credentials (normal case)
        clientId: formData.clientId || null,
        clientSecret: formData.clientSecret || null,
        status: 'disconnected',
      });
      toast({
        title: "Portal added",
        description: "Portal has been added successfully. Click 'Reconnect' to complete OAuth flow.",
      });
      setOpen(false);
      setFormData({ name: '', hubspotPortalId: '', clientId: '', clientSecret: '' });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to add portal",
        variant: "destructive",
      });
    }
  };
  
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button data-testid="button-add-portal">
          <Plus className="w-4 h-4 mr-2" /> Connect Portal
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[500px]" data-testid="dialog-add-portal">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Connect HubSpot Portal</DialogTitle>
            <DialogDescription>
              Add a new HubSpot portal connection. You'll need to complete OAuth authentication after adding.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="name">Portal Name</Label>
              <Input
                id="name"
                placeholder="e.g., Globex"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                data-testid="input-portal-name"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="hubspotPortalId">HubSpot Portal ID</Label>
              <Input
                id="hubspotPortalId"
                placeholder="e.g., 1000001"
                value={formData.hubspotPortalId}
                onChange={(e) => setFormData({ ...formData, hubspotPortalId: e.target.value })}
                data-testid="input-portal-id"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="clientId">Client ID <span className="text-muted-foreground font-normal">(optional, legacy private app)</span></Label>
              <Input
                id="clientId"
                placeholder="HubSpot OAuth Client ID"
                value={formData.clientId}
                onChange={(e) => setFormData({ ...formData, clientId: e.target.value })}
                data-testid="input-client-id"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="clientSecret">Client Secret <span className="text-muted-foreground font-normal">(optional)</span></Label>
              <Input
                id="clientSecret"
                type="password"
                placeholder="HubSpot OAuth Client Secret"
                value={formData.clientSecret}
                onChange={(e) => setFormData({ ...formData, clientSecret: e.target.value })}
                data-testid="input-client-secret"
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} data-testid="button-cancel-portal">
              Cancel
            </Button>
            <Button type="submit" disabled={createPortal.isPending} data-testid="button-submit-portal">
              Add Portal
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
