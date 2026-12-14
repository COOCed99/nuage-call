import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { useBillingConfig, useUsageStats, useUpdateBillingConfig, useUsageLogs, useTwilioUsage, useOrgBillingSettings } from "@/lib/api";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Settings, TrendingUp, Download, Phone, MessageSquare, DollarSign, Calendar, Lock, FileText } from "lucide-react";
import { useState, useRef } from "react";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/providers/AuthProvider";
import jsPDF from "jspdf";
import html2canvas from "html2canvas";

// Generate billing periods based on billing cycle day
function generateBillingPeriods(billingCycleDay: number, count: number = 12) {
  const periods: { value: string; label: string; startDate: Date; endDate: Date }[] = [];
  const now = new Date();
  
  // Start from current period and go backwards
  for (let i = 0; i < count; i++) {
    let endDate: Date;
    let startDate: Date;
    
    // Calculate end date (billing cycle day of current - i months)
    const targetMonth = new Date(now.getFullYear(), now.getMonth() - i, billingCycleDay);
    
    // Handle months with fewer days than billing cycle day
    const lastDayOfMonth = new Date(targetMonth.getFullYear(), targetMonth.getMonth() + 1, 0).getDate();
    const actualDay = Math.min(billingCycleDay, lastDayOfMonth);
    
    endDate = new Date(targetMonth.getFullYear(), targetMonth.getMonth(), actualDay);
    
    // Start date is the day after previous billing cycle end
    const prevMonth = new Date(endDate.getFullYear(), endDate.getMonth() - 1, billingCycleDay);
    const prevLastDay = new Date(prevMonth.getFullYear(), prevMonth.getMonth() + 1, 0).getDate();
    const prevActualDay = Math.min(billingCycleDay, prevLastDay);
    startDate = new Date(prevMonth.getFullYear(), prevMonth.getMonth(), prevActualDay + 1);
    
    // Format dates for display
    const formatDate = (d: Date) => {
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return `${months[d.getMonth()]} ${d.getDate()}`;
    };
    
    const label = `${formatDate(startDate)} - ${formatDate(endDate)}, ${endDate.getFullYear()}`;
    const value = `${endDate.getFullYear()}-${String(endDate.getMonth() + 1).padStart(2, '0')}`;
    
    periods.push({ value, label, startDate, endDate });
  }
  
  return periods;
}

