import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
import { useUpdateRoutingRule } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";

interface EditRoutingRuleDialogProps {
  rule: any;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function EditRoutingRuleDialog({ rule, open, onOpenChange }: EditRoutingRuleDialogProps) {
  const [formData, setFormData] = useState({
    name: "",
    ruleType: "fallback" as any,
    priority: 0,
    enabled: true,
    conditions: "{}",
    actions: "{}",
    description: "",
  });

  const updateRule = useUpdateRoutingRule();
  const { toast } = useToast();

  useEffect(() => {
    if (rule) {
      setFormData({
        name: rule.name || "",
        ruleType: rule.ruleType || "fallback",
        priority: rule.priority || 0,
        enabled: rule.enabled ?? true,
        conditions: rule.conditions || "{}",
        actions: rule.actions || "{}",
        description: rule.description || "",
      });
    }
  }, [rule]);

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
      await updateRule.mutateAsync({
        id: rule.id,
        data: formData,
      });
      toast({
        title: "Rule updated",
        description: "Routing rule has been updated successfully",
      });
      onOpenChange(false);
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to update routing rule",
        variant: "destructive",
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[600px]" data-testid="dialog-edit-rule">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Edit Routing Rule</DialogTitle>
            <DialogDescription>
              Modify routing rule configuration
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="edit-name">Rule Name</Label>
              <Input
                id="edit-name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                required
                data-testid="input-edit-name"
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="edit-ruleType">Rule Type</Label>
              <Select
                value={formData.ruleType}
                onValueChange={(value) => setFormData({ ...formData, ruleType: value as any })}
              >
                <SelectTrigger data-testid="select-edit-rule-type">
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
              <Label htmlFor="edit-priority">Priority</Label>
              <Input
                id="edit-priority"
                type="number"
                value={formData.priority}
                onChange={(e) => setFormData({ ...formData, priority: parseInt(e.target.value) })}
                required
                data-testid="input-edit-priority"
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="edit-description">Description</Label>
              <Input
                id="edit-description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                data-testid="input-edit-description"
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="edit-conditions">Conditions (JSON)</Label>
              <Textarea
                id="edit-conditions"
                value={formData.conditions}
                onChange={(e) => setFormData({ ...formData, conditions: e.target.value })}
                className="font-mono text-xs"
                rows={4}
                required
                data-testid="textarea-edit-conditions"
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="edit-actions">Actions (JSON)</Label>
              <Textarea
                id="edit-actions"
                value={formData.actions}
                onChange={(e) => setFormData({ ...formData, actions: e.target.value })}
                className="font-mono text-xs"
                rows={4}
                required
                data-testid="textarea-edit-actions"
              />
            </div>

            <div className="flex items-center justify-between">
              <Label htmlFor="edit-enabled">Enable Rule</Label>
              <Switch
                id="edit-enabled"
                checked={formData.enabled}
                onCheckedChange={(checked) => setFormData({ ...formData, enabled: checked })}
                data-testid="switch-edit-enabled"
              />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" data-testid="button-update-rule">
              Update Rule
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
