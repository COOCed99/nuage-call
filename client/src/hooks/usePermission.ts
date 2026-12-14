import { useAuth } from "@/providers/AuthProvider";

type Resource = 
  | "portals" 
  | "users" 
  | "numbers" 
  | "routing" 
  | "ivr" 
  | "billing" 
  | "conversations"
  | "dashboard"
  | "logs";

type Action = "create" | "read" | "update" | "delete";

/**
 * Permission matrix based on role:
 * 
 * Platform Admin: Full access to everything
 * Admin: Full access within their organization
 * Salesperson: Read-only access, cannot modify configuration
 */
export function usePermission() {
  const { role } = useAuth();

  /**
   * Check if user has permission to perform an action on a resource
   */
  const can = (action: Action, resource: Resource): boolean => {
    if (!role) return false;

    // Platform Admin has full access
    if (role === "platform_admin") {
      return true;
    }

    // Admin has full access within their org
    if (role === "admin") {
      return true;
    }

    // Salesperson has read-only access
    if (role === "salesperson") {
      // Salespeople can only read, not create/update/delete configuration
      if (action === "read") {
        return true;
      }

      // Special case: salespeople can create/update/read conversations and messages
      if (resource === "conversations") {
        return action !== "delete";
      }

      return false;
    }

    return false;
  };

  /**
   * Check if user can create resources
   */
  const canCreate = (resource: Resource): boolean => can("create", resource);

  /**
   * Check if user can read resources
   */
  const canRead = (resource: Resource): boolean => can("read", resource);

  /**
   * Check if user can update resources
   */
  const canUpdate = (resource: Resource): boolean => can("update", resource);

  /**
   * Check if user can delete resources
   */
  const canDelete = (resource: Resource): boolean => can("delete", resource);

  /**
   * Check if user is a platform admin
   */
  const isPlatformAdmin = (): boolean => role === "platform_admin";

  /**
   * Check if user is an admin (org or platform)
   */
  const isAdmin = (): boolean => role === "admin" || role === "platform_admin";

  /**
   * Check if user is a salesperson
   */
  const isSalesperson = (): boolean => role === "salesperson";

  return {
    can,
    canCreate,
    canRead,
    canUpdate,
    canDelete,
    isPlatformAdmin,
    isAdmin,
    isSalesperson,
    role,
  };
}
