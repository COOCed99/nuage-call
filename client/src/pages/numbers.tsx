import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { useNumberAssignments, useDeleteNumberAssignment } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Trash2, Phone, Building, Edit, RefreshCw } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AddNumberDialog } from "@/components/dialogs/add-number-dialog";
import { EditNumberDialog } from "@/components/dialogs/edit-number-dialog";
import { ChooseNumberDialog } from "@/components/choose-number";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { useState } from "react";
import { useAuth } from "@/providers/AuthProvider";

export default function Numbers() {
  const { activeOrgId } = useAuth();
  const { data: numbers, isLoading } = useNumberAssignments(activeOrgId);
  const deleteNumber = useDeleteNumberAssignment();
  const { toast } = useToast();
  const [editingNumber, setEditingNumber] = useState<any>(null);
  const [changingNumber, setChangingNumber] = useState<{ id: string; phoneNumber: string } | null>(null);
  
  // Helper to check if a phone number is assigned to multiple brands
  const isMultiBrand = (phoneNumber: string) => {
    if (!numbers) return false;
    return numbers.filter((n: any) => n.phoneNumber === phoneNumber).length > 1;
  };
  
  const handleDelete = async (id: string, phone: string) => {
    if (!confirm(`Release ${phone}? If no one else uses it, it is cancelled with the phone carrier and cannot be recovered.`)) return;
    
    try {
      await deleteNumber.mutateAsync(id);
      toast({
        title: "Number released",
        description: `Successfully released ${phone}`,
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to release number",
        variant: "destructive",
      });
    }
  };
  
  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight" data-testid="heading-numbers">Numbers</h2>
          <p className="text-muted-foreground mt-1">Manage Twilio numbers and assignment.</p>
        </div>
        <PermissionGuard action="create" resource="numbers">
          <AddNumberDialog />
        </PermissionGuard>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Assigned Numbers</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : numbers && numbers.length > 0 ? (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Phone Number</TableHead>
                    <TableHead>Brand</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead className="w-[120px]">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {numbers.map((num: any) => (
                    <TableRow key={num.id} data-testid={`row-number-${num.id}`}>
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-2">
                          <Phone className="w-4 h-4 text-muted-foreground" />
                          <span data-testid={`text-phone-${num.id}`}>{num.phoneNumber}</span>
                          {isMultiBrand(num.phoneNumber) && (
                            <Badge variant="outline" className="text-xs">
                              Multi-Brand
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Building className="w-4 h-4 text-muted-foreground" />
                          <span data-testid={`text-brand-${num.id}`}>{num.brand || '—'}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={num.isTeamNumber ? 'default' : 'secondary'} data-testid={`badge-type-${num.id}`}>
                          {num.isTeamNumber ? 'Team' : 'Personal'}
                        </Badge>
                      </TableCell>
                      <TableCell data-testid={`text-user-${num.id}`}>
                        {num.userName || '—'}
                      </TableCell>
                      <TableCell>
                        <PermissionGuard action="update" resource="numbers">
                          <div className="flex gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setEditingNumber(num)}
                              data-testid={`button-edit-${num.id}`}
                            >
                              <Edit className="w-4 h-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              title="Change number"
                              onClick={() => setChangingNumber({ id: num.id, phoneNumber: num.phoneNumber })}
                              data-testid={`button-change-${num.id}`}
                            >
                              <RefreshCw className="w-4 h-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDelete(num.id, num.phoneNumber)}
                              disabled={deleteNumber.isPending}
                              data-testid={`button-delete-${num.id}`}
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
              No numbers assigned. Click "Provision Number" to get started.
            </div>
          )}
        </CardContent>
      </Card>
      
      <ChooseNumberDialog
        open={Boolean(changingNumber)}
        onOpenChange={(o) => !o && setChangingNumber(null)}
        replace={changingNumber}
      />
      {editingNumber && (
        <EditNumberDialog
          number={editingNumber}
          open={!!editingNumber}
          onOpenChange={(open) => !open && setEditingNumber(null)}
        />
      )}
    </div>
  );
}
