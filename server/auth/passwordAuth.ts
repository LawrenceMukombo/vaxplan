import type { Express, Request, Response, RequestHandler } from "express";
import bcrypt from "bcryptjs";
import { eq, and, isNull } from "drizzle-orm";
import { db } from "../db";
import { users, deviceTokens } from "@shared/schema";
import { storage } from "../storage";
import { isAuthenticated } from "../auth";
import { tenantContext } from "./tenantResolver";
import {
  notifyUserPasswordChanged,
  notifyUserLoginDetected,
  notifyUserPasswordResetRequested,
} from "../services/notificationService";

const BCRYPT_ROUNDS = 12;
const MIN_PASSWORD_LEN = 8;
const MAX_PASSWORD_BYTES = 72;

async function revokeUserDeviceTokens(userId: string): Promise<void> {
  try {
    await db.update(deviceTokens).set({ revokedAt: new Date() }).where(and(eq(deviceTokens.userId, userId), isNull(deviceTokens.revokedAt)));
  } catch (err) {
    console.warn("[password-auth] failed to revoke device tokens:", err);
  }
}

// Dummy bcrypt hash used to equalize timing on failure paths (no user, no
// password set, etc.) so attackers can't distinguish "user exists" from
// "user does not exist" by response time.
const DUMMY_HASH = "$2a$12$CwTycUXWue0Thq9StjUM0uJ8.IxQ7XJjF6Q9hL.q5p9PqQ9oC5Yga";

// ─── Login rate limiter ──────────────────────────────────────────────────────
// Uses Redis atomic counters (INCR + EXPIRE) when REDIS_URL is set so that
// limits are shared across all PM2 worker processes. Falls back to an in-memory
// Map when Redis is not configured (single-process / local dev).
//
// Constants — identical for both backends so behaviour is consistent.
const WINDOW_MS = 15 * 60 * 1000;         // 15 min sliding window
const MAX_ATTEMPTS = 8;                    // lock after 8 failures
const LOCK_MS = 15 * 60 * 1000;           // lockout duration: 15 min
const WINDOW_SECS = Math.ceil(WINDOW_MS / 1000);
const LOCK_SECS   = Math.ceil(LOCK_MS   / 1000);

function rateKey(req: Request, email: string): string {
  const ip = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim()
    || req.ip
    || "unknown";
  return `login_rl::${ip}::${email.toLowerCase()}`;
}

// ── Redis backend ─────────────────────────────────────────────────────────────
let redisClient: import("ioredis").Redis | null = null;
(async () => {
  if (!process.env.REDIS_URL) {
    console.warn(
      "[rate-limit] REDIS_URL not set — using in-memory rate limiter. " +
      "With multiple PM2 workers each process tracks limits independently."
    );
    return;
  }
  try {
    const { default: Redis } = await import("ioredis");
    const client = new Redis(process.env.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    });
    client.on("error", () => { /* suppress noisy Redis connection errors */ });
    await client.connect().catch(() => null);
    if (client.status === "ready") {
      redisClient = client;
      console.log("[rate-limit] Redis backend active (cross-process brute-force protection enabled)");
    }
  } catch {
    redisClient = null;
  }
})();


// ── In-memory fallback ────────────────────────────────────────────────────────
type Attempt = { count: number; firstAt: number; lockedUntil: number };
const attempts = new Map<string, Attempt>();

// ── Unified interface ─────────────────────────────────────────────────────────
async function checkLocked(key: string): Promise<number | null> {
  if (redisClient?.status === "ready") {
    try {
      const [countStr, ttlStr] = await redisClient.mget(`${key}:count`, `${key}:lock`);
      if (ttlStr !== null) {
        const lockTtl = await redisClient.ttl(`${key}:lock`);
        if (lockTtl > 0) return lockTtl;
      }
      return null;
    } catch { /* fall through to in-memory */ }
  }
  // In-memory path
  const a = attempts.get(key);
  const now = Date.now();
  if (a && a.lockedUntil > now) return Math.ceil((a.lockedUntil - now) / 1000);
  if (a && now - a.firstAt > WINDOW_MS) attempts.delete(key);
  return null;
}

