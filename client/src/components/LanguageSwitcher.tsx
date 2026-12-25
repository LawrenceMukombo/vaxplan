import { Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SUPPORTED_LOCALES, useI18n } from "@/lib/i18n";

export function LanguageSwitcher() {
  const { locale, setLocale, t } = useI18n();
  const current = SUPPORTED_LOCALES.find((l) => l.code === locale) ?? SUPPORTED_LOCALES[0];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="h-9 px-2 gap-1.5 text-xs font-medium"
          aria-label={`${t("app.language")}: ${current.nativeLabel}`}
          title={`${t("app.language")}: ${current.nativeLabel}`}
          data-testid="button-language-switcher"
        >
          <Globe className="h-4 w-4" aria-hidden="true" />
          <span className="uppercase">{current.code}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {SUPPORTED_LOCALES.map((item) => (
          <DropdownMenuItem
            key={item.code}
            onClick={() => setLocale(item.code)}
            className={item.code === locale ? "font-semibold bg-accent" : ""}
            data-testid={`lang-option-${item.code}`}
          >
            <span className="flex-1">{item.nativeLabel}</span>
            <span className="text-xs text-muted-foreground ms-2 uppercase">
              {item.code}{item.dir === "rtl" ? " · RTL" : ""}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
