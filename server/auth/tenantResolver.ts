import type { Request, Response, NextFunction, RequestHandler } from "express";
import { storage } from "../storage";
import { log } from "../logger";

declare global {
  namespace Express {
    interface Request {
      tenantId?: string;
    }
  }
}

declare module "express-session" {
  interface SessionData {
    tenantId?: string;
    // Per-user override of the active tenant. When set, the user is "visiting"
    // a tenant other than their home tenant; both reads and writes are scoped
    // to that tenant.
    viewTenantId?: string;
    pendingIdpConfigId?: string;
    returnTo?: string;
  }
}

export function emailDomain(email: string): string | null {
  const at = email.lastIndexOf("@");
  if (at < 0) return null;
  return email.slice(at + 1).trim().toLowerCase();
}

export async function resolveTenantByEmail(email: string) {
  const domain = emailDomain(email);
  if (!domain) return null;
  const cfg = await storage.getIdpConfigByEmailDomain(domain);
  if (!cfg) return null;
  const tenant = await storage.getTenant(cfg.tenantId);
  return tenant ? { tenant, idpConfig: cfg } : null;
}

// Tenant ids are UUIDs. The client occasionally sends a tenant *code*
// (e.g. "ZMB") in the x-tenant-id header; passing that to a uuid column makes
// Postgres throw 22P02. Guard every lookup with this so a bad header can never
// crash a request or poison the session.
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const tenantContext: RequestHandler = async (req, _res, next) => {
  // Original check:
  // if (!req.isAuthenticated?.()) return next();

  const headerTenantRaw = req.headers["x-tenant-id"] || req.query["x-tenant-id"] || req.query["tenantId"];
  const headerTenantStr = typeof headerTenantRaw === "string" && headerTenantRaw.trim() ? headerTenantRaw.trim() : null;

  if (!req.isAuthenticated?.()) {
    if (headerTenantStr) {
      const t = await storage.getTenant(headerTenantStr);
      req.tenantId = t?.id || (UUID_RE.test(headerTenantStr) ? headerTenantStr : undefined);
    }
    return next();
  }

  // Support both OIDC-authenticated users (claims.sub) and password-auth users
  // (where buildSessionUser stores the id directly on req.user.id). The OIDC
  // path sets claims.sub = dbUser.id, but if claims is missing we fall back.
  const userId = (req.user as any)?.claims?.sub || (req.user as any)?.id;

  // ─── Country isolation choke point ──────────────────────────────────────
  // Cross-country "visiting" is reserved for platform super-admins. Every other
  // account is permanently pinned to its home country: any view override (the
  // x-tenant-id header or a leftover session.viewTenantId) is ignored AND
  // cleared, so reads and writes can only ever scope to the user's home tenant.
  // We only pay the extra user lookup when an override is actually in play
  // (the common request has neither header nor viewTenantId, so this is free).
  const hasOverrideIntent = !!headerTenantStr || !!req.session.viewTenantId;

  let isSuperAdmin = false;
  if (hasOverrideIntent && userId) {
    try {
      const u = await storage.getUser(userId);
      isSuperAdmin = u?.isPlatformAdmin === true;
    } catch (err) {
      log(`tenantContext super-admin check failed: ${err}`, "auth");
    }
  }

  if (!isSuperAdmin) {
    // Non-super user (or no override): never honor a cross-country override.
    // Purge any stale viewTenantId so the user falls through to their home
    // tenant below, and ignore the header entirely.
    if (req.session.viewTenantId) delete req.session.viewTenantId;
  } else {
    // Platform super-admin: accept a tenant UUID or tenant code (e.g. "VNM")
    if (headerTenantStr) {
      try {
        const t = await storage.getTenant(headerTenantStr);
        if (t?.status === "active") {
          req.session.viewTenantId = t.id;
        }
      } catch (err) {
        log(`tenantContext header tenant lookup failed: ${err}`, "auth");
      }
    }

    // viewTenantId override: a super-admin may "visit" another active tenant.
    // Reads and writes both scope to that tenant.
    if (req.session.viewTenantId) {
      try {
        const t = await storage.getTenant(req.session.viewTenantId);
        if (t?.status === "active") {
          req.tenantId = t.id;
          return next();
        }
        // Stale / inactive override — drop it so we fall back to home tenant.
        delete req.session.viewTenantId;
      } catch (err) {
        log(`tenantContext viewTenantId lookup failed: ${err}`, "auth");
        delete req.session.viewTenantId;
      }
    }
  }

  // ─── Home-tenant fallback ─────────────────────────────────────────────
  // NOTE: this block must come AFTER the super-admin viewTenantId override
  // above. Checking session.tenantId before the override would cause a super-
  // admin who has switched tenants to always fall back to their home tenant.
  if (req.session.tenantId) {
    // Defense-in-depth: verify session.tenantId matches the user's home tenant
    // for non-platform-admin accounts so stale/forged session tenantIds cannot leak across tenants.
    const sessionUserTenantId = (req.user as any)?.tenantId;
    const sessionIsPlatformAdmin = Boolean((req.user as any)?.isPlatformAdmin);
    if (!sessionIsPlatformAdmin && sessionUserTenantId && req.session.tenantId !== sessionUserTenantId) {
      req.session.tenantId = sessionUserTenantId;
    }
    req.tenantId = req.session.tenantId;
    return next();
  }
  try {
    // Same dual-path userId resolution as the override check above.
    const userId = (req.user as any)?.claims?.sub || (req.user as any)?.id;
    if (!userId) return next();
    const user = await storage.getUser(userId);
    if (user?.tenantId) {
      req.session.tenantId = user.tenantId;
      req.tenantId = user.tenantId;
    } else if (user?.email) {
      const resolved = await resolveTenantByEmail(user.email);
      if (resolved) {
        await storage.assignUserTenant(user.id, resolved.tenant.id);
        req.session.tenantId = resolved.tenant.id;
        req.tenantId = resolved.tenant.id;
      } else {
        const invite = await storage.findApprovedSignupForEmail(user.email);
        if (invite && invite.requestedRole !== "national_admin") {
          await storage.assignUserTenantAndRole(
            user.id,
            invite.tenantId,
            invite.requestedRole as any,
          );
          const refreshed = await storage.getUser(user.id);
          if (refreshed?.tenantId) {
            req.session.tenantId = refreshed.tenantId;
            req.tenantId = refreshed.tenantId;
          }
        }
      }
    }
  } catch (err) {
    log(`tenantContext error: ${err}`, "auth");
  }
  next();
};

export function requireTenant(req: Request, res: Response, next: NextFunction) {
  if (!req.tenantId) {
    return res.status(403).json({ message: "No tenant assigned to this user" });
  }
  next();
}
