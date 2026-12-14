import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { usePortals, useDeletePortal } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Trash2, Edit } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { AddPortalDialog } from "@/components/dialogs/add-portal-dialog";
import { EditPortalDialog } from "@/components/dialogs/edit-portal-dialog";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { useState } from "react";
import { useAuth } from "@/providers/AuthProvider";

export default function Portals() {
  const { activeOrgId } = useAuth();
  const { data: portals, isLoading } = usePortals(activeOrgId);
  const deletePortal = useDeletePortal();
  const { toast } = useToast();
  const [editingPortal, setEditingPortal] = useState<any>(null);
  
  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to delete the portal "${name}"?`)) return;
    
    try {
      await deletePortal.mutateAsync(id);
      toast({
        title: "Portal deleted",
        description: `Successfully deleted ${name}`,
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to delete portal",
        variant: "destructive",
      });
    }
  };
  
  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-foreground to-foreground/70 bg-clip-text" data-testid="heading-portals">Portals</h2>
          <p className="text-muted-foreground mt-1">Manage HubSpot portal connections.</p>
        </div>
        <PermissionGuard action="create" resource="portals">
          <AddPortalDialog />
        </PermissionGuard>
      </div>

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <Card key={i}>
              <CardHeader>
                <Skeleton className="h-6 w-32" />
                <Skeleton className="h-4 w-24 mt-2" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-10 w-full" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : portals && portals.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {portals.map((portal: any, index: number) => (
            <Card 
              key={portal.id} 
              data-testid={`card-portal-${portal.id}`}
              className="hover:shadow-lg transition-all duration-300 hover:scale-[1.02] animate-in fade-in slide-in-from-bottom-4"
              style={{ animationDelay: `${index * 100}ms` }}
            >
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle data-testid={`text-portal-name-${portal.id}`}>{portal.name}</CardTitle>
                  <Badge variant={portal.status === 'connected' ? 'default' : 'destructive'} data-testid={`badge-status-${portal.id}`}>
                    {portal.status}
                  </Badge>
                </div>
                <CardDescription>ID: {portal.hubspotPortalId}</CardDescription>
              </CardHeader>
              <CardContent>
                 <p className="text-sm text-muted-foreground mb-4">{portal.hasCustomCredentials ? `Legacy private app ${(portal.clientId || '').slice(0, 8)}••••` : 'Connected via the Nuage Call HubSpot app'}</p>
                 <PermissionGuard action="update" resource="portals">
                   <div className="grid grid-cols-2 gap-2">
                     <Button 
                       variant="outline" 
                       size="sm"
                       onClick={() => setEditingPortal(portal)}
                       data-testid={`button-edit-${portal.id}`}
                     >
                       <Edit className="w-4 h-4 mr-2" />
                       Edit
                     </Button>
                     <Button 
                       variant="outline" 
                       size="sm" 
                       className="text-destructive hover:bg-destructive/10"
                       onClick={() => handleDelete(portal.id, portal.name)}
                       data-testid={`button-delete-${portal.id}`}
                       disabled={deletePortal.isPending}
                     >
                       <Trash2 className="w-4 h-4" />
                     </Button>
                   </div>
                 </PermissionGuard>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <CardContent className="pt-6 text-center text-muted-foreground">
            No portals configured. Click "Connect Portal" to get started.
          </CardContent>
        </Card>
      )}
      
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
