
export type SPStatus = "waiting" | "playing" | "resting" | "left";

export interface SessionPlayerView {
  id: string; // session_players.id
  playerId: string;
  nickname: string;
  /** LINE profile picture when the player registered with LINE (null = initials) */
  pictureUrl: string | null;
  /** level name from this ก๊วน's list; null = ยังไม่มีระดับ (never auto-picked) */
  level: string | null;
  /** pairing points = place of `level` in the ก๊วน's list (1 = weakest); null when no level */
  points: number | null;
  status: SPStatus;
  gamesPlayed: number;
  /** pressed พร้อม since the ก๊วน was last opened: ไม่พร้อม shows 😴 พัก, else ยังไม่มา */
  arrived: boolean;
  /** 🛠 ผู้ช่วย: may run this ก๊วน's courts from /s/[code]/manage */
  helper: boolean;
  /** registered with LINE (can sign in on the share page), so can be made a helper */
  lineLinked: boolean;
  queuedAt: string;
  /** ids of the waiting teams ("ทีมถัดไป") this player is lined up in, in queue order (a player may plan several rounds) */
  queuedTeams: string[];
}

export interface CourtView {
  /** the real booked court number ("คอร์ท 5"), stored in matches.court_no and taken by the API actions */
  courtNo: number;
  /** what to show: same as courtNo */
  label: number;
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
}

/** One team in the shared waiting queue ("ทีมถัดไป #no"). Not tied to a court. */
export interface QueueTeamView {
  id: string;
  /** 1-based place in the queue */
  no: number;
  teamA: SessionPlayerView[];
  teamB: SessionPlayerView[];
  /** members not free right now, with the court they are on */
  busy: { playerId: string; courtNo: number }[];
  /** all present members are free: goes on the next free court */
  ready: boolean;
}

export interface SessionInfo {
  id: string;
  name: string;
  play_date: string;
  start_time: string | null;
  end_time: string | null;
  location: string | null;
  courts: number;
  /** the booked court numbers, in the organizer's order (length = courts) */
  court_numbers: number[];
  total_price: number;
  share_code: string;
  status: "scheduled" | "live" | "ended";
  auto_start: boolean;
  /** แจ้งเตือน LINE on for this round (off by default; switched off when the ก๊วน ends) */
  line_notify: boolean;
  /** รีเซ็ตแรงค์ time; games that ended before it don't count for the ranking (null = never reset) */
  rank_reset_at: string | null;
  /** ระดับมือ of this ก๊วน, weakest → strongest (set on create, fixed) */
  levels: string[];
  updated_at: string;
}

export interface RankEntry {
  playerId: string;
  nickname: string;
  pictureUrl: string | null;
  level: SessionPlayerView["level"];
  wins: number;
  losses: number;
  matches: number;
  winRate: number;
  /** null = ยังไม่ติดอันดับ */
  rank: number | null;
}

/** A finished game, newest first, for the rank tab history. */
export interface FinishedGame {
  id: string;
  courtNo: number;
  endedAt: string | null;
  winner: "A" | "B" | null;
  /** ended by the system (session closed after its end time): no winner, not counted */
  autoClosed: boolean;
  /** ended before the session's rank reset: kept in history but not counted */
  beforeReset: boolean;
  teamA: SessionPlayerView[];
  teamB: SessionPlayerView[];
}

export interface SessionState {
  session: SessionInfo;
  headcount: number;
  perPerson: number;
  courts: CourtView[];
  queue: SessionPlayerView[]; // waiting, in pick order (includes players lined up in a waiting team)
  teams: QueueTeamView[]; // shared waiting-team queue, in order
  nextAuto: string[]; // playerIds the system would auto-pick next (empty when fewer than 4 free)
  resting: SessionPlayerView[];
  players: SessionPlayerView[]; // everyone (incl. left)
  gamesFinished: number;
  rank: { ranked: RankEntry[]; unranked: RankEntry[] };
  history: FinishedGame[];
  serverTime: string;
  /** super_admin only: LINE notification usage for this month + this ก๊วน's friend count (null/absent otherwise) */
  lineAdmin?: LineAdmin | null;
}

/** LINE turn-notification status for the super_admin panel. */
export interface LineAdmin {
  /** pushes counted this month (own counter, may include unrefunded failures) */
  sent: number;
  /** monthly cap (LINE_MONTHLY_LIMIT or the default) */
  limit: number;
  /** LINE answered "monthly limit reached": no more sends this month */
  exhausted: boolean;
  /** players in this ก๊วน (not left) who are friends of the OA */
  friends: number;
  /** players in this ก๊วน (not left) */
  players: number;
}

/** Who is looking at the share page. */
export interface Viewer {
  /** logged in with LINE as a player (null = not logged in) */
  account: { name: string | null; picture: string | null } | null;
  /** this LINE account's entry in the session organizer's roster (null = not registered there yet) */
  player: { playerId: string; nickname: string; level: string | null; lineFriend: boolean } | null;
  /** the session's organizer (logged in as organizer): may end any game */
  isOrganizer: boolean;
  /** LINE OA add-friend link (null = LINE notify not configured) */
  addFriendUrl: string | null;
}
