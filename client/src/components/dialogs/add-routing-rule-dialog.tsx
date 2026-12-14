import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useCreateRoutingRule } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { Plus } from "lucide-react";

interface AddRoutingRuleDialogProps {
  brand: string;
}

export function AddRoutingRuleDialog({ brand }: AddRoutingRuleDialogProps) {
  const [open, setOpen] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    ruleType: "fallback" as any,
    priority: 0,
    enabled: true,
    conditions: "{}",
    actions: "{}",
    description: "",
  });

  const createRule = useCreateRoutingRule();
  const { toast } = useToast();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      JSON.parse(formData.conditions);
      JSON.parse(formData.actions);
    } catch (error) {
      toast({
        title: "Invalid JSON",
        description: "Conditions and actions must be valid JSON",
        variant: "destructive",
      });
      return;
    }

    try {
      await createRule.mutateAsync({
        brand,
        ...formData,
      });
      toast({
        title: "Rule created",
        description: "Routing rule has been created successfully",
      });
      setOpen(false);
      setFormData({
        name: "",
        ruleType: "fallback",
        priority: 0,
        enabled: true,
        conditions: "{}",
        actions: "{}",
        description: "",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to create routing rule",
        variant: "destructive",
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button data-testid="button-add-rule">
          <Plus className="w-4 h-4 mr-2" /> Add Rule
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[600px]" data-testid="dialog-add-rule">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Create Routing Rule</DialogTitle>
            <DialogDescription>
              Add a new routing rule for {brand}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="name">Rule Name</Label>
              <Input
                id="name"
                placeholder="After hours fallback"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                required
                data-testid="input-rule-name"
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="ruleType">Rule Type</Label>
              <Select
                value={formData.ruleType}
                onValueChange={(value) => setFormData({ ...formData, ruleType: value as any })}
              >
                <SelectTrigger data-testid="select-rule-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="business_hours">Business Hours</SelectItem>
                  <SelectItem value="vip_routing">VIP Routing</SelectItem>
                  <SelectItem value="fallback">Fallback</SelectItem>
                  <SelectItem value="load_balance">Load Balance</SelectItem>
                  <SelectItem value="escalation">Escalation</SelectItem>
                  <SelectItem value="channel_specific">Channel Specific</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="priority">Priority (lower runs first)</Label>
              <Input
                id="priority"
                type="number"
                value={formData.priority}
                onChange={(e) => setFormData({ ...formData, priority: parseInt(e.target.value) })}
                required
                data-testid="input-priority"
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="description">Description (Optional)</Label>
              <Input
                id="description"
                placeholder="Brief description of this rule"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                data-testid="input-description"
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="conditions">Conditions (JSON)</Label>
              <Textarea
                id="conditions"
                placeholder='{"timeRange": "after-hours"}'
                value={formData.conditions}
                onChange={(e) => setFormData({ ...formData, conditions: e.target.value })}
                className="font-mono text-xs"
                rows={4}
                required
                data-testid="textarea-conditions"
              />
              <p className="text-xs text-muted-foreground">
                JSON object defining when this rule applies
              </p>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="actions">Actions (JSON)</Label>
              <Textarea
                id="actions"
                placeholder='{"routeTo": "voicemail"}'
                value={formData.actions}
                onChange={(e) => setFormData({ ...formData, actions: e.target.value })}
                className="font-mono text-xs"
                rows={4}
                required
                data-testid="textarea-actions"
              />
              <p className="text-xs text-muted-foreground">
                JSON object defining what to do when conditions match
              </p>
            </div>

            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label htmlFor="enabled">Enable Rule</Label>
                <p className="text-xs text-muted-foreground">
                  Rule will only execute if enabled
                </p>
              </div>
              <Switch
                id="enabled"
                checked={formData.enabled}
                onCheckedChange={(checked) => setFormData({ ...formData, enabled: checked })}
                data-testid="switch-enabled"
              />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" data-testid="button-create-rule">
              Create Rule
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
