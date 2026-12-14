import { useEffect, useState } from 'react';
import { useLocation } from 'wouter';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';

export default function Login() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [providers, setProviders] = useState({ hubspot: true, google: true, microsoft: true, password: false });

  useEffect(() => {
    fetch('/api/auth/providers')
      .then((r) => (r.ok ? r.json() : null))
      .then((p) => p && setProviders(p))
      .catch(() => {});
    const error = new URLSearchParams(window.location.search).get('error');
    if (error) {
      toast({ title: 'Sign-in failed', description: 'Please try again.', variant: 'destructive' });
    }
  }, []);

  // Get redirect URL from query params (for returning to mobile app after login)
  const getRedirectUrl = () => {
    const params = new URLSearchParams(window.location.search);
    const redirect = params.get('redirect');
    // Only allow internal redirects (starting with /)
    if (redirect && redirect.startsWith('/') && !redirect.startsWith('//')) {
      return redirect;
    }
    
    // Check if user is on mobile device - redirect to mobile app
    const isMobileDevice = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
    // Also check if viewport is mobile-sized (for PWA installed on mobile)
    const isMobileViewport = window.innerWidth <= 768;
    // Check if this is a standalone PWA (installed on home screen)
    const isStandalonePWA = window.matchMedia('(display-mode: standalone)').matches || 
                            (window.navigator as any).standalone === true;
    
    if (isMobileDevice || isMobileViewport || isStandalonePWA) {
      return '/mobile/dialer';
    }
    
    return '/';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
        credentials: 'include',
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Login failed');
      }

      toast({
        title: 'Login successful',
        description: 'Welcome back!',
      });

      // Force full page reload to refresh auth state
      if (!data.hasActiveOrg) {
        window.location.href = '/onboarding';
      } else {
        // Redirect to original destination or default
        window.location.href = getRedirectUrl();
      }
    } catch (error: any) {
      toast({
        title: 'Login failed',
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleOAuthLogin = (provider: 'hubspot' | 'google' | 'microsoft') => {
    // Pass redirect URL to OAuth flow
    const redirect = getRedirectUrl();
    const redirectParam = redirect !== '/' ? `?redirect=${encodeURIComponent(redirect)}` : '';
    window.location.href = `/api/auth/${provider}${redirectParam}`;
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 via-indigo-50 to-purple-50 px-4">
      <Card className="w-full max-w-md shadow-2xl border-0 bg-white/90 backdrop-blur-sm">
        <CardHeader className="text-center pb-4">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-gradient-to-br from-blue-600 to-indigo-600 rounded-2xl mb-4 shadow-lg mx-auto">
            <svg className="w-9 h-9 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
            </svg>
          </div>
          <CardTitle className="text-3xl font-bold bg-gradient-to-r from-blue-600 to-indigo-600 bg-clip-text text-transparent">
            Sign in to Nuage Call
          </CardTitle>
          <CardDescription className="text-base mt-2">
            Sign in with the account you use for HubSpot
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 pb-2">
          {providers.hubspot && (
            <Button
              type="button"
              className="w-full bg-[#ff7a59] hover:bg-[#ff5c35] text-white font-semibold shadow-md"
              onClick={() => handleOAuthLogin('hubspot')}
              disabled={loading}
              data-testid="button-hubspot"
            >
              <svg className="mr-2 h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <circle cx="17" cy="15" r="3.2" />
                <circle cx="6" cy="6" r="2.2" />
                <path d="M16 4.5h2v6h-2zM7.4 7.4l8 6-1.2 1.6-8-6z" />
              </svg>
              Sign in with HubSpot
            </Button>
          )}
          <div className="grid grid-cols-2 gap-3">
            {providers.google && (
              <Button type="button" variant="outline" onClick={() => handleOAuthLogin('google')} disabled={loading} data-testid="button-google">
                Google
              </Button>
            )}
            {providers.microsoft && (
              <Button type="button" variant="outline" onClick={() => handleOAuthLogin('microsoft')} disabled={loading} data-testid="button-microsoft">
                Microsoft
              </Button>
            )}
          </div>
          <p className="text-xs text-center text-muted-foreground">
            Had a password account? Sign in with HubSpot, Google or Microsoft using the same email and it will be linked.
          </p>
        </CardContent>
        {providers.password && (
        <form onSubmit={handleSubmit}>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                disabled={loading}
                data-testid="input-email"
              />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password</Label>
                <button
                  type="button"
                  onClick={() => setLocation('/reset-password/request')}
                  className="text-sm text-blue-600 hover:underline"
                  data-testid="link-forgot-password"
                >
                  Forgot password?
                </button>
              </div>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                disabled={loading}
                data-testid="input-password"
              />
            </div>
          </CardContent>
          <CardFooter className="flex flex-col space-y-3">
            <Button
              type="submit"
              className="w-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-semibold shadow-md hover:shadow-lg transition-all"
              disabled={loading}
              data-testid="button-login"
            >
              {loading ? 'Signing in...' : 'Sign in'}
            </Button>

            <div className="text-center text-sm">
              Don't have an account?{' '}
              <button
                type="button"
                onClick={() => setLocation('/register')}
                className="text-blue-600 hover:underline font-medium"
                data-testid="link-register"
              >
                Sign up
              </button>
            </div>
          </CardFooter>
        </form>
        )}
      </Card>
    </div>
  );
}
