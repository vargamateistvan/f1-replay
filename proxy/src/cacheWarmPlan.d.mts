export interface WarmSession {
  session_key: number;
  meeting_key: number;
  year: number;
  date_start: string;
  date_end: string;
}

export interface WarmUrl {
  url: string;
  refresh: boolean;
  group: string | null;
}

export function sessionUrls(session: WarmSession, base: string): WarmUrl[];
