import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { useCreateNumberAssignment, useUsers, useTwilioNumbers, usePortals, useSearchTwilioNumbers, usePurchaseTwilioNumber, useNumberAssignments } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { Plus, Phone, Check, Loader2, Search, ShoppingCart } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/providers/AuthProvider";

type WizardStep = 'select' | 'search' | 'assign';

interface TwilioNumber {
  phoneNumber: string;
  friendlyName: string;
  capabilities: {
    voice: boolean;
    SMS: boolean;
    MMS: boolean;
  };
}

export function AddNumberDialog() {
  const { activeOrgId } = useAuth();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<WizardStep>('select');
  const [selectedNumber, setSelectedNumber] = useState<TwilioNumber | null>(null);
  const [areaCode, setAreaCode] = useState('');
  const [formData, setFormData] = useState({
    brands: [] as string[],
    isTeamNumber: false,
    membershipId: '',
  });
  
  const { data: users } = useUsers(activeOrgId);
  const { data: portals } = usePortals(activeOrgId);
  const { data: twilioNumbers, isLoading: loadingNumbers, error: twilioError, refetch } = useTwilioNumbers(open);
  const { data: existingAssignments } = useNumberAssignments(activeOrgId);
  const { data: availableNumbers, isLoading: searching, refetch: searchNumbers } = useSearchTwilioNumbers(areaCode);
  const purchaseNumber = usePurchaseTwilioNumber();
  const createNumber = useCreateNumberAssignment();
  const { toast } = useToast();
  
  // Helper to get existing brand assignments for a phone number
  const getAssignedBrands = (phoneNumber: string) => {
    if (!existingAssignments) return [];
    return existingAssignments
      .filter((a: any) => a.phoneNumber === phoneNumber)
      .map((a: any) => a.brand);
  };
  
  const resetDialog = () => {
    setStep('select');
    setSelectedNumber(null);
    setAreaCode('');
    setFormData({ brands: [], isTeamNumber: false, membershipId: '' });
  };

  const handlePurchase = async (number: TwilioNumber) => {
    try {
      await purchaseNumber.mutateAsync(number.phoneNumber);
      toast({
        title: "Number Purchased",
        description: `${number.phoneNumber} has been purchased successfully`,
      });
      setSelectedNumber(number);
      setStep('assign');
      refetch(); // Refresh the existing numbers list
    } catch (error) {
      toast({
        title: "Purchase Failed",
        description: error instanceof Error ? error.message : 'Failed to purchase number',
        variant: "destructive",
      });
    }
  };

  const handleOpenChange = (isOpen: boolean) => {
    if (isOpen) {
      // Fetch fresh numbers when dialog opens
      refetch();
    } else {
      // User is closing the dialog
      if (createNumber.isPending) {
        // Reset mutation state if they close during submission
        createNumber.reset();
      }
      resetDialog();
    }
    setOpen(isOpen);
  };

  const handleNext = () => {
    if (!selectedNumber) {
      toast({
        title: "Selection Required",
        description: "Please select a phone number to continue",
        variant: "destructive",
      });
      return;
    }
    setStep('assign');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    const phoneNumber = selectedNumber?.phoneNumber;
    
    if (!phoneNumber) {
      toast({
        title: "Validation Error",
        description: "No phone number selected",
        variant: "destructive",
      });
      return;
    }
    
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
      // Create assignment for each selected brand
      for (const brand of formData.brands) {
        await createNumber.mutateAsync({
          phoneNumber,
          brand,
          isTeamNumber: formData.isTeamNumber,
          membershipId: formData.isTeamNumber ? null : (formData.membershipId || null),
        });
      }
      
      const brandList = formData.brands.join(', ');
      toast({
        title: "Number assigned",
        description: `${phoneNumber} has been assigned to ${brandList}`,
      });
      handleOpenChange(false);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to assign number';
      toast({
        title: "Error",
        description: errorMessage,
        variant: "destructive",
      });
    }
  };
  
  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button data-testid="button-provision-number">
          <Plus className="w-4 h-4 mr-2" /> Provision Number
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[600px]" data-testid="dialog-add-number">
        {step === 'select' ? (
          <>
            <DialogHeader>
              <DialogTitle>Get Phone Number</DialogTitle>
              <DialogDescription>
                Choose from existing numbers or search to buy new ones
              </DialogDescription>
            </DialogHeader>
            <Tabs defaultValue="existing" className="mt-4">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="existing">Existing Numbers</TabsTrigger>
                <TabsTrigger value="search">Search & Buy</TabsTrigger>
              </TabsList>
              
              <TabsContent value="existing" className="mt-4">
                {loadingNumbers && (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                    <span className="ml-2 text-sm text-muted-foreground">Loading numbers...</span>
                  </div>
                )}
                
                {twilioError && (
                  <div className="p-4 border border-destructive/50 bg-destructive/10 rounded-md text-sm">
                    <p className="font-medium">Unable to load numbers</p>
                    <p className="text-muted-foreground mt-1">Check Twilio credentials</p>
                  </div>
                )}
                
                {!loadingNumbers && !twilioError && twilioNumbers && (
                  <div className="space-y-2 max-h-[400px] overflow-y-auto">
                    {twilioNumbers.length === 0 ? (
                      <div className="text-center py-8 text-muted-foreground">
                        <Phone className="w-12 h-12 mx-auto mb-3 opacity-50" />
                        <p>No phone numbers in your account</p>
                        <p className="text-xs mt-1">Use "Search & Buy" tab to purchase</p>
                      </div>
                    ) : (
                      twilioNumbers.map((number: TwilioNumber) => {
                        const assignedBrands = getAssignedBrands(number.phoneNumber);
                        const hasAssignments = assignedBrands.length > 0;
                        
                        return (
                          <div
                            key={number.phoneNumber}
                            onClick={() => setSelectedNumber(number)}
                            className={`p-4 border rounded-md cursor-pointer transition-all hover:border-primary/50 hover:bg-muted/30 ${
                              selectedNumber?.phoneNumber === number.phoneNumber
                                ? 'border-primary bg-primary/5'
                                : 'border-border'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <Phone className="w-4 h-4 text-muted-foreground" />
                              <span className="font-medium">{number.phoneNumber}</span>
                              {selectedNumber?.phoneNumber === number.phoneNumber && (
                                <Check className="w-4 h-4 text-primary" />
                              )}
                            </div>
                            <div className="flex gap-2 mt-2 flex-wrap">
                              {number.capabilities.voice && <span className="text-xs px-2 py-0.5 bg-muted rounded">Voice</span>}
                              {number.capabilities.SMS && <span className="text-xs px-2 py-0.5 bg-muted rounded">SMS</span>}
                              {number.capabilities.MMS && <span className="text-xs px-2 py-0.5 bg-muted rounded">MMS</span>}
                            </div>
                            {hasAssignments && (
                              <div className="mt-2 pt-2 border-t">
                                <p className="text-xs text-muted-foreground mb-1">Assigned to:</p>
                                <div className="flex gap-1 flex-wrap">
                                  {assignedBrands.map((brand: string) => (
                                    <Badge key={brand} variant="outline" className="text-xs">
                                      {brand}
                                    </Badge>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </TabsContent>
              
              <TabsContent value="search" className="mt-4">
                <div className="space-y-4">
                  <div className="flex gap-2">
                    <Input
                      placeholder="Area code (e.g., 415, 212, 404)"
                      value={areaCode}
                      onChange={(e) => setAreaCode(e.target.value.replace(/\D/g, '').slice(0, 3))}
                      maxLength={3}
                    />
                    <Button onClick={() => searchNumbers()} disabled={!areaCode || searching}>
                      <Search className="w-4 h-4 mr-2" />
                      Search
                    </Button>
                  </div>
                  
                  {searching && (
                    <div className="flex items-center justify-center py-8">
                      <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                      <span className="ml-2 text-sm text-muted-foreground">Searching...</span>
                    </div>
                  )}
                  
                  {!searching && availableNumbers && availableNumbers.length > 0 && (
                    <div className="space-y-2 max-h-[400px] overflow-y-auto">
                      {availableNumbers.map((number: TwilioNumber) => (
                        <div key={number.phoneNumber} className="p-4 border rounded-md">
                          <div className="flex items-center justify-between">
                            <div className="flex-1">
                              <div className="flex items-center gap-2">
                                <Phone className="w-4 h-4 text-muted-foreground" />
                                <span className="font-medium">{number.phoneNumber}</span>
                              </div>
                              <div className="flex gap-2 mt-2">
                                {number.capabilities.voice && <span className="text-xs px-2 py-0.5 bg-muted rounded">Voice</span>}
                                {number.capabilities.SMS && <span className="text-xs px-2 py-0.5 bg-green-100 text-green-800 rounded font-medium">SMS</span>}
                                {number.capabilities.MMS && <span className="text-xs px-2 py-0.5 bg-muted rounded">MMS</span>}
                              </div>
                            </div>
                            <Button
                              size="sm"
                              onClick={() => handlePurchase(number)}
                              disabled={purchaseNumber.isPending}
                            >
                              <ShoppingCart className="w-4 h-4 mr-1" />
                              Buy
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  
                  {!searching && areaCode && availableNumbers && availableNumbers.length === 0 && (
                    <div className="text-center py-8 text-muted-foreground">
                      <p>No numbers found for area code {areaCode}</p>
                      <p className="text-xs mt-1">Try a different area code</p>
                    </div>
                  )}
                </div>
              </TabsContent>
            </Tabs>
            
            <DialogFooter className="mt-4">
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
                Cancel
              </Button>
              <Button
                onClick={handleNext}
                disabled={!selectedNumber}
                data-testid="button-next-step"
              >
                Next: Assign Number
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle>Assign Phone Number</DialogTitle>
              <DialogDescription>
                Configure assignment for {selectedNumber?.phoneNumber}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              {selectedNumber && getAssignedBrands(selectedNumber.phoneNumber).length > 0 && (
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-md">
                  <p className="text-sm font-medium text-blue-900 mb-1">Existing Assignments</p>
                  <p className="text-xs text-blue-700">
                    This number is already assigned to: {getAssignedBrands(selectedNumber.phoneNumber).join(', ')}. 
                    Select additional brands below to create multi-brand assignments.
                  </p>
                </div>
              )}
              
              <div className="grid gap-3">
                <Label>Organizations / Brands</Label>
                {portals && portals.length > 0 ? (
                  <div className="space-y-3 border rounded-md p-3">
                    {portals.map((portal: any) => {
                      const alreadyAssigned = selectedNumber && getAssignedBrands(selectedNumber.phoneNumber).includes(portal.name);
                      const isChecked = formData.brands.includes(portal.name);
                      
                      return (
                        <div key={portal.id} className="flex items-start space-x-3">
                          <Checkbox
                            id={`brand-${portal.id}`}
                            checked={isChecked}
                            disabled={alreadyAssigned}
                            onCheckedChange={(checked) => {
                              if (checked) {
                                setFormData({ ...formData, brands: [...formData.brands, portal.name] });
                              } else {
                                setFormData({ ...formData, brands: formData.brands.filter(b => b !== portal.name) });
                              }
                            }}
                            data-testid={`checkbox-brand-${portal.name}`}
                          />
                          <div className="grid gap-1.5 leading-none">
                            <label
                              htmlFor={`brand-${portal.id}`}
                              className={`text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 ${alreadyAssigned ? 'text-muted-foreground' : 'cursor-pointer'}`}
                            >
                              {portal.name}
                              {alreadyAssigned && (
                                <Badge variant="outline" className="ml-2 text-xs">Already Assigned</Badge>
                              )}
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
                  data-testid="switch-team-number"
                />
              </div>
              
              {!formData.isTeamNumber && (
                <div className="grid gap-2">
                  <Label htmlFor="membershipId">Assign to User</Label>
                  <Select value={formData.membershipId} onValueChange={(value) => setFormData({ ...formData, membershipId: value })}>
                    <SelectTrigger data-testid="select-user">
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
              <Button type="button" variant="outline" onClick={() => setStep('select')}>
                Back
              </Button>
              <Button type="submit" disabled={createNumber.isPending} data-testid="button-submit-number">
                {createNumber.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Assigning...
                  </>
                ) : (
                  'Assign Number'
                )}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
