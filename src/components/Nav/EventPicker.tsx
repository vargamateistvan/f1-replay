import { useEffect, useId, useRef, useState } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import type { Meeting, Session } from "@/api/types";
import { TOUR_TARGET } from "@/components/AppTour/targets";
import { ErrorMessage } from "@/components/ErrorMessage";
import { YEARS } from "@/constants";
import { trackEvent } from "@/lib/analytics";
import {
  PICKER_CHEVRON,
  PICKER_FIELD_LABEL,
  PICKER_SELECT,
} from "./pickerStyles";

type Props = {
  year: number;
  meetingKey: number | null;
  sessionKey: number | null;
  selectedMeeting: Meeting | undefined;
  countryFlagUrl: string | null;
  sessionLabel: string | null;
  live: boolean;
  meetings: Meeting[];
  sessions: Session[];
  meetingsPending: boolean;
  sessionsPending: boolean;
  meetingsFailed: boolean;
  sessionsFailed: boolean;
  isSelectingLatest: boolean;
  onYear: (year: number) => void;
  onMeeting: (raw: string) => void;
  onSession: (raw: string) => void;
  onLatest: () => void;
};

function shortMeetingName(name: string): string {
  return name.replace(/\bGrand Prix\b/i, "GP");
}

/**
 * Year / event / session picker that lives in the red top bar: the current
 * event is the trigger, the selects open in a popover underneath.
 */
