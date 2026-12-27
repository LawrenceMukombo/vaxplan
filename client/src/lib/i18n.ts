import { createContext, createElement, useContext, useEffect, useState, useCallback, type ReactNode } from "react";
import { translateUiPhrase } from "./i18nDictionaries";

export type SupportedLocale = "en" | "fr" | "pt" | "es" | "sw" | "ar";

export interface LocaleMeta {
  code: SupportedLocale;
  label: string;
  nativeLabel: string;
  dir: "ltr" | "rtl";
}

export const SUPPORTED_LOCALES: LocaleMeta[] = [
  { code: "en", label: "English", nativeLabel: "English", dir: "ltr" },
  { code: "fr", label: "French", nativeLabel: "Français", dir: "ltr" },
  { code: "pt", label: "Portuguese", nativeLabel: "Português", dir: "ltr" },
  { code: "es", label: "Spanish", nativeLabel: "Español", dir: "ltr" },
  { code: "sw", label: "Swahili", nativeLabel: "Kiswahili", dir: "ltr" },
  { code: "ar", label: "Arabic", nativeLabel: "العربية", dir: "rtl" },
];

const STORAGE_KEY = "vaxplan_locale";

export const MESSAGES: Record<SupportedLocale, Record<string, string>> = {
  en: {
    "app.skipToMain": "Skip to main content",
    "app.language": "Language",
    "nav.dashboard": "Dashboard",
    "nav.microplans": "Microplans",
    "nav.facilities": "Facilities",
    "nav.clients": "Client Logbook",
    "nav.stock": "Stock Ledger",
    "nav.coldChain": "Cold Chain",
    "nav.surveillance": "VPD Surveillance",
    "nav.supervision": "Supervision",
    "nav.reports": "Reports",
    "nav.settings": "Settings",
    "sync.online": "Online",
    "sync.offline": "Offline Mode",
    "sync.syncNow": "Sync Now",
    "sync.conflicts": "Sync Conflicts",
    "common.save": "Save",
    "common.cancel": "Cancel",
    "common.loading": "Loading...",
    "common.errorTitle": "Something went wrong",
    "common.reload": "Reload VaxPlan",
  },
  fr: {
    "app.skipToMain": "Aller au contenu principal",
    "app.language": "Langue",
    "nav.dashboard": "Tableau de bord",
    "nav.microplans": "Microplans",
    "nav.facilities": "Formations sanitaires",
    "nav.clients": "Registre des clients",
    "nav.stock": "Registre des stocks",
    "nav.coldChain": "Chaîne du froid",
    "nav.surveillance": "Surveillance MEV",
    "nav.supervision": "Supervision",
    "nav.reports": "Rapports",
    "nav.settings": "Paramètres",
    "sync.online": "En ligne",
    "sync.offline": "Mode hors ligne",
    "sync.syncNow": "Synchroniser",
    "sync.conflicts": "Conflits de synchronisation",
    "common.save": "Enregistrer",
    "common.cancel": "Annuler",
    "common.loading": "Chargement...",
    "common.errorTitle": "Une erreur est survenue",
    "common.reload": "Recharger VaxPlan",
  },
  pt: {
    "app.skipToMain": "Ir para o conteúdo principal",
    "app.language": "Idioma",
    "nav.dashboard": "Painel",
    "nav.microplans": "Microplanos",
    "nav.facilities": "Unidades de Saúde",
    "nav.clients": "Registo de Utentes",
    "nav.stock": "Livro de Stock",
    "nav.coldChain": "Cadeia de Frio",
    "nav.surveillance": "Vigilância de DPV",
    "nav.supervision": "Supervisão",
    "nav.reports": "Relatórios",
    "nav.settings": "Definições",
    "sync.online": "Online",
    "sync.offline": "Modo Offline",
    "sync.syncNow": "Sincronizar",
    "sync.conflicts": "Conflitos de Sincronização",
    "common.save": "Guardar",
    "common.cancel": "Cancelar",
    "common.loading": "A carregar...",
    "common.errorTitle": "Algo correu mal",
    "common.reload": "Recarregar VaxPlan",
  },
  es: {
    "app.skipToMain": "Ir al contenido principal",
    "app.language": "Idioma",
    "nav.dashboard": "Panel",
    "nav.microplans": "Microplanes",
    "nav.facilities": "Establecimientos",
    "nav.clients": "Registro de Clientes",
    "nav.stock": "Libro de Inventario",
    "nav.coldChain": "Cadena de Frío",
    "nav.surveillance": "Vigilancia EPV",
    "nav.supervision": "Supervisión",
    "nav.reports": "Informes",
    "nav.settings": "Configuración",
    "sync.online": "En línea",
    "sync.offline": "Modo sin conexión",
    "sync.syncNow": "Sincronizar",
    "sync.conflicts": "Conflictos de sincronización",
    "common.save": "Guardar",
    "common.cancel": "Cancelar",
    "common.loading": "Cargando...",
    "common.errorTitle": "Algo salió mal",
    "common.reload": "Recargar VaxPlan",
  },
  sw: {
    "app.skipToMain": "Nenda moja kwa moja kwenye maudhui",
    "app.language": "Lugha",
    "nav.dashboard": "Dashibodi",
    "nav.microplans": "Mipango Midogo",
    "nav.facilities": "Vituo vya Afya",
    "nav.clients": "Daftari la Wateja",
    "nav.stock": "Leja ya Chanjo",
    "nav.coldChain": "Mnyororo Baridi",
    "nav.surveillance": "Ufuatiliaji wa Magonjwa",
    "nav.supervision": "Usimamizi",
    "nav.reports": "Ripoti",
    "nav.settings": "Mipangilio",
    "sync.online": "Mtandaoni",
    "sync.offline": "Nje ya Mtandao",
    "sync.syncNow": "Sawazisha Sasa",
    "sync.conflicts": "Migogoro ya Usawazishaji",
    "common.save": "Hifadhi",
    "common.cancel": "Ghairi",
    "common.loading": "Inapakia...",
    "common.errorTitle": "Hitilafu imetokea",
    "common.reload": "Pakia upya VaxPlan",
  },
  ar: {
    "app.skipToMain": "الانتقال إلى المحتوى الرئيسي",
    "app.language": "اللغة",
    "nav.dashboard": "لوحة التحكم",
    "nav.microplans": "الخطط المصغرة",
    "nav.facilities": "المرافق الصحية",
    "nav.clients": "سجل المستفيدين",
    "nav.stock": "سجل المخزون",
    "nav.coldChain": "سلسلة التبريد",
    "nav.surveillance": "الترصد الوبائي",
    "nav.supervision": "الإشراف الداعم",
    "nav.reports": "التقارير",
    "nav.settings": "الإعدادات",
    "sync.online": "متصل",
    "sync.offline": "وضع عدم الاتصال",
    "sync.syncNow": "مزامنة الآن",
    "sync.conflicts": "تعارضات المزامنة",
    "common.save": "حفظ",
    "common.cancel": "إلغاء",
    "common.loading": "جارٍ التحميل...",
    "common.errorTitle": "حدث خطأ غير متوقع",
    "common.reload": "إعادة تحميل VaxPlan",
  },
};

