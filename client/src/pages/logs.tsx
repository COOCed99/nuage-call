import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { useUsageLogs, usePortals } from "@/lib/api";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Phone, MessageSquare, Clock, DollarSign } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useState } from "react";

export default function Logs() {
  const [selectedPortal, setSelectedPortal] = useState<string>('all');
  const { data: logs, isLoading: logsLoading } = useUsageLogs(selectedPortal === 'all' ? undefined : selectedPortal);
  const { data: portals, isLoading: portalsLoading } = usePortals();

  const formatTimestamp = (timestamp: string) => {
    return new Date(timestamp).toLocaleString();
  };

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight" data-testid="heading-logs">Event Logs</h2>
          <p className="text-muted-foreground mt-1">View raw call and SMS logs.</p>
        </div>
        <div className="w-[200px]">
          <Select value={selectedPortal} onValueChange={setSelectedPortal}>
            <SelectTrigger data-testid="select-portal-filter">
              <SelectValue placeholder="Filter by portal" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Portals</SelectItem>
              {portals?.map((portal: any) => (
                <SelectItem key={portal.id} value={portal.id}>
                  {portal.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent Activity</CardTitle>
        </CardHeader>
        <CardContent>
          {logsLoading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : logs && logs.length > 0 ? (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Type</TableHead>
                    <TableHead>Portal</TableHead>
                    <TableHead>Time</TableHead>
                    <TableHead>Details</TableHead>
                    <TableHead>Twilio Cost</TableHead>
                    <TableHead>Billable</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.map((log: any) => {
                    const isVoice = log.eventType.includes('VOICE');
                    const portal = portals?.find((p: any) => p.id === log.portalId);
                    
                    return (
                      <TableRow key={log.id} data-testid={`row-log-${log.id}`}>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            {isVoice ? (
                              <Phone className="w-4 h-4 text-blue-500" />
                            ) : (
                              <MessageSquare className="w-4 h-4 text-green-500" />
                            )}
                            <Badge variant={isVoice ? 'default' : 'secondary'} data-testid={`badge-type-${log.id}`}>
                              {log.eventType.replace('_', ' ')}
                            </Badge>
                          </div>
                        </TableCell>
                        <TableCell data-testid={`text-portal-${log.id}`}>
                          <span className="text-sm">{portal?.name || 'Unknown'}</span>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2 text-sm text-muted-foreground">
                            <Clock className="w-4 h-4" />
                            {formatTimestamp(log.timestamp)}
                          </div>
                        </TableCell>
                        <TableCell data-testid={`text-details-${log.id}`}>
                          {isVoice ? (
                            <span className="text-sm">
                              Duration: {formatDuration(log.durationSeconds || 0)}
                            </span>
                          ) : (
                            <span className="text-sm">
                              Segments: {log.segments || 1}
                            </span>
                          )}
                        </TableCell>
                        <TableCell data-testid={`text-twilio-cost-${log.id}`}>
                          <div className="flex items-center gap-1 text-sm">
                            <DollarSign className="w-3 h-3 text-muted-foreground" />
                            {parseFloat(log.twilioCost || '0').toFixed(4)}
                          </div>
                        </TableCell>
                        <TableCell data-testid={`text-billable-${log.id}`}>
                          <div className="flex items-center gap-1 text-sm font-medium text-primary">
                            <DollarSign className="w-3 h-3" />
                            {parseFloat(log.billableUsageCost || '0').toFixed(4)}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div className="p-8 text-center text-muted-foreground">
              No usage logs found for the selected filter.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
