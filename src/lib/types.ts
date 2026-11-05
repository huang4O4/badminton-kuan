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
  /** court number of the waiting team ("ทีมรอ") this player is reserved for, if any */
  reservedCourt: number | null;
}

export interface CourtView {
  courtNo: number;
  /** null = ว่าง; started false = รอเริ่ม; started true = กำลังเล่น */
  match: null | {
    id: string;
    started: boolean;
    startedAt: string;
    /** รอเริ่ม only: players still in a started game on another court (▶ locked until they finish) */
    busy: { playerId: string; courtNo: number }[];
    teamA: SessionPlayerView[];
    teamB: SessionPlayerView[];
  };
  /** waiting team the organizer arranged for this court ("คู่ถัดไปคอร์ท N"); may be incomplete */
  waiting: null | {
    teamA: SessionPlayerView[];
    teamB: SessionPlayerView[];
    /** members still in a started game on some court */
    busy: { playerId: string; courtNo: number }[];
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
  auto_start: boolean;
  updated_at: string;
}

export interface SessionState {
  session: SessionInfo;
  headcount: number;
  perPerson: number;
  courts: CourtView[];
  queue: SessionPlayerView[]; // waiting, in pick order (includes players reserved for a court)
  nextAuto: string[]; // playerIds the system would auto-pick next (empty when fewer than 4 free)
  resting: SessionPlayerView[];
  players: SessionPlayerView[]; // everyone (incl. left)
  gamesFinished: number;
  serverTime: string;
}
