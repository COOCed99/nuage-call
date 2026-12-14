import { useLocation } from 'wouter';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Building2, Users } from 'lucide-react';

export default function Onboarding() {
  const [, setLocation] = useLocation();

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <Card className="w-full max-w-2xl">
        <CardHeader className="text-center">
          <CardTitle className="text-2xl">Welcome to Nuage Call</CardTitle>
          <CardDescription>
            Let's get your account set up
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid md:grid-cols-2 gap-4">
            <Card className="cursor-pointer hover:border-blue-500 transition-colors" onClick={() => setLocation('/onboarding/new-org')} data-testid="card-new-org">
              <CardHeader>
                <div className="flex items-center space-x-3">
                  <div className="p-2 bg-blue-100 rounded-lg">
                    <Building2 className="h-6 w-6 text-blue-600" />
                  </div>
                  <CardTitle className="text-lg">Create Organization</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-gray-600">
                  Start a new organization and invite your team members
                </p>
              </CardContent>
            </Card>

            <Card className="cursor-pointer hover:border-blue-500 transition-colors" onClick={() => setLocation('/onboarding/join-org')} data-testid="card-join-org">
              <CardHeader>
                <div className="flex items-center space-x-3">
                  <div className="p-2 bg-green-100 rounded-lg">
                    <Users className="h-6 w-6 text-green-600" />
                  </div>
                  <CardTitle className="text-lg">Join Organization</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-gray-600">
                  Request to join an existing organization
                </p>
              </CardContent>
            </Card>
          </div>
        </CardContent>
        <CardFooter className="justify-center">
          <Button
            variant="ghost"
            onClick={() => setLocation('/login')}
            data-testid="button-back-to-login"
          >
            Back to login
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
