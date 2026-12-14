import { useLocation } from 'wouter';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Clock, Mail } from 'lucide-react';

export default function PendingApproval() {
  const [, setLocation] = useLocation();

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
      setLocation('/login');
    } catch (error) {
      console.error('Logout error:', error);
      setLocation('/login');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="mx-auto mb-4 p-3 bg-yellow-100 rounded-full w-fit">
            <Clock className="h-8 w-8 text-yellow-600" />
          </div>
          <CardTitle>Approval Pending</CardTitle>
          <CardDescription>
            Your request is waiting for admin approval
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-center">
          <div className="p-4 bg-blue-50 rounded-lg">
            <Mail className="h-6 w-6 text-blue-600 mx-auto mb-2" />
            <p className="text-sm text-gray-700">
              You'll receive an email notification once your request is reviewed by an administrator.
            </p>
          </div>
          <p className="text-sm text-gray-600">
            This usually takes 1-2 business days. If you haven't heard back, please contact your organization administrator.
          </p>
        </CardContent>
        <CardFooter className="flex flex-col space-y-2">
          <Button
            onClick={() => setLocation('/onboarding')}
            variant="outline"
            className="w-full"
            data-testid="button-back-to-onboarding"
          >
            Back to Onboarding
          </Button>
          <Button
            onClick={handleLogout}
            variant="ghost"
            className="w-full"
            data-testid="button-logout"
          >
            Sign Out
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
