// this file stores frontend profile api response types

export interface ProfileUserResponse {
  userId: number;
  username: string;
  name: string | null;
  email: string | null;
  isGuest: boolean;
  isRegistered?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProfileWinsByDifficulty {
  easy?: number;
  medium?: number;
  hard?: number;
}

export interface ProfileStatsResponse {
  preferredRole?: string;
  lastPlayedRole?: string | null;
  totalMatches?: number;
  totalWins?: number;
  totalLosses?: number;
  winRatePct?: number;
  courierMatches?: number;
  courierWins?: number;
  courierWinRatePct?: number;
  saboteurMatches?: number;
  saboteurWins?: number;
  saboteurWinRatePct?: number;
  courierWinsByDifficulty?: ProfileWinsByDifficulty;
  saboteurWinsByDifficulty?: ProfileWinsByDifficulty;
  fastestDeliveryMs?: number | null;
  bestSaboteurDelayMs?: number | null;
  totalObstacleEnergySpent?: number;
  abilityCounts?: Record<string, number>;
  hurdleCounts?: Record<string, number>;
}

export interface ProfileRecentMatch {
  matchId: number | string;
  role: "courier" | "saboteur" | string;
  outcome: "win" | "loss" | "draw" | string;
  endReason: string;
  difficulty: string;
  opponentName: string;
  matchTimeMs: number;
  deliveryProgressPct: number;
  endedAt: string;
}

// matches against the bot; "bot" is timed, "practice" has no timer
export interface ProfileBotModeStats {
  matches: number;
  wins: number;
  winRatePct: number;
  courierMatches: number;
  courierWins: number;
  saboteurMatches: number;
  saboteurWins: number;
}

export interface ProfileBotRecentMatch {
  matchId: number;
  mode: "bot" | "practice" | string;
  role: "courier" | "saboteur" | string;
  botIntensity: string;
  difficulty: string;
  cityPlan: string;
  result: "win" | "loss" | "draw" | string;
  endReason: string;
  endedAt: string;
  matchTimeMs: number;
}

export interface ProfileBotStats {
  bot: ProfileBotModeStats;
  practice: ProfileBotModeStats;
  winsByIntensity: Record<string, { matches: number; wins: number }>;
  fastestDeliveryMs: number | null;
  playTimeMs: number;
  hurdlesPlaced: number;
  recentMatches: ProfileBotRecentMatch[];
}

export interface ProfileResponse {
  user: ProfileUserResponse;
  stats: ProfileStatsResponse | null;
  recentMatches?: ProfileRecentMatch[];
  botStats?: ProfileBotStats;
}
