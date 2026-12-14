import { Router, Request, Response } from 'express';
import { db } from './db';
import { emailService } from './email-service';
import { orgInvites, organizationMemberships, organizations, authUsers } from '@shared/schema';
import { eq, and, or } from 'drizzle-orm';
import { z } from 'zod';

export const adminRouter = Router();

// Middleware to check authentication (using Passport)
const requireAuth = (req: Request, res: Response, next: any) => {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  (req as any).userId = (req.user as any).id;
  next();
};

// Middleware to check if user is org admin
const requireOrgAdmin = async (req: Request, res: Response, next: any) => {
  const userId = (req as any).userId;
  const organizationId = req.params.orgId || req.query.organizationId as string;
  
  if (!organizationId) {
    return res.status(400).json({ error: 'Organization ID required' });
  }
  
  // First check if user is a platform_admin (they have access to ALL organizations)
  const platformAdminCheck = await db.query.organizationMemberships.findFirst({
    where: and(
      eq(organizationMemberships.authUserId, userId),
      eq(organizationMemberships.role, 'platform_admin'),
      eq(organizationMemberships.status, 'active')
    ),
  });
  
  if (platformAdminCheck) {
    // Platform admin has access to all organizations
    (req as any).organizationId = organizationId;
    return next();
  }
  
  // Check if user is admin of this specific organization (must be active)
  const membership = await db.query.organizationMemberships.findFirst({
    where: and(
      eq(organizationMemberships.authUserId, userId),
      eq(organizationMemberships.organizationId, organizationId),
      eq(organizationMemberships.status, 'active'),
      or(
        eq(organizationMemberships.role, 'admin'),
        eq(organizationMemberships.role, 'platform_admin')
      )
    ),
  });
  
  if (!membership) {
    return res.status(403).json({ error: 'Admin access required' });
  }
  
  (req as any).organizationId = organizationId;
  next();
};

// Middleware to check if user is platform admin
const requirePlatformAdmin = async (req: Request, res: Response, next: any) => {
  const userId = (req as any).userId;
  
  // Check if user has platform_admin role in any org (must be active)
  const adminMembership = await db.query.organizationMemberships.findFirst({
    where: and(
      eq(organizationMemberships.authUserId, userId),
      eq(organizationMemberships.role, 'platform_admin'),
      eq(organizationMemberships.status, 'active') // Must be active
    ),
  });
  
  if (!adminMembership) {
    return res.status(403).json({ error: 'Platform admin access required' });
  }
  
  next();
};

// GET /api/admin/invites - Pending invites for every org the caller administers
// (all orgs for a platform admin). Flat shape used by the Admin Invites page.
adminRouter.get('/invites', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const adminMemberships = await db.query.organizationMemberships.findMany({
      where: and(
        eq(organizationMemberships.authUserId, userId),
        eq(organizationMemberships.status, 'active'),
        or(
          eq(organizationMemberships.role, 'admin'),
          eq(organizationMemberships.role, 'platform_admin')
        )
      ),
    });
    if (adminMemberships.length === 0) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const isPlatformAdmin = adminMemberships.some(m => m.role === 'platform_admin');
    const orgIds = new Set(adminMemberships.map(m => m.organizationId));

    const pending = await db.query.orgInvites.findMany({
      where: eq(orgInvites.status, 'pending'),
      with: {
        user: { columns: { email: true, firstName: true, lastName: true } },
        organization: { columns: { name: true } },
      },
      orderBy: (invites, { desc }) => [desc(invites.createdAt)],
    });

    const invites = pending
      .filter(i => isPlatformAdmin || orgIds.has(i.organizationId))
      .map(i => ({
        id: i.id,
        email: i.user?.email ?? '',
        firstName: i.user?.firstName ?? null,
        lastName: i.user?.lastName ?? null,
        organizationName: i.organization?.name ?? null,
        status: i.status,
        createdAt: i.createdAt,
      }));

    res.json({ invites });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to fetch invites' });
  }
});

// GET /api/admin/orgs/:orgId/invites - Get pending invites for organization
adminRouter.get('/orgs/:orgId/invites', requireAuth, requireOrgAdmin, async (req: Request, res: Response) => {
  try {
    const organizationId = (req as any).organizationId;
    
    const invites = await db.query.orgInvites.findMany({
      where: and(
        eq(orgInvites.organizationId, organizationId),
        eq(orgInvites.status, 'pending')
      ),
      with: {
        user: {
          columns: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            profileImageUrl: true,
          },
        },
      },
      orderBy: (invites, { desc }) => [desc(invites.createdAt)],
    });
    
    res.json({ invites });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to fetch invites' });
  }
});

