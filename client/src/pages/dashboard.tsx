import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { useDashboardStats } from "@/lib/api";
import { useAuth } from "@/providers/AuthProvider";
import { Skeleton } from "@/components/ui/skeleton";
import { Phone, MessageSquare, Users, Database, Clock, DollarSign, TrendingUp, TrendingDown, Activity } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { ChooseNumberCard } from "@/components/choose-number";

export default function Dashboard() {
  const { activeOrgId } = useAuth();
  const { data: stats, isLoading } = useDashboardStats(activeOrgId);
  
  if (isLoading) {
    return (
      <div className="space-y-8">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Dashboard</h2>
          <p className="text-muted-foreground mt-1">System overview and status.</p>
        </div>
        <div className="grid gap-4 md:grid-cols-4">
          {[...Array(8)].map((_, i) => (
            <Card key={i}>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <Skeleton className="h-4 w-24" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-8 w-16 mb-2" />
                <Skeleton className="h-3 w-32" />
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }
  
  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="backdrop-blur-sm bg-gradient-to-r from-background to-background/80 rounded-xl p-6 border border-border/50">
        <h2 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-foreground via-foreground to-foreground/70 bg-clip-text" data-testid="heading-dashboard">Dashboard</h2>
        <p className="text-muted-foreground mt-1">Real-time system overview and telephony metrics.</p>
      </div>
      <ChooseNumberCard />

      {/* System Stats */}
      <div>
        <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
          <Activity className="w-5 h-5 text-primary" />
          System Overview
        </h3>
        <div className="grid gap-4 md:grid-cols-4">
          <Card className="hover:shadow-lg transition-all duration-300 hover:scale-[1.02] border-border/50 backdrop-blur-sm bg-gradient-to-br from-card to-card/50">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">HubSpot Portals</CardTitle>
              <div className="p-2 rounded-lg bg-gradient-to-br from-blue-500/10 to-purple-500/10">
                <Database className="h-4 w-4 text-blue-600" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent" data-testid="count-portals">
                {stats?.connectedPortals}/{stats?.totalPortals}
              </div>
              <p className="text-xs text-muted-foreground">
                {stats?.connectedPortals === stats?.totalPortals ? 'All connected' : `${stats?.totalPortals - stats?.connectedPortals} disconnected`}
              </p>
            </CardContent>
          </Card>

          <Card className="hover:shadow-lg transition-all duration-300 hover:scale-[1.02] border-border/50 backdrop-blur-sm bg-gradient-to-br from-card to-card/50">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Team Members</CardTitle>
              <div className="p-2 rounded-lg bg-gradient-to-br from-emerald-500/10 to-teal-500/10">
                <Users className="h-4 w-4 text-emerald-600" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold bg-gradient-to-r from-emerald-600 to-teal-600 bg-clip-text text-transparent" data-testid="count-users">{stats?.totalUsers || 0}</div>
              <p className="text-xs text-muted-foreground">Active agents and admins</p>
            </CardContent>
          </Card>

          <Card className="hover:shadow-lg transition-all duration-300 hover:scale-[1.02] border-border/50 backdrop-blur-sm bg-gradient-to-br from-card to-card/50">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Phone Numbers</CardTitle>
              <div className="p-2 rounded-lg bg-gradient-to-br from-indigo-500/10 to-blue-500/10">
                <Phone className="h-4 w-4 text-indigo-600" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold bg-gradient-to-r from-indigo-600 to-blue-600 bg-clip-text text-transparent" data-testid="count-numbers">{stats?.totalNumbers || 0}</div>
              <p className="text-xs text-muted-foreground">Assigned Twilio numbers</p>
            </CardContent>
          </Card>

          <Card className="hover:shadow-lg transition-all duration-300 hover:scale-[1.02] border-border/50 backdrop-blur-sm bg-gradient-to-br from-card to-card/50">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">API Usage Cost</CardTitle>
              <div className="p-2 rounded-lg bg-gradient-to-br from-amber-500/10 to-orange-500/10">
                <DollarSign className="h-4 w-4 text-amber-600" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold bg-gradient-to-r from-amber-600 to-orange-600 bg-clip-text text-transparent" data-testid="total-api-cost">${stats?.totalApiCost?.toFixed(2) || '0.00'}</div>
              <p className="text-xs text-muted-foreground">Twilio API costs (all time)</p>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Call Statistics */}
      <div>
        <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
          <Phone className="w-5 h-5 text-primary" />
          Voice Activity
        </h3>
        <div className="grid gap-4 md:grid-cols-4">
          <Card className="hover:shadow-lg transition-all duration-300 hover:scale-[1.02] border-border/50 backdrop-blur-sm bg-gradient-to-br from-card to-card/50">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Total Calls</CardTitle>
              <div className="p-2 rounded-lg bg-gradient-to-br from-violet-500/10 to-purple-500/10">
                <Phone className="h-4 w-4 text-violet-600" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold bg-gradient-to-r from-violet-600 to-purple-600 bg-clip-text text-transparent" data-testid="count-total-calls">{stats?.totalCalls || 0}</div>
              <p className="text-xs text-muted-foreground">All time</p>
            </CardContent>
          </Card>

          <Card className="hover:shadow-lg transition-all duration-300 hover:scale-[1.02] border-border/50 backdrop-blur-sm bg-gradient-to-br from-card to-card/50">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Inbound Calls</CardTitle>
              <div className="p-2 rounded-lg bg-gradient-to-br from-green-500/10 to-emerald-500/10">
                <TrendingDown className="h-4 w-4 text-green-600" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold bg-gradient-to-r from-green-600 to-emerald-600 bg-clip-text text-transparent" data-testid="count-inbound-calls">{stats?.inboundCalls || 0}</div>
              <p className="text-xs text-muted-foreground">
                {stats?.totalCalls ? Math.round((stats.inboundCalls / stats.totalCalls) * 100) : 0}% of total
              </p>
            </CardContent>
          </Card>

          <Card className="hover:shadow-lg transition-all duration-300 hover:scale-[1.02] border-border/50 backdrop-blur-sm bg-gradient-to-br from-card to-card/50">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Outbound Calls</CardTitle>
              <div className="p-2 rounded-lg bg-gradient-to-br from-rose-500/10 to-pink-500/10">
                <TrendingUp className="h-4 w-4 text-rose-600" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold bg-gradient-to-r from-rose-600 to-pink-600 bg-clip-text text-transparent" data-testid="count-outbound-calls">{stats?.outboundCalls || 0}</div>
              <p className="text-xs text-muted-foreground">
                {stats?.totalCalls ? Math.round((stats.outboundCalls / stats.totalCalls) * 100) : 0}% of total
              </p>
            </CardContent>
          </Card>

          <Card className="hover:shadow-lg transition-all duration-300 hover:scale-[1.02] border-border/50 backdrop-blur-sm bg-gradient-to-br from-card to-card/50">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Call Duration</CardTitle>
              <div className="p-2 rounded-lg bg-gradient-to-br from-cyan-500/10 to-sky-500/10">
                <Clock className="h-4 w-4 text-cyan-600" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold bg-gradient-to-r from-cyan-600 to-sky-600 bg-clip-text text-transparent" data-testid="total-call-minutes">{stats?.totalCallMinutes || 0}</div>
              <p className="text-xs text-muted-foreground">Total minutes</p>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* SMS Statistics */}
      <div>
        <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
          <MessageSquare className="w-5 h-5 text-primary" />
          Messaging Activity
        </h3>
        <div className="grid gap-4 md:grid-cols-3">
          <Card className="hover:shadow-lg transition-all duration-300 hover:scale-[1.02] border-border/50 backdrop-blur-sm bg-gradient-to-br from-card to-card/50">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Total Messages</CardTitle>
              <div className="p-2 rounded-lg bg-gradient-to-br from-fuchsia-500/10 to-pink-500/10">
                <MessageSquare className="h-4 w-4 text-fuchsia-600" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold bg-gradient-to-r from-fuchsia-600 to-pink-600 bg-clip-text text-transparent" data-testid="count-total-sms">{stats?.totalSms || 0}</div>
              <p className="text-xs text-muted-foreground">All time</p>
            </CardContent>
          </Card>

          <Card className="hover:shadow-lg transition-all duration-300 hover:scale-[1.02] border-border/50 backdrop-blur-sm bg-gradient-to-br from-card to-card/50">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Received</CardTitle>
              <div className="p-2 rounded-lg bg-gradient-to-br from-lime-500/10 to-green-500/10">
                <TrendingDown className="h-4 w-4 text-lime-600" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold bg-gradient-to-r from-lime-600 to-green-600 bg-clip-text text-transparent" data-testid="count-inbound-sms">{stats?.inboundSms || 0}</div>
              <p className="text-xs text-muted-foreground">
                {stats?.totalSms ? Math.round((stats.inboundSms / stats.totalSms) * 100) : 0}% of total
              </p>
            </CardContent>
          </Card>

          <Card className="hover:shadow-lg transition-all duration-300 hover:scale-[1.02] border-border/50 backdrop-blur-sm bg-gradient-to-br from-card to-card/50">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Sent</CardTitle>
              <div className="p-2 rounded-lg bg-gradient-to-br from-orange-500/10 to-red-500/10">
                <TrendingUp className="h-4 w-4 text-orange-600" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold bg-gradient-to-r from-orange-600 to-red-600 bg-clip-text text-transparent" data-testid="count-outbound-sms">{stats?.outboundSms || 0}</div>
              <p className="text-xs text-muted-foreground">
                {stats?.totalSms ? Math.round((stats.outboundSms / stats.totalSms) * 100) : 0}% of total
              </p>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Recent Activity */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Phone className="h-5 w-5" />
              Recent Call Events
            </CardTitle>
          </CardHeader>
          <CardContent>
            {stats?.recentCallEvents && stats.recentCallEvents.length > 0 ? (
              <div className="space-y-3">
                {stats.recentCallEvents.map((call: any) => (
                  <div key={call.id} className="flex items-start justify-between text-sm border-b pb-2 last:border-0" data-testid={`recent-call-${call.id}`}>
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 text-xs rounded ${call.direction === 'inbound' ? 'bg-accent/10 text-accent' : 'bg-primary/10 text-primary'}`}>
                          {call.direction === 'inbound' ? 'Inbound' : 'Outbound'}
                        </span>
                        {call.contactName ? (
                          <span className="font-medium text-primary">{call.contactName}</span>
                        ) : (
                          <span className="font-medium">{call.direction === 'inbound' ? call.fromNumber : call.toNumber}</span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">
                        {call.status} • {call.durationSeconds ? `${Math.round(call.durationSeconds / 60)}m` : '0m'}
                        {call.contactName && <span className="ml-2">({call.direction === 'inbound' ? call.fromNumber : call.toNumber})</span>}
                      </div>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {formatDistanceToNow(new Date(call.timestamp), { addSuffix: true })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                <Activity className="w-12 h-12 mx-auto mb-3 opacity-50" />
                <p>No call events yet</p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MessageSquare className="h-5 w-5" />
              Recent SMS Events
            </CardTitle>
          </CardHeader>
          <CardContent>
            {stats?.recentSmsEvents && stats.recentSmsEvents.length > 0 ? (
              <div className="space-y-3">
                {stats.recentSmsEvents.map((sms: any) => (
                  <div key={sms.id} className="flex items-start justify-between text-sm border-b pb-2 last:border-0" data-testid={`recent-sms-${sms.id}`}>
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 text-xs rounded ${sms.direction === 'inbound' ? 'bg-accent/10 text-accent' : 'bg-primary/10 text-primary'}`}>
                          {sms.direction === 'inbound' ? 'Received' : 'Sent'}
                        </span>
                        {sms.contactName ? (
                          <span className="font-medium text-primary">{sms.contactName}</span>
                        ) : (
                          <span className="font-medium">{sms.direction === 'inbound' ? sms.fromNumber : sms.toNumber}</span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground mt-1 truncate max-w-[300px]">
                        {sms.status}
                        {sms.contactName && <span className="ml-2">({sms.direction === 'inbound' ? sms.fromNumber : sms.toNumber})</span>}
                      </div>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {formatDistanceToNow(new Date(sms.timestamp), { addSuffix: true })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                <Activity className="w-12 h-12 mx-auto mb-3 opacity-50" />
                <p>No SMS events yet</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
