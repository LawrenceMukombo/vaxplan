import type { User } from "@shared/schema";
import { ROLE_PERMISSIONS, type Permission } from "@shared/permissions";
import { storage } from "../storage";

export { ROLE_PERMISSIONS, type Permission };

export interface GeographicContext {
  provinceId?: number | null;
  districtId?: number | null;
  facilityId?: number | null;
  // The tenant whose data is being accessed in this request. When the active
  // tenant differs from `user.tenantId`, the user is operating in a tenant
  // other than their home country and the row-level geographic scope check
  // below is skipped. See the long-form rationale on `hasPermission`.
  activeTenantId?: string | null;
}

export interface UserDataAccessScope {
  provinces: number[];
  districts: number[];
  facilities: number[];
}

// Memory cache for tenant roles to allow synchronous evaluation inside hasPermission.
// Populated lazily by `ensureTenantRolesCache` on the first authorized request per
// tenant, and refreshed / invalidated by the `/api/user-roles` admin endpoints so
// permission edits take effect immediately without a server restart.
export const tenantRolesCache = new Map<string, Record<string, Permission[]>>();
export const PERMISSION_ALIASES: Record<string, Permission[]> = {
  manage_users: [
    "users.view",
    "users.create",
    "users.update",
    "users.deactivate",
    "users.reset_password",
    "users.assign_roles",
    "users.assign_permissions",
    "roles.view",
    "roles.create",
    "roles.update",
    "roles.delete",
    "roles.assign_permissions",
    "permissions.view",
    "permissions.assign",
  ],
  view_clients: ["client_logbook.view"],
  create_client: ["client_logbook.create"],
  edit_client: ["client_logbook.update"],
  view_reports: ["dashboard.view", "dropout_rates.view"],
  manage_boundaries: [
    "polygons.view",
    "polygons.create",
    "polygons.update",
    "polygons.archive",
    "polygons.validate",
    "polygon.view",
    "polygon.create",
    "polygon.edit",
    "polygon.delete_draft",
    "polygon.archive",
    "polygon.replace",
    "polygon.approve",
    "polygon.override_validation",
    "polygon.view_history",
    "polygon.compare_versions",
    "polygon.recalculate_population",
  ],
  manage_session_plans: ["microplans.create", "microplans.update_draft", "microplans.submit", "sessions.plan", "sessions.create", "microplan.view_history", "microplan.compare_versions"],
  approve_plans: ["microplans.review", "microplans.approve", "microplans.request_changes", "microplan.view_history", "microplan.compare_versions", "microplan.return_for_correction"],
  view_session_plans: ["microplans.view"],
};

function addPermissionWithAliases(target: Set<Permission>, permission: string): void {
  target.add(permission);
  const aliases = PERMISSION_ALIASES[permission] || [];
  aliases.forEach((alias) => target.add(alias));
}

export async function getEffectivePermissions(user: User, activeTenantId?: string | null): Promise<Permission[]> {
  if ((user as any).isPlatformAdmin === true) return ["*"];

  const tenantId = activeTenantId || user.tenantId;
  if (tenantId) await ensureTenantRolesCache(tenantId);

  const roles: string[] = Array.isArray(user.roles) ? (user.roles as string[]) : [];
  const activeRoles = roles.length > 0 ? roles : [user.role];
  const cachedRoles = tenantId ? tenantRolesCache.get(tenantId) : null;
  const permissionsSet = new Set<Permission>();

  activeRoles.forEach((roleName) => {
    const rolePerms = (cachedRoles && cachedRoles[roleName]) || ROLE_PERMISSIONS[roleName] || [];
    rolePerms.forEach((p) => addPermissionWithAliases(permissionsSet, String(p)));
  });

  const userOverrides: string[] = Array.isArray(user.permissions) ? (user.permissions as string[]) : [];
  userOverrides.forEach((p) => addPermissionWithAliases(permissionsSet, String(p)));

  return Array.from(permissionsSet).sort();
}

export function userHasEffectivePermission(user: User, requiredPermission: Permission, effectivePermissions: Permission[]): boolean {
  if ((user as any).isPlatformAdmin === true) return true;
  const roles: string[] = Array.isArray(user.roles) ? (user.roles as string[]) : [];
  if (user.role === "national_admin" || roles.includes("national_admin")) return true;
  return effectivePermissions.includes("*") || effectivePermissions.includes(requiredPermission);
}

