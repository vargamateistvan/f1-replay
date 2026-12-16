# F1 Replay — Agent Documentation

> Last updated: 2026-12-11
> The single source of truth for agents. Provides concise, agent-readable architecture notes, conventions, and guardrails. `docs/` holds mostly historical plans — see Section 12 before trusting one.

---

## 0. Quick Lookup — "where do I change X?"

| Task                                              | Start here                                                                                   |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Add/modify an OpenF1 call                         | `api/types.ts` → `api/endpoints.ts` → a hook in `hooks/useSession.ts` (never call `api.*` from a component) |
| Tune a number (speed, poll rate, size, timeout)   | `src/constants.ts` (grep the name; every magic number lives here)                            |
| Colour, fonts, font size, letter-spacing, z-index | `src/designTokens.ts` (Tailwind tokens + light/dark values; Section 8 Styling)               |
| A button                                          | `components/Button` (`buttonClass()` for links, `<Button>`, `FOCUS_RING`)                    |
| Timing hover / pinned dialogs                     | `components/LiveTiming/TimingHistoryPopover.tsx`, `stores/timingHistory.ts`; shared single-dialog coordination also gates race-control history |
| Shared UI library / Storybook                     | `components/UI/index.ts`: reusable primitives; `UI/SettingsPrimitives.tsx` owns settings controls. `.storybook/` discovers co-located stories throughout `components/`, including racing displays, weather and podiums; preview settings stay in memory and follow theme/units toolbars. `.storybook/fixtures.ts` holds synthetic driver data. `yarn storybook` / `yarn build-storybook` |

