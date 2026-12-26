/**
 * Open-Source Android SMS Gateway Service (SMSGate / android-sms-gateway)
 *
 * Integrates with the 100% free, open-source "SMS Gateway for Android" app
 * (https://sms-gate.app / https://github.com/capcom6/android-sms-gateway)
 * turning any Android SIM (e.g. +260963328807) into a broadcast SMS gateway.
 *
 * Supports BOTH:
 *   1. Cloud Server Mode (Recommended for VPS / Hostinger):
 *      URL: https://api.sms-gate.app/3rdparty/v1
 *      Your Android phone connects outbound over mobile data/WiFi; VaxPlan posts
 *      to https://api.sms-gate.app/3rdparty/v1/message using Basic Auth.
 *   2. Local / Self-Hosted Private Server Mode:
 *      URL: http://<phone-or-server-ip>:8080
 *      VaxPlan posts to <url>/api/v1/message using Basic Auth.
 */

export interface AndroidSmsConfig {
  /** Base URL: https://api.sms-gate.app/3rdparty/v1 (Cloud) or http://192.168.1.x:8080 (Local) */
  serverUrl?: string;
  /** Username shown in the SMS Gateway for Android app */
  username?: string;
  /** Password shown in the SMS Gateway for Android app */
  password?: string;
  /** Optional SIM slot index (0 = SIM 1, 1 = SIM 2) */
  simNumber?: number;
  /** Optional default country dial code for local numbers starting with 0 (default: +260) */
  defaultDialCode?: string;
}

export interface AndroidSmsStatus {
  online: boolean;
  mode?: "cloud" | "local";
  deviceName?: string;
  simSlots?: number;
  message?: string;
}

export const CLOUD_SMS_GATEWAY_URL = "https://api.sms-gate.app/3rdparty/v1";
const REQUEST_TIMEOUT_MS = 8000;

function resolveConfig(config?: AndroidSmsConfig) {
  const rawUrl = (
    config?.serverUrl ||
    process.env.ANDROID_SMS_GATEWAY_URL ||
    CLOUD_SMS_GATEWAY_URL
  ).trim().replace(/\/+$/, "");

  const isCloud =
    rawUrl.includes("api.sms-gate.app") ||
    rawUrl.endsWith("/3rdparty/v1") ||
    rawUrl.endsWith("/api/3rdparty/v1");

  const username = (config?.username || process.env.ANDROID_SMS_GATEWAY_USER || "").trim();
  const password = (config?.password || process.env.ANDROID_SMS_GATEWAY_PASS || "").trim();
  const defaultDialCode = (config?.defaultDialCode || "+260").trim();
  return { serverUrl: rawUrl, isCloud, username, password, defaultDialCode, simNumber: config?.simNumber };
}

function buildAuthHeader(username: string, password: string): string {
  return "Basic " + Buffer.from(`${username}:${password}`).toString("base64");
}

function resolveMessageEndpoint(serverUrl: string, isCloud: boolean): string {
  if (isCloud) {
    return serverUrl.endsWith("/message") ? serverUrl : `${serverUrl}/message`;
  }
  if (serverUrl.endsWith("/api/v1/message") || serverUrl.endsWith("/message")) {
    return serverUrl;
  }
  return serverUrl.endsWith("/api/v1") ? `${serverUrl}/message` : `${serverUrl}/api/v1/message`;
}

/**
 * Sanitize phone number to E.164 format.
 * Converts local numbers like "0963328807" to "+260963328807" using defaultDialCode.
 */
export function sanitizeAndroidSmsPhone(phone: string, defaultDialCode = "+260"): string {
  let cleaned = String(phone || "").trim().replace(/[\s\-().]/g, "");
  if (!cleaned) return "";
  if (cleaned.startsWith("00")) {
    cleaned = "+" + cleaned.slice(2);
  } else if (cleaned.startsWith("0") && !cleaned.startsWith("+")) {
    const dial = defaultDialCode.startsWith("+") ? defaultDialCode : `+${defaultDialCode}`;
    cleaned = dial + cleaned.slice(1);
  } else if (!cleaned.startsWith("+")) {
    cleaned = "+" + cleaned;
  }
  return cleaned;
}

/**
 * Check if Android SMS Gateway (Cloud or Local) is reachable and credentials are valid.
 */
