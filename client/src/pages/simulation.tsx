import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePortals, useUsers, useNumberAssignments, usePortalUsers } from "@/lib/api";
import { useState } from "react";
import { Play, CheckCircle2, XCircle, ArrowRight, Phone, MessageSquare, DollarSign } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useAuth } from "@/providers/AuthProvider";

type SimulationStep = {
  step: number;
  description: string;
  result: string;
  success: boolean;
};

export default function Simulation() {
  const { activeOrgId } = useAuth();
  const { data: portals } = usePortals(activeOrgId);
  const { data: users } = useUsers();
  const { data: numbers } = useNumberAssignments(activeOrgId);
  const { data: portalUserMappings } = usePortalUsers();
  
  const [formData, setFormData] = useState({
    eventType: 'VOICE_IN',
    fromNumber: '',
    toNumber: '',
    brand: '',
    userId: '',
  });
  
  const [simulationResult, setSimulationResult] = useState<SimulationStep[] | null>(null);
  const [targetPortal, setTargetPortal] = useState<string>('');
  const [estimatedCost, setEstimatedCost] = useState<number>(0);
  
  const runSimulation = () => {
    const steps: SimulationStep[] = [];
    let currentStep = 1;
    let cost = 0;
    
    steps.push({
      step: currentStep++,
      description: "Event received from Twilio",
      result: `${formData.eventType} from ${formData.fromNumber} to ${formData.toNumber}`,
      success: true,
    });
    
    const selectedNumber = numbers?.find((n: any) => n.phoneNumber === formData.toNumber);
    
    if (!selectedNumber) {
      steps.push({
        step: currentStep++,
        description: "Lookup phone number assignment",
        result: "Number not found in system - reject call",
        success: false,
      });
      setSimulationResult(steps);
      return;
    }
    
    steps.push({
      step: currentStep++,
      description: "Lookup phone number assignment",
      result: `Found number assigned to ${selectedNumber.brand || 'Brand'} ${selectedNumber.isTeamNumber ? '(Team)' : '(Personal)'}`,
      success: true,
    });
    
    const portal = portals?.find((p: any) => p.name === selectedNumber.brand);
    if (!portal) {
      steps.push({
        step: currentStep++,
        description: "Determine target portal",
        result: `Portal for brand "${selectedNumber.brand}" not found`,
        success: false,
      });
      setSimulationResult(steps);
      return;
    }
    
    steps.push({
      step: currentStep++,
      description: "Determine target portal",
      result: `Target portal: ${portal.name} (${portal.hubspotPortalId})`,
      success: true,
    });
    setTargetPortal(portal.name);
    
    if (selectedNumber.isTeamNumber) {
      steps.push({
        step: currentStep++,
        description: "Check number type",
        result: "Team number - route to general queue",
        success: true,
      });
      
      steps.push({
        step: currentStep++,
        description: "Create HubSpot activity",
        result: `Unassigned activity created in ${portal.name} portal team queue`,
        success: true,
      });
    } else {
      steps.push({
        step: currentStep++,
        description: "Check number type",
        result: "Personal number - lookup assigned user",
        success: true,
      });
      
      const user = users?.find((u: any) => u.id === selectedNumber.userId);
      if (!user) {
        steps.push({
          step: currentStep++,
          description: "Find assigned user",
          result: "User not found - fallback to team queue",
          success: true,
        });
        
        steps.push({
          step: currentStep++,
          description: "Fallback routing",
          result: `Unassigned activity created in ${portal.name} portal team queue`,
          success: true,
        });
      } else {
        steps.push({
          step: currentStep++,
          description: "Find assigned user",
          result: `Found user: ${user.name} (${user.email})`,
          success: true,
        });
        
        const mapping = portalUserMappings?.find((m: any) => 
          m.internalUserId === user.id && m.portalId === portal.id
        );
        
        if (!mapping) {
          steps.push({
            step: currentStep++,
            description: "Lookup HubSpot owner mapping",
            result: `No portal mapping found for ${user.name} - fallback to team queue`,
            success: true,
          });
          
          steps.push({
            step: currentStep++,
            description: "Fallback routing",
            result: `Unassigned activity created in ${portal.name} portal team queue`,
            success: true,
          });
        } else {
          steps.push({
            step: currentStep++,
            description: "Lookup HubSpot owner mapping",
            result: `Mapped to HubSpot Owner ID: ${mapping.hubspotOwnerId}`,
            success: true,
          });
          
          steps.push({
            step: currentStep++,
            description: "Create HubSpot activity",
            result: `Activity assigned to ${user.name} (Owner: ${mapping.hubspotOwnerId}) in ${portal.name}`,
            success: true,
          });
        }
      }
    }
    
    const isVoice = formData.eventType.includes('VOICE');
    if (isVoice) {
      cost = 0.065;
      steps.push({
        step: currentStep++,
        description: "Calculate billing cost",
        result: `Voice call estimated at $${cost.toFixed(3)} (varies by duration)`,
        success: true,
      });
    } else {
      cost = 0.0075;
      steps.push({
        step: currentStep++,
        description: "Calculate billing cost",
        result: `SMS message estimated at $${cost.toFixed(4)} (Twilio cost)`,
        success: true,
      });
    }
    
    setEstimatedCost(cost);
    
    steps.push({
      step: currentStep++,
      description: "Log usage event",
      result: `${formData.eventType} logged for ${portal.name} billing`,
      success: true,
    });
    
    setSimulationResult(steps);
  };
  
  const isFormValid = formData.fromNumber && formData.toNumber && formData.brand;
  
  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-3xl font-bold tracking-tight" data-testid="heading-simulation">Routing Simulator</h2>
        <p className="text-muted-foreground mt-1">Test routing logic with simulated events.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Trigger Event</CardTitle>
            <CardDescription>Configure a test event to simulate routing</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="eventType">Event Type</Label>
              <Select 
                value={formData.eventType} 
                onValueChange={(value) => setFormData({ ...formData, eventType: value })}
              >
                <SelectTrigger id="eventType" data-testid="select-event-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="VOICE_IN">
                    <div className="flex items-center gap-2">
                      <Phone className="w-4 h-4" />
                      Incoming Voice Call
                    </div>
                  </SelectItem>
                  <SelectItem value="VOICE_OUT">
                    <div className="flex items-center gap-2">
                      <Phone className="w-4 h-4" />
                      Outgoing Voice Call
                    </div>
                  </SelectItem>
                  <SelectItem value="SMS_IN">
                    <div className="flex items-center gap-2">
                      <MessageSquare className="w-4 h-4" />
                      Incoming SMS
                    </div>
                  </SelectItem>
                  <SelectItem value="SMS_OUT">
                    <div className="flex items-center gap-2">
                      <MessageSquare className="w-4 h-4" />
                      Outgoing SMS
                    </div>
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="fromNumber">From Number</Label>
              <Input
                id="fromNumber"
                placeholder="+1234567890"
                value={formData.fromNumber}
                onChange={(e) => setFormData({ ...formData, fromNumber: e.target.value })}
                data-testid="input-from-number"
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="toNumber">To Number (System Number)</Label>
              <Select 
                value={formData.toNumber} 
                onValueChange={(value) => setFormData({ ...formData, toNumber: value })}
              >
                <SelectTrigger id="toNumber" data-testid="select-to-number">
                  <SelectValue placeholder="Select a number" />
                </SelectTrigger>
                <SelectContent>
                  {numbers?.map((num: any) => (
                    <SelectItem key={num.id} value={num.phoneNumber}>
                      {num.phoneNumber} ({num.brand} - {num.isTeamNumber ? 'Team' : 'Personal'})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="brand">Brand</Label>
              <Select 
                value={formData.brand} 
                onValueChange={(value) => setFormData({ ...formData, brand: value })}
              >
                <SelectTrigger id="brand" data-testid="select-brand">
                  <SelectValue placeholder="Select a brand" />
                </SelectTrigger>
                <SelectContent>
                  {portals?.map((portal: any) => (
                    <SelectItem key={portal.id} value={portal.name}>
                      {portal.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            
            <Button 
              onClick={runSimulation} 
              disabled={!isFormValid}
              className="w-full"
              data-testid="button-run-simulation"
            >
              <Play className="w-4 h-4 mr-2" />
              Run Simulation
            </Button>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader>
            <CardTitle>Routing Decision Flow</CardTitle>
            <CardDescription>Step-by-step routing logic trace</CardDescription>
          </CardHeader>
          <CardContent>
            {simulationResult ? (
              <div className="space-y-3">
                {simulationResult.map((step, index) => (
                  <div key={index} className="flex gap-3" data-testid={`step-${step.step}`}>
                    <div className="flex flex-col items-center">
                      <div className={`rounded-full p-1.5 ${step.success ? 'bg-green-500' : 'bg-red-500'}`}>
                        {step.success ? (
                          <CheckCircle2 className="w-4 h-4 text-white" />
                        ) : (
                          <XCircle className="w-4 h-4 text-white" />
                        )}
                      </div>
                      {index < simulationResult.length - 1 && (
                        <div className="w-0.5 h-full bg-border mt-2" />
                      )}
                    </div>
                    <div className="flex-1 pb-4">
                      <div className="flex items-center gap-2 mb-1">
                        <Badge variant="outline">Step {step.step}</Badge>
                        <span className="text-sm font-medium">{step.description}</span>
                      </div>
                      <p className="text-sm text-muted-foreground">{step.result}</p>
                    </div>
                  </div>
                ))}
                
                {targetPortal && (
                  <>
                    <Alert className="mt-4">
                      <ArrowRight className="h-4 w-4" />
                      <AlertDescription>
                        <strong>Final Routing:</strong> Event will be routed to <strong>{targetPortal}</strong> portal
                      </AlertDescription>
                    </Alert>
                    
                    {estimatedCost > 0 && (
                      <Alert className="mt-2">
                        <DollarSign className="h-4 w-4" />
                        <AlertDescription>
                          <strong>Estimated Cost:</strong> ${estimatedCost.toFixed(4)} (Twilio cost, excludes markup)
                        </AlertDescription>
                      </Alert>
                    )}
                  </>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center h-64 text-center text-muted-foreground">
                <Phone className="w-12 h-12 mb-4 opacity-50" />
                <p>Configure an event and click "Run Simulation"</p>
                <p className="text-sm">to see the routing decision flow</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