export function EventPicker({
  year,
  meetingKey,
  sessionKey,
  selectedMeeting,
  countryFlagUrl,
  sessionLabel,
  live,
  meetings,
  sessions,
  meetingsPending,
  sessionsPending,
  meetingsFailed,
  sessionsFailed,
  isSelectingLatest,
  onYear,
  onMeeting,
  onSession,
  onLatest,
}: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    }
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggle() {
    const next = !open;
    if (next) trackEvent("nav_event_picker_opened");
    setOpen(next);
  }

  return (
    <div
      ref={rootRef}
      data-tour={TOUR_TARGET.sessionPicker}
      className="relative min-w-0 flex items-center"
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label="Choose event and session"
        title="Choose event and session"
        className={`group min-w-0 h-7 flex items-center gap-2 md:gap-1 xl:gap-2 pl-2 pr-1 rounded-sm border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
          open
            ? "bg-black/15 border-white/25"
            : "bg-black/[0.06] border-white/10 hover:bg-black/15 hover:border-white/25"
        }`}
      >
        {live && (
          <span className="flex items-center gap-1 bg-white text-f1red text-tiny font-black uppercase tracking-widest px-1.5 md:px-1 xl:px-1.5 py-0.5 rounded-sm shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-f1red md:hidden xl:block" />
            Live
          </span>
        )}
        {selectedMeeting ? (
          <>
            {countryFlagUrl && (
              <img
                src={countryFlagUrl}
                alt=""
                className="h-3.5 w-5 object-cover rounded-sm border border-white/30 shrink-0 md:hidden xl:block"
                loading="lazy"
                referrerPolicy="no-referrer"
              />
            )}
            {/* Stack the event and session where the top bar has limited room. */}
            <span className="sm:hidden md:flex xl:hidden min-w-0 flex flex-col items-start leading-none gap-0.5">
              <span className="max-w-full text-white text-caption font-bold uppercase tracking-wide truncate">
                {shortMeetingName(selectedMeeting.meeting_name)}
              </span>
              {sessionLabel && (
                <span className="max-w-full text-white/70 text-micro font-bold uppercase tracking-widest truncate">
                  {sessionLabel}
                </span>
              )}
            </span>
            <span className="hidden sm:inline md:hidden xl:inline min-w-0 text-white text-small font-bold uppercase tracking-wide truncate sm:max-w-[160px] xl:max-w-[240px]">
              {selectedMeeting.meeting_name}
            </span>
            <span className="hidden sm:inline md:hidden xl:inline text-white/70 text-small font-bold uppercase tracking-widest shrink-0">
              {selectedMeeting.year}
            </span>
            {sessionLabel && (
              <span className="hidden sm:inline md:hidden xl:inline min-w-0 truncate text-white/70 text-small font-bold uppercase tracking-widest">
                · {sessionLabel}
              </span>
            )}
            {selectedMeeting.is_cancelled && (
              <span className="bg-f1red text-white text-tiny font-bold uppercase tracking-widest px-1.5 py-0.5 rounded-sm shrink-0">
                Cancelled
              </span>
            )}
          </>
        ) : (
          <span className="text-white/80 text-caption sm:text-small font-bold tracking-widest uppercase truncate">
            Select session
          </span>
        )}
        <span className="ml-0.5 h-5 w-5 shrink-0 flex items-center justify-center rounded-sm bg-white/[0.07] transition-colors group-hover:bg-white/15">
          <ChevronDown
            aria-hidden="true"
            className={`h-3.5 w-3.5 text-white/75 transition-transform group-hover:text-white ${
              open ? "rotate-180" : ""
            }`}
          />
        </span>
      </button>

      <button
        type="button"
        onClick={() => {
          onLatest();
          setOpen(false);
        }}
        disabled={isSelectingLatest}
        title="Jump to the latest event and session"
        className="ml-1.5 h-7 px-2 shrink-0 rounded-sm border border-white/10 bg-black/[0.06] text-white/80 text-tiny font-black uppercase tracking-widest transition-colors hover:bg-black/15 hover:border-white/25 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-40 disabled:cursor-not-allowed"
      >
        Latest
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Event and session"
          className="z-popover flex max-h-[calc(100dvh-4rem)] flex-col gap-3 overflow-y-auto rounded-sm border border-panel border-t-2 border-t-f1red bg-surface p-3 shadow-2xl max-sm:fixed max-sm:inset-x-3 max-sm:top-[calc(env(safe-area-inset-top)+2.5rem)] sm:absolute sm:right-0 md:right-auto md:left-0 sm:top-full sm:mt-1.5 sm:w-[24rem]"
        >
          <div className="flex items-center gap-3 border-b border-panel pb-3">
            {countryFlagUrl ? (
              <img
                src={countryFlagUrl}
                alt=""
                className="h-8 w-11 shrink-0 rounded-sm border border-panel object-cover"
                loading="lazy"
                referrerPolicy="no-referrer"
              />
            ) : (
              <span className="flex h-8 w-11 shrink-0 items-center justify-center rounded-sm border border-panel bg-track">
                <CalendarDays
                  aria-hidden="true"
                  className="h-4 w-4 text-muted"
                />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <span className="block text-micro font-bold uppercase tracking-spaced text-muted">
                Replay selection
              </span>
              <span className="block truncate text-small font-black uppercase tracking-wide text-fg">
                {selectedMeeting?.meeting_name ?? "Choose a Grand Prix"}
              </span>
              <span className="block truncate text-tiny font-medium text-muted">
                {selectedMeeting
                  ? [
                      selectedMeeting.country_name,
                      selectedMeeting.circuit_short_name ??
                        selectedMeeting.location,
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : "Choose a season, event and session"}
              </span>
            </div>
            {live && (
              <span className="flex shrink-0 items-center gap-1.5 border border-f1red/40 bg-f1red/10 px-2 py-1 text-tiny font-black uppercase tracking-widest text-f1red">
                <span className="h-1.5 w-1.5 rounded-full bg-f1red" />
                Live
              </span>
            )}
            {!live && selectedMeeting?.is_cancelled && (
              <span className="shrink-0 border border-red-line bg-red-tint px-2 py-1 text-tiny font-black uppercase tracking-widest text-red-fg">
                Cancelled
              </span>
            )}
          </div>

          <div className="flex items-end gap-2">
            <label className="flex flex-col gap-1.5 shrink-0">
              <span className="flex items-center gap-1.5">
                <span className="flex h-4 w-4 items-center justify-center bg-panel text-micro font-black text-muted">
                  01
                </span>
                <span className={PICKER_FIELD_LABEL}>Season</span>
              </span>
              <span className="relative inline-block">
                <select
                  aria-label="Season year"
                  value={year}
                  onChange={(e) => onYear(Number(e.target.value))}
                  className={`${PICKER_SELECT} h-7 w-[5.25rem]`}
                >
                  {YEARS.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <ChevronDown aria-hidden="true" className={PICKER_CHEVRON} />
              </span>
            </label>

            {(meetingsPending || sessionsPending) && (
              <span className="mb-2 text-muted text-tiny">Loading events…</span>
            )}
          </div>

          <label className="flex min-w-0 flex-col gap-1.5">
            <span className="flex items-center gap-1.5">
              <span className="flex h-4 w-4 items-center justify-center bg-panel text-micro font-black text-muted">
                02
              </span>
              <span className={PICKER_FIELD_LABEL}>Event</span>
            </span>
            {meetingsFailed ? (
              <ErrorMessage message="Failed to load events" compact />
            ) : (
              <span className="relative min-w-0">
                <select
                  aria-label="Event"
                  value={meetingKey ?? ""}
                  onChange={(e) => onMeeting(e.target.value)}
                  disabled={meetingsPending}
                  className={`${PICKER_SELECT} h-9 max-sm:h-9`}
                >
                  <option value="">— event —</option>
                  {meetings.map((m) => (
                    <option key={m.meeting_key} value={m.meeting_key}>
                      {m.location} — {m.meeting_name}
                    </option>
                  ))}
                </select>
                <ChevronDown aria-hidden="true" className={PICKER_CHEVRON} />
              </span>
            )}
          </label>

          <label className="flex min-w-0 flex-col gap-1.5">
            <span className="flex items-center gap-1.5">
              <span className="flex h-4 w-4 items-center justify-center bg-panel text-micro font-black text-muted">
                03
              </span>
              <span className={PICKER_FIELD_LABEL}>Session</span>
            </span>
            {sessionsFailed ? (
              <ErrorMessage message="Failed to load sessions" compact />
            ) : (
              <span className="relative min-w-0">
                <select
                  aria-label="Session"
                  value={sessionKey ?? ""}
                  onChange={(e) => {
                    onSession(e.target.value);
                    if (e.target.value !== "") setOpen(false);
                  }}
                  disabled={sessionsPending || !meetingKey}
                  className={`${PICKER_SELECT} h-9 max-sm:h-9`}
                >
                  <option value="">— session —</option>
                  {sessions.map((s) => (
                    <option key={s.session_key} value={s.session_key}>
                      {s.session_name}
                    </option>
                  ))}
                </select>
                <ChevronDown aria-hidden="true" className={PICKER_CHEVRON} />
              </span>
            )}
          </label>
        </div>
      )}
    </div>
  );
}