export async function getAndroidSmsStatus(
  config?: AndroidSmsConfig
): Promise<AndroidSmsStatus> {
  const { serverUrl, isCloud, username, password } = resolveConfig(config);
  if (!username || !password) {
    return {
      online: false,
      mode: isCloud ? "cloud" : "local",
      message: "Enter the Username and Password shown in your SMS Gateway for Android app.",
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
      Authorization: buildAuthHeader(username, password),
    };

    const healthUrl = isCloud ? `${serverUrl}/device` : `${serverUrl}/api/v1/health`;
    let res = await fetch(healthUrl, { headers, signal: controller.signal });

    if (!res.ok && res.status === 404) {
      res = await fetch(`${serverUrl}/health`, { headers, signal: controller.signal });
    }

    clearTimeout(timeoutId);

    if (res.status === 401 || res.status === 403) {
      return {
        online: false,
        mode: isCloud ? "cloud" : "local",
        message: "Authentication failed (HTTP 401). Double-check the Username and Password from your Android SMS Gateway app.",
      };
    }

    if (!res.ok) {
      return {
        online: false,
        mode: isCloud ? "cloud" : "local",
        message: `SMS Gateway returned HTTP ${res.status}. Verify the Server URL and that the app is running.`,
      };
    }

    const data: any = await res.json().catch(() => ({}));
    const firstDevice = Array.isArray(data) ? data[0] : data;
    return {
      online: true,
      mode: isCloud ? "cloud" : "local",
      deviceName: firstDevice?.name || firstDevice?.device || firstDevice?.deviceName || (isCloud ? "Cloud-Linked Android Phone" : "Local Android Device"),
      simSlots: firstDevice?.simSlots ?? firstDevice?.sims ?? undefined,
      message: isCloud
        ? "Connected to open-source SMS Gateway Cloud Server. Your Android phone is ready to broadcast SMS."
        : "Connected to local Android SMS Gateway device.",
    };
  } catch (err: any) {
    clearTimeout(timeoutId);
    const isTimeout = err.name === "AbortError";
    return {
      online: false,
      mode: isCloud ? "cloud" : "local",
      message: isTimeout
        ? `Timed out connecting to ${serverUrl}. For Hostinger VPS, use Cloud Mode (https://api.sms-gate.app/3rdparty/v1).`
        : `Cannot reach SMS Gateway at ${serverUrl}: ${err.message}`,
    };
  }
}

/**
 * Send a single SMS via the Android SMS Gateway REST API.
 */
export async function sendAndroidSms(
  to: string,
  message: string,
  config?: AndroidSmsConfig
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const batch = await sendAndroidSmsBatch([to], message, config);
  if (batch.sent > 0) {
    return { success: true, messageId: batch.messageIds[0] || `android-sms-${Date.now()}` };
  }
  return { success: false, error: batch.errors[0] || "Failed to send SMS via Android SMS Gateway." };
}

/**
 * Broadcast an SMS to multiple phone numbers via open-source Android SMS Gateway.
 * Chunks recipients into batches of 50 to respect device & carrier limits.
 */
export async function sendAndroidSmsBatch(
  recipients: string[],
  message: string,
  config?: AndroidSmsConfig
): Promise<{ sent: number; failed: number; total: number; messageIds: string[]; errors: string[] }> {
  const { serverUrl, isCloud, username, password, defaultDialCode, simNumber } = resolveConfig(config);
  if (!username || !password) {
    return {
      sent: 0,
      failed: recipients.length,
      total: recipients.length,
      messageIds: [],
      errors: ["Missing SMS Gateway Username or Password. Configure them in Settings → Communications."],
    };
  }

  const normalized = Array.from(
    new Set(
      recipients
        .map((r) => sanitizeAndroidSmsPhone(r, defaultDialCode))
        .filter((r) => r.length >= 8),
    ),
  );

  if (normalized.length === 0) {
    return { sent: 0, failed: 0, total: 0, messageIds: [], errors: ["No valid recipient phone numbers provided."] };
  }

  const endpoint = resolveMessageEndpoint(serverUrl, isCloud);
  const CHUNK_SIZE = 50;
  let sent = 0;
  let failed = 0;
  const messageIds: string[] = [];
  const errors: string[] = [];

  for (let i = 0; i < normalized.length; i += CHUNK_SIZE) {
    const chunk = normalized.slice(i, i + CHUNK_SIZE);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);
    try {
      const payload: Record<string, any> = {
        message,
        phoneNumbers: chunk,
      };
      if (typeof simNumber === "number" && simNumber >= 1) {
        payload.simNumber = simNumber;
      }

      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: buildAuthHeader(username, password),
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!res.ok) {
        let errBody = "";
        try {
          const errJson: any = await res.json();
          errBody = errJson.message || errJson.error || JSON.stringify(errJson);
        } catch {
          errBody = await res.text().catch(() => "");
        }
        failed += chunk.length;
        errors.push(`HTTP ${res.status}: ${errBody.slice(0, 200)}`);
        continue;
      }

      const data: any = await res.json().catch(() => ({}));
      const id = String(data?.id || data?.messageId || `android-sms-${Date.now()}`);
      messageIds.push(id);
      sent += chunk.length;
      console.log(`[Android SMS Broadcast] Queued ${chunk.length} recipient(s) via ${isCloud ? "Cloud" : "Local"} gateway: id=${id}`);
    } catch (err: any) {
      clearTimeout(timeoutId);
      failed += chunk.length;
      errors.push(
        err.name === "AbortError"
          ? `Timeout reaching ${endpoint}`
          : `Connection error: ${err.message}`,
      );
    }
  }

  return { sent, failed, total: normalized.length, messageIds, errors };
}
