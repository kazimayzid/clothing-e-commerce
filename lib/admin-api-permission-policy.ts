export type AdminApiPermissionContext = {
  isActive: boolean;
  isSuperAdmin: boolean;
  roles: readonly unknown[];
  permissions: ReadonlySet<string>;
};

export function canAccessAdminApiPermission(context: AdminApiPermissionContext, permission: string) {
  if (!context.isActive || context.roles.length === 0) return false;
  return context.isSuperAdmin || context.permissions.has(permission);
}
