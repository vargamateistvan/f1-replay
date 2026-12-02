interface Props {
  readonly title: string;
  readonly description: string;
}

/** Empty/waiting card shared by the driver tracker tabs. */
export function TrackerEmptyState({ title, description }: Props) {
  return (
    <div className="p-3 sm:p-4">
      <div className="rounded-sm border border-panel bg-track px-3 py-3 sm:px-4">
        <div className="text-caption font-black uppercase tracking-caps text-fg">
          {title}
        </div>
        <div className="mt-1 text-xs text-muted">{description}</div>
      </div>
    </div>
  );
}
