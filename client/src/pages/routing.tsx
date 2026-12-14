import { useState, useEffect } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useRoutingRules, useDeleteRoutingRule, useUpdateRoutingRule, usePortals } from "@/lib/api";
import { Skeleton } from "@/components/ui/skeleton";
import { Plus, Trash2, Edit, ArrowUpDown, Power, PowerOff } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { AddRoutingRuleDialog } from "@/components/dialogs/add-routing-rule-dialog";
import { EditRoutingRuleDialog } from "@/components/dialogs/edit-routing-rule-dialog";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { useAuth } from "@/providers/AuthProvider";
import { useQuery } from "@tanstack/react-query";

export default function Routing() {
  const { activeOrgId, memberships } = useAuth();
  const [selectedBrand, setSelectedBrand] = useState<string>("");
  const [editingRule, setEditingRule] = useState<any>(null);
  
  // Fetch connected portals
  const { data: portals = [] } = useQuery({
    queryKey: ["/api/portals", activeOrgId],
    queryFn: async () => {
      const response = await fetch("/api/portals", { credentials: "include" });
      if (!response.ok) throw new Error("Failed to fetch portals");
      return response.json();
    },
    enabled: Boolean(activeOrgId),
  });
  
  // Get list of available brands from connected portals
  const availableBrands = portals.map((p: any) => p.name);
  
  // Auto-select first available brand
  useEffect(() => {
    if (availableBrands.length > 0 && !selectedBrand) {
      setSelectedBrand(availableBrands[0]);
    }
  }, [availableBrands, selectedBrand]);
  
  const { data: rules, isLoading } = useRoutingRules(selectedBrand);
  const deleteRule = useDeleteRoutingRule();
  const updateRule = useUpdateRoutingRule();
  const { toast } = useToast();

  const handleDelete = async (id: string) => {
    if (confirm("Are you sure you want to delete this routing rule?")) {
      try {
        await deleteRule.mutateAsync(id);
        toast({
          title: "Rule deleted",
          description: "The routing rule has been removed",
        });
      } catch (error) {
        toast({
          title: "Error",
          description: "Failed to delete routing rule",
          variant: "destructive",
        });
      }
    }
  };

  const handleToggle = async (id: string, currentEnabled: boolean) => {
    try {
      await updateRule.mutateAsync({
        id,
        data: { enabled: !currentEnabled },
      });
      toast({
        title: currentEnabled ? "Rule disabled" : "Rule enabled",
        description: `The routing rule has been ${currentEnabled ? "disabled" : "enabled"}`,
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to update routing rule",
        variant: "destructive",
      });
    }
  };

  const getRuleTypeLabel = (type: string) => {
    const labels: Record<string, string> = {
      business_hours: "Business Hours",
      vip_routing: "VIP Routing",
      fallback: "Fallback",
      load_balance: "Load Balance",
      escalation: "Escalation",
      channel_specific: "Channel Specific",
    };
    return labels[type] || type;
  };

  return (
    <div className="space-y-8">
      <div className="flex justify-between items-start">
        <div>
          <h2 className="text-3xl font-bold tracking-tight" data-testid="heading-routing">
            Routing Rules
          </h2>
          <p className="text-muted-foreground mt-1">
            Configure call and SMS routing logic for each brand
          </p>
        </div>
        <PermissionGuard action="create" resource="routing">
          <AddRoutingRuleDialog brand={selectedBrand} />
        </PermissionGuard>
      </div>

      <div className="flex items-center gap-4">
        <label className="text-sm font-medium">Brand:</label>
        <Select value={selectedBrand} onValueChange={setSelectedBrand} disabled={availableBrands.length === 0}>
          <SelectTrigger className="w-[200px]" data-testid="select-brand">
            <SelectValue placeholder={availableBrands.length === 0 ? "No portals connected" : "Select brand"} />
          </SelectTrigger>
          <SelectContent>
            {availableBrands.map((brand: string) => (
              <SelectItem key={brand} value={brand}>
                {brand}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <div className="space-y-4">
          {[...Array(3)].map((_, i) => (
            <Card key={i}>
              <CardContent className="pt-6">
                <Skeleton className="h-20 w-full" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {rules && rules.length > 0 ? (
            rules.map((rule: any, index: number) => (
              <Card key={rule.id} data-testid={`rule-card-${rule.id}`}>
                <CardContent className="pt-6">
                  <div className="flex items-start justify-between">
                    <div className="flex-1 space-y-3">
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-2">
                          <ArrowUpDown className="w-4 h-4 text-muted-foreground" />
                          <span className="text-sm font-medium text-muted-foreground">
                            #{rule.priority}
                          </span>
                        </div>
                        <h3 className="text-lg font-semibold">{rule.name}</h3>
                        <Badge variant={rule.enabled ? "default" : "secondary"}>
                          {getRuleTypeLabel(rule.ruleType)}
                        </Badge>
                        {!rule.enabled && (
                          <Badge variant="outline" className="text-muted-foreground">
                            Disabled
                          </Badge>
                        )}
                      </div>

                      {rule.description && (
                        <p className="text-sm text-muted-foreground">{rule.description}</p>
                      )}

                      <div className="grid md:grid-cols-2 gap-4 text-sm">
                        <div>
                          <div className="font-medium mb-1">Conditions:</div>
                          <code className="bg-muted px-2 py-1 rounded text-xs block overflow-x-auto">
                            {rule.conditions}
                          </code>
                        </div>
                        <div>
                          <div className="font-medium mb-1">Actions:</div>
                          <code className="bg-muted px-2 py-1 rounded text-xs block overflow-x-auto">
                            {rule.actions}
                          </code>
                        </div>
                      </div>

                      <div className="flex gap-4 text-xs text-muted-foreground">
                        {rule.effectiveFrom && (
                          <div>
                            Starts: {new Date(rule.effectiveFrom).toLocaleDateString()}
                          </div>
                        )}
                        {rule.effectiveTo && (
                          <div>
                            Ends: {new Date(rule.effectiveTo).toLocaleDateString()}
                          </div>
                        )}
                        {rule.lastUsed && (
                          <div>
                            Last used: {new Date(rule.lastUsed).toLocaleDateString()}
                          </div>
                        )}
                      </div>
                    </div>

                    <PermissionGuard action="update" resource="routing">
                      <div className="flex items-center gap-2 ml-4">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleToggle(rule.id, rule.enabled)}
                          data-testid={`button-toggle-${rule.id}`}
                        >
                          {rule.enabled ? (
                            <Power className="w-4 h-4 text-accent" />
                          ) : (
                            <PowerOff className="w-4 h-4 text-muted-foreground" />
                          )}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setEditingRule(rule)}
                          data-testid={`button-edit-${rule.id}`}
                        >
                          <Edit className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDelete(rule.id)}
                          data-testid={`button-delete-${rule.id}`}
                        >
                          <Trash2 className="w-4 h-4 text-destructive" />
                        </Button>
                      </div>
                    </PermissionGuard>
                  </div>
                </CardContent>
              </Card>
            ))
          ) : (
            <Card>
              <CardContent className="py-12 text-center">
                <ArrowUpDown className="w-12 h-12 mx-auto mb-4 text-muted-foreground opacity-50" />
                <h3 className="font-semibold mb-2">No routing rules configured</h3>
                <p className="text-sm text-muted-foreground mb-4">
                  Create your first routing rule to control how calls and messages are handled
                </p>
                <PermissionGuard action="create" resource="routing">
                  <AddRoutingRuleDialog brand={selectedBrand} />
                </PermissionGuard>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {editingRule && (
        <EditRoutingRuleDialog
          rule={editingRule}
          open={!!editingRule}
          onOpenChange={(open) => !open && setEditingRule(null)}
        />
      )}
    </div>
  );
}
