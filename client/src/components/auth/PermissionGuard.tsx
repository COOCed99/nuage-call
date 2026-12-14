import { ReactNode } from "react";
import { usePermission } from "@/hooks/usePermission";

type Resource = 
  | "portals" 
  | "users" 
  | "numbers" 
  | "routing" 
  | "ivr" 
  | "billing" 
  | "conversations"
  | "dashboard"
  | "logs"
  | "teams";

type Action = "create" | "read" | "update" | "delete";

interface PermissionGuardProps {
  children: ReactNode;
  action: Action;
  resource: Resource;
  fallback?: ReactNode;
}

/**
 * Component that conditionally renders children based on user permissions
 * 
 * @example
 * <PermissionGuard action="create" resource="portals">
 *   <Button>Create Portal</Button>
 * </PermissionGuard>
 */
export function PermissionGuard({ children, action, resource, fallback = null }: PermissionGuardProps) {
  const { can } = usePermission();

  if (!can(action, resource)) {
    return <>{fallback}</>;
  }

  return <>{children}</>;
}

interface RoleGuardProps {
  children: ReactNode;
  allowedRoles: ("platform_admin" | "admin" | "salesperson")[];
  fallback?: ReactNode;
}

/**
 * Component that conditionally renders children based on user role
 * 
 * @example
 * <RoleGuard allowedRoles={["platform_admin", "admin"]}>
 *   <Button>Admin Only</Button>
 * </RoleGuard>
 */
export function RoleGuard({ children, allowedRoles, fallback = null }: RoleGuardProps) {
  const { role } = usePermission();

  if (!role || !allowedRoles.includes(role)) {
    return <>{fallback}</>;
  }

  return <>{children}</>;
}