// POST /api/admin/invites/:id/approve - Approve user join request
adminRouter.post('/invites/:id/approve', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const inviteId = req.params.id;
    
    // Get invite with user and organization details
    const invite = await db.query.orgInvites.findFirst({
      where: eq(orgInvites.id, inviteId),
      with: {
        organization: true,
        user: true,
      },
    });
    
    if (!invite) {
      return res.status(404).json({ error: 'Invite not found' });
    }
    
    if (invite.status !== 'pending') {
      return res.status(400).json({ error: 'Invite has already been processed' });
    }
    
    // Check if requester is admin of this organization (must be active)
    const adminMembership = await db.query.organizationMemberships.findFirst({
      where: and(
        eq(organizationMemberships.authUserId, userId),
        eq(organizationMemberships.organizationId, invite.organizationId),
        eq(organizationMemberships.status, 'active'), // Must be active
        or(
          eq(organizationMemberships.role, 'admin'),
          eq(organizationMemberships.role, 'platform_admin')
        )
      ),
    });
    
    if (!adminMembership) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    
    // Check plan limits
    const activeMemberships = await db.query.organizationMemberships.findMany({
      where: and(
        eq(organizationMemberships.organizationId, invite.organizationId),
        eq(organizationMemberships.status, 'active')
      ),
    });
    
    if (invite.organization.allowedUsers !== null && 
        activeMemberships.length >= invite.organization.allowedUsers) {
      return res.status(400).json({ 
        error: `Organization has reached its user limit of ${invite.organization.allowedUsers}. Please upgrade your plan.` 
      });
    }
    
    // Approve invite
    await db.update(orgInvites)
      .set({
        status: 'approved',
        decidedBy: userId,
        decisionAt: new Date(),
      })
      .where(eq(orgInvites.id, inviteId));
    
    // Activate membership
    await db.update(organizationMemberships)
      .set({
        status: 'active',
        updatedAt: new Date(),
      })
      .where(and(
        eq(organizationMemberships.organizationId, invite.organizationId),
        eq(organizationMemberships.authUserId, invite.authUserId)
      ));
    
    // Send approval email to user
    const baseUrl = process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;
    try {
      await emailService.sendInviteApprovedEmail(
        invite.user.email,
        invite.organization.name,
        baseUrl
      );
    } catch (error) {
      console.error('Failed to send approval email:', error);
      // Don't fail the request if email fails
    }
    
    res.json({ message: 'User approved successfully' });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to approve invite' });
  }
});

// POST /api/admin/invites/:id/deny - Deny user join request
adminRouter.post('/invites/:id/deny', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const inviteId = req.params.id;
    
    // Get invite
    const invite = await db.query.orgInvites.findFirst({
      where: eq(orgInvites.id, inviteId),
    });
    
    if (!invite) {
      return res.status(404).json({ error: 'Invite not found' });
    }
    
    if (invite.status !== 'pending') {
      return res.status(400).json({ error: 'Invite has already been processed' });
    }
    
    // Check if requester is admin of this organization (must be active)
    const adminMembership = await db.query.organizationMemberships.findFirst({
      where: and(
        eq(organizationMemberships.authUserId, userId),
        eq(organizationMemberships.organizationId, invite.organizationId),
        eq(organizationMemberships.status, 'active'), // Must be active
        or(
          eq(organizationMemberships.role, 'admin'),
          eq(organizationMemberships.role, 'platform_admin')
        )
      ),
    });
    
    if (!adminMembership) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    
    // Deny invite
    await db.update(orgInvites)
      .set({
        status: 'denied',
        decidedBy: userId,
        decisionAt: new Date(),
      })
      .where(eq(orgInvites.id, inviteId));
    
    // Delete pending membership
    await db.delete(organizationMemberships)
      .where(and(
        eq(organizationMemberships.organizationId, invite.organizationId),
        eq(organizationMemberships.authUserId, invite.authUserId),
        eq(organizationMemberships.status, 'pending_approval')
      ));
    
    res.json({ message: 'User request denied' });
    
    // TODO: Send email notification to user
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to deny invite' });
  }
});

