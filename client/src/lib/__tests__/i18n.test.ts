import { describe, it, expect } from "vitest";
import {
  SUPPORTED_LOCALES,
  getLocaleDir,
  translate,
  translatePhrase,
  formatLocalizedNumber,
  formatLocalizedDate,
  formatLocalizedCurrency,
} from "../i18n";

describe("i18n & RTL foundation", () => {
  it("supports all 6 global EPI languages with Arabic marked RTL", () => {
    const codes = SUPPORTED_LOCALES.map((l) => l.code);
    expect(codes).toEqual(["en", "fr", "pt", "es", "sw", "ar"]);
    expect(getLocaleDir("ar")).toBe("rtl");
    expect(getLocaleDir("en")).toBe("ltr");
    expect(getLocaleDir("fr")).toBe("ltr");
  });

  it("translates known keys and falls back to English or fallback string", () => {
    expect(translate("fr", "nav.coldChain")).toBe("Chaîne du froid");
    expect(translate("ar", "sync.offline")).toBe("وضع عدم الاتصال");
    expect(translate("sw", "nav.facilities")).toBe("Vituo vya Afya");
    expect(translate("es", "nonexistent.key", "Default Label")).toBe("Default Label");
  });

  it("formats numbers, dates, and currency safely via Intl", () => {
    expect(formatLocalizedNumber(12500, "en")).toContain("12");
    expect(formatLocalizedDate("2026-09-15T00:00:00Z", "en")).toContain("2026");
    expect(formatLocalizedCurrency(45.5, "USD", "en")).toContain("45.50");
  });

  it("translates full-app WHO EPI UI phrases and preserves proper nouns & vaccine codes", () => {
    expect(translatePhrase("Dashboard", "fr")).toBe("Tableau de bord");
    expect(translatePhrase("Health Facility", "pt")).toBe("Unidade de Saúde");
    expect(translatePhrase("Suspect Vaccine", "es")).toBe("Vacuna Sospechosa");
    expect(translatePhrase("Zero-Dose Villages", "sw")).toBe("Vijiji vya Dozi Sifuri");
    expect(translatePhrase("Administration", "ar")).toBe("الإدارة");
    expect(translatePhrase("Active country: Zambia", "fr")).toBe("Pays actif : Zambia");
    // Proper nouns & vaccine codes stay intact
    expect(translatePhrase("Mikula Health Post", "fr")).toBe("Mikula Health Post");
    expect(translatePhrase("Penta3", "ar")).toBe("Penta3");
  });
});