| Add a user setting                                | `stores/settings.ts` (`AppSettings`, defaults, `migrateSettings`) + `components/SettingsModal` |
| Settings import / export                         | `stores/settings.ts` (`exportSettings`, `parseSettingsImport`), `components/SettingsModal/SettingsTransfer.tsx`: validated versioned JSON, preference-only atomic merge; excludes onboarding and modal state |
| Device push notifications                        | `lib/webPush.ts`, `hooks/usePushNotifications.ts`, `components/SettingsModal/PushNotificationsSettings.tsx`, `public/sw.js`, `proxy/src/notifications.ts`, `proxy/src/pushDiscovery.ts`, `proxy/src/pushDelivery.ts`, `proxy/src/pushEvents.ts`; automatic alerts configured on, require migration and queue provisioning before deployment; setup and limitations in `proxy/README.md` |
| Main replay page layout / wiring                  | `pages/RaceWeekend.tsx` (very large — grep, don't read whole)                                 |
| Playback, seek, speed                             | `timeline/clock.ts` (`useTimeline`), `components/PlaybackBar`                                |
| Car positions on the map                          | `hooks/useLocationChunks.ts` → `timeline/interpolate.ts` → `components/TrackMap`             |
| Track outline / circuit geometry                  | `data/circuitGeometry.ts` (+ `circuit-geometry/<circuitKey>-<year>.json`), `hooks/useCircuitGeometry.ts`, `hooks/useTrackMap.ts` |
| 3D map                                            | `components/TrackMap3D/`, `utils/georef.ts`, `docs/TRACK_MAP_3D.md`                          |
| Ring view                                         | `components/TrackRing/`, `utils/lapProgress.ts`, `docs/RING_VIEW.md`                         |
| 2D / ring weather effects                        | `components/TrackMap/layers/RainLayer.tsx`, `mapWeatherEffectsEnabled` in `stores/settings.ts`; toggle in map quick settings and Track Map settings |
| Map quick settings                               | `components/TrackMap/overlays/QuickTrackSettings.tsx`: single gear button in all map toolbars opens common and view-specific persisted toggles, including 2D corner kerbs (off by default); All track settings opens the full dialog |
| Arrange map widgets                              | `components/TrackMap/overlays/MapWidgetLayout.tsx` / `useMapWidgetLayout.ts`: directly draggable widgets with pointer/touch and arrow-key movement, a grid shown during drags with snapped positions, per-view and desktop/phone local layouts, toolbar reset; 3D widgets stay clear of Mapbox attribution. Pit now, track weather and track time have close buttons that turn off their settings; restore them through map quick settings |
| Map weather widget history                       | `components/TrackMap/overlays/InfoPanels.tsx` map `WeatherPanel`: header toggle reveals compact sparkline tiles (`components/Weather/WeatherWidgetHistory.tsx`, rows in `utils/weatherHistory.ts`); Commentary's Weather tab uses `WeatherSessionCharts.tsx` |
| Tracker tab quick settings                       | On phones, `QuickTrackSettings` sits beside the race-control ticker inside the Timing tab and controls timing columns for the current viewport; one Sectors switch toggles S1/S2/S3 together, matching full settings. Map quick settings stay in the map toolbar. All timing settings opens the full dialog |
| Pit rejoin / pit window (all map views)           | `utils/pitRejoin.ts`, `components/TrackRing/pitWindow.ts`, `components/TrackMap/usePitWindow.ts` (2D + 3D), colours `PIT_WINDOW_COLOR` / `PIT_MARKER_COLOR`; independent `mapShowPitRejoin` projection and `mapShowPitNowWidget` summary settings |
| FIA stewards map banner                          | `utils/fiaStewards.ts`, `utils/mapStatusNotification.ts`, `components/TrackMap/statusBadges.ts`, `public/fia-logo.png`; `mapShowFiaStewards` + `FIA_STEWARDS_NOTIFICATION_MS` (× playback speed) |
| Toasts / catch-up                                 | `timeline/events.ts`, `hooks/useEventToasts.ts`, `hooks/useCatchupSummary.ts`                |
| Race control / flags                              | `timeline/raceControl.ts`, `utils/raceControlFlags.ts`; the tracker places the latest-message ticker in a bar above each map view (and beside Timing quick settings on phones) |
| Start lights / standing restarts                  | `timeline/startLights.ts` (`activeLightsOut`), `utils/standingRestart.ts`, `hooks/useStandingRestarts.ts`; 1x windows in `timeline/clock.ts` |
| Side-panel feeds (RC, radio, pits, passes…)       | `components/CommentaryPanels/` (tabs: `rc` `radio` `pits` `passes` `moments` `chapters` `weather`) |
| Live sessions                                     | `utils/live.ts`, polling in `hooks/useSession.ts`, MQTT push in `hooks/useOpenF1LiveMqtt.ts`, shared event history in `hooks/useLiveHistory.ts` and `proxy/src/liveHistoryCollector.ts` |
| Laps / Gap charts (tracker tabs `chart` / `gap`)  | `components/LapChart`, `components/GapChart`, shared `components/RaceChart`                  |
| Tyre degradation / race pace                      | `utils/racePace.ts` (clean laps, per-stint fit), `components/TyreDeg` (tracker tab `deg`)    |
| Undercut / overcut                                | `utils/undercut.ts` (`detectPitBattles`), shown in `PitFeed` rows + `undercut` toast         |
| Season schedule / calendar                        | `pages/Schedule.tsx` (`/schedule`), `utils/schedule.ts` (`buildSeasonSchedule`), `useSeasonSessions` in `hooks/useSession.ts`; per-card track outline + facts in `components/CircuitSummary` (`utils/circuitInfo.ts`); completed sessions' Result button or `?result=<session_key>&year=<year>` opens `FinalClassificationDialog` |
| Schedule calendar / world map                    | `pages/Schedule.tsx` (`?layout=calendar`) for the month-column race calendar; `components/ScheduleMap` (`?layout=map&round=<meeting_key>`, lazy chunk), `utils/worldMap.ts` (projection, camera, clustering), `data/circuitLocations.ts` (from georef origins), `data/worldLand.ts` (`scripts/bake-world-map.mjs`); tuning in `SCHEDULE_MAP_*` constants. Cards/Map/Calendar and Your time/Track time selections persist as `scheduleViewMode` / `scheduleTimeMode` in settings; explicit `layout` / `time` links override the saved preferences |
| Session highlight videos                          | `scripts/fetch-highlights.mjs` → `data/session-highlights.json` (`utils/highlights.ts` title matching), `data/sessionHighlights.ts`, `components/HighlightsDialog` (opened from `pages/Schedule.tsx` session rows), `lib/youtubePlayer.ts`, `.github/workflows/update-highlights.yml`. FOM blocks most embeds, so the dialog's thumbnail + YouTube link fallback is the common path |
| Standings / profiles                              | `hooks/useStandings.ts`, `utils/standings.ts`, `utils/championship.ts`, `pages/Standings.tsx` (top three in `components/StandingsPodium`, title banner in `components/TitleOutlook`) |
| Telemetry comparison                              | `pages/Telemetry.tsx`, `hooks/useTelemetryLapPlayback.ts`, `Telemetry` (`TelemetryLapPlaybackBar.tsx`), `components/TelemetryChart` (`DriverActionChart` state strip), `components/CornerAnalysis`, `utils/telemetry.ts`, `utils/driverAction.ts` |
| Landing page (logo click)                         | `pages/Home.tsx` (`/home` = `HOME_PATH` in `utils/url.ts`): feature cards for every page, About/version/release details, support links; `Nav` logo + `MobileNav` "Home & About" open it. `/` stays the replay (Driver Tracker) |
| SEO / new route                                   | `routes.tsx`, `seo-routes.json`, `components/Seo/seo.ts` (Pitfall 10)                        |
| Analytics event                                   | `lib/analytics.ts` (`trackEvent` → GA4 + Amplitude) + document it in `docs/ANALYTICS_EVENTS.md` |
| Errors / Sentry                                   | `lib/sentry.ts` (lazy facade), `utils/ignorableErrors.ts`, `components/ErrorBoundary`, `lib/staleChunkReload.ts` (post-deploy chunk 404s) |
| App tour                                          | `components/AppTour/` (`steps.ts`, `targets.ts`), `TOUR_VERSION` (Pitfall 15)                |
| Proxy cache behaviour                             | `proxy/src/index.ts`, `proxy/src/cacheWarm.ts`, `proxy/src/cacheWarmPlan.mjs`, `proxy/README.md` (TTLs and warming) |
| Circuit data refresh                              | `scripts/*.mjs`, `.github/workflows/update-circuits.yml` (Pitfall 13)                        |

Storybook track examples use `.storybook/trackFixtures.ts` (synthetic GPS on baked
Silverstone/Monaco geometry and loader) and `.storybook/TrackPreview.tsx` (isolated
query client and viewport). The 2D/ring views disable telemetry and audio; 3D mounts
the real lazy Mapbox component only after an explicit start, with a token/WebGL2
gate to avoid automatic billed loads in docs. Public assets are served by Storybook.
`.storybook/resultsFixtures.ts` supplies synthetic race/season data for charts,
strategy, classifications and profiles; `.storybook/RouterPreview.tsx` isolates
profile links with a memory router. None of these stories fetch session data.

The Schedule Calendar's Show/Hide sessions preference persists in localStorage
as `scheduleSessionsOpen` (default open) across visits and round selections.
Collapsed panels retain race/sprint rows. The Up next strip appears in every
schedule layout.

Tests sit next to the module (`foo.ts` → `foo.test.ts`); broad smoke/coverage tests are in `components/__tests__/`.

`LiveTiming/LiveTiming.stories.tsx` renders the real Driver Tracker timing table with synthetic session data. Shared `CompoundRing` tyre letters use a cap-height-centred SVG text layer with a fixed UI font and no inherited tracking (central-baseline fallback on older browsers); `CompoundRing.stories.tsx` also exercises both badge sizes under spaced sans/monospace typography.

The replay tracker defaults to Track on phones and Timing on desktop when `ttab` is absent; explicit tab selections stay in the URL across viewports. On phones the Track tab pins the map below the tab strip while the timing tower scrolls beneath it.

On desktop, the tracker puts a compact lap counter or session countdown and its race-control ticker above the map, without the elapsed-time and weather strip; lap jumping and results/elimination actions remain available. On phones, all tracker tabs retain the full session strip, and Timing keeps its ticker beside quick settings.

The top navigation uses compact view labels and a stacked event/session picker from `md` to below `xl`, keeping landscape phone and tablet navigation on one readable row; full labels return at `xl`.

On phones, the Timing, Tyre Strategy and Tyre Deg table headers follow page scrolling below the pinned tracker controls (`hooks/usePinnedMobileHeader.ts`, via `mobileStickyTopRef`), stay aligned during horizontal scrolling, and stop at the table's end.

Tracker tabs share the Timing look from `components/RaceChart/trackerTable.ts` (header cells, toolbar, 30px rows, zebra/selected `trackerRowBackground`, position style), `TrackerDriverLabel` (headshot, team bar, acronym) and `TrackerEmptyState`. Strategy, Deg, Laps and Gap render directly on the page without a duplicate panel title; the phone tab is labelled Laps like desktop.

The Commentary view starts with its feed tabs, without a session information strip; its lap status and Elapsed/All control remain below the tabs. Feed groups, rows and toolbars use the Timing look, with grey backgrounds, compact variable-height event rows and preserved lap labels; driver-specific radio, pit and overtake entries show headshots and team-colour bars. Race control rows and the ticker show the message text only. Weather chart captions share the tracker toolbar typography.

Commentary's Race Control feed always includes every driver, regardless of the tracker selection. Only its category chips, search, Elapsed/All mode and older-message pagination restrict the feed; driver-specific messages remain available in driver-event hover dialogs.

Focused-driver telemetry follows `mapShowDriverHud` on every viewport. Desktop 2D/3D uses a compact top-left map widget with the same translucent surface, border, team-colour accent and small header as other map widgets; labels use `text-tiny`, values `text-caption`, and prominent speed/gear `text-compact`. RPM and pedals sit beside the speed trace. `focusedTelemetryOverlay` stacks it with pit-rejoin panels in 2D/3D; ring view embeds it inside `RingCenter` on every viewport, below the focused driver's gaps/tyres, without repeating identity/header. Phones retain the panel below the 2D/3D Track tab map, not below the timing table. It replaces the smaller in-map HUD; comparison drivers remain stacked and overflow telemetry scrolls within its overlay.

Settings → Timing includes independent race-control and pit/tyre history dialog toggles (`timingRaceControlHistoryEnabled` / `timingPitHistoryEnabled`), both persisted and on by default. Disabling race-control history preserves the ticker's seek action; disabling pit history restores plain timing cells.

`timingHoverDialogsEnabled` is the persisted, default-on master switch at the top of Hover dialogs in full Timing settings and desktop/phone quick settings. Turning it off disables timing-cell and race-control previews and pinned dialogs, closes the active history and releases its pin, without changing individual dialog preferences or the ticker's seek action. Individual controls are disabled while the master is off; enabling it restores their saved choices without reopening a dialog automatically.

Timing settings and desktop/phone quick settings group all history toggles under Hover dialogs, sharing `TIMING_HISTORY_SETTINGS` in `constants.ts`, ordered like the timing columns: driver, lap times, gaps, sectors, position change, tyres/pits, then the separate race-control ticker. `LiveTiming/DriverGapHistory.tsx` uses the shared popover for race gap/interval cells (`timingGapHistoryEnabled`, persisted, default on); `gapHistory.ts` samples reported intervals at each completed driver lap, newest first, never past the playhead. Rows show the leader/car ahead and signed changes only for consecutive numeric laps against the same car; missing samples stay empty and lap-deficit tokens remain visible. Practice/qualifying best-lap gaps retain plain cells rather than showing unrelated race intervals.

`LiveTiming/GapHistoryChart.tsx` adds a theme-aware SVG trend above the gap and interval history tables, and another inside each interval car-ahead group, using `buildGapHistoryChart` in `gapHistory.ts` and the shared `TimingHistoryChart.tsx` renderer (`TIMING_HISTORY_TREND` sizing). Numeric completed-lap points run oldest to newest, smaller gaps higher; segments and ending dots are green for closing gaps, red for growing gaps and neutral when unchanged. Initial dots are neutral, and missing values, missing laps and reference changes break the line. The hovered driver's reported pit exits are dashed markers, and SC/VSC periods reuse `buildTrackStatusSegments` as shaded bands. Annotations stop at the last completed lap and never expose future data; non-numeric lap deficits remain in the table rather than becoming zero.

Gap/interval history reference drivers use the Driver column's vertical team-colour bar beside a bold, neutral driver code. Interval history groups consecutive laps under the car ahead; gap history stays grouped by lap. Each gap lap uses its own leader colour via `teamColor`; missing driver metadata retains the number and a neutral bar, while unknown references show only a dash. Trend and change colours retain their green/red meaning.

All `TimingHistoryChart` hover charts share visible lap/time axes, tick marks, up to five integer lap labels and three time grid levels. Gap/interval axes use seconds; lap/sector axes use formatted durations. Smaller/faster values stay at the top, single-lap charts stay centred, and axis spacing/tick limits live in `TIMING_HISTORY_TREND`. Moving across a chart shows the nearest lap's time in a tooltip.

`LiveTiming/DriverPositionHistory.tsx` opens from race position-change cells (`timingPositionHistoryEnabled`, persisted, default on). `positionHistory.ts` shows grid/first-recorded and current positions, completed-lap positions, per-lap gains/losses and net change, with reported passes and pit stops during each lap; future samples and events stay hidden. The dialog displays only laps with a known nonzero position change, filtering after adjacent-lap deltas are calculated; unchanged/unknown laps are omitted, and no recorded changes has an explicit empty state. Practice/qualifying retain plain position-change cells because their tower ranks best laps instead of the position feed. `lapHistory.ts` shares completed-lap windows with gap history, including consecutive next-lap-start fallback for untimed laps.

`LiveTiming/DriverLapHistory.tsx` opens the same session-wide lap history from Best/Last lap cells in all session types (`timingLapHistoryEnabled`, persisted, default on, under Hover dialogs). `buildDriverLapHistory` in `lapHistory.ts` shows completed laps newest first, with lap time, delta to the current session PB, tyre compound/age at lap start (`tyreForLap`), and deleted/out-lap labels. The fastest valid non-deleted, non-out-lap time is highlighted; deletion/reinstatement follows the playhead's shared deletion set. Qualifying history spans all parts, explicitly labelled session-wide, while the timing cells keep their existing part-specific values. Laps started after the final timed-session flag are excluded; the lap already underway can finish.

Lap history also uses `TimingHistoryChart.tsx` above the table: elapsed valid lap times, a fitted time-formatted Y axis, faster/slower green/red segments and a larger PB dot. Chart points and table rows are purple for every lap that set the session fastest when completed, comparing all drivers in completion order; later records do not remove earlier purple highlights. The current personal best and every earlier personal best are highlighted green and labelled PB or Previous PB. Purple still covers a lap that also set the session fastest. Record eligibility follows the playhead's deletion/reinstatement state and final timed-session lap-start cutoff. Deleted and untimed entries break the line and remain visible only in the table. Out laps are marked OL on the lap and sector charts, with their time in the hover tooltip, and stay off the pace line. `buildTimingHistorySeries` in `lapHistory.ts` shares numeric segmentation and missing-lap/reference breaks with gap/interval charts; single-point charts stay centred and readable.

`LiveTiming/DriverSectorHistory.tsx` opens the same all-sector history from S1/S2/S3 in every session type: one lap-by-lap table shows all three splits side by side, with per-sector PB/deltas, tyre age and deleted/out-lap labels. A shared trend chart has S1/S2/S3 tabs and initially selects the hovered sector. `timingSectorHistoryEnabled` is persisted, defaults on, and appears under Hover dialogs in full and desktop/phone quick Timing settings. `buildDriverLapHistory` accepts an optional sector: each split appears at its cumulative sector-completion time, without waiting for the whole lap; missing preceding splits conservatively wait for a known lap finish. Histories remain session-wide, with purple historical session-fastest sectors. The current personal best and earlier personal bests are highlighted green, labelled PB or Previous PB, unless that split also set the session fastest. Deleted and out-lap exclusions and the final timed-session lap-start cutoff are unchanged. Missing sector times break chart lines rather than becoming zero. Sector bars retain their visuals with phrasing markup inside the shared hover/focus/tap triggers.

The driver-column dialog uses `timingDriverHistoryEnabled` (Settings → Timing, default on). `LiveTiming/TimingHistoryPopover.tsx` shares portalled hover/focus/tap behavior between `DriverPitHistory` and `DriverEventHistory`; driver clicks still select the driver. `utils/driverEvents.ts` combines driver-specific race control, pits, overtakes, radio and completed personal/session-best laps at the playhead, excluding deleted laps and future events. Radio playback uses `RadioAudio` and stops on dismissal. `extractInvolvedDriverNumbers` is shared with timing penalty markers.

Timing hover dialogs reuse `CommentaryJumpButton` on event rows and a jump column on lap-table histories (`timingHistoryJump.ts` seeks via `useTimeline`).

`stores/timingHistory.ts` owns non-persisted single-dialog coordination. Hover/focus opens a dismissible preview; clicking a timing cell or the race-control strip pins its dialog, replacing any existing pin. Pinned dialogs ignore mouse leave, blur, outside presses, Escape and other history triggers' hover/focus; clicking the same trigger keeps it pinned, while X closes it. The ticker's seek action stays available when switching to its dialog. Race-control pinning survives new messages and seeks between messages; only its keyed message content remounts to replay the ticker animations. Closing, disabling or unmounting a pinned trigger releases the lock; hidden previews do not reopen automatically. Chart tabs, filters and radio controls remain usable inside pinned dialogs.

Driver event histories use understated sticky lap labels with subtle separators; radio and overtake laps are inferred from the hovered driver's lap starts, with "Session" for unknown laps. Embedded pit rows omit their own lap headers to avoid duplicates. Lap and sector durations use `m:ss:mmm` when at least a minute and `ss:mmm` below a minute; pit durations use seconds with one decimal place.

`LiveTiming/TimingHistoryLapGroup.tsx` gives gap, lap-time, sector and position-history tables the same full-width, understated sticky Lap labels as driver events, pit history and race-control dialogs, reusing `COMMENTARY_GROUP_HEADER_CLASS` and `commentaryGroupLabel`. Interval history uses the same sticky header for each stretch behind one car. Each lap is a labelled table row group instead of a separate Lap column; column labels scroll away so they do not overlap the sticky lap label. Their column headers, rows and cells use the Timing look via `TRACKER_HISTORY_*` in `RaceChart/trackerTable.ts`; the dialog header shows the driver identity before a Pinned chip, and every timing hover dialog (history, pit and driver events) shows a fixed driver profile strip below it (headshot, team-colour bar, full name, team and car number). Lap, sector, gap and interval dialogs add a Hide/Show chart control on that strip. The choice is the persisted `timingHistoryChartsVisible` setting, shared by those dialogs and kept in local storage with the other timing preferences. The gap/interval Leader/Ahead column uses `TrackerDriverLabel` (headshot, team bar, acronym). Charts, records, tyre/status details and playhead filtering are unchanged.

Driver-event dialogs have catch-up-style counted `Chip` filters for race control, pits (including undercut/overcut battles), overtakes, best laps and radio. Settings → Timing → Default driver events persists `timingDriverHistoryDefaultFilters`: race control, pits, best laps and radio default on, overtakes off. Options are shared via `DRIVER_HISTORY_EVENT_FILTERS` in `constants.ts`. Dialog filters start from these saved choices on opening; local toggles do not overwrite them. At least one available type stays selected when toggling; if no saved types have events, the dialog shows an explicit filtered-empty state. Filtering removes empty lap groups, and hiding radio stops its playback.

Race-control hover dialogs have counted `Chip` filters for Flags (including safety cars), Incidents (penalties/investigations), Session, DRS and Other. `RACE_CONTROL_FILTER_GROUPS` in `constants.ts` also supplies the full race-control feed's groups. Only groups with elapsed messages appear; filters and counts never expose future events. All groups start selected on each opening, with local choices retained across new messages and seeks while open or pinned. At least one available group stays selected when toggling; seeking before selected types shows an explicit recoverable empty state. Filtering removes empty lap headers without changing the ticker or its seek action.

`RadioAudio/RadioPlayback.tsx` provides the shared Play/Stop button (quiet commentary control; idle shows the play icon and label, playback replaces them with the sound-wave meter) for Team Radio, catch-up summaries, driver-event dialogs and radio toasts; `RadioAudioHost` on the replay page owns the singleton `RadioAudio` element so playback continues after toast dismissal. Bar heights live in `RADIO_WAVE_BAR_HEIGHTS`.

Pit-history dialogs receive the same playhead-limited undercut/overcut battles as the elapsed pit commentary feed, even when that tab is closed or commentary is in All mode. Verdicts stay pending until resolved at the playhead.

Quick-settings dismissal uses outside pointer presses and focus entering an outside control, not blur alone: iOS can clear focus without a new focus target before delivering a button tap.

Qualifying playback markers prefer phase-tagged `SESSION STARTED` messages; pre-session race-control rows must not become negative phase starts. Tagged flags and text announcements remain fallbacks only when an actual phase start is unavailable.

---

## 1. Project Overview

**f1-replay** is a React + TypeScript SPA that streams live and historical Formula 1 telemetry from the [OpenF1 public API](https://openf1.org/) and renders an interactive replay timeline. The app is deployed as a static site (Vite build → GitHub Pages, domain `f1replay.app` via `public/CNAME`). API requests go through a Cloudflare Worker proxy (`proxy/`, `https://proxy.f1replay.app/v1`) that caches OpenF1 responses in KV.

**Core value proposition**: scrub through any F1 session like a replay video — track map with animated car positions, live timing leaderboard, race control messages, telemetry comparison, and standings.

---

## 2. Tech Stack

| Layer             | Choice                                                       |
| ----------------- | ------------------------------------------------------------ |
| UI framework      | React 18                                                     |
| Language          | TypeScript 5.6 (strict)                                      |
| Routing           | React Router v6                                              |
| Server state      | TanStack Query v5                                            |
| Cache persistence | TanStack per-query persister (`experimental_createQueryPersister`) → IndexedDB |
| Client state      | Zustand v5                                                   |
| Styling           | Tailwind CSS v3, palette locked to `designTokens.ts`         |
| Charts            | Recharts (standings/gap charts), uPlot (high-freq telemetry) |
| 3D map            | Mapbox GL JS v3 (lazy chunk, opt-in, needs `VITE_MAPBOX_TOKEN`) |
| Icons             | Lucide React                                                 |
| Animation         | anime.js via `lib/motion.ts` (honours `prefers-reduced-motion`) |
| Guided tour       | react-joyride v3                                             |
| Live push         | `mqtt` over WSS (OpenF1 MQTT, optional credentials)          |
| Monitoring        | Sentry (`@sentry/react`, lazy-loaded), GA4 + Amplitude (`lib/analytics.ts`, `@amplitude/analytics-browser` lazy-loaded) |
| Fonts             | Fontsource Bricolage Grotesque (headings), Inter (UI) + JetBrains Mono (data) |
| API proxy         | Cloudflare Worker + KV (`proxy/`, deployed with wrangler)    |
| Build             | Vite 6                                                       |
| Testing           | Vitest + Testing Library + jsdom                             |

---

## 3. Repository Layout

Initial loading UI lives in `index.html` (inline critical styles and saved-theme restoration); `vite.config.ts` injects colours from `designTokens.ts` before first paint. The route Suspense fallback in `routes.tsx` reuses its `app-loading` styles. Five start lamps illuminate in sequence, hold, then extinguish together in a repeating cycle; reduced motion shows static lamps. Keep it independent of app JavaScript/fonts and honour reduced motion.

```
src/
  App.tsx               — QueryClient setup, global gates (light mode, coffee widget)
  routes.tsx            — BrowserRouter + top-level route tree
  constants.ts          — ALL tunable magic numbers (speeds, chunk sizes, poll rates…); COMPOUND_COLORS / COMPOUND_LETTERS, FLAG_COLORS
  designTokens.ts       — Design tokens: themed colours (dark + light R G B → CSS vars via tailwind.config.ts), font families, type scale, letter-spacing, z layers, TOKEN_HEX for canvas/SVG
  main.tsx              — ReactDOM.createRoot entry point

  api/
    client.ts           — fetchEndpoint, OpenF1Error, rate-limiter (RATE_MAX_PER_SECOND / _PER_MINUTE), base URL from VITE_OPENF1_API_BASE
    endpoints.ts        — Typed api.* surface for every OpenF1 endpoint
    types.ts            — Pure TypeScript interfaces mirroring the OpenF1 schema
    circuitFactsLookup.ts — Static circuit metadata keyed by circuit_key

  timeline/
    clock.ts            — RAF-based playback clock (Zustand store: useTimeline)
    events.ts           — Toast event normalisation (radio, flag, pit, overtake…)
    interpolate.ts      — Typed-array binary search + linear interpolation for location
    raceControl.ts      — Race control event enrichment and flag-state machine
    startLights.ts      — Start-light sequence state for the track-map badge; activeLightsOut() picks the race start or a standing restart
    director.ts         — TV-camera shot picker for the 3D map (overtake > pit > battle > leader)

  stores/
    settings.ts         — Zustand persist store for all user preferences (AppSettings); 2D corner kerbs use `mapShowKerbs` (default off); ring pit-window outcomes use `mapRingShowPitWindowOutcomes` (default off)
    timingHistory.ts    — Non-persisted active/pinned timing-history dialog coordination, also shared by the race-control ticker
    radioPlayback.ts    — Shared team-radio playback session + progress for `RadioAudioHost`, timing-column meter and toast-survivable audio

  hooks/
    useSession.ts       — All session-scoped TanStack Query hooks; secondary feeds accept an optional enabled gate without changing cache keys
    useReplayStartup.ts — Replay readiness analytics and per-session secondary-feed release after essential requests and visible GPS settle (errors also release feeds)
    useLocationChunks.ts — 2-min chunked location streaming with prefetch/eviction; current window loads before adjacent/speculative chunks
    useTrackMap.ts      — Track outline derivation (GPS → SVG coordinate transform)
    useEventToasts.ts   — Playhead-driven toast queue
    useCatchupSummary.ts — "You skipped X events" catchup overlay
    useStandingRestarts.ts — Lights out of standing restarts after a red flag (one leader `car_data` request each)
    useStandings.ts     — Season standings aggregation hook
    useCarDataWindow.ts — Sliding car-data window for leaderboard telemetry
    useAllCarDataWindow.ts — All-driver variant of the above
    useCarDataForLap.ts — Per-lap telemetry for the comparison page
    useCoarseTime.ts    — Throttled playhead for expensive renders
    useKeyboardShortcuts.ts — Global keyboard bindings
    useMediaQuery.ts    — Responsive breakpoint hook
    useSearchParamState.ts — URL search param ↔ React state bridge
    useTimelineUrlSync.ts — Keeps ?t= query param in sync with playhead
    useStartLightsSound.ts — Race-start light beeps (public/sounds/start-light.mp3, synth fallback)
    useVerticalResize.ts — Drag-to-resize panels
    usePinnedMobileHeader.ts — Phone-only transform pin of a table header below the sticky tracker controls (overflow containers defeat CSS sticky)
    useReplayWelcome.ts — Optional first-use replay prompt, never an auto-opened tour; skips live/playing sessions, returning visitors and shared moment/focus/camera links
    useCircuitGeometry.ts — Lazy-loads baked circuit geometry JSON (static asset, bypasses the query cache)
    useOpenF1LiveMqtt.ts — Live sessions: OpenF1 MQTT topics → `setQueryData` into the polling queries' cache
    useLiveHistory.ts   — Shared live event history pagination, cache hydration and incomplete-history status
    useAudioProgress.ts — 0–1 progress of an <audio> element (radio clips)
    useReleaseDate.ts   — Shared GitHub latest-release date (footer and Home About section)
    useTelemetryLapPlayback.ts — RAF lap replay cursor for the Telemetry page (Driver A anchor lap)
    usePushNotifications.ts — Device push setup/reconciliation, permission on explicit gesture, test delivery and retryable unsubscribe; separate from replay toasts
    usePageSeo.ts       — Overrides route SEO defaults once a data-driven page (driver/team profile) has loaded
    queryKeys.ts        — Shared query-key builders (`lapsQueryKey`)

  utils/
    color.ts            — teamColor() normaliser (OpenF1 omits leading #)
    identity.ts         — canonicalTeamName() deduplication
    live.ts             — isSessionLive() with ±30 min buffer
    pit.ts              — pitStopTime() helper
    pitRejoin.ts        — Pit-loss parsing, gap-to-leader snapshot, pit rejoin position projection (`rankAtGap` for a car already in the pits), pit window rivals (`pitWindowRivals`)
    trackCarPositions.ts — `buildTrackCarPositions()`: GPS interpolation at playhead `t` plus ring pit-lane placement; shared by `TrackMap`/`MotionCarLayer` and follow-cam sampling
    raceControlFlags.ts — Flag severity, safety-car phase classification
    retirement.ts       — Retirement detection from race control
    session.ts          — Session utility helpers; raceLapCount() prefers the classified race distance over observed post-finish laps
    circuitInfo.ts      — circuitStats() (centerline length, distinct turns, direction from shoelace sign; F1 frame is decimetres, Y-up), circuitThumbnail() (outline path oriented like the 2D map, start tick, direction arrow)
    worldMap.ts         — Schedule world map maths: equirectangular projectLngLat() (x = lng + 180, y = 90 − lat), camera fit/clamp/zoom/lerp, screen ↔ map, clusterMarkers(), haversine travelDistanceKm(), legArcPath()
    schedule.ts         — buildSeasonSchedule(): meetings + sessions → numbered rounds (testing/cancelled unnumbered), per-session status, next round; scheduleFocusRound() (live weekend → latest finished → first upcoming; the page opens scrolled to it); formatCountdown()
    standings.ts        — computeStandings(), completed-session + wins/podiums tallies
    sessionClassification.ts — race finishing-time formatting, gap/interval derivation and per-session constructor points for `FinalClassification`
    championship.ts     — Points progression, per-race results grid, title-outlook maths, teammate head-to-heads
    driverProfile.ts    — driverSeasonStats(), finishDistribution(), championshipPositions() for the driver profile
    constructorProfile.ts — constructorSeasonStats() (all cars per round), round points, constructorPath()
    telemetry.ts        — resampleToAxis, computeDelta, smooth (signal processing)
    driverAction.ts     — lap state chart: full throttle, clipping, lift and coast, rolling, brake, partial throttle (`DriverActionChart`)
    lapProgress.ts      — Lap fraction by projecting onto an outline (windowed search), `locateOnPath` / `pathSlice` (fraction → outline stretch), ring arcs, ring label layout
    corners.ts          — buildCornerZones(): braking→exit corner zones for telemetry charts
    cornerAnalysis.ts   — Per-corner metrics, lap alignment to timing lines, segment time deltas
    lapContext.ts       — tyreForLap(): compound + tyre age for a driver's lap
    undercut.ts         — detectPitBattles(): pairs a stop (from UNDERCUT_MIN_STOP_LAP) with the car directly ahead/behind within UNDERCUT_MAX_GAP_S that stays out ≤ UNDERCUT_MAX_LAG_LAPS; verdict after the rival's out-lap (position headline + seconds), pending never reveals the future
    racePace.ts         — cleanRaceLaps() (no lap 1, pit laps, SC/VSC/red, outliers, or laps past the playhead), fitStintPace() (s/lap deg), compoundPaceSummary(), neutralisedWindows()
    units.ts            — Metric/imperial conversion
    georef.ts           — F1 frame ↔ WGS84: similarity fit (Umeyama + ICP) and projection for the 3D map
    pitLane.ts          — Pit-lane path extraction from a GPS trace (used by scripts/fetch-pit-lanes.mjs)
    sortedTime.ts       — Binary-search helpers over time-sorted arrays (lastAtOrBefore, windowBoundsByValue)
    driverTimeIndex.ts  — buildDriverTimeIndex(): per-driver, time-sorted series for per-frame lookups
    lapLookup.ts        — buildLapLookup(): lap number at a given time
    ignorableErrors.ts  — Filters browser noise (opaque "Script error.", cross-origin frames) from logging
    intervals.ts        — parseIntervalSeconds() (OpenF1's mixed number / "+0.842" / "LAP" intervals), latestIntervalRows()
    pushPreferences.ts  — Shared validation and opt-out defaults for device push alert and session-type preferences; distinct from portable replay settings
    battles.ts          — latestIntervalSeconds(), battlingFrom(), computeBattlingDrivers() (battle rings, 3D gap ribbons)
    finish.ts           — findLeaderFinishMs(), deriveFinishedDrivers(): who has taken the chequered flag (timed sessions: first crossing after the flag)
    fiaStewards.ts      — FIA STEWARDS race-control prefix parsing and map-banner playhead selection
    mapStatusNotification.ts — `mapStatusNotificationMs()`: base notification window × playback speed for map badges
    lapDeletions.ts     — parseLapDeletions() / deletedLapKeys(): race-control lap-time deletions (track limits) and reinstatements, matched on driver + lap time (the message's LAP number is one ahead of OpenF1's)
    weather.ts          — weatherAtSessionTime()
    weatherHistory.ts   — buildWeatherHistoryRows() for map widget + commentary weather charts
    time.ts             — formatTimeSeconds(): durations as m:ss:mmm or ss:mmm
    chartLabels.ts      — spreadLabels(): non-overlapping 1D label placement (chart end labels)
    standingRestart.ts  — standingRestartSearches() (red flag → "STANDING START" → search window), leaderAt(), detectLightsOut() (leader's last stationary grid sample)
    highlights.ts       — parseHighlightTitle(), matchHighlightSession(): F1 YouTube highlight titles → OpenF1 session_key (type-only imports; used by scripts/fetch-highlights.mjs)
    url.ts              — toSafeExternalUrl(), replaceHistorySearchParams(), HOME_PATH, replayPath() / roundReplayPath()

  data/
    circuitGeometry.ts  — Loader for circuit-geometry/<circuitKey>-<year>.json (import.meta.glob, lazy; generated by scripts/fetch-circuits.mjs)
    circuitGeometryTypes.ts — CornerInfo, MarshalSector, MarshalLight, PitLoss types
    circuits.ts         — Coarse fallback layouts (sectors, DRS zones) via getCircuitLayout()
    circuit-georef.json — Baked F1-frame → lng/lat fit per geometry file (`node scripts/fetch-georef.mjs`)
    circuitGeoref.ts    — getCircuitGeoref(): lookup matching the resolved geometry year
    circuitLocations.ts — getCircuitLocation(circuitKey): lng/lat from the georef origins (schedule world map; lazy chunks only)
    world-land.json     — Baked Natural Earth 1:110m land outline as one SVG path in the worldMap.ts frame (`node scripts/bake-world-map.mjs`)
    worldLand.ts        — WORLD_LAND_PATH (lazy chunks only)
    pit-lanes.json      — Baked pit-lane paths (F1 frame) per circuit_key (`node --use-system-ca scripts/fetch-pit-lanes.mjs`)
    circuit-runoff.json — 3D run-off look per circuit_key: gravel / sand / tarmac (+ painted `bands`) / street; `curated` entries hand-picked, new venues classified from OSM by `scripts/fetch-runoff.mjs` (`osm`, or provisional `default` gravel)
    circuitRunoff.ts    — getRunoffStyle(circuitKey), isStreetCircuit()
    pitLanes.ts         — getPitLane(circuitKey)
    session-highlights.json — Baked F1 YouTube highlight videos per session_key (`scripts/fetch-highlights.mjs`, update-highlights workflow)
    sessionHighlights.ts — getSessionHighlight(sessionKey), youTubeWatchUrl(), youTubeThumbnailUrl()

  pages/
    RaceWeekend.tsx     — Main page: track map + leaderboard + timeline
    Telemetry.tsx       — Lap telemetry comparison page
    Standings.tsx       — Season championship standings page
    Schedule.tsx        — /schedule — season calendar (DESIGN.md look: segmented season progress bar in the picker bar, "Up next" strip with day/hour/minute countdown tiles, cards with a date block, red top strip on the next/live round, red marker on race/sprint rows): round cards, session times (your time and track time side by side in a separate column; ?time= selects which appears first and the round date timezone), replay links for started sessions, Result button (completed sessions) → `FinalClassificationDialog`, highlights button (completed sessions with a baked video) → `HighlightsDialog`, next round + countdown. Cards / Map / Calendar toggle (`?layout=calendar` for month columns; `?layout=map` plus selected round in `?round=`; not `view`/`meeting`, which the nav carries to the replay page) lazy-loads `ScheduleMap`
    DriverProfile.tsx   — /standings/driver/:driverNumber — one driver's season (keeps ?year/&session)
    ConstructorProfile.tsx — /standings/team/:teamName (canonical name, `constructorPath()`) — one team's season
    Settings.tsx        — Redirect to settings modal
    Home.tsx            — /home landing page (nav logo): hero + "Open Driver Tracker", getting-started and availability guidance, selected weekend's baked track with SessionSimulation (latest meeting if none selected; metadata only, no GPS/telemetry requests), descriptive feature cards linking every page (keeps the current query string, sets `view` for replay tabs), recent replay/customization features, Home Screen and conditional notification availability guidance, Help/Settings, support section (Buy Me a Coffee, GitHub star, issues), About/version/release details. Nav skips the Latest auto-select here
    Privacy.tsx, Terms.tsx — Static legal pages
    NotFound.tsx, AppCrash.tsx

  components/
    TelemetryReadouts/     — Shared gear, RPM shift-light, pedal and DRS indicators for the live timing table and map HUD
    (see Section 5)

  lib/
    queryPersister.ts   — Per-query IndexedDB persister (lazy restore, structured clone, idle GC)
    queryPersistencePolicy.ts — shouldPersistQueryKey(): which keys are persisted (not location/car-data windows)
    audio.ts            — Shared Web Audio context, beep(), and cached loadSample()/playSample()
    analytics.ts        — trackEvent() → GA4 + Amplitude (loaded when idle; events listed in docs/ANALYTICS_EVENTS.md)
    amplitude.ts        — Lazy Amplitude facade (SDK imported when idle; events queued until init; Session Replay is lazy-loaded at 10% sampling, controlled by `amplitudeSessionReplayEnabled`; inputs use medium masking)
    sentry.ts / sentrySdk.ts — Lazy Sentry facade (calls queued until the SDK chunk loads; no-op in dev/tests)
    appVersion.ts       — VITE_APP_VERSION formatting, GitHub releases URLs
    idle.ts             — runWhenIdle(), loadScriptOnce()
    youtubePlayer.ts    — loadYouTubeApi(): lazy YouTube IFrame Player API (reports embed-blocked errors 101/150), retry after a script error
    webPush.ts          — Browser capability/installation checks, separate local device credential, root service-worker registration and notification API client (`VITE_PUSH_API_BASE`)
    staleChunkReload.ts — After a deploy, old tabs 404 on removed hashed chunks: reloads once on `vite:preloadError` (sessionStorage cooldown `STALE_CHUNK_RELOAD_COOLDOWN_MS` stops loops); `ErrorBoundary` shows "Loading the latest version…" meanwhile
    motion.ts           — anime.js presets (fadeUp, modal, tab swap…), prefersReducedMotion()

  test/
    setup.ts            — Vitest/jsdom setup
```

Outside `src/`:

```
proxy/                  — Cloudflare Worker: OpenF1 proxy + KV cache and opt-in SQLite Durable Object live event history; browser origins are restricted to f1replay.app and loopback in `src/cors.ts` (own package.json, wrangler.toml; setup and TTLs in proxy/README.md)
scripts/                — Node build/bake scripts: sitemap + route shells + SEO validation, circuit/georef/pit-lane bakes,
                          fetch-highlights.mjs (YouTube highlights), bake-world-map.mjs (schedule map land), warm-proxy-cache.mjs, resolve-release-version.mjs
public/                 — Static assets: sounds/, models/f1-car.glb, og-cover.png/svg, CNAME
                          manifest.webmanifest + app-icon-192.png/app-icon-512.png enable Home Screen installation; launch opens the replay Track tab with Latest selection. On iOS the translucent status bar overlays the red header's safe-area background, with controls below the inset. Startup migrates plain standalone launches at /home and its GitHub Pages redirect /home/; explicit links remain unchanged. sw.js handles push/click only (no fetch interception or forced activation)
seo-routes.json         — Route list for sitemap, shells and <head> meta
.github/workflows/      — ci (validate SEO, tsc, lint, test, build on PRs), deploy (same checks + GitHub Pages on main), deploy-proxy (Worker), live-history-backup (authenticated fallback trigger for the live collector),
                          versioning (tags + release notes), warm-cache (hourly fallback/refresh on race weekends; Worker cron starts warming after the live buffer), update-circuits (weekly; commits to main + dispatches deploy),
                          update-highlights (every 2 h on race weekends; commits to main + dispatches deploy; manual backfill needs YOUTUBE_API_KEY)
.husky/pre-commit       — runs `yarn lint && yarn test && yarn build` (slow; expect it on every commit)
```

---

## 4. Data Flow

```
OpenF1 API
    ↓
api/client.ts (rate-limited fetch, dedup in-flight requests)
    ↓
api/endpoints.ts (typed wrappers)
    ↓
TanStack Query (staleTime:Infinity for historical, live-poll for active sessions)
    ↓  (cache persisted to IndexedDB between sessions)
hooks/ (useSession, useLocationChunks, useCarDataWindow…)
    ↓
timeline/ (clock advances t, events derived, interpolation applied)
    ↓
components/ (render to DOM; read settings from Zustand)
```

**Key invariant**: the playhead `t` is a _session-relative millisecond offset_ (not a UTC timestamp). UTC time = `sessionStartMs + t`. Everything in `timeline/` and the hooks works in session-relative ms to keep comparisons cheap.

---

## 5. Component Catalogue

Racing-driver dots and in-dot numbers use `TRACK_PIT_CAR_SCALE` in the pit lane across 2D, 3D and ring views. The 2D and 3D maps require a baked pit path and real-scale geometry; special vehicles and 3D models retain their normal size.

The 2D and ring views share the theme-aware SVG `MapBackground` layer: a subtle glow with a grid in 2D or concentric guides in the ring, behind the data and included in snapshots.

The 2D map supports mouse-wheel zoom and horizontal right-drag rotation over the SVG; zoom shares the toolbar limits, persistence and analytics, and rotation uses the same fit/reset behaviour as the toolbar. Normal page scrolling remains available outside the map.

Nearby 2D kerb patches on the same track edge join along the outline, including across its start/finish seam; `TRACK_SURFACE_KERB_JOIN_GAP` controls the maximum centreline gap in SVG units. Opposite edges and distant sections remain separate.

Track-map settings show their live preview only when expanded; it scrolls with the settings and fetches preview data only while open.

The 2D map's S1/S2 timing-gate markers use `mapShowSectorMarkers` (default on), available in Track Map settings and 2D quick settings. Solid lines across the track and upright, unboxed theme-aware labels mark the gates; start/finish and direction markers remain always visible.

Full and quick Track Map settings use the same groups and view-specific controls: Track (geometry and pit exit light), Flags & Sectors (on-track status colouring), Cars (markers and driver-specific track visuals), Weather (Weather & lighting in 3D; effects only), Overlays (HUD, leader, weather readings, sector status, pit summaries, compass and clock), Controls (follow camera, map buttons and snapshots), and Sound. Ring orientation stays under Track and pit window outcomes under Overlays. Follow focused car is available under Controls in both full and quick settings for 2D/3D; 3D flag colours stay disabled while sector flags are off. Timing quick settings use Drivers & positions, Laps & gaps, Tyres & pits, and Telemetry; grouping preserves view-specific preferences and the combined Sectors toggle.

Pit rejoin projection (`mapShowPitRejoin`) controls on-track bands, ghosts and rival emphasis in all map views and stays under Cars. Pit now widget (`mapShowPitNowWidget`) independently controls the desktop Pit now / Rejoin summary, under Overlays in both quick and full Track Map settings; ring outcomes remain independent. Both default on, and persist migration v3 copies an older projection preference to the new widget preference to retain saved opt-outs.

`derivePitLaneStatus` in `timeline/raceControl.ts` tracks last explicitly reported lane, entry and exit states at the playhead. The `mapShowPitLaneStatus` setting (off by default; "Pit exit light" in the Track quick-settings group in all map views) colours only the affected geometry without a status notification; the pit exit has one red/green start-light-style lamp and the entry a glowing dot. Unknown states stay neutral; reports may be stale when later updates are missing. The settings preview uses a labelled example.

| Component (folder, then export if different)      | Purpose                                                                                  |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `TrackMap`                                        | Animated SVG track map: driver blobs (smaller in the pit lane using ring-view placement when a baked pit path is available), asphalt circuit with optional corner kerbs at entry/apex/exit (`mapShowKerbs`, off by default), always-on start/finish and direction markers, optional sector markers (`mapShowSectorMarkers`, default on), sector flags, opt-in follow-cam (map quick settings, `mapFollowFocusedCar`, shared with 3D, default off), driver heatmap toggle (map quick settings, `mapShowDriverHeatmap`, shared with 3D), compass, weather overlay, status badges (start lights, SC/VSC, chequered flag), baked solid pit-lane path, pit rejoin projection and pit window for the focused driver (baked `pitLoss`, races only; `usePitWindow.ts`, shared with 3D and built on the ring model: band behind / ahead, SC/VSC/GREEN ticks, rejoin ghost incl. in the pit lane, rivals ringed in purple). `TrackMap.tsx` orchestrates; memoized SVG layers in `layers/`, HTML overlays in `overlays/`, pure derivations in `trackGeometry.ts` / `statusBadges.ts` |
| `TrackRing`                                       | Ring view (third map mode, `mapViewMode: "ring"`): every circuit as a dial spaced by lap time (reference lap profile, `lapTimeProfile.ts`), start/finish at 12 o'clock; N/E/S/W cardinal labels and outer tick ring use the selected circuit geometry's broadcast `rotation`, gap labels (to car ahead / leader / focused car, retaining numeric timing next to lap deficits), pit window band and named rejoin outcomes for the focused car (rivals in it highlighted, SC/VSC loss ticks; while it is in the pits a "REJOIN P{n}" ghost that moves with the field, via `findPitEntry` / `gapAtTimeFraction`), plus the shared pit-rejoin summary panel when the Pit now widget setting is enabled. Nearby-driver emphasis, hover gap measure, optional `?` legend, pit-lane cars on an inner arc. A central dashboard groups race lap or timed-session countdown, status and reference above focused-driver gap tiles and telemetry, or labeled weather tiles when no driver is focused; tyre recommendation and fastest clean completed-lap compound appear in a shared footer when weather is available. Nearby count is tuned by `RING_NEARBY_CARS_PER_SIDE` in `constants.ts`. Pure model in `ringModel.ts` (lap/pit paths, sector boundaries, corner ticks, `placeCar`, `toDisplay`, `layoutRingCars`, `nearbyRingDrivers`, `formatRingGap`, `formatFocusGap`, `timeArc`); SVG layers in `RingLayers.tsx`. Reuses the 2D map's outline, overlays and toolbar (`extraButtons` for gap mode / time spacing / flip / legend) |
| `TrackMap3D`                                      | Opt-in Mapbox 3D map (Standard style, optional terrain), desktop and mobile. `TrackMap3D.tsx` owns the map and one RAF loop (cars, trail, camera); pure builders: `mapFeatures.ts` (track, flags), `trackSurface.ts` (asphalt/verge/kerb/grass/gravel/pit/grid-slot/start polygons; layers in `surfaceLayers.ts`), `trackside.ts` (3D barriers, catch fences, pit wall, start gantry; extrusions in `tracksideLayers.ts`, setting `mapView3dTrackside`), `carLayers.ts` (2D-identical car icons drawn on canvas + CC0 3D models), `trackOverlays.ts` (start/finish, S1/S2, arrows, heat/delta/elevation gradients, pit ghost, pit window bands/ticks, trail), `atmosphere.ts` (sun-based light preset, rain), `cameraModes.ts` (follow / chase / orbit). Layers in `overlayLayers.ts`; gate with `availability.ts` (token + WebGL2). `?debug=map3d` logs per-frame cost |
| `LiveTiming`                                      | Real-time leaderboard: positions, intervals, mini-sectors, telemetry columns. Tyre and pit-count cells open `DriverPitHistory` on hover/focus or tap: a portalled, scrollable driver-only `PitFeed` at the playhead. Desktop rows expand to fill available panel height, with scrolling when they cannot fit; phones retain natural page scrolling. Practice/qualifying rank on best laps, skipping race-control-deleted times and laps begun after the final chequered flag (the lap in progress at the flag still counts) |
| `PlaybackBar`                                     | Scrubber with full-timeline track-status colour spans, including future periods (`buildTrackStatusSegments` in `timeline/raceControl.ts`, shared map flag transitions), red playhead, hover status, and race-control / start / restart / finish markers; status remains when markers are hidden. On phones a button collapses the controls to a compact restore button without stopping playback; the guided tour temporarily expands them. The marker toggle shares the transport row; event shortcuts are desktop-only and the timed-session countdown remains visible when expanded. Forward event chips (`showPlaybackEventChips`) default off; explicit saved choices remain unchanged. |
| `RaceControl`                                     | Race control message feed                                                                |
| `TeamRadio`                                       | Audio player for team radio clips                                                        |
| `RadioAudio`                                      | Shared radio `<audio>`: plays `public/sounds/radio-intro.mp3` chime, then the clip       |
| `TelemetryChart`                                  | uPlot-based telemetry overlay (speed/throttle/brake/RPM/gear); delta charts highlight zero and shade toward the leading driver's color. Telemetry comparisons use `telemetryComparisonColors` from `utils/color.ts` for consistent team-tinted variants when colors repeat. `DriverActionChart` draws one distance band per compared lap, coloured by driver action (`utils/driverAction.ts`): full throttle, clipping, lift and coast, rolling, brake and partial throttle. It shares the telemetry distance zoom and hover cursor |
| `GapChart`                                        | Tracker tab `gap`: gap to leader per lap (time axis fallback), leader at the top; Y axis fits the plotted gaps (`GAP_CHART_*`, capped), "Top 10" filter, retired cars dashed and ending in an × at their last sample (no end label), Elapsed/All (future laps veiled), focused/hovered line emphasised, `RaceChart` end labels + tooltip |
| `CornerAnalysis`                                  | Telemetry page: per-corner speeds/brake/throttle + time gained/lost per lap segment      |
| `LapChart`                                        | Tracker tab `chart`: position-by-lap chart, Elapsed/All (future laps veiled), focused/hovered line emphasised, `RaceChart` end labels (running order) + tooltip |
| `RaceChart`                                       | Shared parts of the tracker's lap/gap/strategy charts: `LapRangeToggle` (Elapsed/All), `DriverEndLabels` (team-coloured acronyms at the right edge, spread with `spreadLabels`; hover highlights, click focuses), `ChartTooltipCard`, plus the shared tracker table look (`trackerTable.ts`, `TrackerDriverLabel`, `TrackerEmptyState`) used by Timing, Strategy, Deg, Laps and Gap. Chart geometry in `RACE_CHART_*` (`constants.ts`); Recharts 3 layers by `zIndex`, not JSX order |
| `Strategy`                                        | Tyre strategy chart (tracker tab `strategy`): rows in position order at the playhead (`positionByDriver`, any session type), filling available desktop height and scrolling when needed; current tyre age + `CompoundRing`, stint segments (letter + laps), pit ticks at the end of the in-lap (untimed lap-1 pre-race exits skipped), Elapsed/All (future laps dimmed); rows focus a driver (`focusDriver` / `onSelectDriver`) |
| `TyreDeg`                                         | Tracker tab `deg`: per-compound field summary (`compoundPaceSummary`, noisy fits excluded), lap time vs tyre age scatter + fitted line per stint (dash style per selected driver), table grouped by driver in race order with deg bars; optional fuel correction (off by default) |
| `WeekendPace`                                     | Tracker tab `pace`: one table per meeting — practice long-run medians, qualifying best laps (Δ to pole), optional sprint/race fitted stint pace on new tyres and race deg (s/lap); row click focuses the driver |
| `FinalClassification`                             | Session classification (podium + table; Q1–Q3 for qualifying; race/sprint Time, Interval, Gap and driver Pts columns; constructor session points table below drivers). Winner time uses `h:mm:ss:mmm` without a leading zero on hours (`utils/sessionClassification.ts`). Optional `year` / `sessionKey` enable driver and constructor profile links in the podium and table (team below driver on mobile). `FinalClassificationDialog` uses `DialogHeader` and takes `meta` / `subtitle` / `status` (loading · error · ready) / `footer`; opened by `RaceWeekend` at the session end and by the Schedule page's Result buttons |
| `KeyMoments`                                      | Timeline of significant events                                                           |
| `RaceChapters`                                    | Lap-range navigation chips                                                               |
| `Overtakes`                                       | Overtake event list                                                                      |
| `FlagBanner`                                      | Full-screen flag overlay (Safety Car, Red Flag, etc.)                                    |
| `QualifyingBanner`                                | Qualifying session elimination indicator                                                 |
| `SessionInfoBar`                                  | Lap/countdown, session actions, elapsed time, weather and race-control ticker; qualifying's phase/countdown opens eliminations, practice shows P1/P2/P3 beside its countdown; compact map variant omits elapsed time and weather |
| `SessionPicker`                                   | Year / meeting / session picker                                                          |
| `FocusedTelemetry`                                | Selected-driver telemetry when `mapShowDriverHud` is on (`focusedTelemetryPanel` in `RaceWeekend`): compact top-left 2D/3D map widget on desktop (`layout="widget"`), panel below those maps on phones, embedded ring-centre readouts (`layout="ring"`) on every viewport. Replaces the smaller in-map HUD; comparison drivers stack. Identity + lap, speed (red above `TELEMETRY_SPEED_ALERT_KMH`, matching timing) with a `TELEMETRY_TRACE_WINDOW_MS` speed trace (brake spans red), gear box, steering-wheel shift lights (`TELEMETRY_SHIFT_LIGHTS`, all blue at `TELEMETRY_RPM_SHIFT`), throttle/brake bars, DRS open/eligible/off badge (hidden when `drs` is null, e.g. 2026), placed in the first row next to speed and gear. Pure maths in `hudModel.ts`; compare mode adds lap speed/throttle/delta charts |
| `TelemetryReadouts`                               | Shared gear, RPM shift-light, pedal and DRS indicators used by `FocusedTelemetry` and the live timing telemetry columns, keeping thresholds and status semantics consistent |
| `CatchupSummary`                                  | "You skipped X events" modal; rows reuse the commentary feeds' `CommentaryRow` (jump button replays from a few seconds earlier and closes the dialog) |
| `EventToast` (stack)                              | Bottom-right toast notifications                                                         |
| `SettingsModal`                                   | All user preferences                                                                     |
| `HowItWorksModal`                                 | Onboarding overlay; "Take the tour" starts `AppTour` (navigates to `/` first, keeping the session). Content is the `SECTIONS` / `SHORTCUTS` data; desktop gets a numbered contents column |
| `AppTour`                                         | react-joyride v3 guided tour of the replay page, lazy-mounted by `RaceWeekend` while `isTourOpen` and the session has loaded. Steps (`steps.ts`, `buildTourSteps`) differ for desktop/phone, races and 3D availability; targets are `data-tour` attributes named in `targets.ts` (`visibleTourTarget` for the map view buttons, which the hidden phone Track tab can also render); custom `TourTooltip`. Finishing/skipping saves `tourSeenVersion = TOUR_VERSION` (kept by settings reset). While open: playback paused (not live), toasts hidden, shortcuts off, view forced to Driver Tracker |
| `Nav` / `MobileNav`                               | Red top nav bar / bottom mobile dock (Replay, Feeds, Standings, Schedule, More). The next race weekend banner is off by default (`showNextRaceWeekendBanner`); saved opt-ins are preserved. The logo opens the `/home` landing page (query string kept); mobile "More" has Home, Telemetry, Settings, Help and legal links. Explicit event/session choices cancel pending Latest selection; delayed results must not replace a newer choice |
| `ErrorBoundary` / `ErrorDisplay` / `ErrorMessage` | Error handling chain                                                                     |
| `DriverHeadshot`                                  | Lazy-loaded driver photo                                                                 |
| `AppLogo`                                         | Brand mark                                                                               |
| `Seo` / `RouteSeo`                                | Per-route `<head>` meta tags + JSON-LD from `seo-routes.json` (helpers in `Seo/seo.ts`); data-driven pages (driver/team profiles) override via `hooks/usePageSeo.ts` |
| `ResizeHandle`                                    | Drag handle for split-panel layouts                                                      |
| `Weather`                                         | Weather icon/badge overlay                                                               |
| `HighlightsDialog`                                | Session highlights from the FORMULA 1 YouTube channel (Schedule session rows): tries the privacy-enhanced player (`youtube-nocookie.com` via `lib/youtubePlayer.ts`); on a player error (FOM blocks most embeds), a script failure or `HIGHLIGHTS_PLAYER_TIMEOUT_MS` it shows the thumbnail + "Watch on YouTube" and tracks `highlights_player_fallback`. While the player is up, the footer also links to YouTube |
| `CircuitSummary`                                  | Schedule card strip: baked-geometry track outline (start/finish tick, red direction arrow) + length (unit setting), turns, direction, circuit type, pit loss (normal · SC). Geometry loads per card via `useCircuitGeometry` |
| `ScheduleMap`                                     | Schedule page Map layout: SVG world map (baked land, graticule), initially showing the whole world, one marker per round (round number; next/live red, completed muted), screen-space clusters (click zooms in, or lists co-located rounds such as testing + GP), season route arcs (completed solid, remaining red dashed), drag pan, desktop wheel zoom, +/−/fit buttons, "Current weekend" button (selects the live/next round and zooms to `SCHEDULE_MAP_FOCUS_VIEW_DEG`), legend + season travel distance below the map, selected round's card (rendered by the page) in a side panel with prev/next. Side by side from `lg`, stacked below |
| `StandingsPodium`                                 | Standings Drivers/Constructors tabs: top-three cards above the table (medal position in `podium-*` tokens, team-colour top bar, headshot for drivers, points + gap to leader, profile link) |
| `PointsProgression` (`PointsProgressionChart`)    | Cumulative championship points per round (Standings → Progression)                       |
| `TitleOutlook` (`TitleOutlookBanner`)             | "N drivers in contention / X clinched" summary above the standings tables                |
| `TeammateComparison`                              | Qualifying / race / points head-to-heads per team (Standings → Teammates)                |
| `ResultsGrid`                                     | Drivers × rounds finishing positions/points, colour-coded (Standings → Results)          |
| `DriverProfile`                                   | Driver profile page pieces: stat tiles, finish distribution, round-by-round results (quali → finish → championship position) |
| `MaybeLink`                                       | Router `Link` when `to` is set, plain `<span>` otherwise. Shared standings components take optional `driverHref` / `teamHref` / `href` / `raceHref` props and only link when given them (their tests need no router). `raceHref` uses `roundReplayPath()` (`utils/url.ts`) → `/?year&meeting&session&view=tracker&focus=` |
| `ConstructorProfile`                              | Team profile page pieces: stat tiles (1-2s, double points…), driver line-up with points share, per-car round results |
| `CommentaryPanels`                                | Tabbed side panel (`CommentaryTab`: rc / radio / pits / passes / moments / chapters / weather); lazy-loads each feed. `keyMoments.ts` builds Key Moments, `CommentaryJumpButton` seeks to an item. Every feed renders items with `CommentaryRow` (time + type badge left, team-coloured driver code + title, mono meta line, actions; upcoming items dimmed in "All" mode) and styles from `commentaryList.ts`; its opt-in `compact` layout is shared by the race-control and driver pit-history hover panels, with `PitFeed.compact` forwarding it to pit rows. Qualifying feeds group only into Q1/Q2/Q3 (untagged messages take the phase in effect) |
| `Pits` (`PitFeed`)                                | Pit stop feed (commentary "pits" tab); the first stopper's row shows its undercut/overcut battle (`pitBattles` prop from `RaceWeekend`) |
| `TyreChange`                                      | Old compound + laps → new compound + age; `compact` variant for inline text              |
| `LiveDataNotice`                                  | Legacy banner components, no longer mounted: OpenF1 paid-access information and the project support link appear in `RaceWeekend`'s access-required panel instead. `SessionSimulation.tsx` decorates that panel and Home's hero with synthetic cars on the selected session or meeting's baked circuit, drawn with the 2D map's layers (`MapBackground`, `TrackSurface` gradient asphalt, start/finish, direction arrows; kerbs and S1/S2 gates follow `mapShowKerbs` / `mapShowSectorMarkers`). `useCachedSimulationDrivers` in `hooks/useSession.ts` supplies team colours from the selected session (optional for meeting-only previews) or nearest cached session in the same year; Home falls back to the decorative `SESSION_SIMULATION_PREVIEW_COLORS` palette, while the access-required background stays neutral if unavailable (no API calls, explicitly labelled, static with reduced motion). A requestAnimationFrame loop over the pure `simulationModel.ts` moves the cars and stages random safety-car periods: the SC leaves the baked pit lane (lazy-imported `data/pitLanes`; start line if missing or misaligned), the field catches and queues behind it, and after `SESSION_SIMULATION_SC_LAPS` it returns to the pits and racing resumes. Incidents are weighted picks (`SESSION_SIMULATION_INCIDENT_WEIGHTS`) between a safety car, a local yellow flag (highlighted lap stretch where cars slow, no overtaking) and a red flag (track tinted red, field brakes to a stop in order, then restarts); each shows a toned flag banner (`SESSION_SIMULATION_SC_*`, `_YELLOW_*`, `_RED_*` in `constants.ts`) |
| `DialogHeader`                                    | Shared modal header (Settings, How it works, About, catch-up) in the legal-page style: red eyebrow strip + mono meta, black uppercase title, square close button |
| `TooltipCard`                                     | Shared tooltip card styling                                                              |
| `Button`                                          | `buttonClass(variant, size)` (`primary` red fill / `secondary` bordered, red hover / `quiet` muted; `md` / `sm` / `block`) for buttons and `<Link>`s, `<Button>`, `FOCUS_RING` for custom controls |
| `UI`                                              | Internal shared entry point for Button/styles, DialogHeader, TooltipCard and extracted Toggle, SettingRow, OptionRow, SectionHeader, Segmented, Chip and ChipField. Co-located Storybook stories use real components, local state and theme tokens, without API calls. The old SettingsModal/SettingsPrimitives path remains a compatibility re-export |

---

## 6. State Architecture

### 6a. Zustand stores

| Store         | File                 | Persisted?                       | Purpose                                                   |
| ------------- | -------------------- | -------------------------------- | --------------------------------------------------------- |
| `useTimeline` | `timeline/clock.ts`  | No                               | Playback state: `t`, `playing`, `speed`, `sessionStartMs`, `realTimeWindows` (spans forced to 1x: race start and standing restart lights) |
| `useTimingHistory` | `stores/timingHistory.ts` | No | Active timing-history preview and click-pinned dialog; blocks competing histories until closed |
| `useRadioPlayback` | `stores/radioPlayback.ts` | No | Singleton team-radio `<audio>` session, meter progress and driver-column playing state |
| `useSettings` | `stores/settings.ts` | Yes (localStorage via `persist`) | All `AppSettings` flags; `amplitudeSessionReplayEnabled` opts out of Amplitude Session Replay; `mapRingShowPitWindowOutcomes` is a ring-only toggle, default off; `mapFollowFocusedCar` (2D + 3D follow camera, quick-settings toggle) is off by default; `mapShowDriverHeatmap` (focused driver's speed / lap delta / braking overlays + legend, map quick settings toggle; off skips the lap's car data) is off by default; `replayWelcomeSeen` remembers that the first-use prompt was offered and survives settings reset |

### 6b. TanStack Query keys (convention)

```
["meetings", year]
["latestMeeting"]
["latestSession"]
["sessions", meetingKey]
["sessions-year", year]   (useSeasonSessions — shared by schedule + standings)
["drivers", sessionKey]
["positions", sessionKey]
["intervals", sessionKey]
["laps", sessionKey, driverNumber?]
["stints", sessionKey]
["startingGrid", sessionKey, meetingKey]
["raceControl", sessionKey]
["teamRadio", sessionKey]
["weather", sessionKey]
["overtakes", sessionKey]
["sessionResult", sessionKey]
["championshipDrivers", sessionKey]
["championshipTeams", sessionKey]
["location-chunk", sessionKey, chunkIndex]
["pits", sessionKey]
["carDataWindow", sessionKey, driverNumber, windowIndex]
["allCarDataWindow", sessionKey, windowIndex]
["carDataForLap", sessionKey, driverNumber, lapNumber]
["standingRestart", sessionKey, driverNumber, searchFromMs]
```

**Rules**: `staleTime: Infinity` for historical sessions; `staleTime: 0` + `refetchInterval: LIVE_POLL_FAST_MS | LIVE_POLL_SLOW_MS` for active sessions. Never manually invalidate historical queries.

`useSessions` seeds meeting metadata from cached `sessions-year` data and keeps fully finished meetings fresh indefinitely, so historical selections do not require a calendar request during live API restrictions. A calendar refresh auth error must not block a replay whose selected-session metadata and timing are already available.

---

## 7. Key Algorithms

### Location interpolation (`timeline/interpolate.ts`)

- GPS samples arrive at ~3.7 Hz from OpenF1.
- `buildIndex()` converts raw `{t, x, y}` points to typed arrays (`Float64Array` / `Float32Array`) — **zero heap alloc on every frame**.
- `interpolateXY(idx, t)` does a binary bisect + lerp, called at 60 fps × 20 drivers.
- `buildStepIndex` / `stepAt` serve discrete-update data (positions, intervals, weather).

### Chunked location streaming (`hooks/useLocationChunks.ts`)

- Session GPS is split into **5-minute chunks** (`CHUNK_MS = 300_000 ms`).
- Current + next chunk are always loaded; prefetch starts 60 s before the boundary.
- Eviction radius: 4 chunks either side of current position are retained; older chunks are garbage-collected.

### Rate limiter (`api/client.ts`)

- Sliding-window: `RATE_MAX_PER_SECOND` / `RATE_MAX_PER_MINUTE` (kept under OpenF1's free-tier 3 req/s, 30 req/min).
- Responses served from the proxy cache (`X-Cache: EDGE | KV`, exposed via CORS) give their slot back, so cached data isn't throttled; only misses count. The queue is FIFO — hooks subscribed first fetch first.
- Returning a cached slot reschedules a later queue timer immediately; every wake-up still checks both sliding windows and global 429 backoff.
- Concurrent identical GETs (same URL) are deduplicated via `inFlightJsonRequests` map.
- On HTTP 429 the client honours `Retry-After` with exponential backoff (up to `RATE_MAX_RETRIES`).
- Sentry distributions separate rate-limiter wait (`request_queue_time`), fetch-to-headers (`response_time`) and successful JSON body download/parsing (`response_body_time`); queue/body metrics carry the endpoint name.

### Toast event queue (`timeline/events.ts`, `hooks/useEventToasts.ts`)

- `buildToastEvents()` merges laps, pits, race control, overtakes, team radio and resolved pit battles (`undercut`, at the end of the rival's out-lap) into a single sorted `ToastEvent[]`. A new toast kind also needs `TOAST_KIND_CHIP_META` in `constants.ts`, a row in `CommentaryPanels/ToastEventRow.tsx`, a toast component in `EventToastStack`, a `toast*` setting and the filter in `RaceWeekend`.
- `useEventToasts` advances forward through the array as `t` increases; on a backwards seek or large forward jump (`> TOAST_JUMP_THRESHOLD_MS`) the seen-set and queue are cleared.
- A `useCatchupSummary` hook fires when `t` jumps ≥ `CATCHUP_JUMP_THRESHOLD_MS`, collecting all crossed events into a summary modal.

### Corner analysis (`utils/cornerAnalysis.ts`, `components/CornerAnalysis`)

- Telemetry distance is integrated from speed, so it drifts per lap. `alignLap()` anchors each lap at the timing lines it crosses (lap start extrapolated from the first sample, official S1/S2 lines, finish) and rescales piecewise onto the reference lap (Driver A = chart axis). Segment deltas therefore sum exactly to the official lap-time gap.
- `buildLapSegments()` tiles the lap into straights + corner zones (from `buildCornerZones`); `segmentDeltas()` gives time gained/lost per segment (+ = slower than reference).
- `analyzeCornerZone()` reports entry/min/exit speed, braking point (short brake-signal dropouts bridged, `CORNER_BRAKE_GAP_M`) and return to full throttle, relative to the reference lap's slowest point.
- Clicking a corner calls `focusTelemetryCharts()` (`components/TelemetryChart/sync.ts`) to zoom every chart.

### Standing computation (`utils/standings.ts`)

- Pure function `computeStandings(sessions, results, info)` — deterministic, fully unit-tested.
- Trusts `SessionResult.points` when present (API value); derives from position table otherwise.
- Handles Sprint sessions with a separate `SPRINT_POINTS` table.
- `useStandings` only considers finished Race/Sprint sessions, fetches one `session_result` per round (shared `["sessionResult", key]` cache) for wins/podiums and the progression chart, and fetches main-qualifying results only when the Teammates tab is open.
- Title outlook (`utils/championship.ts`): remaining points = 25 per GP (+1 fastest lap up to `FASTEST_LAP_POINT_LAST_YEAR`) and 8 per Sprint (double the top-two slots for teams). A rival who can only draw level stays a contender (countback).

### Ring view (`utils/lapProgress.ts`, `components/TrackRing/`) — details in `docs/RING_VIEW.md`

- A dial spaced by **time** (MultiViewer's "Circle of Doom"): the angle between two cars is their gap, a pit stop is a fixed slice.
- Cars are projected onto the 2D outline's nearest segment (windowed search, `RING_SEARCH_WINDOW`) → lap fraction; `lapTimeProfile.ts` turns distance into time: the shape comes from the session's fastest pooled clean laps (stable markers), the lap time from recent laps. `toDisplay` / `displayArc` (`ringModel.ts`) apply the profile and the flip to everything drawn.
- Pit-lane cars use the baked path (`data/pitLanes.ts`) on an inner arc. Only `RaceWeekend`'s position-timeline leader reads LEAD (OpenF1 reports stale 0 s intervals during pit cycles).

### 3D map (`components/TrackMap3D/`, `utils/georef.ts`) — details in `docs/TRACK_MAP_3D.md`

- Persisted `mapView3dKerbs` (default on) and `mapView3dRunoff` (default off) control surface visibility in full Track Map settings and 3D quick settings. They are independent of 2D kerbs and trackside barriers; toggling them does not recreate the map.
- `trackSurface.ts` separates detected `cornerRuns` from `racingKerbRuns` (inside apex and outside entry/exit). `cornerRunoff` supplies tapered, variable-depth outside aprons to both the surface and `trackside.ts` barriers; these are geometry-based estimates, not surveyed boundaries. Street circuits retain walls without run-off.
- Georef: each circuit's F1 frame is fitted (similarity + ICP) to a bacinger/f1-circuits trace at bake time (`scripts/fetch-georef.mjs` → `data/circuit-georef.json`); runtime projects with `f1ToLngLat` (Pitfall 13).
- The georef `--latest` GitHub API lookup uses `GH_TOKEN` (or `GITHUB_TOKEN`); the circuit update workflow supplies its built-in token to avoid unauthenticated runner rate limits. Raw trace downloads remain unauthenticated.
- `TrackMap3D.tsx` owns the map and a single RAF loop (cars, trail, camera); everything else is pure builders (`trackSurface.ts`, `trackOverlays.ts`, `carLayers.ts`, `cameraModes.ts`, `atmosphere.ts`).
- Car updates use back-pressure (`carSync.ts`), never a timer; the camera aims at the instant actually on screen (`cameraTime`). `?debug=map3d` logs per-frame cost and car latency.
- Settings are `mapView3d*` in `stores/settings.ts`. Each `new mapboxgl.Map` is a billed load — keep the map while the circuit is unchanged.
- Camera mode is in the URL (`?cam=`, owned by `RaceWeekend`); the TV camera (`timeline/director.ts`) never changes the app's focused driver.

### Track map geometry (`hooks/useTrackMap.ts`)

- Preferred: static `circuitGeometry` data keyed by `circuit_key` (pre-processed SVG paths).
- Fallback: derive from first clean lap's GPS trace via convex hull + polyline simplification.
- Final transform: normalise coordinates into `TRACK_SVG_W × TRACK_SVG_H = 600 × 400` SVG viewport with `TRACK_SVG_PAD = 24` padding.
- The outline is fitted before the broadcast rotation, so `TrackMap` refits the rotated outline to the visible pane (`fitRotatedTrack` / `visibleViewSize` in `trackCamera.ts`): scale ≤ `TRACK_FIT_ZOOM`, centred, `TRACK_SVG_PAD` margin. The user's zoom is relative to that fit; the fit fades out as the follow-cam zooms in.

---

## 8. Conventions & Rules

### File conventions

- **Constants**: every magic number lives in `src/constants.ts`. Never inline a bare `300_000` — import the named constant.
- **API types**: never extend or re-define `api/types.ts` interfaces in component files. Derive local types via `Pick` / `Omit` / mapped types.
- **Pure utils**: functions in `utils/` and `timeline/` must be pure (no React imports). They are unit-tested in `*.test.ts` files alongside them.
- **Hooks**: all data-fetching hooks live in `hooks/`. Component files must not call `api.*` directly — always go through a hook.

### Naming

- Hook files: `useXxx.ts` (data hooks) or `useXxx.tsx` (when JSX is needed in tests only).
- Components: `PascalCase/PascalCase.tsx` under `components/`.
- Tests: co-located `*.test.ts` / `*.test.tsx` next to the module under test.

### Typing

- `strict: true` is enabled. Avoid `any` — prefer `unknown` + type guards.
- The `Driver.country_code` field is deprecated (use the JSDoc `@deprecated` tag for new deprecated fields).
- `Pit.pit_duration` is deprecated; prefer `lane_duration` then `stop_duration`.

### Styling

- Tailwind utility classes only. No CSS-in-JS.
- **Design tokens** (`src/designTokens.ts`) are the only colours. `tailwind.config.ts` turns each into a CSS variable (`--color-*`, overridden under `html.light`) and replaces Tailwind's default palette, so `bg-red-500` generates nothing. ESLint rejects arbitrary hex classes (`bg-[#…]`), pixel font sizes (`text-[10px]`) and default-palette shades.
  - Neutrals: `fg` (text, white in dark mode — use `text-fg`, not `text-white`), `track` (page), `sunken` (map/chart wells), `surface` (cards), `panel` (controls, default border), `line` (strong border), `muted`, `faint`.
  - Tones `purple` `green` `yellow` `orange` `red` `blue` `teal`, each with `DEFAULT` (fills, F1 timing text), `-on` (contrast-safe text on solid fills), `-fg` (text on the page or tint), `-line` (chip border), `-tint` (chip/row background): use `bg-green text-green-on` for a solid badge or `border-orange-line bg-orange-tint text-orange-fg` for a tinted chip. Brand: `f1red` (+ `f1red-hover`, `f1red-fg` for red text); `podium-gold/silver/bronze`.
  - `text-white` / `text-black` are for fixed-colour fills such as `bg-f1red` or `bg-white`; use `text-<tone>-on` on theme-aware semantic fills.
  - Canvas, chart series, Mapbox paint and SVG attributes can't read CSS variables: use `TOKEN_HEX` (dark values) or a `constants.ts` colour map, never a new hex literal.
- Dark mode is the default; `light` class on `<html>` activates light mode (toggled by `LightModeGate` in `App.tsx`). Tokens handle it — don't branch on `lightMode` for class names. The `light:` variant exists for the rare light-only tweak (e.g. a softer shadow).
- Type scale (font-size only, set leading separately): `text-micro` 8px, `text-tiny` 9px, `text-caption` 10px, `text-small` 11px, `text-compact` 12px, `text-body` 13px, `text-stat` 22px; Tailwind `text-sm` and up above that. Uppercase letter-spacing: `tracking-wider` / `widest`, `tracking-caps` (0.12em, titles/buttons), `tracking-eyebrow` (0.16em), `tracking-spaced` (0.2em).
- Typography roles are defined in `FONT_FAMILIES` (`designTokens.ts`) and loaded locally in `main.tsx`: `font-display` for page-level `h1` headings, `font-sans` for interface text, and `font-mono` for data readouts.
- Corners: `rounded-sm` (2px) for panels, buttons, chips and dialogs; `rounded-full` only for dots, avatars and pills. Layers: `z-10` / `z-20` inside panels, then `z-overlay` < `z-modal` < `z-tour` < `z-popover` < `z-tooltip`.
- Buttons come from `components/Button`; keyboard focus is a global brand-red `:focus-visible` outline (`index.css`), or `FOCUS_RING` on controls that draw their own.

### Testing

- Run: `yarn test` (Vitest + coverage). Watch mode: `yarn test:watch`.
- Pure utility functions must have unit tests. UI components use Testing Library.
- Coverage output goes to `coverage/`.

### Build

```bash
yarn dev          # Vite dev server
yarn build        # sitemap generation → tsc → vite build → route shells
yarn lint         # ESLint
yarn test         # Vitest with coverage
```

---

## 9. Live vs Historical Sessions

`isSessionLive(session)` returns `true` when `now` falls within `[date_start - 30 min, date_end + 30 min]`.
`Nav`'s cold-load / Latest selection and its event picker treat a meeting or session as started from that same pre-start buffer, so visitors land on a session about to go live (and see the access-required panel if OpenF1 is gated) rather than the previous one.

Live sessions:

- Use `refetchInterval` polling: `LIVE_POLL_FAST_MS` for timing-critical data (positions, intervals, laps), `LIVE_POLL_SLOW_MS` for the rest (weather, race control, radio, overtakes…).
- Stop polling an endpoint after HTTP 401/403; these are access restrictions, not transient loading failures. GPS auth failures also stop adjacent-chunk prefetch. When core access is denied and drivers/positions are unavailable, `RaceWeekend` pauses playback and shows an access-required state instead of loading/broken panels; usable cached timing remains available.
- Skip IndexedDB persistence (`staleTime: 0` marks them stale on restore).
- Show real-time leaderboard updates.
- `useOpenF1LiveMqtt` (mounted by `RaceWeekend`) subscribes to OpenF1 MQTT topics (`v1/position`, `v1/intervals`, `v1/laps`, `v1/pit`, `v1/stints`, `v1/race_control`, `v1/team_radio`, `v1/weather`, `v1/overtakes`) and merges rows into the same query keys via `setQueryData`. Needs `VITE_OPENF1_MQTT_*` credentials; polling remains the fallback. MQTT-only data is not persisted (Pitfall 7).
- Optional shared event history collects timing and event MQTT topics independently of viewers, retains them for six hours after the scheduled session end, and hydrates the same query caches via `useLiveHistory`. GPS and car telemetry are excluded. History is best-effort and always warns that events may be missing; it does not supply driver metadata or bypass the live REST access gate. Enablement, credentials, limits and deployment are documented in `proxy/README.md`.
- Joining an in-progress live session without a timed link starts playback at 1x at the live edge. Once available history and event feeds settle, a single catch-up summary shows earlier events without stopping playback; it respects the catch-up setting and is independent of toast filters. Timed links retain their requested playhead.

Historical sessions:

- All queries have `staleTime: Infinity` — data never re-fetched once cached.
- Cache is persisted to IndexedDB (`QUERY_PERSIST_MAX_AGE_MS`).
- Full replay scrubbing is available.
- Playback URL sync only writes for the currently selected session and merges into the current browser URL, so queued playhead updates cannot restore an older session.

Replay startup is progressive: metadata, drivers, current visible GPS, positions,
intervals, laps and race control load first. Stints, pits, grid, results, overtakes,
radio, weather and all-driver telemetry follow once essential requests and the
visible GPS window settle. A failed essential request also releases secondary
feeds; seeks and view changes do not re-disable them after release. Loading
status never covers the entire replay, and failed requests have an explicit retry
action. `useReplayStartup.ts` reports data-readiness milestones (not map paint);
see `docs/ANALYTICS_EVENTS.md`.

First-use activation: the tour is opt-in via "Take a tour" in the dismissible
welcome dialog or Help. The dialog uses `DialogHeader`, traps keyboard focus,
locks background scrolling and closes via Escape, backdrop or its close button.
The primary welcome action loads the destination GPS
window, then switches to the tracker (map tab on phones), seeks to the start-light
lead-in and plays at 1x. Non-race sessions or unavailable race-start timing use
"Play replay" from session start. Empty/error GPS responses leave playback paused
and offer retry; session switches/unmounts invalidate pending welcome playback.
The introductory seek skips its catch-up summary (`useCatchupSummary.skipNextSeek`)
so a second dialog does not interrupt the preview; later user seeks behave normally.
The prompt is offered only once (`replayWelcomeSeen`, retained on reset), and
never interrupts returning visitors, live playback or shared moment/focus/camera
links. It does not mark the optional tour completed.

Map HUDs, map lap telemetry and `FocusedTelemetry` share the same startup gate
through their optional `telemetryEnabled` prop (default true for other callers);
`useCarDataWindow` and `useCarDataForLap` accept an optional enabled gate while
retaining canonical query keys.

---

## 10. API Surface (OpenF1)

Base URL: `https://api.openf1.org/v1`

Endpoints used (all GET, JSON array response):

| Endpoint                | Key params                                        |
| ----------------------- | ------------------------------------------------- |
| `/meetings`             | `year`                                            |
| `/sessions`             | `meeting_key` or `year`                           |
| `/drivers`              | `session_key`                                     |
| `/location`             | `session_key`, `driver_number?`, `date>`, `date<` |
| `/car_data`             | `session_key`, `driver_number?`, `date>`, `date<` |
| `/laps`                 | `session_key`, `driver_number?`, `position>=`     |
| `/position`             | `session_key`                                     |
| `/intervals`            | `session_key`                                     |
| `/pit`                  | `session_key`                                     |
| `/stints`               | `session_key`                                     |
| `/race_control`         | `session_key`                                     |
| `/team_radio`           | `session_key`                                     |
| `/weather`              | `session_key`                                     |
| `/session_result`       | `session_key`                                     |
| `/starting_grid`        | `session_key`                                     |
| `/overtakes`            | `session_key`                                     |
| `/championship_drivers` | `session_key`                                     |
| `/championship_teams`   | `session_key`                                     |

Authentication: optional bearer token via `VITE_OPENF1_API_KEY` env var (`.env.local`). API is free-tier without a key.

### Environment variables (`.env.example` → copy to `.env.local`)

| Variable                                                                 | Purpose                                                          |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| `VITE_OPENF1_API_BASE`                                                   | API base; unset = `api.openf1.org/v1`, production = the proxy    |
| `VITE_PUSH_API_BASE`                                                     | Device notification Worker origin (no `/v1`), defaults to `https://proxy.f1replay.app`; backend remains disabled until provisioned |
| `VITE_OPENF1_API_KEY`                                                    | Optional bearer token                                            |
| `VITE_OPENF1_MQTT_WSS_URL` / `VITE_OPENF1_MQTT_USERNAME` / `VITE_OPENF1_MQTT_TOKEN` | Live MQTT push (optional)                             |
| `VITE_MAPBOX_TOKEN`                                                      | Public Mapbox token; unset hides the 3D map                      |
| `VITE_SENTRY_DSN`                                                        | Sentry (disabled on localhost regardless)                        |
| `VITE_GA_MEASUREMENT_ID`                                                 | GA4 (see `docs/ANALYTICS_EVENTS.md`)                             |
| `VITE_AMPLITUDE_API_KEY`                                                 | Amplitude key override (public; default built into `lib/amplitude.ts`) |
| `VITE_APP_VERSION`                                                       | Release string (set by CI from `versioning.yml`)                 |

Source maps are uploaded to Sentry only from GitHub Actions (`disable: !env.GITHUB_ACTIONS` in `vite.config.ts`), so local and pre-commit builds never upload. Don't remove that gate — `.env.sentry-build-plugin` holds a real token.

---

## 11. Common Pitfalls for Agents

1. **Don't call `api.*` from components.** Use the hooks in `hooks/useSession.ts` (or create a new hook). Direct API calls bypass rate limiting and caching.
2. **`t` is session-relative ms, not UTC.** To get UTC: `sessionStartMs + t`. Mixing the two causes off-by-many-hours bugs in date filters.
3. **`team_colour` from OpenF1 lacks a `#` prefix.** Always use `teamColor()` from `utils/color.ts`.
4. **`team_name` from OpenF1 is not canonical** (varies across sessions). Use `canonicalTeamName()` from `utils/identity.ts` before grouping/comparing.
5. **`pit_duration` is deprecated** for sessions after the 2024 US GP. Use `lane_duration ?? pit_duration`.
6. **Rate limiter is automatic** — do not add manual `setTimeout` delays around API calls. The client queue handles ordering.
7. **Each query is persisted to IndexedDB individually** (structured clone, restored lazily inside its queryFn; `queryPersistencePolicy.ts` excludes location/car-data windows). Query data must be structured-cloneable (no functions). Data written only via `setQueryData` is not persisted. Bump `CACHE_BUSTER` in `queryPersister.ts` after an API shape change.
8. **`Float32Array` coords in `LocationIndex`** have reduced precision vs JS `number`. This is intentional for performance. Do not convert back to `number[]` arrays in hot paths.
9. **`SPEEDS`** (`[1,2,4,8,16]`) and `MAX_FRAME_STEP_MS` (`250`) are the only safe values for playback. Do not introduce arbitrary speed multipliers.
10. **SEO routes** are generated at build time from `seo-routes.json`. Add new deep-linkable pages to this file and run `yarn generate:sitemap`. Parametrised routes go in `PATTERN_ROUTES` (`Seo/seo.ts`) and call `usePageSeo` once their data loads. Social images must be PNG (`public/og-cover.png`, rasterised from `og-cover.svg`) — SVG `og:image` is ignored by X/Facebook/Slack. Route shells rewrite the crawlable `#shell-title` / `#shell-description` in `index.html`, and the `#route-jsonld` script id is shared by `index.html`, the shells and `RouteSeo` so it's replaced, never duplicated.
11. **Start-light sounds** play `public/sounds/start-light.mp3` as each light comes on (synthesized beep if it's missing); lights out is silent. Only commit audio you have the rights to. Light pacing is `START_LIGHT_INTERVAL_MS` / `START_LIGHTS_HOLD_MS` in `constants.ts`. The sequence always plays at 1x: the clock drops to 1x when it enters a `realTimeWindows` span and restores the previous speed at lights out. Standing restarts after a red flag get the same sequence: race control only announces "STANDING START", so `useStandingRestarts` reads lights out from the leader's car data.
12. **Team radio playback** (panel, toasts, catch-up) must go through `RadioAudio`, which plays the `public/sounds/radio-intro.mp3` chime and starts the clip after `RADIO_INTRO_LEAD_MS`. Don't render a bare `<audio autoPlay>` for radio.
13. **3D map coordinates**: never hand raw OpenF1 x/y to Mapbox — project with `f1ToLngLat(getCircuitGeoref(...), x, y)`. Circuit data is kept current by `.github/workflows/update-circuits.yml` (weekly + manual): `fetch-circuits.mjs` (MultiViewer) → `bake-gps-circuits.mjs` (venues MultiViewer lacks, from the newest session's fastest clean lap, so from FP1; `source: "openf1-gps"`, no corners/marshal sectors; replaced automatically once MultiViewer has the venue) → `fetch-georef.mjs --latest` (bacinger trace matched automatically by length + best fit; `BACINGER_OVERRIDES` only if it picks wrong) → `fetch-pit-lanes.mjs` (missing circuits only; `--all` to rebuild) → `fetch-runoff.mjs` (run-off look for circuits without an entry, from OpenStreetMap via Overpass; never overwrites `curated`; `--report` compares the classifier with every entry; review `osm` entries and mark them `curated`). It runs type-check + tests, commits the data straight to `main` and dispatches the deploy (Actions can't open PRs in this repo). Locally the same scripts need `node --use-system-ca` behind TLS inspection (Node ≥ 23.8). Tests fail if a geometry file has no georef, a georeferenced circuit has no run-off entry, or a surface polygon self-intersects. `mapbox-gl` must only be imported from the lazy `TrackMap3D` chunk (type-only imports elsewhere are fine); production needs the `VITE_MAPBOX_TOKEN` repo variable/secret.
14. **Coarse time must stay trailing-edge**: `useCoarseTime` delivers the last value after a throttled burst. A leading-edge-only throttle leaves every `tSlow`-driven panel (flags, badges) stuck after a paused seek (e.g. restoring `?t=`).
15. **App tour targets**: tour steps find elements by `data-tour` (`TOUR_TARGET` in `components/AppTour/targets.ts`, never class names). Desktop and phone layouts are both in the DOM, so each layout has its own target. When you move or remove a toured element, move its attribute and update `steps.ts`; bump `TOUR_VERSION` (`constants.ts`) when the tour meaningfully changes. Tours are opt-in, never automatically opened.

---

## 12. Other Docs — what is current

Read the code over any plan below; most `docs/` files are snapshots from mid-2026 whose work has shipped.

| File                                   | Status / use                                                                |
| -------------------------------------- | --------------------------------------------------------------------------- |
| `docs/ANALYTICS_EVENTS.md`             | **Current reference** — every GA4 event; update when adding `trackEvent()` calls |
| `docs/TRACK_MAP_3D.md`, `docs/RING_VIEW.md` | **Current reference** — 3D map and ring view internals (update with those components) |
| `docs/OPENF1_LIVE_API_USAGE.md`        | **Current reference** — querying OpenF1 directly, mapping to `api/`         |
| `proxy/README.md`                      | **Current reference** — proxy TTLs, cache warming, KV maintenance           |
| `docs/DESIGN.md`                       | **Current reference** for design intent, tokens and component patterns (values live in `src/designTokens.ts`) |
| `docs/DESIGN_REWORK_V2.md`, `docs/MOBILE_DESIGN.md` | Design intent (rework, mobile layout); visual reference only — their hex values predate the tokens |
| `docs/TRACK_RENDERING_PLAN.md`         | Background on baked circuit geometry (shipped)                              |
| `docs/PLAN.md`, `ROADMAP.md`, `FEATURES_ROADMAP.md`, `REMAINING_PLAN.md`, `REPLAY_FEATURE_PLAN.md`, `OPENF1_*_PLAN.md`, `TRACK_SECTOR_FLAG_VISUALIZATION_PLAN.md` | Historical plans — mostly shipped; don't treat as a to-do list |
| `docs/CODE_REVIEW_*.md`                | June 2026 review snapshots; findings may already be fixed                   |
| `.claude/debug-session-notes.md`       | Notes from one debugging session (URL churn from `useTimelineUrlSync`)      |

**Keeping this file current**: when you add a module, component, query key, setting group, env var or workflow, add a line here in the same change (Section 0 for new "where do I…" entry points, Section 3 for files, Section 5 for components) and bump "Last updated". `src/agentsDoc.test.ts` fails when a file in `hooks/`, `utils/`, `lib/`, `timeline/`, `stores/` or `data/` (or a `components/` folder) isn't mentioned here.
