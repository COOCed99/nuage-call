import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { db } from './db';
import { authUsers, authIdentities, organizationMemberships, organizations, userActiveOrg, orgInvites, orgBilling } from '@shared/schema';
import { eq, and, or } from 'drizzle-orm';

const SALT_ROUNDS = 12;

// Hash tokens using SHA-256 for secure storage
function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Generate random token
function generateToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export class AuthService {
  // Hash password using bcrypt
  async hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, SALT_ROUNDS);
  }

  // Verify password against hash
  async verifyPassword(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }

  // Register new user (email/password)
  async registerUser(data: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
  }) {
    // Check if user already exists
    const existingUser = await db.query.authUsers.findFirst({
      where: eq(authUsers.email, data.email.toLowerCase()),
    });

    if (existingUser) {
      throw new Error('User with this email already exists');
    }

    // Hash password
    const passwordHash = await this.hashPassword(data.password);

    // Create user
    const [user] = await db.insert(authUsers).values({
      email: data.email.toLowerCase(),
      passwordHash,
      firstName: data.firstName,
      lastName: data.lastName,
      emailVerified: false, // Will require email verification in production
    }).returning();

    return user;
  }

  // Login with email/password
  async loginUser(email: string, password: string) {
    const user = await db.query.authUsers.findFirst({
      where: eq(authUsers.email, email.toLowerCase()),
    });

    if (!user || !user.passwordHash) {
      throw new Error('Invalid email or password');
    }

    const isValid = await this.verifyPassword(password, user.passwordHash);
    if (!isValid) {
      throw new Error('Invalid email or password');
    }

    // Get user's organization memberships
    const memberships = await db.query.organizationMemberships.findMany({
      where: eq(organizationMemberships.authUserId, user.id),
      with: {
        organization: true,
      },
    });

    // Filter only active memberships in active orgs
    const activeMemberships = memberships.filter(
      m => m.status === 'active' && m.organization.status === 'active'
    );

    return {
      user,
      memberships: activeMemberships,
      hasActiveOrg: activeMemberships.length > 0,
    };
  }

  // Register/login with OAuth (HubSpot/Google/Microsoft)
  async authenticateOAuth(data: {
    provider: 'google' | 'microsoft' | 'hubspot';
    providerUserId: string;
    email?: string;
    firstName?: string;
    lastName?: string;
    profileImageUrl?: string;
  }) {
    // Look up existing identity
    const identity = await db.query.authIdentities.findFirst({
      where: and(
        eq(authIdentities.provider, data.provider),
        eq(authIdentities.providerUserId, data.providerUserId)
      ),
      with: {
        user: true,
      },
    });

    if (identity) {
      // Update profile info (don't store OAuth tokens for security)
      await db.update(authIdentities)
        .set({
          emailAtAuth: data.email,
          profileImageAtAuth: data.profileImageUrl,
          updatedAt: new Date(),
        })
        .where(eq(authIdentities.id, identity.id));

      // Update user profile if provided
      if (data.email || data.firstName || data.lastName || data.profileImageUrl) {
        await db.update(authUsers)
          .set({
            email: data.email || identity.user.email,
            firstName: data.firstName || identity.user.firstName,
            lastName: data.lastName || identity.user.lastName,
            profileImageUrl: data.profileImageUrl || identity.user.profileImageUrl,
            updatedAt: new Date(),
          })
          .where(eq(authUsers.id, identity.authUserId));
      }

      return identity.user;
    }

    // Check if user with this email already exists (link accounts)
    let user = data.email ? await db.query.authUsers.findFirst({
      where: eq(authUsers.email, data.email.toLowerCase()),
    }) : null;

    if (!user) {
      // Create new user
      [user] = await db.insert(authUsers).values({
        email: data.email?.toLowerCase(),
        firstName: data.firstName,
        lastName: data.lastName,
        profileImageUrl: data.profileImageUrl,
        emailVerified: true, // OAuth emails are pre-verified
        passwordHash: null,
      }).returning();
    }

    // A user can hold one identity per provider (unique constraint). If they
    // already linked this provider under a different external id, keep it.
    const existingForProvider = await db.query.authIdentities.findFirst({
      where: and(
        eq(authIdentities.authUserId, user.id),
        eq(authIdentities.provider, data.provider)
      ),
    });
    if (existingForProvider) {
      return user;
    }

    // Create identity link (don't store OAuth tokens for security)
    await db.insert(authIdentities).values({
      authUserId: user.id,
      provider: data.provider,
      providerUserId: data.providerUserId,
      emailAtAuth: data.email,
      profileImageAtAuth: data.profileImageUrl,
    });

    return user;
  }

  // Generate email verification token
  async generateVerificationToken(userId: string): Promise<string> {
    const token = generateToken();
    const tokenHash = hashToken(token);
    const expires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

    await db.update(authUsers)
      .set({
        verificationTokenHash: tokenHash,
        verificationTokenExpires: expires,
        updatedAt: new Date(),
      })
      .where(eq(authUsers.id, userId));

    return token; // Return plaintext token (will be emailed)
  }

  // Verify email with token
  async verifyEmail(token: string): Promise<boolean> {
    const tokenHash = hashToken(token);
    
    const user = await db.query.authUsers.findFirst({
      where: and(
        eq(authUsers.verificationTokenHash, tokenHash),
        // Token must not be expired
      ),
    });

    if (!user || !user.verificationTokenExpires || user.verificationTokenExpires < new Date()) {
      return false;
    }

    // Mark email as verified and clear token
    await db.update(authUsers)
      .set({
        emailVerified: true,
        verificationTokenHash: null,
        verificationTokenExpires: null,
        updatedAt: new Date(),
      })
      .where(eq(authUsers.id, user.id));

    return true;
  }

  // Generate password reset token
  async generateResetToken(email: string): Promise<string | null> {
    const user = await db.query.authUsers.findFirst({
      where: eq(authUsers.email, email.toLowerCase()),
    });

    if (!user) {
      return null; // Don't reveal if email exists
    }

    const token = generateToken();
    const tokenHash = hashToken(token);
    const expires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await db.update(authUsers)
      .set({
        resetPasswordTokenHash: tokenHash,
        resetPasswordExpires: expires,
        updatedAt: new Date(),
      })
      .where(eq(authUsers.id, user.id));

    return token; // Return plaintext token (will be emailed)
  }

  // Reset password with token
  async resetPassword(token: string, newPassword: string): Promise<boolean> {
    const tokenHash = hashToken(token);
    
    const user = await db.query.authUsers.findFirst({
      where: eq(authUsers.resetPasswordTokenHash, tokenHash),
    });

    if (!user || !user.resetPasswordExpires || user.resetPasswordExpires < new Date()) {
      return false;
    }

    // Hash new password
    const passwordHash = await this.hashPassword(newPassword);

    // Update password and clear reset token
    await db.update(authUsers)
      .set({
        passwordHash,
        resetPasswordTokenHash: null,
        resetPasswordExpires: null,
        updatedAt: new Date(),
      })
      .where(eq(authUsers.id, user.id));

    return true;
  }

  // Create new organization (user becomes owner)
  async createOrganization(userId: string, data: {
    name: string;
    slug: string;
    planType?: 'basic' | 'premium' | 'enterprise';
  }) {
    // Check if slug is already taken
    const existing = await db.query.organizations.findFirst({
      where: eq(organizations.slug, data.slug),
    });

    if (existing) {
      throw new Error('Organization slug already taken');
    }

    // Set user limits based on plan
    const planLimits = {
      basic: 10,
      premium: 50,
      enterprise: null, // unlimited
    };

    // Create organization
    const [org] = await db.insert(organizations).values({
      name: data.name,
      slug: data.slug,
      status: 'pending', // Requires platform admin approval
      planType: data.planType || 'basic',
      allowedUsers: planLimits[data.planType || 'basic'],
      ownerUserId: userId,
    }).returning();

    // Self-serve orgs pay through Stripe (see billing-service).
    await db.insert(orgBilling).values({ organizationId: org.id }).onConflictDoNothing()
      .catch((err) => console.error('[Billing] Could not create billing record:', err?.message));

    // Create membership for owner (automatically active)
    await db.insert(organizationMemberships).values({
      organizationId: org.id,
      authUserId: userId,
      role: 'admin',
      status: 'active', // Owner is auto-approved
    });

    // Set as active org
    await db.insert(userActiveOrg).values({
      authUserId: userId,
      organizationId: org.id,
    }).onConflictDoUpdate({
      target: userActiveOrg.authUserId,
      set: {
        organizationId: org.id,
        updatedAt: new Date(),
      },
    });

    return org;
  }

  // Request to join existing organization
  async requestJoinOrganization(userId: string, organizationId: string) {
    // Check if organization exists and is active
    const org = await db.query.organizations.findFirst({
      where: eq(organizations.id, organizationId),
    });

    if (!org) {
      throw new Error('Organization not found');
    }

    if (org.status !== 'active') {
      throw new Error('Organization is not accepting new members');
    }

    // Check if user already has a membership
    const existingMembership = await db.query.organizationMemberships.findFirst({
      where: and(
        eq(organizationMemberships.organizationId, organizationId),
        eq(organizationMemberships.authUserId, userId)
      ),
    });

    if (existingMembership) {
      if (existingMembership.status === 'active') {
        throw new Error('You are already a member of this organization');
      } else if (existingMembership.status === 'pending_approval') {
        throw new Error('Your request is already pending');
      }
    }

    // Check if there's already a pending invite
    const existingInvite = await db.query.orgInvites.findFirst({
      where: and(
        eq(orgInvites.organizationId, organizationId),
        eq(orgInvites.authUserId, userId),
        eq(orgInvites.status, 'pending')
      ),
    });

    if (existingInvite) {
      throw new Error('You already have a pending invitation');
    }

    // Check plan limits
    const memberCount = await db.query.organizationMemberships.findMany({
      where: and(
        eq(organizationMemberships.organizationId, organizationId),
        eq(organizationMemberships.status, 'active')
      ),
    });

    if (org.allowedUsers !== null && memberCount.length >= org.allowedUsers) {
      throw new Error('Organization has reached its user limit. Please contact an administrator.');
    }

    // Create invite request
    const [invite] = await db.insert(orgInvites).values({
      organizationId,
      authUserId: userId,
      status: 'pending',
    }).returning();

    // Create pending membership
    await db.insert(organizationMemberships).values({
      organizationId,
      authUserId: userId,
      role: 'salesperson', // Default role
      status: 'pending_approval',
    });

    return invite;
  }

  // Get user by ID
  async getUserById(userId: string) {
    return db.query.authUsers.findFirst({
      where: eq(authUsers.id, userId),
    });
  }

  // Get user by email
  async getUserByEmail(email: string) {
    return db.query.authUsers.findFirst({
      where: eq(authUsers.email, email.toLowerCase()),
    });
  }

  // Get user's organization memberships
  async getUserMemberships(userId: string) {
    // First check if user is a platform_admin (has any active platform_admin membership)
    const platformAdminCheck = await db.query.organizationMemberships.findFirst({
      where: and(
        eq(organizationMemberships.authUserId, userId),
        eq(organizationMemberships.role, 'platform_admin'),
        eq(organizationMemberships.status, 'active')
      ),
    });
    
    if (platformAdminCheck) {
      // Platform admins get access to ALL organizations
      const allOrgs = await db.query.organizations.findMany({
        where: eq(organizations.status, 'active'),
        orderBy: (orgs, { asc }) => [asc(orgs.createdAt)],
      });
      
      // Return virtual memberships for all organizations
      return allOrgs.map(org => ({
        id: `platform-admin-${userId}-${org.id}`,
        organizationId: org.id,
        authUserId: userId,
        role: 'platform_admin' as const,
        status: 'active' as const,
        createdAt: org.createdAt,
        updatedAt: org.updatedAt,
        organization: org,
      }));
    }
    
    // Regular users get their actual memberships
    return db.query.organizationMemberships.findMany({
      where: and(
        eq(organizationMemberships.authUserId, userId),
        eq(organizationMemberships.status, 'active')
      ),
      with: {
        organization: true,
      },
    });
  }

  // Admin invite user - create auth user with password reset token
  async inviteUser(data: {
    email: string;
    firstName: string;
    lastName: string;
    organizationId: string;
    role: 'admin' | 'salesperson';
  }): Promise<{ user: any; resetToken: string }> {
    const email = data.email.toLowerCase();
    
    // Check if user already exists
    const existingUser = await db.query.authUsers.findFirst({
      where: eq(authUsers.email, email),
    });

    if (existingUser) {
      // Check if they're already in this org
      const existingMembership = await db.query.organizationMemberships.findFirst({
        where: and(
          eq(organizationMemberships.authUserId, existingUser.id),
          eq(organizationMemberships.organizationId, data.organizationId)
        ),
      });
      
      if (existingMembership) {
        throw new Error('User is already a member of this organization');
      }
      
      // Add them to the org
      await db.insert(organizationMemberships).values({
        organizationId: data.organizationId,
        authUserId: existingUser.id,
        role: data.role,
        status: 'active',
      });
      
      return { user: existingUser, resetToken: '' };
    }

    // Generate reset token for setting password
    const resetToken = generateToken();
    const tokenHash = hashToken(resetToken);
    const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

    // Create new user with reset token
    const [user] = await db.insert(authUsers).values({
      email,
      firstName: data.firstName,
      lastName: data.lastName,
      emailVerified: true, // Admin-invited users don't need email verification
      resetPasswordTokenHash: tokenHash,
      resetPasswordExpires: expires,
    }).returning();

    // Create membership
    await db.insert(organizationMemberships).values({
      organizationId: data.organizationId,
      authUserId: user.id,
      role: data.role,
      status: 'active',
    });

    return { user, resetToken };
  }
}

export const authService = new AuthService();