// GET /api/admin/orgs - Pending organizations in the flat shape the Admin Orgs page uses
// (platform admin only)
adminRouter.get('/orgs', requireAuth, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const pendingOrgs = await db.query.organizations.findMany({
      where: eq(organizations.status, 'pending'),
      with: {
        memberships: {
          with: { authUser: { columns: { email: true } } },
        },
      },
      orderBy: (orgs, { desc }) => [desc(orgs.createdAt)],
    });

    res.json({
      organizations: pendingOrgs.map(o => ({
        id: o.id,
        name: o.name,
        planType: o.planType,
        status: o.status,
        createdAt: o.createdAt,
        creatorEmail:
          o.memberships.find(m => m.authUserId === o.ownerUserId)?.authUser?.email ??
          o.memberships[0]?.authUser?.email ??
          '',
      })),
    });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to fetch organizations' });
  }
});

// GET /api/admin/orgs/pending - Get all pending organizations (platform admin only)
adminRouter.get('/orgs/pending', requireAuth, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const pendingOrgs = await db.query.organizations.findMany({
      where: eq(organizations.status, 'pending'),
      with: {
        memberships: {
          where: eq(organizationMemberships.status, 'active'),
          with: {
            authUser: {
              columns: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
              },
            },
          },
        },
      },
      orderBy: (orgs, { desc }) => [desc(orgs.createdAt)],
    });
    
    res.json({ organizations: pendingOrgs });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to fetch pending organizations' });
  }
});

// POST /api/admin/orgs/:orgId/approve - Approve organization (platform admin only)
adminRouter.post('/orgs/:orgId/approve', requireAuth, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const organizationId = req.params.orgId;
    
    // Get organization with owner details
    const org = await db.query.organizations.findFirst({
      where: eq(organizations.id, organizationId),
      with: {
        memberships: {
          where: and(
            eq(organizationMemberships.status, 'active'),
            eq(organizationMemberships.role, 'admin')
          ),
          with: {
            authUser: true,
          },
          limit: 1,
        },
      },
    });
    
    if (!org) {
      return res.status(404).json({ error: 'Organization not found' });
    }
    
    // Activate organization
    await db.update(organizations)
      .set({
        status: 'active',
        updatedAt: new Date(),
      })
      .where(eq(organizations.id, organizationId));
    
    // Send approval email to owner
    if (org.memberships[0]?.authUser) {
      const baseUrl = process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;
      try {
        await emailService.sendOrganizationApprovedEmail(
          org.memberships[0].authUser.email,
          org.name,
          baseUrl
        );
      } catch (error) {
        console.error('Failed to send org approval email:', error);
        // Don't fail the request if email fails
      }
    }
    
    res.json({ message: 'Organization approved successfully' });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to approve organization' });
  }
});

// POST /api/admin/orgs/:orgId/deny - Deny/disable organization (platform admin only)
adminRouter.post('/orgs/:orgId/deny', requireAuth, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const organizationId = req.params.orgId;
    
    // Disable organization
    await db.update(organizations)
      .set({
        status: 'disabled',
        updatedAt: new Date(),
      })
      .where(eq(organizations.id, organizationId));
    
    res.json({ message: 'Organization disabled' });
    
    // TODO: Send email notification to owner
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to disable organization' });
  }
});

// POST /api/admin/users/:userId/reset-password - Reset user password (platform admin only)
adminRouter.post('/users/:userId/reset-password', requireAuth, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const { newPassword } = req.body;
    
    if (!newPassword || newPassword.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }
    
    // Verify user exists
    const user = await db.query.authUsers.findFirst({
      where: eq(authUsers.id, userId),
    });
    
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    // Hash the new password
    const bcrypt = await import('bcrypt');
    const passwordHash = await bcrypt.hash(newPassword, 12);
    
    // Update user password
    await db.update(authUsers)
      .set({
        passwordHash,
        updatedAt: new Date(),
      })
      .where(eq(authUsers.id, userId));
    
    console.log(`Password reset for user ${user.email} by admin`);
    
    res.json({ 
      message: 'Password reset successfully',
      email: user.email 
    });
  } catch (error: any) {
    console.error('Failed to reset password:', error);
    res.status(500).json({ error: 'Failed to reset password' });
  }
});
