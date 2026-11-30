import { X } from "lucide-react";
import { useSettings } from "@/stores/settings";

export function WidgetCloseButton({
  setting,
  label,
}: {
  setting: "mapShowClock" | "mapShowWeather" | "mapShowPitNowWidget";
  label: string;
}) {
  const setSetting = useSettings((s) => s.setSetting);
  return (
    <button
      type="button"
      onClick={() => setSetting(setting, false)}
      className="pointer-events-auto flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border border-panel text-muted transition-colors hover:border-line hover:text-fg"
      aria-label={`Close ${label}`}
      title={`Close ${label}`}
    >
      <X size={12} strokeWidth={2.5} aria-hidden="true" />
    </button>
  );
}
