import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { CheckCircle, XCircle, Clock } from 'lucide-react';

interface Invite {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  status: string;
  createdAt: string;
}

export default function AdminInvites() {
  const { toast } = useToast();
  const [invites, setInvites] = useState<Invite[]>([]);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState<string | null>(null);

  const fetchInvites = async () => {
    try {
      const response = await fetch('/api/admin/invites', {
        credentials: 'include',
      });

      if (!response.ok) {
        throw new Error('Failed to fetch invites');
      }

      const data = await response.json();
      setInvites(data.invites);
    } catch (error: any) {
      toast({
        title: 'Failed to load invites',
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchInvites();
  }, []);

  const handleAction = async (inviteId: string, action: 'approve' | 'deny') => {
    setProcessing(inviteId);

    try {
      const response = await fetch(`/api/admin/invites/${inviteId}/${action}`, {
        method: 'POST',
        credentials: 'include',
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || `Failed to ${action} invite`);
      }

      toast({
        title: `Invite ${action === 'approve' ? 'approved' : 'denied'}`,
        description: `The user has been ${action === 'approve' ? 'approved' : 'denied'}.`,
      });

      fetchInvites();
    } catch (error: any) {
      toast({
        title: `Failed to ${action} invite`,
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
            <p className="text-center text-gray-500">Loading invites...</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const pendingInvites = invites.filter(i => i.status === 'pending');
  const processedInvites = invites.filter(i => i.status !== 'pending');

  return (
    <div className="container mx-auto p-6 space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Manage Invites</h1>
        <p className="text-gray-600">Review and approve user requests to join your organization</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Pending Invites</CardTitle>
          <CardDescription>
            {pendingInvites.length} pending request{pendingInvites.length !== 1 ? 's' : ''}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {pendingInvites.length === 0 ? (
            <p className="text-center text-gray-500 py-6">No pending invites</p>
          ) : (
            <div className="space-y-3">
              {pendingInvites.map((invite) => (
                <Card key={invite.id} data-testid={`card-invite-${invite.id}`}>
                  <CardContent className="flex items-center justify-between p-4">
                    <div>
                      <h3 className="font-medium" data-testid={`text-user-${invite.id}`}>
                        {invite.firstName && invite.lastName
                          ? `${invite.firstName} ${invite.lastName}`
                          : invite.email}
                      </h3>
                      <p className="text-sm text-gray-500">{invite.email}</p>
                      <p className="text-xs text-gray-400">
                        Requested: {new Date(invite.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        onClick={() => handleAction(invite.id, 'approve')}
                        disabled={processing === invite.id}
                        variant="default"
                        size="sm"
                        data-testid={`button-approve-${invite.id}`}
                      >
                        <CheckCircle className="h-4 w-4 mr-1" />
                        Approve
                      </Button>
                      <Button
                        onClick={() => handleAction(invite.id, 'deny')}
                        disabled={processing === invite.id}
                        variant="destructive"
                        size="sm"
                        data-testid={`button-deny-${invite.id}`}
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

      {processedInvites.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Recent Activity</CardTitle>
            <CardDescription>
              Previously processed invites
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {processedInvites.slice(0, 10).map((invite) => (
                <div
                  key={invite.id}
                  className="flex items-center justify-between p-3 border rounded"
                  data-testid={`row-processed-${invite.id}`}
                >
                  <div>
                    <p className="font-medium">
                      {invite.firstName && invite.lastName
                        ? `${invite.firstName} ${invite.lastName}`
                        : invite.email}
                    </p>
                    <p className="text-sm text-gray-500">{invite.email}</p>
                  </div>
                  <Badge
                    variant={invite.status === 'approved' ? 'default' : 'destructive'}
                    data-testid={`badge-status-${invite.id}`}
                  >
                    {invite.status}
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
