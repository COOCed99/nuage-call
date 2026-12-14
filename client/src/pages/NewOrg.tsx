import { useState } from 'react';
import { useLocation } from 'wouter';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { ArrowRight } from 'lucide-react';

export default function NewOrg() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [formData, setFormData] = useState({
    name: '',
    slug: '',
    planType: 'basic' as 'basic' | 'premium' | 'enterprise',
  });

  const generateSlug = (name: string) => {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .slice(0, 50);
  };

  const handleNameChange = (name: string) => {
    setFormData({
      ...formData,
      name,
      slug: generateSlug(name),
    });
  };

  const handleContinueToSignup = () => {
    if (!formData.name || !formData.slug) {
      toast({
        title: 'Missing information',
        description: 'Please enter an organization name',
        variant: 'destructive',
      });
      return;
    }

    if (formData.slug.length < 3) {
      toast({
        title: 'Slug too short',
        description: 'URL slug must be at least 3 characters',
        variant: 'destructive',
      });
      return;
    }

    // Store the new org data in localStorage for after registration
    localStorage.setItem('pendingNewOrg', JSON.stringify(formData));
    
    // Redirect to register with mode parameter
    setLocation('/register?mode=create');
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Create New Organization</CardTitle>
          <CardDescription>
            Set up your organization details, then create an account
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name">Organization Name</Label>
            <Input
              id="name"
              type="text"
              placeholder="Acme Inc."
              value={formData.name}
              onChange={(e) => handleNameChange(e.target.value)}
              required
              data-testid="input-org-name"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="slug">URL Slug</Label>
            <Input
              id="slug"
              type="text"
              placeholder="acme-inc"
              value={formData.slug}
              onChange={(e) => setFormData({ ...formData, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })}
              required
              data-testid="input-org-slug"
            />
            <p className="text-xs text-gray-500">
              3-50 characters, lowercase letters, numbers, and hyphens only
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="planType">Plan Type</Label>
            <Select
              value={formData.planType}
              onValueChange={(value: 'basic' | 'premium' | 'enterprise') =>
                setFormData({ ...formData, planType: value })
              }
            >
              <SelectTrigger id="planType" data-testid="select-plan-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="basic" data-testid="option-basic">
                  Basic
                </SelectItem>
                <SelectItem value="premium" data-testid="option-premium">
                  Premium
                </SelectItem>
                <SelectItem value="enterprise" data-testid="option-enterprise">
                  Enterprise
                </SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-gray-500">
              You can upgrade your plan later
            </p>
          </div>

          {formData.name && formData.slug.length >= 3 && (
            <div className="pt-4 border-t">
              <div className="bg-blue-50 rounded-lg p-4 mb-4">
                <p className="text-sm text-blue-800">
                  Organization: <strong>{formData.name}</strong>
                  <br />
                  Create an account to complete your organization setup.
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
