import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useUpdatePortal } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";

// The API never returns tokens or client secrets (see toPublicPortal on the server).
interface PortalSummary {
  id: string;
  name: string;
  hubspotPortalId: string;
}

interface EditPortalDialogProps {
  portal: PortalSummary;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function EditPortalDialog({ portal, open, onOpenChange }: EditPortalDialogProps) {
  const [formData, setFormData] = useState({ name: '', hubspotPortalId: '' });

  const updatePortal = useUpdatePortal();
  const { toast } = useToast();

  useEffect(() => {
    if (portal) {
      setFormData({ name: portal.name, hubspotPortalId: portal.hubspotPortalId });
    }
  }, [portal]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.name || !formData.hubspotPortalId) {
      toast({
        title: "Validation Error",
        description: "Name and HubSpot account ID are required",
        variant: "destructive",
      });
      return;
    }

    try {
      await updatePortal.mutateAsync({
        id: portal.id,
        data: { name: formData.name, hubspotPortalId: formData.hubspotPortalId },
      });
      toast({
        title: "Portal updated",
        description: "Portal has been updated successfully",
      });
      onOpenChange(false);
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to update portal",
        variant: "destructive",
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]" data-testid="dialog-edit-portal">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Edit Portal</DialogTitle>
            <DialogDescription>
              The HubSpot connection itself is managed by OAuth. Use "Reconnect" on the portal card if it shows as disconnected.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="name">Portal Name</Label>
              <Input
                id="name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                data-testid="input-edit-portal-name"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="hubspotPortalId">HubSpot Account ID</Label>
              <Input
                id="hubspotPortalId"
                value={formData.hubspotPortalId}
                onChange={(e) => setFormData({ ...formData, hubspotPortalId: e.target.value })}
                data-testid="input-edit-portal-id"
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} data-testid="button-cancel-edit-portal">
              Cancel
            </Button>
            <Button type="submit" disabled={updatePortal.isPending} data-testid="button-submit-edit-portal">
              {updatePortal.isPending ? "Updating..." : "Update Portal"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
