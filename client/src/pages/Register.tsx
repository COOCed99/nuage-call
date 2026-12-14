import { useState, useEffect } from 'react';
import { useLocation, useSearch } from 'wouter';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { Building2, Users } from 'lucide-react';

export default function Register() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const { toast } = useToast();
  const [formData, setFormData] = useState({
    email: '',
    password: '',
    confirmPassword: '',
    firstName: '',
    lastName: '',
  });
  const [loading, setLoading] = useState(false);
  const [pendingAction, setPendingAction] = useState<{
    type: 'join' | 'create' | null;
    orgName?: string;
  }>({ type: null });

  // Check for pending org action from URL params
  useEffect(() => {
    const params = new URLSearchParams(search);
    const mode = params.get('mode');
    
    if (mode === 'join') {
      const pendingData = localStorage.getItem('pendingJoinOrg');
      if (pendingData) {
        const { organizationName } = JSON.parse(pendingData);
        setPendingAction({ type: 'join', orgName: organizationName });
      }
    } else if (mode === 'create') {
      const pendingData = localStorage.getItem('pendingNewOrg');
      if (pendingData) {
        const { name } = JSON.parse(pendingData);
        setPendingAction({ type: 'create', orgName: name });
      }
    }
  }, [search]);

  const processPendingAction = async () => {
    // Handle pending join request
    const pendingJoin = localStorage.getItem('pendingJoinOrg');
    if (pendingJoin) {
      try {
        const { organizationId } = JSON.parse(pendingJoin);
        const response = await fetch('/api/onboarding/join-org', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ organizationId }),
          credentials: 'include',
        });

        const data = await response.json();
        
        if (response.ok) {
          localStorage.removeItem('pendingJoinOrg');
          toast({
            title: 'Request submitted!',
            description: 'Your request to join has been sent to the organization admins.',
          });
          return '/pending-approval';
        } else {
          console.error('Failed to submit join request:', data.error);
        }
      } catch (error) {
        console.error('Error processing join request:', error);
      }
      localStorage.removeItem('pendingJoinOrg');
    }

    // Handle pending new org creation
    const pendingNewOrg = localStorage.getItem('pendingNewOrg');
    if (pendingNewOrg) {
      try {
        const orgData = JSON.parse(pendingNewOrg);
        const response = await fetch('/api/onboarding/new-org', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(orgData),
          credentials: 'include',
        });

        const data = await response.json();
        
        if (response.ok) {
          localStorage.removeItem('pendingNewOrg');
          toast({
            title: 'Organization created!',
            description: data.message || 'Your organization has been created.',
          });
          if (data.organization?.status === 'pending') {
            return '/pending-approval';
          }
          return '/';
        } else {
          console.error('Failed to create organization:', data.error);
        }
      } catch (error) {
        console.error('Error creating organization:', error);
      }
      localStorage.removeItem('pendingNewOrg');
    }

    // Default: go to onboarding if no pending action processed
    return '/onboarding';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (formData.password !== formData.confirmPassword) {
      toast({
        title: 'Passwords do not match',
        description: 'Please make sure your passwords match',
        variant: 'destructive',
      });
      return;
    }

    if (formData.password.length < 8) {
      toast({
        title: 'Password too short',
        description: 'Password must be at least 8 characters',
        variant: 'destructive',
      });
      return;
    }

    setLoading(true);

    try {
      const response = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: formData.email,
          password: formData.password,
          firstName: formData.firstName,
          lastName: formData.lastName,
        }),
        credentials: 'include',
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Registration failed');
      }

      toast({
        title: 'Account created!',
        description: 'Please check your email to verify your account.',
      });

      // Process any pending organization action
      const redirectPath = await processPendingAction();
      setLocation(redirectPath);
    } catch (error: any) {
      toast({
        title: 'Registration failed',
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleOAuthLogin = (provider: 'google' | 'microsoft') => {
    window.location.href = `/api/auth/${provider}`;
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Create your account</CardTitle>
          <CardDescription>
            Get started with Nuage Call
          </CardDescription>
        </CardHeader>
        
        {pendingAction.type && (
          <div className="px-6 pb-2">
            <div className={`rounded-lg p-3 flex items-center gap-3 ${
              pendingAction.type === 'join' ? 'bg-green-50 border border-green-200' : 'bg-blue-50 border border-blue-200'
            }`}>
              {pendingAction.type === 'join' ? (
                <Users className="h-5 w-5 text-green-600 flex-shrink-0" />
              ) : (
                <Building2 className="h-5 w-5 text-blue-600 flex-shrink-0" />
              )}
              <p className={`text-sm ${pendingAction.type === 'join' ? 'text-green-800' : 'text-blue-800'}`}>
                {pendingAction.type === 'join' 
                  ? `Joining: ${pendingAction.orgName}`
                  : `Creating: ${pendingAction.orgName}`
                }
              </p>
            </div>
          </div>
        )}
        
        <form onSubmit={handleSubmit}>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="firstName">First name</Label>
                <Input
                  id="firstName"
                  type="text"
                  value={formData.firstName}
                  onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                  required
                  disabled={loading}
                  data-testid="input-first-name"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="lastName">Last name</Label>
                <Input
                  id="lastName"
                  type="text"
                  value={formData.lastName}
                  onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                  required
                  disabled={loading}
                  data-testid="input-last-name"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                placeholder="you@example.com"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                required
                disabled={loading}
                data-testid="input-email"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                required
                disabled={loading}
                data-testid="input-password"
              />
              <p className="text-xs text-gray-500">
                Must be at least 8 characters
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirmPassword">Confirm password</Label>
              <Input
                id="confirmPassword"
                type="password"
                value={formData.confirmPassword}
                onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
                required
                disabled={loading}
                data-testid="input-confirm-password"
              />
            </div>
          </CardContent>
          <CardFooter className="flex flex-col space-y-3">
            <Button
              type="submit"
              className="w-full"
              disabled={loading}
              data-testid="button-register"
            >
              {loading ? 'Creating account...' : 'Create account'}
            </Button>

            <div className="relative w-full">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-white px-2 text-muted-foreground">
                  Or continue with
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOAuthLogin('google')}
                disabled={loading}
                data-testid="button-google"
              >
                <svg className="mr-2 h-4 w-4" viewBox="0 0 24 24">
                  <path
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    fill="#4285F4"
                  />
                  <path
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    fill="#34A853"
                  />
                  <path
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    fill="#FBBC05"
                  />
                  <path
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    fill="#EA4335"
                  />
                </svg>
                Google
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOAuthLogin('microsoft')}
                disabled={loading}
                data-testid="button-microsoft"
              >
                <svg className="mr-2 h-4 w-4" viewBox="0 0 21 21">
                  <rect x="1" y="1" width="9" height="9" fill="#f25022" />
                  <rect x="11" y="1" width="9" height="9" fill="#00a4ef" />
                  <rect x="1" y="11" width="9" height="9" fill="#7fba00" />
                  <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
                </svg>
                Microsoft
              </Button>
            </div>

            <div className="text-center text-sm">
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => setLocation('/login')}
                className="text-blue-600 hover:underline font-medium"
                data-testid="link-login"
              >
                Sign in
              </button>
            </div>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}
