import { Router, Request, Response } from 'express';
import { authService } from './auth-service';
import { emailService } from './email-service';
import { db } from './db';
import { organizations, organizationMemberships, authUsers } from '@shared/schema';
import { eq, ilike, sql, or, and } from 'drizzle-orm';
import { z } from 'zod';
import { sendLead } from './lead-service';
import { provisionNewOrg } from './twilio-subaccounts';

export const onboardingRouter = Router();

// Middleware to check authentication (using Passport)
const requireAuth = (req: Request, res: Response, next: any) => {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  (req as any).userId = (req.user as any).id;
  next();
};

// Validation schemas
const newOrgSchema = z.object({
  name: z.string().min(1, 'Organization name is required'),
  slug: z.string()
    .min(3, 'Slug must be at least 3 characters')
    .max(50, 'Slug must be at most 50 characters')
    .regex(/^[a-z0-9-]+$/, 'Slug can only contain lowercase letters, numbers, and hyphens'),
  planType: z.enum(['basic', 'premium', 'enterprise']).optional(),
});

const joinOrgSchema = z.object({
  organizationId: z.string().uuid(),
});

// POST /api/onboarding/new-org - Create new organization
onboardingRouter.post('/new-org', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const data = newOrgSchema.parse(req.body);
    
    const org = await authService.createOrganization(userId, data);
    provisionNewOrg(org.id);
    const signupUser = await db.query.authUsers.findFirst({ where: eq(authUsers.id, userId) });
    if (signupUser?.email) {
      sendLead({
        email: signupUser.email,
        firstName: signupUser.firstName,
        lastName: signupUser.lastName,
        company: org.name,
        source: 'Self-serve signup',
      });
    }
    
    // If org requires approval, notify platform admins
    if (org.status === 'pending') {
      // Get platform admins
      const platformAdmins = await db.query.organizationMemberships.findMany({
        where: and(
          eq(organizationMemberships.role, 'platform_admin'),
          eq(organizationMemberships.status, 'active')
        ),
        with: {
          authUser: true,
        },
      });
      
      // Get user details
      const user = await db.query.authUsers.findFirst({
        where: eq(authUsers.id, userId),
      });
      
      // Send notification to all platform admins
      if (user && platformAdmins.length > 0) {
        const baseUrl = process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;
        for (const admin of platformAdmins) {
          try {
            await emailService.sendOrganizationApprovalNotificationEmail(
              admin.authUser.email,
              org.name,
              `${user.firstName} ${user.lastName}`,
              user.email,
              baseUrl
            );
          } catch (error) {
            console.error(`Failed to send org approval notification to ${admin.authUser.email}:`, error);
            // Don't fail the request if email fails
          }
        }
      }
    }
    
    res.json({
      organization: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        status: org.status,
        planType: org.planType,
      },
      message: org.status === 'pending' 
        ? 'Organization created successfully. Awaiting platform admin approval.'
        : 'Organization created successfully!',
    });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to create organization' });
  }
});

// POST /api/onboarding/join-org - Request to join existing organization
onboardingRouter.post('/join-org', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const { organizationId } = joinOrgSchema.parse(req.body);
    
    const invite = await authService.requestJoinOrganization(userId, organizationId);
    
    // Notify organization admins about the new join request
    const orgAdmins = await db.query.organizationMemberships.findMany({
      where: and(
        eq(organizationMemberships.organizationId, organizationId),
        or(
          eq(organizationMemberships.role, 'admin'),
          eq(organizationMemberships.role, 'platform_admin')
        ),
        eq(organizationMemberships.status, 'active')
      ),
      with: {
        authUser: true,
        organization: true,
      },
    });
    
    // Get requesting user details
    const user = await db.query.authUsers.findFirst({
      where: eq(authUsers.id, userId),
    });
    
    // Send notification to all org admins
    if (user && orgAdmins.length > 0) {
      const baseUrl = process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;
      for (const admin of orgAdmins) {
        try {
          await emailService.sendNewInviteNotificationEmail(
            admin.authUser.email,
            `${user.firstName} ${user.lastName}`,
            user.email,
            admin.organization.name,
            baseUrl
          );
        } catch (error) {
          console.error(`Failed to send invite notification to ${admin.authUser.email}:`, error);
          // Don't fail the request if email fails
        }
      }
    }
    
    res.json({
      invite: {
        id: invite.id,
        organizationId: invite.organizationId,
        status: invite.status,
      },
      message: 'Join request submitted. Awaiting organization admin approval.',
    });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to submit join request' });
  }
});

// GET /api/onboarding/orgs/search - Search for organizations (PUBLIC - no auth required for onboarding)
// Only returns non-sensitive data: name, slug, planType, logoUrl
onboardingRouter.get('/orgs/search', async (req: Request, res: Response) => {
  try {
    const query = req.query.q as string || '';
    
    if (query.length < 2) {
      return res.json({ organizations: [] });
    }
    
    // Search organizations by name or slug (only active ones can be joined)
    const results = await db.query.organizations.findMany({
      where: and(
        eq(organizations.status, 'active'),
        or(
          ilike(organizations.name, `%${query}%`),
          ilike(organizations.slug, `%${query}%`)
        )
      ),
      limit: 10,
      columns: {
        id: true,
        name: true,
        slug: true,
        planType: true,
        logoUrl: true,
      },
    });
    
    res.json({ organizations: results });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to search organizations' });
  }
});

// GET /api/onboarding/status - Get user's onboarding status
onboardingRouter.get('/status', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    
    const user = await authService.getUserById(userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    const memberships = await authService.getUserMemberships(userId);
    
    // Check if user has any active memberships
    const activeMemberships = memberships.filter(m => 
      m.status === 'active' && m.organization?.status === 'active'
    );
    
    const pendingMemberships = memberships.filter(m => 
      m.status === 'pending_approval'
    );
    
    res.json({
      hasActiveOrganization: activeMemberships.length > 0,
      activeMemberships: activeMemberships.map((m: any) => ({
        id: m.id,
        organizationId: m.organizationId,
        organizationName: m.organization.name,
        organizationStatus: m.organization.status,
        role: m.role,
      })),
      pendingMemberships: pendingMemberships.map((m: any) => ({
        id: m.id,
        organizationId: m.organizationId,
        organizationName: m.organization?.name,
        status: m.status,
      })),
      emailVerified: user.emailVerified,
    });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to fetch onboarding status' });
  }
});
