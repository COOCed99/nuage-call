import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { useUpdateNumberAssignment, useUsers, usePortals, useNumberAssignments, useCreateNumberAssignment, useDeleteNumberAssignment } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import type { NumberAssignment } from "@shared/schema";
import { useAuth } from "@/providers/AuthProvider";

interface EditNumberDialogProps {
  number: NumberAssignment;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function EditNumberDialog({ number, open, onOpenChange }: EditNumberDialogProps) {
  const { activeOrgId } = useAuth();
  const [formData, setFormData] = useState({
    phoneNumber: '',
    brands: [] as string[],
    isTeamNumber: false,
    membershipId: '',
  });
  
  const { data: users } = useUsers(activeOrgId);
  const { data: portals } = usePortals(activeOrgId);
  const { data: existingAssignments } = useNumberAssignments(activeOrgId);
  const updateNumber = useUpdateNumberAssignment();
  const createNumber = useCreateNumberAssignment();
  const deleteNumber = useDeleteNumberAssignment();
  const { toast } = useToast();
  
  // Helper to get all brand assignments for this phone number
  const getAllAssignedBrands = () => {
    if (!existingAssignments || !number) return [];
    return existingAssignments
      .filter((a: any) => a.phoneNumber === number.phoneNumber)
      .map((a: any) => a.brand);
  };
  
  useEffect(() => {
    if (number && existingAssignments) {
      setFormData({
        phoneNumber: number.phoneNumber,
        brands: getAllAssignedBrands(),
        isTeamNumber: number.isTeamNumber,
        membershipId: number.membershipId || '',
      });
    }
  }, [number, existingAssignments]);
  
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (formData.brands.length === 0) {
      toast({
        title: "Validation Error",
        description: "Please select at least one organization/brand",
        variant: "destructive",
      });
      return;
    }
    
    if (!formData.isTeamNumber && !formData.membershipId) {
      toast({
        title: "Validation Error",
        description: "Please select a user or mark as team number",
        variant: "destructive",
      });
      return;
    }
    
    try {
      const currentBrands = getAllAssignedBrands();
      const brandsToAdd = formData.brands.filter((b: string) => !currentBrands.includes(b));
      const brandsToRemove = currentBrands.filter((b: string) => !formData.brands.includes(b));
      
      // Delete assignments for removed brands
      for (const brandToRemove of brandsToRemove) {
        const assignmentToDelete = existingAssignments?.find(
          (a: any) => a.phoneNumber === number.phoneNumber && a.brand === brandToRemove
        );
        if (assignmentToDelete) {
          await deleteNumber.mutateAsync(assignmentToDelete.id);
        }
      }
      
      // Create assignments for new brands
      for (const brandToAdd of brandsToAdd) {
        await createNumber.mutateAsync({
          phoneNumber: formData.phoneNumber,
          brand: brandToAdd,
          isTeamNumber: formData.isTeamNumber,
          membershipId: formData.isTeamNumber ? null : (formData.membershipId || null),
        });
      }
      
      // Update existing assignments with new user/team settings
      for (const brand of formData.brands.filter(b => currentBrands.includes(b))) {
        const assignmentToUpdate = existingAssignments?.find(
          (a: any) => a.phoneNumber === number.phoneNumber && a.brand === brand
        );
        if (assignmentToUpdate) {
          await updateNumber.mutateAsync({
            id: assignmentToUpdate.id,
            data: {
              brand: brand,
              isTeamNumber: formData.isTeamNumber,
              membershipId: formData.isTeamNumber ? null : (formData.membershipId || null),
            },
          });
        }
      }
      
      toast({
        title: "Number updated",
        description: "Phone number assignments have been updated successfully",
      });
      onOpenChange(false);
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to update number assignments",
        variant: "destructive",
      });
    }
  };
  
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]" data-testid="dialog-edit-number">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Edit Number Assignment</DialogTitle>
            <DialogDescription>
              Update phone number assignment details.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="phoneNumber">Phone Number</Label>
              <Input
                id="phoneNumber"
                value={formData.phoneNumber}
                disabled
                data-testid="input-edit-phone-number"
              />
              <p className="text-xs text-muted-foreground">
                Phone number cannot be changed
              </p>
            </div>
            
            <div className="grid gap-3">
              <Label>Organizations / Brands</Label>
              {portals && portals.length > 0 ? (
                <div className="space-y-3 border rounded-md p-3">
                  {portals.map((portal: any) => {
                    const isChecked = formData.brands.includes(portal.name);
                    
                    return (
                      <div key={portal.id} className="flex items-start space-x-3">
                        <Checkbox
                          id={`edit-brand-${portal.id}`}
                          checked={isChecked}
                          onCheckedChange={(checked) => {
                            if (checked) {
                              setFormData({ ...formData, brands: [...formData.brands, portal.name] });
                            } else {
                              setFormData({ ...formData, brands: formData.brands.filter(b => b !== portal.name) });
                            }
                          }}
                          data-testid={`checkbox-edit-brand-${portal.name}`}
                        />
                        <div className="grid gap-1.5 leading-none">
                          <label
                            htmlFor={`edit-brand-${portal.id}`}
                            className="text-sm font-medium leading-none cursor-pointer"
                          >
                            {portal.name}
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-sm text-muted-foreground p-3 border rounded-md">
                  No portals configured. Add a HubSpot portal first.
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Select which HubSpot portals this number should serve
              </p>
            </div>
            
            <div className="flex items-center justify-between py-2">
              <div className="space-y-0.5">
                <Label htmlFor="isTeamNumber">Team Number</Label>
                <p className="text-xs text-muted-foreground">
                  Assign to team instead of specific user
                </p>
              </div>
              <Switch
                id="isTeamNumber"
                checked={formData.isTeamNumber}
                onCheckedChange={(checked) => setFormData({ ...formData, isTeamNumber: checked, membershipId: checked ? '' : formData.membershipId })}
                data-testid="switch-edit-team-number"
              />
            </div>
            
            {!formData.isTeamNumber && (
              <div className="grid gap-2">
                <Label htmlFor="membershipId">Assign to User</Label>
                <Select value={formData.membershipId} onValueChange={(value) => setFormData({ ...formData, membershipId: value })}>
                  <SelectTrigger data-testid="select-edit-user">
                    <SelectValue placeholder="Select a user" />
                  </SelectTrigger>
                  <SelectContent>
                    {users && users.length > 0 ? (
                      users.map((user: any) => (
                        <SelectItem key={user.id} value={user.id}>
                          {user.name} ({user.email})
                        </SelectItem>
                      ))
                    ) : (
                      <SelectItem value="none" disabled>No users available</SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} data-testid="button-cancel-edit-number">
              Cancel
            </Button>
            <Button type="submit" disabled={updateNumber.isPending} data-testid="button-submit-edit-number">
              Update Assignment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
