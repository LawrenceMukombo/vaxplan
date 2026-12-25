const SENSITIVE_KEYS = new Set([
  "password",
  "passwordhash",
  "currentpassword",
  "newpassword",
  "token",
  "tokenhash",
  "devicetoken",
  "secret",
  "sessionsecret",
  "apikey",
  "authorization",
  "cookie",
  "nrc",
  "contactphone",
  "phone",
  "email",
  "dateofbirth",
  "dob",
  "parentname",
  "contraindications",
  "refusalreason",
]);

export function redactSensitiveFields<T>(value: T, depth = 0): T {
  if (depth > 6 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveFields(item, depth + 1)) as unknown as T;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactSensitiveFields(v, depth + 1);
      }
    }
    return out as T;
  }
  return value;
}

export function log(
  message: string,
  source = "express",
  meta?: Record<string, unknown>,
  level: "info" | "warn" | "error" = "info",
) {
  if (process.env.NODE_ENV === "production") {
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      source,
      message,
      ...(meta ? redactSensitiveFields(meta) : {}),
    };
    const serialized = JSON.stringify(entry);
    if (level === "error") console.error(serialized);
    else if (level === "warn") console.warn(serialized);
    else console.log(serialized);
    return;
  }

  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  const suffix = meta ? ` ${JSON.stringify(redactSensitiveFields(meta))}` : "";
  if (level === "error") console.error(`${formattedTime} [${source}] ${message}${suffix}`);
  else if (level === "warn") console.warn(`${formattedTime} [${source}] ${message}${suffix}`);
  else console.log(`${formattedTime} [${source}] ${message}${suffix}`);
}
