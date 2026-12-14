import { Router, Request, Response } from 'express';
import { db } from './db';
import { authUsers, organizationMemberships, organizations, impersonationLogs } from '@shared/schema';
import { eq, or, ilike, and, desc } from 'drizzle-orm';
import { z } from 'zod';

export const impersonationRouter = Router();

declare module 'express-session' {
  interface SessionData {
    impersonation?: {
      originalUserId: string;
      originalUserEmail: string;
      originalUserName: string;
      targetUserId: string;
      targetUserEmail: string;
      targetUserName: string;
      startedAt: string;
    };
  }
}

async function isPlatformAdmin(userId: string): Promise<boolean> {
  const memberships = await db
    .select()
    .from(organizationMemberships)
    .where(
      and(
        eq(organizationMemberships.authUserId, userId),
        eq(organizationMemberships.role, 'platform_admin'),
        eq(organizationMemberships.status, 'active')
      )
    );
  return memberships.length > 0;
}

async function logImpersonationAction(
  adminUserId: string,
  targetUserId: string,
  action: 'start' | 'end',
  req: Request,
  reason?: string
) {
  await db.insert(impersonationLogs).values({
    adminUserId,
    targetUserId,
    action,
    ipAddress: req.ip || req.headers['x-forwarded-for']?.toString() || 'unknown',
    userAgent: req.headers['user-agent'] || 'unknown',
    reason,
  });
}

const startImpersonationSchema = z.object({
  targetUserId: z.string().min(1),
  reason: z.string().optional(),
});

function getEffectiveAdminId(req: Request): string | null {
  if (req.session.impersonation) {
    return req.session.impersonation.originalUserId;
  }
  const currentUser = req.user as any;
  return currentUser?.id || null;
}

impersonationRouter.post('/start', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const currentUser = req.user as any;
    
    if (req.session.impersonation) {
      return res.status(400).json({ error: 'Already impersonating a user. Stop current impersonation first.' });
    }

    const adminUserId = currentUser.id;
    const isAdmin = await isPlatformAdmin(adminUserId);
    if (!isAdmin) {
      return res.status(403).json({ error: 'Only platform admins can impersonate users' });
    }

    const { targetUserId, reason } = startImpersonationSchema.parse(req.body);

    if (targetUserId === currentUser.id) {
      return res.status(400).json({ error: 'Cannot impersonate yourself' });
    }

    const [targetUser] = await db
      .select()
      .from(authUsers)
      .where(eq(authUsers.id, targetUserId))
      .limit(1);

    if (!targetUser) {
      return res.status(404).json({ error: 'Target user not found' });
    }

    const impersonationData = {
      originalUserId: currentUser.id,
      originalUserEmail: currentUser.email,
      originalUserName: `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.email,
      targetUserId: targetUser.id,
      targetUserEmail: targetUser.email || '',
      targetUserName: `${targetUser.firstName || ''} ${targetUser.lastName || ''}`.trim() || targetUser.email || 'Unknown',
      startedAt: new Date().toISOString(),
    };

    await logImpersonationAction(currentUser.id, targetUserId, 'start', req, reason);

    // Login as target user first
    req.login(targetUser, (err) => {
      if (err) {
        console.error('Impersonation login error:', err);
        return res.status(500).json({ error: 'Failed to start impersonation' });
      }

      // Set impersonation data AFTER login to ensure it persists on the new session
      req.session.impersonation = impersonationData;
      
      console.log('Login complete, setting impersonation data on session');

      // Save session with impersonation data
      req.session.save((saveErr) => {
        if (saveErr) {
          console.error('Session save error:', saveErr);
          return res.status(500).json({ error: 'Failed to save impersonation session' });
        }
        
        console.log('Impersonation session saved successfully, impersonation data:', !!req.session.impersonation);
        
        res.json({
          success: true,
          message: `Now impersonating ${targetUser.firstName} ${targetUser.lastName}`,
          impersonation: {
            originalUser: {
              id: currentUser.id,
              email: currentUser.email,
              name: impersonationData.originalUserName,
            },
            targetUser: {
              id: targetUser.id,
              email: targetUser.email,
              name: impersonationData.targetUserName,
            },
            startedAt: impersonationData.startedAt,
          },
        });
      });
    });
  } catch (error: any) {
    console.error('Start impersonation error:', error);
    res.status(400).json({ error: error.message || 'Failed to start impersonation' });
  }
});

impersonationRouter.post('/stop', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const impersonation = req.session.impersonation;
    if (!impersonation) {
      return res.status(400).json({ error: 'Not currently impersonating anyone' });
    }

    const isAdmin = await isPlatformAdmin(impersonation.originalUserId);
    if (!isAdmin) {
      delete req.session.impersonation;
      return res.status(403).json({ error: 'Session corrupted. Impersonation cleared.' });
    }

    const [originalUser] = await db
      .select()
      .from(authUsers)
      .where(eq(authUsers.id, impersonation.originalUserId))
      .limit(1);

    if (!originalUser) {
      delete req.session.impersonation;
      return res.status(500).json({ error: 'Original user not found. Session cleared.' });
    }

    await logImpersonationAction(impersonation.originalUserId, impersonation.targetUserId, 'end', req);

    delete req.session.impersonation;

    req.login(originalUser, (err) => {
      if (err) {
        console.error('Stop impersonation login error:', err);
        return res.status(500).json({ error: 'Failed to restore original session' });
      }

      res.json({
        success: true,
        message: 'Impersonation ended',
        user: {
          id: originalUser.id,
          email: originalUser.email,
          firstName: originalUser.firstName,
          lastName: originalUser.lastName,
        },
      });
    });
  } catch (error: any) {
    console.error('Stop impersonation error:', error);
    res.status(500).json({ error: error.message || 'Failed to stop impersonation' });
  }
});

impersonationRouter.get('/status', async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  const impersonation = req.session.impersonation;
  
  if (!impersonation) {
    return res.json({ isImpersonating: false });
  }

  res.json({
    isImpersonating: true,
    originalUser: {
      id: impersonation.originalUserId,
      email: impersonation.originalUserEmail,
      name: impersonation.originalUserName,
    },
    targetUser: {
      id: impersonation.targetUserId,
      email: impersonation.targetUserEmail,
      name: impersonation.targetUserName,
    },
    startedAt: impersonation.startedAt,
  });
});

impersonationRouter.get('/users/search', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const effectiveAdminId = getEffectiveAdminId(req);
    if (!effectiveAdminId) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    
    const isAdmin = await isPlatformAdmin(effectiveAdminId);
    if (!isAdmin) {
      return res.status(403).json({ error: 'Only platform admins can search users for impersonation' });
    }

    const query = (req.query.q as string || '').trim();
    const limit = Math.min(parseInt(req.query.limit as string) || 20, 50);

    let usersQuery = db
      .select({
        id: authUsers.id,
        email: authUsers.email,
        firstName: authUsers.firstName,
        lastName: authUsers.lastName,
        profileImageUrl: authUsers.profileImageUrl,
      })
      .from(authUsers);

    if (query) {
      usersQuery = usersQuery.where(
        or(
          ilike(authUsers.email, `%${query}%`),
          ilike(authUsers.firstName, `%${query}%`),
          ilike(authUsers.lastName, `%${query}%`)
        )
      ) as any;
    }

    const users = await usersQuery.limit(limit);

    const usersWithMemberships = await Promise.all(
      users.map(async (user) => {
        const memberships = await db
          .select({
            role: organizationMemberships.role,
            status: organizationMemberships.status,
            organizationName: organizations.name,
          })
          .from(organizationMemberships)
          .innerJoin(organizations, eq(organizationMemberships.organizationId, organizations.id))
          .where(eq(organizationMemberships.authUserId, user.id));

        return {
          ...user,
          name: `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email,
          memberships: memberships.map(m => ({
            organization: m.organizationName,
            role: m.role,
            status: m.status,
          })),
        };
      })
    );

    res.json({ users: usersWithMemberships });
  } catch (error: any) {
    console.error('User search error:', error);
    res.status(500).json({ error: error.message || 'Failed to search users' });
  }
});

