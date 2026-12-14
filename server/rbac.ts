import type { Request, RequestHandler } from "express";
import { storage } from "./storage";
import { getUserId } from "./passport-middleware";

// Extend Express Request to include user context
declare global {
  namespace Express {
    interface Request {
      orgContext?: {
        organizationId: string;
        membershipId: string;
        role: "platform_admin" | "admin" | "salesperson";
        authUserId: string;
      };
    }
  }
}

/**
 * Helper function to load organization context
 * Returns error object if loading fails, null otherwise
 */
async function loadOrgContext(req: Request): Promise<{ status: number; message: string } | null> {
  try {
    // Skip if already loaded
    if (req.orgContext) {
      return null;
    }

    // Check if user is authenticated (Passport)
    if (!req.isAuthenticated()) {
      console.log(`[RBAC] Unauthorized request to ${req.path} - isAuthenticated: ${req.isAuthenticated()}, hasSession: ${!!req.session}, hasUser: ${!!req.user}`);
      return { status: 401, message: "Unauthorized" };
    }

    const userId = getUserId(req);
    
    // Get user's active organization or first membership
    const activeOrg = await storage.getUserActiveOrg(userId);
    let organizationId: string;
    
    if (activeOrg && activeOrg.organizationId !== "ALL") {
      // Use the active org if it's set and not the legacy "ALL" value
      organizationId = activeOrg.organizationId;
    } else {
      // No active org set (or legacy "ALL" value from old platform admin sessions)
      // Fall back to a real membership, preferring platform_admin role to preserve admin access
      const memberships = await storage.getUserMemberships(userId);
      if (memberships.length === 0) {
        return { 
          status: 403, 
          message: "User has no organization memberships. Please contact support." 
        };
      }
      
      // Prefer platform_admin membership to avoid downgrading admin users
      const adminMembership = memberships.find(m => m.role === "platform_admin");
      const selectedMembership = adminMembership || memberships[0];
      organizationId = selectedMembership.organizationId;
      
      // If we detected a legacy "ALL" value, clear it silently to prevent future issues
      if (activeOrg && activeOrg.organizationId === "ALL") {
        console.log(`[Migration] Clearing legacy "ALL" org for user ${userId}, setting to ${organizationId} (${selectedMembership.role})`);
        await storage.setUserActiveOrg(userId, organizationId).catch(err => {
          console.error("Failed to clear legacy ALL org:", err);
        });
      }
      // Note: We do NOT auto-set active org for normal cases to avoid unwanted mutations
      // User must explicitly call /api/org/switch to persist their choice
    }

    // Get membership details for this org
    const membership = await storage.getUserMembershipByOrg(userId, organizationId);
    if (!membership) {
      return { 
        status: 403, 
        message: "Organization membership not found" 
      };
    }

    // Attach org context to request
    req.orgContext = {
      organizationId: membership.organizationId,
      membershipId: membership.id,
      role: membership.role,
      authUserId: userId,
    };

    return null;
  } catch (error) {
    console.error("Error loading organization context:", error);
    return { status: 500, message: "Failed to load organization context" };
  }
}

/**
 * Middleware to load organization context for authenticated users
 * Must be used after requireAuth middleware
 * Does NOT mutate state - only reads active org
 */
export const withOrgScope: RequestHandler = async (req, res, next) => {
  const error = await loadOrgContext(req);
  if (error) {
    return res.status(error.status).json({ message: error.message });
  }
  next();
};

/**
 * Middleware to require specific role(s)
 * Automatically loads org context if not already loaded
 */
export function requireRole(...allowedRoles: Array<"platform_admin" | "admin" | "salesperson">): RequestHandler {
  return async (req, res, next) => {
    // Load org context if not already loaded
    const error = await loadOrgContext(req);
    if (error) {
      return res.status(error.status).json({ message: error.message });
    }

    // Now check role permissions
    if (!req.orgContext) {
      return res.status(500).json({ 
        message: "Failed to load organization context" 
      });
    }

    const userRole = req.orgContext.role;
    
    // Platform admins have access to everything
    if (userRole === "platform_admin") {
      return next();
    }

    // Check if user's role is in allowed roles
    if (allowedRoles.includes(userRole)) {
      return next();
    }

    res.status(403).json({ 
      message: `Insufficient permissions. Required role: ${allowedRoles.join(" or ")}` 
    });
  };
}

/**
 * Permission matrix for different resources and actions
 * platform_admin: Full access to everything
 * admin: Org-level configuration and user management
 * salesperson: Read-only access to most resources
 */
export const permissions = {
  // Portal management
  portals: {
    view: ["platform_admin", "admin", "salesperson"],
    create: ["platform_admin", "admin"],
    update: ["platform_admin", "admin"],
    delete: ["platform_admin", "admin"],
  },
  
  // User management
  users: {
    view: ["platform_admin", "admin", "salesperson"],
    create: ["platform_admin", "admin"],
    update: ["platform_admin", "admin"],
    delete: ["platform_admin", "admin"],
  },
  
  // Number management
  numbers: {
    view: ["platform_admin", "admin", "salesperson"],
    create: ["platform_admin", "admin"],
    update: ["platform_admin", "admin"],
    delete: ["platform_admin", "admin"],
  },
  
  // Routing rules
  routing: {
    view: ["platform_admin", "admin", "salesperson"],
    create: ["platform_admin", "admin"],
    update: ["platform_admin", "admin"],
    delete: ["platform_admin", "admin"],
  },
  
  // IVR flows
  ivr: {
    view: ["platform_admin", "admin", "salesperson"],
    create: ["platform_admin", "admin"],
    update: ["platform_admin", "admin"],
    delete: ["platform_admin", "admin"],
    publish: ["platform_admin", "admin"],
  },
  
  // Billing/usage data
  billing: {
    view: ["platform_admin", "admin"],
    update: ["platform_admin"],
  },
  
  // Calls and messaging
  calls: {
    make: ["platform_admin", "admin", "salesperson"],
    view: ["platform_admin", "admin", "salesperson"],
  },
  
  messages: {
    send: ["platform_admin", "admin", "salesperson"],
    view: ["platform_admin", "admin", "salesperson"],
  },
};