async function recordFailure(key: string): Promise<void> {
  if (redisClient?.status === "ready") {
    try {
      const pipe = redisClient.pipeline();
      pipe.incr(`${key}:count`);
      pipe.expire(`${key}:count`, WINDOW_SECS);
      const results = await pipe.exec();
      const count = (results?.[0]?.[1] as number) ?? 0;
      if (count >= MAX_ATTEMPTS) {
        await redisClient.setex(`${key}:lock`, LOCK_SECS, "1");
      }
      return;
    } catch { /* fall through to in-memory */ }
  }
  // In-memory path
  const now = Date.now();
  const a = attempts.get(key);
  if (!a || now - a.firstAt > WINDOW_MS) {
    attempts.set(key, { count: 1, firstAt: now, lockedUntil: 0 });
    return;
  }
  a.count += 1;
  if (a.count >= MAX_ATTEMPTS) a.lockedUntil = now + LOCK_MS;
}

async function clearAttempts(key: string): Promise<void> {
  if (redisClient?.status === "ready") {
    try {
      await redisClient.del(`${key}:count`, `${key}:lock`);
      return;
    } catch { /* fall through to in-memory */ }
  }
  attempts.delete(key);
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

/**
 * Express middleware: gate a route behind "is a national_admin OR
 * platform admin in their home tenant". Used for the source-tarball
 * download so colleagues can't pull the repo anonymously.
 */
export const requireAdmin: RequestHandler = async (req: any, res, next) => {
  if (!req.isAuthenticated?.() || !req.user?.expires_at) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  // Prefer DB lookup (authoritative), fall back to session claims so we
  // don't 403 a freshly-logged-in user whose dbUser fetch fails for a
  // transient reason. Either source must show an admin role.
  const userId = req.user?.claims?.sub ?? req.user?.id;
  const dbUser = userId ? await storage.getUser(userId).catch(() => null) : null;
  const role = (dbUser?.role ?? req.user?.role) as string | undefined;
  const isPlatformAdmin = !!(dbUser?.isPlatformAdmin);
  if (isPlatformAdmin || role === "national_admin" || (role as string) === "national_program_manager") {
    return next();
  }
  return res.status(403).json({ message: "Admin only." });
};

async function buildSessionUser(dbUser: any, tenantId: string) {
  return {
    id: dbUser.id,
    email: dbUser.email,
    firstName: dbUser.firstName,
    lastName: dbUser.lastName,
    role: dbUser.role || "facility_clerk",
    roles: dbUser.roles || [],
    permissions: dbUser.permissions || [],
    dataAccessScope: dbUser.dataAccessScope || { provinces: [], districts: [], facilities: [] },
    tenantId,
    claims: {
      sub: dbUser.id,
      email: dbUser.email,
      first_name: dbUser.firstName,
      last_name: dbUser.lastName,
    },
    access_token: "password-session",
    refresh_token: "password-session",
    expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7,
  };
}

export function registerPasswordAuthRoutes(app: Express) {
  app.post("/api/auth/login-password", async (req: Request, res: Response) => {
    const emailRaw = String((req.body && req.body.email) || "").trim().toLowerCase();
    const password = String((req.body && req.body.password) || "");
    const key = rateKey(req, emailRaw);

    try {
      const tenantId = String((req.body && req.body.tenantId) || "").trim();
      if (!emailRaw || !password || !tenantId) {
        return res.status(400).json({ message: "Email, password, and country selection are required." });
      }

      const lockedFor = await checkLocked(key);
      if (lockedFor !== null) {
        return res
          .status(429)
          .json({ message: `Too many attempts. Try again in ${Math.ceil(lockedFor / 60)} min.` });
      }

      // 1. Try exact email + tenant
      let dbUser = await storage.getUserByEmailAndTenant(emailRaw, tenantId);

      // 2. Try normalized email if user omitted .com (e.g. user@gmail -> user@gmail.com)
      const normalizedEmail = emailRaw.endsWith("@gmail") ? emailRaw + ".com" : emailRaw;
      if (!dbUser && normalizedEmail !== emailRaw) {
        dbUser = await storage.getUserByEmailAndTenant(normalizedEmail, tenantId);
      }

      // 3. Cross-tenant admin resolution: platform admins, super admins, or national admins
      // can log in across any country/program selection
      if (!dbUser) {
        const globalUser = (await storage.getUserByEmail(emailRaw)) ||
          (normalizedEmail !== emailRaw ? await storage.getUserByEmail(normalizedEmail) : undefined);
        if (globalUser && globalUser.isPlatformAdmin === true) {
          dbUser = globalUser;
        }
      }

      // Run bcrypt.compare unconditionally (against a dummy hash when the
      // user is missing/inactive/has no password) to equalize timing.
      const hashToCheck = (dbUser && dbUser.isActive && dbUser.passwordHash) || DUMMY_HASH;
      const ok = await bcrypt.compare(password, hashToCheck);

      if (!ok || !dbUser || !dbUser.isActive || !dbUser.passwordHash) {
        await recordFailure(key);
        return res.status(401).json({ message: "Invalid email or password." });
      }

      await clearAttempts(key);
      db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, dbUser.id)).catch(() => {});

      const userTenantId = dbUser.isPlatformAdmin ? (tenantId || dbUser.tenantId || "") : (dbUser.tenantId || "");
      const sessionUser = await buildSessionUser(dbUser, userTenantId);

      // Regenerate session ID to defeat fixation, and clear any prior
      // tenant view state so a stale viewTenantId from a previous user
      // doesn't bleed into the new identity.
      const reqAny = req as any;
      const finishLogin = () => {
        reqAny.login(sessionUser, (err: any) => {
          if (err) {
            console.error("[password-auth] req.login failed:", err);
            return res.status(500).json({ message: "Login failed." });
          }
          if (reqAny.session) {
            reqAny.session.tenantId = userTenantId || undefined;
            delete reqAny.session.viewTenantId;
            const keepMeSignedIn = req.body && req.body.keepMeSignedIn === true;
            if (keepMeSignedIn) {
              const absoluteTimeoutMinutes = parseInt(process.env.SESSION_ABSOLUTE_TIMEOUT_MINUTES || "480", 10);
              const sessionTtl = absoluteTimeoutMinutes * 60 * 1000;
              reqAny.session.cookie.maxAge = sessionTtl;
            } else {
              reqAny.session.cookie.maxAge = null; // Session-only cookie (expiring when tab/browser closes)
            }
            if (req.body.userIdleTimeout !== undefined) {
              const parsed = parseInt(req.body.userIdleTimeout, 10);
              if (!isNaN(parsed)) {
                reqAny.session.userIdleTimeout = parsed;
              }
            }
          }
          const userPayload = {
            id: dbUser.id,
            email: dbUser.email,
            firstName: dbUser.firstName,
            lastName: dbUser.lastName,
            role: dbUser.role,
            roles: dbUser.roles || [],
            permissions: dbUser.permissions || [],
            tenantId: userTenantId,
            isPlatformAdmin: !!dbUser.isPlatformAdmin,
          };

          const clientIp =
            (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
            req.ip ||
            null;
          const userAgent = req.headers["user-agent"] || null;

          // Asynchronously notify user of login event
          storage
            .getTenant(userTenantId)
            .then((tenantObj) =>
              notifyUserLoginDetected({
                user: {
                  id: dbUser.id,
                  email: dbUser.email,
                  firstName: dbUser.firstName,
                  lastName: dbUser.lastName,
                  tenantId: userTenantId,
                },
                clientIp,
                userAgent,
                tenant: tenantObj || undefined,
              })
            )
            .catch((e) => console.error("[password-auth] notifyUserLoginDetected error:", e?.message || e));
          if (reqAny.session && typeof reqAny.session.save === "function") {
            reqAny.session.save((saveErr: any) => {
              if (saveErr) {
                console.warn("[password-auth] session save warning (proceeding with response):", saveErr);
              }
              return res.json({
                ok: true,
                user: userPayload,
              });
            });
          } else {
            return res.json({
              ok: true,
              user: userPayload,
            });
          }
        });
      };

      if (reqAny.session && typeof reqAny.session.regenerate === "function") {
        reqAny.session.regenerate((err: any) => {
          if (err) {
            console.warn("[password-auth] session regenerate warning (proceeding):", err);
          }
          finishLogin();
        });
      } else {
        finishLogin();
      }
    } catch (err) {
      console.error("[password-auth] login failed:", err);
      return res.status(500).json({ message: "Login failed." });
    }
  });

  // Forgot-password request. No email provider is wired up in this deployment,
  // so this records the request as an audit-log entry against the user's tenant
  // (visible to that tenant's admins, who can then reset via /api/auth/set-password)
  // and always returns a generic success so it can't be used to enumerate which
  // emails have accounts.
  app.post("/api/auth/request-password-reset", async (req: Request, res: Response) => {
    const emailRaw = String((req.body && req.body.email) || "").trim().toLowerCase();
    const resetKey = rateKey(req, emailRaw);
    const lockedFor = await checkLocked(resetKey);
    if (lockedFor !== null) {
      return res.status(429).json({
        message: `Too many requests. Try again in ${Math.ceil(lockedFor / 60)} min.`,
      });
    }
    await recordFailure(resetKey);
    try {
      if (emailRaw && /.+@.+\..+/.test(emailRaw)) {
        const dbUser = await storage.getUserByEmail(emailRaw);
        if (dbUser && dbUser.isActive && dbUser.tenantId) {
          await storage
            .createAuditLog(dbUser.tenantId, {
              userId: dbUser.id,
              action: "password_reset_requested",
              entityType: "user",
              entityId: null,
              oldValue: null,
              newValue: { email: emailRaw },
              ipAddress:
                (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
                req.ip ||
                null,
            } as any)
            .catch((e) => console.error("[password-auth] reset audit log failed:", e));

          const userTenant = await storage.getTenant(dbUser.tenantId).catch(() => undefined);
          const fullName = [dbUser.firstName, dbUser.lastName].filter(Boolean).join(" ").trim() || dbUser.email;
          notifyUserPasswordResetRequested({
            email: emailRaw,
            fullName,
            clientIp: (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.ip || null,
            tenant: userTenant || undefined,
          }).catch((e) => console.error("[password-auth] notifyUserPasswordResetRequested error:", e?.message || e));
        }
      }
    } catch (err) {
      console.error("[password-auth] request-password-reset failed:", err);
    }
    // Always the same response regardless of whether the account exists.
    return res.json({
      ok: true,
      message:
        "If an account exists for that email, your VaxPlan administrator has been notified to help you reset your password.",
    });
  });

  app.post("/api/auth/set-password", isAuthenticated, tenantContext, async (req: any, res: Response) => {
    try {
      const caller = await storage.getUser(req.user?.claims?.sub ?? req.user?.id);
      if (!caller) return res.status(401).json({ message: "Unauthorized" });

      const targetEmailRaw = String((req.body && req.body.email) || "").trim().toLowerCase();
      const newPassword = String((req.body && req.body.password) || "");
      if (!targetEmailRaw || !newPassword) {
        return res.status(400).json({ message: "email and password are required." });
      }
      if (newPassword.length < MIN_PASSWORD_LEN) {
        return res.status(400).json({ message: `Password must be at least ${MIN_PASSWORD_LEN} characters.` });
      }

      const target = await storage.getUserByEmail(targetEmailRaw);
      if (!target) return res.status(404).json({ message: "User not found." });

      const isSelf = target.id === caller.id;
      const isPlatformAdmin = !!caller.isPlatformAdmin;

      // Recognize national-admin status from EITHER the legacy `role` string or
      // the `roles[]` array — mirrors hasPermission's `hasNationalAdminRole`, so
      // an admin whose status lives only in the array isn't wrongly rejected.
      const callerRoles: string[] = Array.isArray(caller.roles) ? (caller.roles as string[]) : [];
      const callerRoleStr = String(caller.role || "");
      const isNationalAdminRole =
        callerRoleStr === "national_admin" ||
        callerRoleStr === "national_program_manager" ||
        callerRoleStr === "national_manager" ||
        callerRoles.includes("national_admin") ||
        callerRoles.includes("national_program_manager") ||
        callerRoles.includes("national_manager");

      // Tenant scope MUST match the other user-management routes
      // (POST/PATCH/DELETE /api/users), which authorize a national admin to
      // manage users within the tenant they are operating in: their home
      // tenant, or a tenant they've switched to view via the country switcher.
      // `req.tenantId` (resolved by tenantContext) is exactly that operating
      // tenant, and the target user lives in it — the create-user flow created
      // them there milliseconds earlier. Making password-setting stricter than
      // user creation/deletion (e.g. home-tenant-only) only breaks the
      // legitimate "create user with initial password" and admin-reset flows
      // while leaving the create/delete path open, so it must not be stricter.
      // The raw caller.tenantId / session.tenantId are kept as fallbacks for
      // the rare case req.tenantId is unset. A future unified
      // crossTenantWriteGuard, if added, must cover ALL of these routes together.
      const operatingTenantId =
        req.tenantId ?? caller.tenantId ?? req.session?.tenantId ?? null;
      const isAuthorizedNationalAdmin =
        isNationalAdminRole &&
        !!operatingTenantId &&
        target.tenantId === operatingTenantId;

      if (!isSelf && target.isPlatformAdmin && !isPlatformAdmin) {
        return res.status(403).json({ message: "Forbidden" });
      }
      if (!isSelf && !isPlatformAdmin && !isAuthorizedNationalAdmin) {
        return res.status(403).json({ message: "Forbidden" });
      }

      if (Buffer.byteLength(newPassword, "utf8") > MAX_PASSWORD_BYTES) { return res.status(400).json({ message: `Password must be at most ${MAX_PASSWORD_BYTES} bytes.` }); }
      const hash = await hashPassword(newPassword);
      await db.update(users).set({ passwordHash: hash, updatedAt: new Date() }).where(eq(users.id, target.id));
      await revokeUserDeviceTokens(target.id);

      const clientIp =
        (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
        req.ip ||
        null;
      const targetTenantId = target.tenantId || operatingTenantId || "";
      storage
        .getTenant(targetTenantId)
        .then((tenantObj) =>
          notifyUserPasswordChanged({
            user: {
              id: target.id,
              email: target.email,
              firstName: target.firstName,
              lastName: target.lastName,
              tenantId: target.tenantId,
            },
            isResetByAdmin: !isSelf,
            changedBy: isSelf
              ? undefined
              : { firstName: caller.firstName, lastName: caller.lastName, email: caller.email },
            clientIp,
            tenant: tenantObj || undefined,
          })
        )
        .catch((e) => console.error("[password-auth] set-password notifyUserPasswordChanged error:", e?.message || e));
      return res.json({ ok: true, userId: target.id });
    } catch (err) {
      console.error("[password-auth] set-password failed:", err);
      return res.status(500).json({ message: "Set password failed." });
    }
  });

  // Self-service change-password. The signed-in user updates their own
  // password. If they already have a password they must supply the correct
  // current one (verified with bcrypt); if they have none yet (e.g. an SSO
  // user setting a password for the first time), currentPassword is not
  // required. Admin-driven resets use /api/auth/set-password instead.
  app.post("/api/auth/change-password", isAuthenticated, async (req: any, res: Response) => {
    try {
      const caller = await storage.getUser(req.user?.claims?.sub ?? req.user?.id);
      if (!caller) return res.status(401).json({ message: "Unauthorized" });

      const currentPassword = String((req.body && req.body.currentPassword) || "");
      const newPassword = String((req.body && req.body.newPassword) || "");

      if (!newPassword) {
        return res.status(400).json({ message: "A new password is required." });
      }
      if (newPassword.length < MIN_PASSWORD_LEN) {
        return res.status(400).json({ message: `Password must be at least ${MIN_PASSWORD_LEN} characters.` });
      }

      // Use authenticated user's own DB record directly (avoids multi-tenant email collisions).
      const existingHash = caller.passwordHash || null;

      if (existingHash) {
        if (!currentPassword) {
          return res.status(400).json({ message: "Your current password is required." });
        }
        const ok = await bcrypt.compare(currentPassword, existingHash);
        if (!ok) {
          return res.status(400).json({ message: "Your current password is incorrect." });
        }
      }

      const hash = await hashPassword(newPassword);
      if (Buffer.byteLength(newPassword, "utf8") > MAX_PASSWORD_BYTES) { return res.status(400).json({ message: `Password must be at most ${MAX_PASSWORD_BYTES} bytes.` }); }
      await db.update(users).set({ passwordHash: hash, updatedAt: new Date() }).where(eq(users.id, caller.id));
      await revokeUserDeviceTokens(caller.id);

      const clientIp =
        (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
        req.ip ||
        null;
      const callerTenantId = caller.tenantId || req.tenantId || "";
      storage
        .getTenant(callerTenantId)
        .then((tenantObj) =>
          notifyUserPasswordChanged({
            user: {
              id: caller.id,
              email: caller.email,
              firstName: caller.firstName,
              lastName: caller.lastName,
              tenantId: caller.tenantId,
            },
            isResetByAdmin: false,
            clientIp,
            tenant: tenantObj || undefined,
          })
        )
        .catch((e) => console.error("[password-auth] change-password notifyUserPasswordChanged error:", e?.message || e));
      return res.json({ ok: true });
    } catch (err) {
      console.error("[password-auth] change-password failed:", err);
      return res.status(500).json({ message: "Change password failed." });
    }
  });
}