/**
 * Rebuild the cached role -> permissions map for a tenant by reading the
 * tenant's custom user roles from storage and layering them over the static
 * `ROLE_PERMISSIONS` defaults. Call this after any mutation to a tenant's
 * roles so subsequent `hasPermission` checks see the new permission set.
 */
export async function refreshTenantRolesCache(tenantId: string): Promise<void> {
  try {
    const dbRoles = await storage.getUserRoles(tenantId);
    const roleMap: Record<string, Permission[]> = {};

    // Start from the static defaults so unmodified built-in roles still work
    // even if a tenant hasn't materialized them in the user_roles table yet.
    for (const [code, perms] of Object.entries(ROLE_PERMISSIONS)) {
      roleMap[code] = perms;
    }

    // Override / extend with any custom or edited role definitions.
    for (const r of dbRoles) {
      roleMap[r.code] = r.permissions as Permission[];
    }

    tenantRolesCache.set(tenantId, roleMap);
  } catch (err) {
    // On failure leave the cache untouched so the next request retries the
    // lazy populate path instead of locking in an empty role map.
    console.error(`Failed to refresh tenant roles cache for ${tenantId}:`, err);
  }
}

/**
 * Drop the cached role -> permissions map for a tenant. The next
 * `ensureTenantRolesCache` call will re-read from storage. Useful when the
 * caller only needs to guarantee the cache is no longer stale and is happy
 * for the next request to pay the (one-time) reload cost.
 */
export function invalidateTenantRolesCache(tenantId: string): void {
  tenantRolesCache.delete(tenantId);
}

/**
 * Lazily populate the tenant roles cache on the first authorized request for
 * a tenant. No-op when the cache already has an entry, so the per-request
 * cost is a single `Map.has` lookup once the cache is warm.
 */
export async function ensureTenantRolesCache(tenantId: string): Promise<void> {
  if (!tenantRolesCache.has(tenantId)) {
    await refreshTenantRolesCache(tenantId);
  }
}

/**
 * Checks if a user has a specified permission, and if a geographic context is provided,
 * verifies that the user has row-level authority to access/modify that geographic scope.
 *
 * Cross-tenant scope decision
 * ---------------------------
 * `user.dataAccessScope`, `user.provinceId`, `user.districtId`, and
 * `user.facilityId` all hold IDs that exist in the user's *home* tenant. Those
 * IDs are not meaningful in any other tenant — primary keys for provinces /
 * districts / facilities are not shared across tenants and may collide by
 * coincidence. So when an authenticated user has switched into a tenant other
 * than their home tenant (`context.activeTenantId !== user.tenantId`), we
 * cannot meaningfully compare their stored home-tenant geography against the
 * visited tenant's records: doing so would either deny everything to a
 * mid-level role (district_manager / provincial_coordinator / facility_*)
 * making them unusable in the visited tenant, or — when IDs happen to overlap
 * — grant access to a completely unrelated record.
 *
 * Therefore: in a visited (non-home) tenant we treat the user as having full
 * scope *within that tenant*. The role check above still gates which actions
 * are allowed (a facility_clerk still cannot approve plans), but the per-
 * province / district / facility row-level restriction only applies when the
 * user is operating inside their own home tenant.
 */