impersonationRouter.get('/logs', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const effectiveAdminId = getEffectiveAdminId(req);
    if (!effectiveAdminId) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    
    const isAdmin = await isPlatformAdmin(effectiveAdminId);
    if (!isAdmin) {
      return res.status(403).json({ error: 'Only platform admins can view impersonation logs' });
    }

    const limit = Math.min(parseInt(req.query.limit as string) || 50, 200);

    const logs = await db
      .select({
        id: impersonationLogs.id,
        action: impersonationLogs.action,
        ipAddress: impersonationLogs.ipAddress,
        reason: impersonationLogs.reason,
        createdAt: impersonationLogs.createdAt,
        adminUserId: impersonationLogs.adminUserId,
        targetUserId: impersonationLogs.targetUserId,
      })
      .from(impersonationLogs)
      .orderBy(desc(impersonationLogs.createdAt))
      .limit(limit);

    const userIds = Array.from(new Set(logs.flatMap(l => [l.adminUserId, l.targetUserId])));
    const users = userIds.length > 0 
      ? await db.select().from(authUsers).where(or(...userIds.map(id => eq(authUsers.id, id))))
      : [];
    
    const userMap = new Map(users.map(u => [u.id, u]));

    const enrichedLogs = logs.map(log => {
      const adminUser = userMap.get(log.adminUserId);
      const targetUser = userMap.get(log.targetUserId);
      return {
        id: log.id,
        action: log.action,
        ipAddress: log.ipAddress,
        reason: log.reason,
        createdAt: log.createdAt,
        adminUser: adminUser ? {
          id: adminUser.id,
          email: adminUser.email,
          name: `${adminUser.firstName || ''} ${adminUser.lastName || ''}`.trim() || adminUser.email,
        } : null,
        targetUser: targetUser ? {
          id: targetUser.id,
          email: targetUser.email,
          name: `${targetUser.firstName || ''} ${targetUser.lastName || ''}`.trim() || targetUser.email,
        } : null,
      };
    });

    res.json({ logs: enrichedLogs });
  } catch (error: any) {
    console.error('Impersonation logs error:', error);
    res.status(500).json({ error: error.message || 'Failed to fetch impersonation logs' });
  }
});
