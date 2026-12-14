import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { CheckCircle, XCircle } from 'lucide-react';

interface Organization {
  id: string;
  name: string;
  planType: string;
  status: string;
  createdAt: string;
  creatorEmail: string;
}

export default function AdminOrgs() {
  const { toast } = useToast();
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState<string | null>(null);

  const fetchOrgs = async () => {
    try {
      const response = await fetch('/api/admin/orgs', {
        credentials: 'include',
      });

      if (!response.ok) {
        throw new Error('Failed to fetch organizations');
      }

      const data = await response.json();
      setOrgs(data.organizations);
    } catch (error: any) {
      toast({
        title: 'Failed to load organizations',
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrgs();
  }, []);

  const handleAction = async (orgId: string, action: 'approve' | 'deny') => {
    setProcessing(orgId);

    try {
      const response = await fetch(`/api/admin/orgs/${orgId}/${action}`, {
        method: 'POST',
        credentials: 'include',
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || `Failed to ${action} organization`);
      }

      toast({
        title: `Organization ${action === 'approve' ? 'approved' : 'denied'}`,
        description: `The organization has been ${action === 'approve' ? 'approved' : 'denied'}.`,
      });

      fetchOrgs();
    } catch (error: any) {
      toast({
        title: `Failed to ${action} organization`,
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setProcessing(null);
    }
  };

  if (loading) {
    return (
      <div className="container mx-auto p-6">
        <Card>
          <CardContent className="p-6">
            <p className="text-center text-gray-500">Loading organizations...</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const pendingOrgs = orgs.filter(o => o.status === 'pending');
  const processedOrgs = orgs.filter(o => o.status !== 'pending');

  return (
    <div className="container mx-auto p-6 space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Manage Organizations</h1>
        <p className="text-gray-600">Review and approve new organization requests</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Pending Organizations</CardTitle>
          <CardDescription>
            {pendingOrgs.length} pending organization{pendingOrgs.length !== 1 ? 's' : ''}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {pendingOrgs.length === 0 ? (
            <p className="text-center text-gray-500 py-6">No pending organizations</p>
          ) : (
            <div className="space-y-3">
              {pendingOrgs.map((org) => (
                <Card key={org.id} data-testid={`card-org-${org.id}`}>
                  <CardContent className="flex items-center justify-between p-4">
                    <div>
                      <h3 className="font-medium" data-testid={`text-org-name-${org.id}`}>
                        {org.name}
                      </h3>
                      <p className="text-sm text-gray-500">
                        Plan: <span className="capitalize">{org.planType}</span>
                      </p>
                      <p className="text-sm text-gray-500">
                        Created by: {org.creatorEmail}
                      </p>
                      <p className="text-xs text-gray-400">
                        Requested: {new Date(org.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        onClick={() => handleAction(org.id, 'approve')}
                        disabled={processing === org.id}
                        variant="default"
                        size="sm"
                        data-testid={`button-approve-${org.id}`}
                      >
                        <CheckCircle className="h-4 w-4 mr-1" />
                        Approve
                      </Button>
                      <Button
                        onClick={() => handleAction(org.id, 'deny')}
                        disabled={processing === org.id}
                        variant="destructive"
                        size="sm"
                        data-testid={`button-deny-${org.id}`}
                      >
                        <XCircle className="h-4 w-4 mr-1" />
                        Deny
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {processedOrgs.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Recent Activity</CardTitle>
            <CardDescription>
              Previously processed organizations
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {processedOrgs.slice(0, 10).map((org) => (
                <div
                  key={org.id}
                  className="flex items-center justify-between p-3 border rounded"
                  data-testid={`row-processed-${org.id}`}
                >
                  <div>
                    <p className="font-medium">{org.name}</p>
                    <p className="text-sm text-gray-500 capitalize">
                      {org.planType} Plan · {org.creatorEmail}
                    </p>
                  </div>
                  <Badge
                    variant={org.status === 'active' ? 'default' : 'destructive'}
                    data-testid={`badge-status-${org.id}`}
                  >
                    {org.status}
                  </Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
