import { useState } from 'react';
import { useLocation } from 'wouter';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { Search, ArrowRight } from 'lucide-react';

interface Organization {
  id: string;
  name: string;
  planType: string;
}

export default function JoinOrg() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedOrg, setSelectedOrg] = useState<Organization | null>(null);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (searchTerm.length < 2) {
      toast({
        title: 'Search term too short',
        description: 'Please enter at least 2 characters',
        variant: 'destructive',
      });
      return;
    }

    setSearching(true);

    try {
      const response = await fetch(`/api/onboarding/orgs/search?q=${encodeURIComponent(searchTerm)}`, {
        credentials: 'include',
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Search failed');
      }

      setOrganizations(data.organizations);

      if (data.organizations.length === 0) {
        toast({
          title: 'No organizations found',
          description: 'Try a different search term',
        });
      }
    } catch (error: any) {
      toast({
        title: 'Search failed',
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setSearching(false);
    }
  };

  const handleSelectOrg = (org: Organization) => {
    setSelectedOrg(org);
  };

  const handleContinueToSignup = () => {
    if (!selectedOrg) return;
    
    // Store the selected organization in localStorage for after registration
    localStorage.setItem('pendingJoinOrg', JSON.stringify({
      organizationId: selectedOrg.id,
      organizationName: selectedOrg.name,
    }));
    
    // Redirect to register with mode parameter
    setLocation('/register?mode=join');
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <Card className="w-full max-w-2xl">
        <CardHeader>
          <CardTitle>Join an Organization</CardTitle>
          <CardDescription>
            Search for an organization to request access
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="flex-1">
              <Label htmlFor="search" className="sr-only">Search</Label>
              <Input
                id="search"
                type="text"
                placeholder="Search by organization name..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                disabled={searching}
                data-testid="input-search"
              />
            </div>
            <Button
              type="submit"
              disabled={searching}
              data-testid="button-search"
            >
              <Search className="h-4 w-4 mr-2" />
              {searching ? 'Searching...' : 'Search'}
            </Button>
          </form>

          {organizations.length > 0 && (
            <div className="space-y-2">
              <Label>Organizations</Label>
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {organizations.map((org) => (
                  <Card 
                    key={org.id} 
                    className={`cursor-pointer transition-colors ${selectedOrg?.id === org.id ? 'border-blue-500 bg-blue-50' : 'hover:border-gray-300'}`}
                    onClick={() => handleSelectOrg(org)}
                    data-testid={`card-org-${org.id}`}
                  >
                    <CardContent className="flex items-center justify-between p-4">
                      <div>
                        <h3 className="font-medium" data-testid={`text-org-name-${org.id}`}>
                          {org.name}
                        </h3>
                        <p className="text-sm text-gray-500 capitalize">
                          {org.planType} Plan
                        </p>
                      </div>
                      {selectedOrg?.id === org.id && (
                        <div className="text-blue-600 text-sm font-medium">Selected</div>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          )}

          {selectedOrg && (
            <div className="pt-4 border-t">
              <div className="bg-blue-50 rounded-lg p-4 mb-4">
                <p className="text-sm text-blue-800">
                  You've selected <strong>{selectedOrg.name}</strong>. 
                  Create an account to request access to this organization.
                </p>
              </div>
              <Button
                onClick={handleContinueToSignup}
                className="w-full"
                data-testid="button-continue-signup"
              >
                Continue to Sign Up
                <ArrowRight className="h-4 w-4 ml-2" />
              </Button>
            </div>
          )}
        </CardContent>
        <CardFooter>
          <Button
            variant="outline"
            onClick={() => setLocation('/onboarding')}
            className="w-full"
            data-testid="button-back"
          >
            Back
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
