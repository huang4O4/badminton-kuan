import type { Level } from "./levels";

export type SPStatus = "waiting" | "playing" | "resting" | "left";

export interface SessionPlayerView {
  id: string; // session_players.id
  playerId: string;
  nickname: string;
  level: Level;
  status: SPStatus;
  gamesPlayed: number;
  queuedAt: string;
}

export interface CourtView {
  courtNo: number;
  match: null | {
    id: string;
    startedAt: string;
    teamA: SessionPlayerView[];
    teamB: SessionPlayerView[];
  };
}

export interface SessionInfo {
  id: string;
  name: string;
  play_date: string;
  start_time: string | null;
  end_time: string | null;
  location: string | null;
  courts: number;
  total_price: number;
  share_code: string;
  status: "scheduled" | "live" | "ended";
  updated_at: string;
}

export interface SessionState {
  session: SessionInfo;
  headcount: number;
  perPerson: number;
  courts: CourtView[];
  queue: SessionPlayerView[]; // waiting, in pick order
  resting: SessionPlayerView[];
  players: SessionPlayerView[]; // everyone (incl. left)
  gamesFinished: number;
  serverTime: string;
}