export default function Billing() {
  const { memberships, activeOrgId } = useAuth();
  const currentMembership = memberships?.find(m => m.organizationId === activeOrgId);
  const isPlatformAdmin = currentMembership?.role === 'platform_admin';
  
  const { data: config, isLoading: configLoading } = useBillingConfig();
  const { data: stats, isLoading: statsLoading } = useUsageStats();
  const { data: logs, isLoading: logsLoading } = useUsageLogs();
  const { data: orgBillingSettings } = useOrgBillingSettings(activeOrgId);
  const updateConfig = useUpdateBillingConfig();
  const { toast } = useToast();
  
  const billingCycleDay = orgBillingSettings?.billingCycleDay || 1;
  const billingPeriods = generateBillingPeriods(billingCycleDay);
  
  const now = new Date();
  const [selectedPeriod, setSelectedPeriod] = useState(billingPeriods[0]?.value || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
  
  // Parse selected period for Twilio API calls
  const [selectedYear, selectedMonth] = selectedPeriod.split('-').map(Number);
  
  // Only fetch Twilio usage for platform admins (master account data)
  const { data: twilioUsage, isLoading: twilioLoading, isError: twilioError } = useTwilioUsage(
    isPlatformAdmin ? selectedYear : undefined,
    isPlatformAdmin ? selectedMonth : undefined
  );
  
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState({
    licenseFee: '',
    voiceRate: '',
    smsRate: '',
  });
  const [isExporting, setIsExporting] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  
  // Total bill calculation:
  // - Platform admins: use real Twilio master account data
  // - Regular admins: use org-level tracked usage stats
  const totalBill = isPlatformAdmin
    ? (twilioUsage?.totalCost || 0) + parseFloat(config?.licenseFee || '0')
    : (stats?.totalBillable || 0) + parseFloat(config?.licenseFee || '0');
  
  const handleEdit = () => {
    if (config) {
      setFormData({
        licenseFee: config.licenseFee || '',
        voiceRate: config.voiceRate || '',
        smsRate: config.smsRate || '',
      });
      setIsEditing(true);
    }
  };
  
  const handleSave = async () => {
    try {
      await updateConfig.mutateAsync(formData);
      toast({
        title: "Configuration updated",
        description: "Billing rates have been updated successfully",
      });
      setIsEditing(false);
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to update billing configuration",
        variant: "destructive",
      });
    }
  };
  
  const handleExportCSV = () => {
    const now = new Date();
    const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startDate = firstDayOfMonth.toISOString().split('T')[0];
    const endDate = now.toISOString().split('T')[0];
    
    window.location.href = `/api/billing/export-csv?startDate=${startDate}&endDate=${endDate}`;
  };

  const handleExportPDF = async () => {
    // Check if data is still loading
    if (isPlatformAdmin && twilioLoading) {
      toast({
        title: "Please wait",
        description: "Twilio usage data is still loading. Try again in a moment.",
      });
      return;
    }
    
    if (configLoading || statsLoading) {
      toast({
        title: "Please wait",
        description: "Billing data is still loading. Try again in a moment.",
      });
      return;
    }
    
    setIsExporting(true);
    try {
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
      });
      
      const pageWidth = pdf.internal.pageSize.getWidth();
      let yPos = 20;
      
      // Title
      pdf.setFontSize(20);
      pdf.setFont('helvetica', 'bold');
      pdf.text('Nuage Call Billing Report', pageWidth / 2, yPos, { align: 'center' });
      yPos += 10;
      
      // Period
      const periodLabel = billingPeriods.find(p => p.value === selectedPeriod)?.label || selectedPeriod;
      pdf.setFontSize(12);
      pdf.setFont('helvetica', 'normal');
      pdf.text(periodLabel, pageWidth / 2, yPos, { align: 'center' });
      yPos += 15;
      
      // Summary Section
      pdf.setFontSize(14);
      pdf.setFont('helvetica', 'bold');
      pdf.text('Summary', 20, yPos);
      yPos += 8;
      
      pdf.setFontSize(11);
      pdf.setFont('helvetica', 'normal');
      
      const licenseFee = parseFloat(config?.licenseFee || '0');
      pdf.text(`License Fee: $${licenseFee.toFixed(2)}`, 20, yPos);
      yPos += 6;
      
      if (isPlatformAdmin && twilioUsage) {
        pdf.text(`Twilio Usage: $${twilioUsage.totalCost.toFixed(2)}`, 20, yPos);
        yPos += 6;
        pdf.setFont('helvetica', 'bold');
        pdf.text(`Total: $${totalBill.toFixed(2)}`, 20, yPos);
        yPos += 15;
        
        // Twilio Usage Breakdown
        if (twilioUsage.categories?.length > 0) {
          pdf.setFontSize(14);
          pdf.text('Twilio Usage Breakdown', 20, yPos);
          yPos += 10;
          
          pdf.setFontSize(10);
          pdf.setFont('helvetica', 'bold');
          pdf.text('Category', 20, yPos);
          pdf.text('Quantity', 100, yPos);
          pdf.text('Cost', 160, yPos);
          yPos += 6;
          
          pdf.setFont('helvetica', 'normal');
          twilioUsage.categories.forEach((cat: any) => {
            pdf.text(cat.displayName || cat.category, 20, yPos);
            pdf.text(cat.count.toLocaleString(), 100, yPos);
            pdf.text(`$${cat.cost.toFixed(4)}`, 160, yPos);
            yPos += 5;
            
            if (yPos > 270) {
              pdf.addPage();
              yPos = 20;
            }
          });
          
          yPos += 5;
          pdf.setFont('helvetica', 'bold');
          pdf.text('Total Twilio Charges:', 20, yPos);
          pdf.text(`$${twilioUsage.totalCost.toFixed(2)}`, 160, yPos);
        }
      } else if (!isPlatformAdmin) {
        const usageCost = stats?.totalBillable || 0;
        pdf.text(`Usage Cost: $${usageCost.toFixed(2)}`, 20, yPos);
        yPos += 6;
        pdf.setFont('helvetica', 'bold');
        pdf.text(`Total: $${totalBill.toFixed(2)}`, 20, yPos);
      } else {
        // Platform admin but no Twilio data yet
        pdf.text('Twilio Usage: Loading...', 20, yPos);
        yPos += 6;
      }
      
      // Footer
      pdf.setFontSize(8);
      pdf.setFont('helvetica', 'normal');
      pdf.text(`Generated on ${new Date().toLocaleDateString()}`, pageWidth / 2, 285, { align: 'center' });
      
      pdf.save(`NuageCall_Billing_${selectedPeriod}.pdf`);
      
      toast({
        title: "PDF exported",
        description: `Billing report for ${periodLabel} has been downloaded.`,
      });
    } catch (error: any) {
      console.error('PDF export error:', error);
      toast({
        title: "Export failed",
        description: error?.message || "Failed to generate PDF. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsExporting(false);
    }
  };

  // Get current period label for display
  const currentPeriodLabel = billingPeriods.find(p => p.value === selectedPeriod)?.label || 'Current Period';
  
  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight" data-testid="heading-billing">Billing & Usage</h2>
          <p className="text-muted-foreground mt-1">Real-time Twilio usage costs and license fees.</p>
        </div>
        <div className="flex gap-2">
          <Button onClick={handleExportPDF} disabled={isExporting} data-testid="button-export-pdf">
            <FileText className="w-4 h-4 mr-2" />
            {isExporting ? 'Exporting...' : 'Export PDF'}
          </Button>
          <Button variant="outline" onClick={handleExportCSV} data-testid="button-export-csv">
            <Download className="w-4 h-4 mr-2" />
            Export CSV
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-muted-foreground" />
          <span className="text-sm text-muted-foreground">Billing Period:</span>
        </div>
        <Select value={selectedPeriod} onValueChange={setSelectedPeriod}>
          <SelectTrigger className="w-[280px]" data-testid="select-billing-period">
            <SelectValue placeholder="Select billing period" />
          </SelectTrigger>
          <SelectContent>
            {billingPeriods.map((period) => (
              <SelectItem key={period.value} value={period.value}>{period.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {billingCycleDay !== 1 && (
          <Badge variant="outline" className="text-xs">
            Cycle ends on {billingCycleDay}{billingCycleDay === 1 ? 'st' : billingCycleDay === 2 ? 'nd' : billingCycleDay === 3 ? 'rd' : 'th'}
          </Badge>
        )}
      </div>

      <div ref={contentRef} className="space-y-6 bg-white p-6 rounded-lg">
        <div className="text-center border-b pb-4 mb-4">
          <h3 className="text-xl font-bold">Nuage Call Billing Report</h3>
          <p className="text-muted-foreground">{currentPeriodLabel}</p>
        </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">License Fee</CardTitle>
          </CardHeader>
          <CardContent>
            {configLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <>
                <div className="text-2xl font-bold" data-testid="text-license-fee">
                  ${parseFloat(config?.licenseFee || '0').toFixed(2)}
                </div>
                <p className="text-xs text-muted-foreground">Fixed monthly cost</p>
              </>
            )}
          </CardContent>
        </Card>
        {isPlatformAdmin ? (
          <>
            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium">Twilio Usage</CardTitle>
              </CardHeader>
              <CardContent>
                {twilioLoading ? (
                  <Skeleton className="h-8 w-24" />
                ) : (
                  <>
                    <div className="text-2xl font-bold text-orange-600" data-testid="text-twilio-cost">
                      ${(twilioUsage?.totalCost || 0).toFixed(2)}
                    </div>
                    <p className="text-xs text-muted-foreground">Real Twilio charges</p>
                  </>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium">Total This Month</CardTitle>
              </CardHeader>
              <CardContent>
                {twilioLoading || configLoading ? (
                  <Skeleton className="h-8 w-24" />
                ) : (
                  <>
                    <div className="text-2xl font-bold text-green-600" data-testid="text-total-bill">
                      ${totalBill.toFixed(2)}
                    </div>
                    <p className="text-xs text-muted-foreground">License + Twilio</p>
                  </>
                )}
              </CardContent>
            </Card>
          </>
        ) : (
          <>
            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium">Usage Cost</CardTitle>
              </CardHeader>
              <CardContent>
                {statsLoading ? (
                  <Skeleton className="h-8 w-24" />
                ) : (
                  <>
                    <div className="text-2xl font-bold text-orange-600" data-testid="text-usage-cost">
                      ${(stats?.totalBillable || 0).toFixed(2)}
                    </div>
                    <p className="text-xs text-muted-foreground">Tracked usage (org)</p>
                  </>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-medium">Total This Month</CardTitle>
              </CardHeader>
              <CardContent>
                {statsLoading || configLoading ? (
                  <Skeleton className="h-8 w-24" />
                ) : (
                  <>
                    <div className="text-2xl font-bold text-green-600" data-testid="text-total-bill">
                      ${totalBill.toFixed(2)}
                    </div>
                    <p className="text-xs text-muted-foreground">License + Usage</p>
                  </>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>

      {isPlatformAdmin && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <DollarSign className="w-5 h-5" />
              Twilio Usage Breakdown
            </CardTitle>
            <CardDescription>
              Detailed charges from Twilio for {currentPeriodLabel}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {twilioLoading ? (
              <div className="space-y-3">
                {[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-10 w-full" />)}
              </div>
            ) : twilioUsage?.categories?.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-right">Quantity</TableHead>
                  <TableHead className="text-right">Usage</TableHead>
                  <TableHead className="text-right">Cost</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {twilioUsage.categories.map((cat: any) => (
                  <TableRow key={cat.category} data-testid={`row-usage-${cat.category}`}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {cat.category.includes('call') || cat.category.includes('voice') ? (
                          <Phone className="w-4 h-4 text-blue-500" />
                        ) : cat.category.includes('sms') || cat.category.includes('message') ? (
                          <MessageSquare className="w-4 h-4 text-green-500" />
                        ) : (
                          <DollarSign className="w-4 h-4 text-gray-500" />
                        )}
                        <span className="font-medium">{cat.displayName}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right">{cat.count.toLocaleString()}</TableCell>
                    <TableCell className="text-right">
                      {cat.usage > 0 ? `${cat.usage.toLocaleString()} ${cat.usageUnit}` : '-'}
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      ${cat.cost.toFixed(4)}
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow className="bg-muted/50 font-bold">
                  <TableCell colSpan={3}>Total Twilio Charges</TableCell>
                  <TableCell className="text-right text-orange-600">
                    ${twilioUsage.totalCost.toFixed(2)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          ) : (
            <div className="text-center py-8 text-muted-foreground">
              No usage data available for this period
            </div>
          )}
        </CardContent>
      </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4">
            <div>
              <CardTitle>Billing Configuration</CardTitle>
              <CardDescription>Configure rates and fees</CardDescription>
            </div>
            {!isEditing && (
              <Button 
                variant="outline" 
                size="sm" 
                onClick={handleEdit}
                data-testid="button-edit-config"
              >
                <Settings className="w-4 h-4 mr-2" />
                Edit
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {configLoading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => <Skeleton key={i} className="h-10 w-full" />)}
              </div>
            ) : isEditing ? (
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="licenseFee">Monthly License Fee ($)</Label>
                  <Input
                    id="licenseFee"
                    type="number"
                    step="0.01"
                    value={formData.licenseFee}
                    onChange={(e) => setFormData({ ...formData, licenseFee: e.target.value })}
                    data-testid="input-license-fee"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="voiceRate">Voice Rate ($/min)</Label>
                  <Input
                    id="voiceRate"
                    type="number"
                    step="0.001"
                    value={formData.voiceRate}
                    onChange={(e) => setFormData({ ...formData, voiceRate: e.target.value })}
                    data-testid="input-voice-rate"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="smsRate">SMS Rate ($/message)</Label>
                  <Input
                    id="smsRate"
                    type="number"
                    step="0.001"
                    value={formData.smsRate}
                    onChange={(e) => setFormData({ ...formData, smsRate: e.target.value })}
                    data-testid="input-sms-rate"
                  />
                </div>
                <div className="flex gap-2">
                  <Button 
                    onClick={handleSave} 
                    disabled={updateConfig.isPending}
                    data-testid="button-save-config"
                  >
                    Save Changes
                  </Button>
                  <Button 
                    variant="outline" 
                    onClick={() => setIsEditing(false)}
                    data-testid="button-cancel-config"
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-sm text-muted-foreground">License Fee</span>
                  <span className="font-medium" data-testid="display-license-fee">${parseFloat(config?.licenseFee || '0').toFixed(2)}/mo</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-sm text-muted-foreground">Voice Rate</span>
                  <span className="font-medium" data-testid="display-voice-rate">${parseFloat(config?.voiceRate || '0').toFixed(3)}/min</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-sm text-muted-foreground">SMS Rate</span>
                  <span className="font-medium" data-testid="display-sms-rate">${parseFloat(config?.smsRate || '0').toFixed(3)}/msg</span>
                </div>
                <div className="flex justify-between items-center pt-2 border-t">
                  <span className="text-sm text-muted-foreground">Billing Mode</span>
                  <Badge variant="secondary" data-testid="display-billing-mode">{config?.billingMode || 'custom'}</Badge>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TrendingUp className="w-5 h-5" />
              Internal Activity Log
            </CardTitle>
            <CardDescription>Events tracked in Nuage Call</CardDescription>
          </CardHeader>
          <CardContent>
            {logsLoading || statsLoading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => <Skeleton key={i} className="h-10 w-full" />)}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-muted-foreground">Total Events</span>
                    <span className="font-medium" data-testid="stat-total-events">{logs?.length || 0}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-muted-foreground">Voice Events</span>
                    <span className="font-medium" data-testid="stat-voice-events">
                      {logs?.filter((l: any) => l.eventType?.includes('VOICE')).length || 0}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-muted-foreground">SMS Events</span>
                    <span className="font-medium" data-testid="stat-sms-events">
                      {logs?.filter((l: any) => l.eventType?.includes('SMS')).length || 0}
                    </span>
                  </div>
                </div>
                <div className="pt-3 border-t">
                  <p className="text-xs text-muted-foreground">
                    Note: For accurate billing, refer to the Twilio Usage Breakdown above which reflects actual Twilio charges.
                  </p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      </div>
    </div>
  );
}
