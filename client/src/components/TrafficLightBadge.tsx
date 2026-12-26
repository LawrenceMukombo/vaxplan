import { cn } from "@/lib/utils";

export type TrafficLightMode = "standard" | "dqa_accuracy" | "dropout";

export function getTrafficLightClass(
  value: number,
  mode: TrafficLightMode = "standard",
): { bg: string; text: string; border: string; dot: string; label: string } {
  const n = Number(value) || 0;

  if (mode === "dqa_accuracy") {
    if (n >= 95 && n <= 105) {
      return {
        bg: "bg-emerald-500/15 dark:bg-emerald-500/20",
        text: "text-emerald-700 dark:text-emerald-300",
        border: "border-emerald-500/30",
        dot: "bg-emerald-500",
        label: "Accurate",
      };
    }
    if ((n >= 85 && n < 95) || (n > 105 && n <= 115)) {
      return {
        bg: "bg-amber-500/15 dark:bg-amber-500/20",
        text: "text-amber-700 dark:text-amber-300",
        border: "border-amber-500/30",
        dot: "bg-amber-500",
        label: "Moderate Drift",
      };
    }
    return {
      bg: "bg-red-500/15 dark:bg-red-500/20",
      text: "text-red-700 dark:text-red-300",
      border: "border-red-500/30",
      dot: "bg-red-500",
      label: "Data Discrepancy",
    };
  }

  if (mode === "dropout") {
    if (n < 10) {
      return {
        bg: "bg-emerald-500/15 dark:bg-emerald-500/20",
        text: "text-emerald-700 dark:text-emerald-300",
        border: "border-emerald-500/30",
        dot: "bg-emerald-500",
        label: "Low Dropout",
      };
    }
    if (n <= 15) {
      return {
        bg: "bg-amber-500/15 dark:bg-amber-500/20",
        text: "text-amber-700 dark:text-amber-300",
        border: "border-amber-500/30",
        dot: "bg-amber-500",
        label: "Moderate Dropout",
      };
    }
    return {
      bg: "bg-red-500/15 dark:bg-red-500/20",
      text: "text-red-700 dark:text-red-300",
      border: "border-red-500/30",
      dot: "bg-red-500",
      label: "High Dropout",
    };
  }

  // Standard WHO traffic light (>=80% Green, 60-79% Amber, <60% Red)
  if (n >= 80) {
    return {
      bg: "bg-emerald-500/15 dark:bg-emerald-500/20",
      text: "text-emerald-700 dark:text-emerald-300",
      border: "border-emerald-500/30",
      dot: "bg-emerald-500",
      label: "On Track",
    };
  }
  if (n >= 60) {
    return {
      bg: "bg-amber-500/15 dark:bg-amber-500/20",
      text: "text-amber-700 dark:text-amber-300",
      border: "border-amber-500/30",
      dot: "bg-amber-500",
      label: "Watchlist",
    };
  }
  return {
    bg: "bg-red-500/15 dark:bg-red-500/20",
    text: "text-red-700 dark:text-red-300",
    border: "border-red-500/30",
    dot: "bg-red-500",
    label: "Critical",
  };
}

interface TrafficLightBadgeProps {
  value: number;
  suffix?: string;
  mode?: TrafficLightMode;
  showDot?: boolean;
  decimals?: number;
  className?: string;
}

export function TrafficLightBadge({
  value,
  suffix = "%",
  mode = "standard",
  showDot = true,
  decimals = 0,
  className,
}: TrafficLightBadgeProps) {
  const n = Number(value);
  const safeVal = Number.isFinite(n) ? n : 0;
  const style = getTrafficLightClass(safeVal, mode);

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-semibold font-mono tabular-nums whitespace-nowrap",
        style.bg,
        style.text,
        style.border,
        className,
      )}
      title={`${safeVal.toFixed(decimals)}${suffix} — ${style.label}`}
    >
      {showDot && <span className={cn("h-1.5 w-1.5 rounded-full shrink-0", style.dot)} aria-hidden="true" />}
      {safeVal.toFixed(decimals)}{suffix}
    </span>
  );
}
