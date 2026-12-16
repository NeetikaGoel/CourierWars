import type { ProfileBotStats, ProfileRecentMatch, ProfileStatsResponse } from "../../../common/apiType/ProfileApiType";

// Player level and record, worked out in the browser from the profile response.
// The level is cosmetic: it rewards playing and winning and is not used for matchmaking.

export interface PlayerProfileInput {
  user?: { name?: string | null; username?: string; isGuest?: boolean; createdAt?: string } | null;
  stats?: ProfileStatsResponse | null;
  recentMatches?: ProfileRecentMatch[];
  botStats?: ProfileBotStats;
}

export interface PlayerResult {
  result: "win" | "loss" | "draw" | string;
  endedAt: string;
  matchTimeMs: number;
  role: string;
  mode: "online" | "bot" | "practice" | string;
  opponent: string;
  endReason: string;
  difficulty: string;
  cityPlan: string;
}

export interface PlayerSummary {
  name: string;
  initial: string;
  isGuest: boolean;
  memberSinceYear: number | null;
  totalMatches: number;
  totalWins: number;
  winRatePct: number;
  courierMatches: number;
  courierWins: number;
  saboteurMatches: number;
  saboteurWins: number;
  favouriteRole: "courier" | "saboteur" | null;
  currentStreak: number;
  bestStreak: number;
  averageMatchMs: number | null; // over the recent list the server returns
  recent: PlayerResult[];
  xp: number;
  level: number;
  levelXp: number; // xp earned inside the current level
  levelSpan: number; // xp from this level to the next
  rank: string;
}

const XP_PER = {
  onlineMatch: 40,
  onlineWin: 60,
  botMatch: 25,
  botWin: 35,
  practiceMatch: 10,
};

const RANKS: [number, string][] = [
  [1, "Rookie"],
  [3, "Runner"],
  [5, "Veteran"],
  [8, "Elite"],
  [12, "Legend"],
];

// level L starts at 50 * L * (L - 1) xp: 0, 100, 300, 600, 1000, ...
export function levelFromXp(xp: number): { level: number; levelXp: number; levelSpan: number } {
  let level = 1;

  while (50 * (level + 1) * level <= xp) {
    level += 1;
  }

  const start = 50 * level * (level - 1);

  return { level, levelXp: xp - start, levelSpan: 100 * level };
}

export function rankFromLevel(level: number): string {
  return RANKS.reduce((rank, [from, title]) => (level >= from ? title : rank), RANKS[0][1]);
}

// online and bot matches together, newest first
export function playerResultsGet(profile: PlayerProfileInput): PlayerResult[] {
  const online: PlayerResult[] = (profile.recentMatches ?? []).map((match) => ({
    result: match.outcome,
    endedAt: match.endedAt,
    matchTimeMs: match.matchTimeMs,
    role: match.role,
    mode: "online",
    opponent: match.opponentName,
    endReason: match.endReason,
    difficulty: match.difficulty,
    cityPlan: "",
  }));
  const bot: PlayerResult[] = (profile.botStats?.recentMatches ?? []).map((match) => ({
    result: match.result,
    endedAt: match.endedAt,
    matchTimeMs: match.matchTimeMs,
    role: match.role,
    mode: match.mode,
    opponent: `${match.botIntensity.charAt(0).toUpperCase()}${match.botIntensity.slice(1)} bot`,
    endReason: match.endReason,
    difficulty: match.difficulty,
    cityPlan: match.cityPlan,
  }));

  return [...online, ...bot].sort((left, right) => right.endedAt.localeCompare(left.endedAt));
}

export function playerSummaryGet(profile: PlayerProfileInput): PlayerSummary {
  const stats = profile.stats ?? {};
  const bot = profile.botStats?.bot;
  const practice = profile.botStats?.practice;
  const recent = playerResultsGet(profile);
  const name = profile.user?.name || profile.user?.username || "Player";
  const onlineMatches = stats.totalMatches ?? 0;
  const onlineWins = stats.totalWins ?? 0;
  const totalMatches = onlineMatches + (bot?.matches ?? 0) + (practice?.matches ?? 0);
  const totalWins = onlineWins + (bot?.wins ?? 0) + (practice?.wins ?? 0);
  const courierMatches = (stats.courierMatches ?? 0) + (bot?.courierMatches ?? 0) + (practice?.courierMatches ?? 0);
  const courierWins = (stats.courierWins ?? 0) + (bot?.courierWins ?? 0) + (practice?.courierWins ?? 0);
  const saboteurMatches = (stats.saboteurMatches ?? 0) + (bot?.saboteurMatches ?? 0) + (practice?.saboteurMatches ?? 0);
  const saboteurWins = (stats.saboteurWins ?? 0) + (bot?.saboteurWins ?? 0) + (practice?.saboteurWins ?? 0);
  const firstNonWin = recent.findIndex((match) => match.result !== "win");
  let bestStreak = 0;
  let run = 0;

  for (const match of recent) {
    run = match.result === "win" ? run + 1 : 0;
    bestStreak = Math.max(bestStreak, run);
  }

  const xp = onlineMatches * XP_PER.onlineMatch
    + onlineWins * XP_PER.onlineWin
    + (bot?.matches ?? 0) * XP_PER.botMatch
    + (bot?.wins ?? 0) * XP_PER.botWin
    + (practice?.matches ?? 0) * XP_PER.practiceMatch;
  const levelInfo = levelFromXp(xp);
  const createdYear = profile.user?.createdAt ? new Date(profile.user.createdAt.replace(" ", "T")).getFullYear() : NaN;
  const recentTimeMs = recent.reduce((sum, match) => sum + match.matchTimeMs, 0);

  return {
    name,
    initial: name.trim().charAt(0).toUpperCase() || "P",
    isGuest: profile.user?.isGuest === true,
    memberSinceYear: Number.isFinite(createdYear) ? createdYear : null,
    totalMatches,
    totalWins,
    winRatePct: totalMatches ? Math.round((totalWins * 100) / totalMatches) : 0,
    courierMatches,
    courierWins,
    saboteurMatches,
    saboteurWins,
    favouriteRole: courierMatches + saboteurMatches === 0 ? null : courierMatches >= saboteurMatches ? "courier" : "saboteur",
    currentStreak: firstNonWin === -1 ? recent.length : firstNonWin,
    bestStreak,
    averageMatchMs: recent.length ? recentTimeMs / recent.length : null,
    recent,
    xp,
    ...levelInfo,
    rank: rankFromLevel(levelInfo.level),
  };
}