export function hasPermission(
  user: User,
  requiredPermission: Permission,
  context?: GeographicContext
): boolean {
  // 0. Platform super-admin — cross-tenant. Bypasses both the permission set
  //    and the row-level geographic scope check, in every tenant. There is
  //    intentionally no API to grant this flag; it can only be set in the DB.
  if ((user as any).isPlatformAdmin === true) {
    return true;
  }

  // 1. National Admin (either legacy string or JSONB array) has absolute access to everything
  //    within their home tenant. Cross-tenant promotion requires isPlatformAdmin above.
  const roles: string[] = Array.isArray(user.roles) ? (user.roles as string[]) : [];
  const hasNationalAdminRole =
    user.role === "national_admin" || roles.includes("national_admin");

  if (hasNationalAdminRole) {
    return true;
  }

  // 2. Resolve all roles
  const activeRoles = roles.length > 0 ? roles : [user.role];

  // 3. Aggregate all permissions from active roles
  const permissionsSet = new Set<Permission>();
  // Updated Code: Resolve dynamically from the tenantRolesCache if available,
  // falling back gracefully to standard ROLE_PERMISSIONS definitions.
  const cacheTenantId = context?.activeTenantId || user.tenantId;
  const cachedRoles = cacheTenantId ? tenantRolesCache.get(cacheTenantId) : null;
  activeRoles.forEach((roleName) => {
    const rolePerms = (cachedRoles && cachedRoles[roleName]) || ROLE_PERMISSIONS[roleName] || [];
    rolePerms.forEach((p) => addPermissionWithAliases(permissionsSet, String(p)));
  });

  // 4. Incorporate individual user overrides (permissions array)
  const userOverrides: string[] = Array.isArray(user.permissions)
    ? (user.permissions as string[])
    : [];
  userOverrides.forEach((p) => addPermissionWithAliases(permissionsSet, String(p)));

  // 5. If they don't have the permission, return false
  if (!permissionsSet.has(requiredPermission)) {
    return false;
  }

  // 6. Enforce Row-Level Geographic Data Scope Restrictions
  //    Skip entirely when the user is operating in a tenant other than their
  //    home tenant — see the cross-tenant scope decision in the doc comment
  //    above. user.dataAccessScope / user.{province,district,facility}Id are
  //    home-tenant IDs and would either spuriously deny or coincidentally
  //    allow records in a visited tenant.
  const isVisitingOtherTenant =
    !!context?.activeTenantId &&
    !!user.tenantId &&
    context.activeTenantId !== user.tenantId;

  if (
    !isVisitingOtherTenant &&
    context &&
    (context.provinceId || context.districtId || context.facilityId)
  ) {
    const scope = (user.dataAccessScope as UserDataAccessScope) || {
      provinces: [],
      districts: [],
      facilities: [],
    };

    const hasExplicitScope =
      (Array.isArray(scope.provinces) && scope.provinces.length > 0) ||
      (Array.isArray(scope.districts) && scope.districts.length > 0) ||
      (Array.isArray(scope.facilities) && scope.facilities.length > 0);

    if (hasExplicitScope) {
      // Check explicit scopes, capped by role granularity so facility staff
      // whose dataAccessScope stores their parent district/province hierarchy
      // cannot write to sibling facilities across the district/province.
      const isProvincialRole = activeRoles.some((r) =>
        ["provincial_coordinator", "provincial_partner"].includes(String(r)),
      );
      const isDistrictRole = activeRoles.some((r) =>
        ["district_manager", "district_epi_officer", "district_partner"].includes(String(r)),
      );
      const isFacilityOnlyRole =
        !isProvincialRole &&
        !isDistrictRole &&
        activeRoles.some((r) =>
          ["facility_in_charge", "facility_clerk", "facility_partner", "chw", "chw_supervisor", "vaccinator"].includes(String(r)),
        );

      let isAllowed = false;

      if (context.facilityId && Array.isArray(scope.facilities) && scope.facilities.includes(Number(context.facilityId))) {
        isAllowed = true;
      }
      if (!isFacilityOnlyRole && context.districtId && Array.isArray(scope.districts) && scope.districts.includes(Number(context.districtId))) {
        isAllowed = true;
      }
      if (!isFacilityOnlyRole && !isDistrictRole && context.provinceId && Array.isArray(scope.provinces) && scope.provinces.includes(Number(context.provinceId))) {
        isAllowed = true;
      }

      if (!isAllowed) {
        return false;
      }
    } else {
      // Fallback to legacy single-hierarchy columns on the user record,
      // capped by role granularity so a facility user with provinceId set
      // cannot access every facility in the province.
      const isProvincialRole = activeRoles.some((r) =>
        ["provincial_coordinator", "provincial_partner"].includes(String(r)),
      );
      const isDistrictRole = activeRoles.some((r) =>
        ["district_manager", "district_epi_officer", "district_partner"].includes(String(r)),
      );
      let isLegacyAllowed = false;

      if (context.facilityId && user.facilityId && Number(user.facilityId) === Number(context.facilityId)) {
        isLegacyAllowed = true;
      }
      if (
        (isDistrictRole || isProvincialRole || !user.facilityId) &&
        context.districtId &&
        user.districtId &&
        Number(user.districtId) === Number(context.districtId)
      ) {
        isLegacyAllowed = true;
      }
      if (
        (isProvincialRole || (!user.facilityId && !user.districtId)) &&
        context.provinceId &&
        user.provinceId &&
        Number(user.provinceId) === Number(context.provinceId)
      ) {
        isLegacyAllowed = true;
      }

      // If no legacy fields match the context at all, restrict access
      if (!isLegacyAllowed) {
        return false;
      }
    }
  }

  return true;
}

/* Original dummy hasPermission commented out:
export function hasPermission(
  user: User,
  requiredPermission: Permission,
  context?: GeographicContext
): boolean {
  return true;
}
*/