export function getLocaleDir(locale: SupportedLocale): "ltr" | "rtl" {
  return SUPPORTED_LOCALES.find((l) => l.code === locale)?.dir ?? "ltr";
}

export function translate(locale: SupportedLocale, key: string, fallback?: string): string {
  return MESSAGES[locale]?.[key] ?? MESSAGES.en[key] ?? fallback ?? key;
}

export function translatePhrase(text: string, locale: SupportedLocale): string {
  return translateUiPhrase(text, locale);
}

export function formatLocalizedNumber(value: number, locale: SupportedLocale = "en"): string {
  try {
    return new Intl.NumberFormat(locale).format(value);
  } catch {
    return String(value);
  }
}

export function formatLocalizedDate(
  value: Date | string | number,
  locale: SupportedLocale = "en",
  options: Intl.DateTimeFormatOptions = { year: "numeric", month: "short", day: "numeric" },
): string {
  try {
    const d = value instanceof Date ? value : new Date(value);
    if (isNaN(d.getTime())) return String(value);
    return new Intl.DateTimeFormat(locale, options).format(d);
  } catch {
    return String(value);
  }
}

export function formatLocalizedCurrency(
  amount: number,
  currencyCode: string,
  locale: SupportedLocale = "en",
): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: currencyCode || "USD",
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currencyCode} ${amount.toFixed(2)}`;
  }
}

function resolveInitialLocale(): SupportedLocale {
  if (typeof window === "undefined") return "en";
  try {
    const stored = localStorage.getItem(STORAGE_KEY) as SupportedLocale | null;
    if (stored && SUPPORTED_LOCALES.some((l) => l.code === stored)) return stored;
    const navLang = (navigator.language || "en").slice(0, 2).toLowerCase() as SupportedLocale;
    if (SUPPORTED_LOCALES.some((l) => l.code === navLang)) return navLang;
  } catch {
    /* ignore storage failures */
  }
  return "en";
}

interface I18nContextValue {
  locale: SupportedLocale;
  dir: "ltr" | "rtl";
  setLocale: (next: SupportedLocale) => void;
  t: (key: string, fallback?: string) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: "en",
  dir: "ltr",
  setLocale: () => {},
  t: (key, fallback) => translate("en", key, fallback),
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<SupportedLocale>(resolveInitialLocale);
  const dir = getLocaleDir(locale);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale;
      document.documentElement.dir = dir;
    }
  }, [locale, dir]);

  const setLocale = useCallback((next: SupportedLocale) => {
    setLocaleState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
  }, []);

  const t = useCallback((key: string, fallback?: string) => translate(locale, key, fallback), [locale]);

  return createElement(I18nContext.Provider, { value: { locale, dir, setLocale, t } }, children);
}

export function useI18n() {
  return useContext(I18nContext);
}
