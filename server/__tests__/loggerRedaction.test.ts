import { describe, it, expect } from "vitest";
import { redactSensitiveFields } from "../logger";

describe("redactSensitiveFields", () => {
  it("redacts PII, PHI, and credential fields recursively", () => {
    const input = {
      ok: true,
      user: {
        id: "u-1",
        email: "nurse@health.gov",
        passwordHash: "$2a$12$secret",
        nrc: "123456/78/1",
      },
      clients: [
        {
          id: "c-1",
          name: "Child A",
          dateOfBirth: "2024-01-15",
          contactPhone: "+260977000000",
          parentName: "Mother A",
          contraindications: ["anaphylaxis"],
        },
      ],
    };

    const redacted = redactSensitiveFields(input);
    expect(redacted.ok).toBe(true);
    expect(redacted.user.id).toBe("u-1");
    expect(redacted.user.email).toBe("[REDACTED]");
    expect(redacted.user.passwordHash).toBe("[REDACTED]");
    expect(redacted.user.nrc).toBe("[REDACTED]");
    expect(redacted.clients[0].dateOfBirth).toBe("[REDACTED]");
    expect(redacted.clients[0].contactPhone).toBe("[REDACTED]");
    expect(redacted.clients[0].parentName).toBe("[REDACTED]");
    expect(redacted.clients[0].contraindications).toBe("[REDACTED]");
  });

  it("handles primitives, null, and undefined safely", () => {
    expect(redactSensitiveFields(null)).toBeNull();
    expect(redactSensitiveFields(undefined)).toBeUndefined();
    expect(redactSensitiveFields("hello")).toBe("hello");
    expect(redactSensitiveFields(42)).toBe(42);
  });
});
