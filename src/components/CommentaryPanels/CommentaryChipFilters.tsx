import { Chip } from "@/components/UI";

export type CommentaryChipTone =
  | "blue"
  | "orange"
  | "red"
  | "green"
  | "purple"
  | "teal"
  | "yellow"
  | "neutral";

type FilterItem<T extends string> = Readonly<{
  key: T;
  label: string;
  tone: CommentaryChipTone;
}>;

/** Wrap of counted filter chips used in catch-up, driver-event and race-control hover dialogs. */
export function CommentaryChipFilters<T extends string>({
  ariaLabel,
  items,
  active,
  onToggle,
  className = "",
}: {
  ariaLabel: string;
  items: readonly FilterItem<T>[];
  active: ReadonlySet<T>;
  onToggle: (key: T) => void;
  className?: string;
}) {
  if (items.length === 0) return null;
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`flex flex-wrap gap-1.5 ${className}`}
    >
      {items.map((item) => (
        <Chip
          key={item.key}
          label={item.label}
          tone={item.tone}
          active={active.has(item.key)}
          onToggle={() => onToggle(item.key)}
        />
      ))}
    </div>
  );
}