// Keep the chunk sizes aligned with src/constants.ts.
const LOCATION_CHUNK_MS = 2 * 60 * 1000;
const CAR_CHUNK_MS = 5 * 60 * 1000;

export function sessionUrls(session, base) {
  const { session_key: sk, year, meeting_key: meetingKey } = session;
  const startMs = Date.parse(session.date_start);
  const durationMs = Math.max(0, Date.parse(session.date_end) - startMs);
  const urls = [];
  const push = (endpoint, params, { refresh = false, group = null } = {}) => {
    const query = Object.entries(params)
      .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
      .join("&");
    urls.push({ url: `${base}/${endpoint}?${query}`, refresh, group });
  };

  push("meetings", { year }, { refresh: true });
  push("sessions", { meeting_key: meetingKey }, { refresh: true });
  push("sessions", { year }, { refresh: true });
  push("drivers", { session_key: sk }, { refresh: true });
  push("laps", { session_key: sk }, { refresh: true });
  push("position", { session_key: sk });
  push("intervals", { session_key: sk });
  push("pit", { session_key: sk }, { refresh: true });
  push("stints", { session_key: sk }, { refresh: true });
  push("race_control", { session_key: sk }, { refresh: true });
  push("team_radio", { session_key: sk }, { refresh: true });
  push("weather", { session_key: sk });
  push("session_result", { session_key: sk }, { refresh: true });
  push("starting_grid", { session_key: sk }, { refresh: true });
  push("overtakes", { session_key: sk }, { refresh: true });
  push("championship_drivers", { session_key: sk }, { refresh: true });
  push("championship_teams", { session_key: sk }, { refresh: true });

  for (const [endpoint, chunkMs] of [["location", LOCATION_CHUNK_MS], ["car_data", CAR_CHUNK_MS]]) {
    for (let idx = 0; idx <= Math.floor(durationMs / chunkMs); idx++) {
      push(endpoint, {
        session_key: sk,
        "date>": new Date(startMs + idx * chunkMs).toISOString(),
        "date<": new Date(startMs + (idx + 1) * chunkMs).toISOString(),
      }, { group: endpoint });
    }
  }
  return urls;
}
