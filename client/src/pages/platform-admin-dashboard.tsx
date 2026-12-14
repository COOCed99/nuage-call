import { useAuth } from "@/providers/AuthProvider";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Building2, Users, CreditCard, FileText, Activity } from "lucide-react";
import { Link } from "wouter";
import { RoleGuard } from "@/components/auth/PermissionGuard";
import { useQuery } from "@tanstack/react-query";

export default function PlatformAdminDashboard() {
  const { user } = useAuth();

  // Fetch all organizations for platform admin overview
  const { data: allOrganizations = [] } = useQuery({
    queryKey: ["/api/platform-admin/organizations"],
    queryFn: async () => {
      const res = await fetch("/api/platform-admin/organizations");
      if (!res.ok) throw new Error("Failed to fetch organizations");
      return res.json();
    },
  });

  // Fetch all users across organizations
  const { data: allUsers = [] } = useQuery({
    queryKey: ["/api/platform-admin/all-users"],
    queryFn: async () => {
      const res = await fetch("/api/platform-admin/users");
      if (!res.ok) throw new Error("Failed to fetch users");
      return res.json();
    },
  });

  const adminTools = [
    {
      title: "Organizations",
      description: "Manage all organizations",
      icon: Building2,
      href: "/organizations",
      count: allOrganizations.length,
      color: "text-blue-600",
    },
    {
      title: "All Users",
      description: "View and manage users across all organizations",
      icon: Users,
      href: "/platform-admin/users",
      count: allUsers.length,
      color: "text-green-600",
    },
    {
      title: "Billing",
      description: "Configure rates and view usage across all organizations",
      icon: CreditCard,
      href: "/billing",
      color: "text-purple-600",
    },
    {
      title: "Event Logs",
      description: "View system-wide event logs",
      icon: FileText,
      href: "/logs",
      color: "text-orange-600",
    },
    {
      title: "Simulator",
      description: "Test call flows and routing rules",
      icon: Activity,
      href: "/simulation",
      color: "text-indigo-600",
    },
  ];

  return (
    <RoleGuard allowedRoles={["platform_admin"]}>
      <div className="p-8 space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Platform Administration</h1>
          <p className="text-muted-foreground mt-1">
            Cross-tenant management and system configuration
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {adminTools.map((tool) => (
            <Link key={tool.href} href={tool.href}>
              <Card className="hover:shadow-md transition-shadow cursor-pointer h-full" data-testid={`card-admin-tool-${tool.href.replace(/\//g, '-')}`}>
                <CardHeader>
                  <div className="flex items-start justify-between">
                    <tool.icon className={`w-8 h-8 ${tool.color}`} />
                    {tool.count !== undefined && (
                      <span className="text-2xl font-bold text-muted-foreground">
                        {tool.count}
                      </span>
                    )}
                  </div>
                  <CardTitle className="mt-4">{tool.title}</CardTitle>
                  <CardDescription>{tool.description}</CardDescription>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>

        <Card>
          <CardHeader>
            <CardTitle>System Overview</CardTitle>
            <CardDescription>Quick stats across all organizations</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 border rounded-lg">
                <p className="text-sm text-muted-foreground">Total Organizations</p>
                <p className="text-3xl font-bold mt-1" data-testid="text-total-orgs">{allOrganizations.length}</p>
              </div>
              <div className="p-4 border rounded-lg">
                <p className="text-sm text-muted-foreground">Total Users</p>
                <p className="text-3xl font-bold mt-1" data-testid="text-total-users">{allUsers.length}</p>
              </div>
              <div className="p-4 border rounded-lg">
                <p className="text-sm text-muted-foreground">Active Portals</p>
                <p className="text-3xl font-bold mt-1" data-testid="text-active-portals">
                  {allOrganizations.reduce((acc: number, org: any) => acc + (org._count?.portals || 0), 0)}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent Organizations</CardTitle>
            <CardDescription>Latest organization activity</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {allOrganizations.slice(0, 5).map((org: any) => (
                <Link key={org.id} href="/organizations">
                  <div className="flex items-center justify-between p-3 border rounded-lg hover:bg-accent cursor-pointer" data-testid={`row-org-${org.id}`}>
                    <div className="flex items-center gap-3">
                      <Building2 className="w-5 h-5 text-muted-foreground" />
                      <div>
                        <p className="font-medium">{org.name}</p>
                        <p className="text-sm text-muted-foreground">
                          {org._count?.memberships || 0} members · {org._count?.portals || 0} portals
                        </p>
                      </div>
                    </div>
                    <Button variant="ghost" size="sm">View</Button>
                  </div>
                </Link>
              ))}
              {allOrganizations.length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-4">
                  No organizations found
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </RoleGuard>
  );
}
