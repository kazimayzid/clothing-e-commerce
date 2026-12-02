export function isEligibleCouponManager(input: {
  isActive: boolean;
  isProtectedSuperAdmin: boolean;
  isSuperAdmin: boolean;
  hasExplicitManagePermission: boolean;
  permissionGrantWasMadeByProtectedSuperAdmin: boolean;
}) {
  if (!input.isActive) return false;
  if (input.isProtectedSuperAdmin) return true;
  return input.isSuperAdmin && input.hasExplicitManagePermission && input.permissionGrantWasMadeByProtectedSuperAdmin;
}

export function canManageAssignedCoupon(input: {
  isProtectedSuperAdmin: boolean;
  isSuperAdmin: boolean;
  hasCurrentManagePermission: boolean;
  isAssignedToCoupon: boolean;
}) {
  if (input.isProtectedSuperAdmin) return true;
  return input.isSuperAdmin && input.hasCurrentManagePermission && input.isAssignedToCoupon;
}

export function getCouponAssignmentChanges(input: {
  requestedUserIds: readonly string[];
  eligibleUserIds: ReadonlySet<string>;
  existingUserIds: ReadonlySet<string>;
}) {
  return {
    unauthorizedUserIds: input.requestedUserIds.filter((id) => !input.eligibleUserIds.has(id) && !input.existingUserIds.has(id)),
    addedUserIds: input.requestedUserIds.filter((id) => input.eligibleUserIds.has(id) && !input.existingUserIds.has(id)),
    removedUserIds: [...input.existingUserIds].filter((id) => !input.requestedUserIds.includes(id)),
  };
}

export function canChangeCouponManagerMembership(input: {
  actorIsProtectedSuperAdmin: boolean;
  targetIsSuperAdmin: boolean;
  roleGrantsCouponManage: boolean;
  alreadyAssigned: boolean;
}) {
  return !input.targetIsSuperAdmin || !input.roleGrantsCouponManage || input.alreadyAssigned || input.actorIsProtectedSuperAdmin;
}

export function canPromoteCouponManagerToSuperAdmin(input: {
  actorIsProtectedSuperAdmin: boolean;
  targetHasCouponManageRole: boolean;
}) {
  return !input.targetHasCouponManageRole || input.actorIsProtectedSuperAdmin;
}
