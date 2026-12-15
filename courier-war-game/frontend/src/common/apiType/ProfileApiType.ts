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

export interface ProfileResponse {
  user: ProfileUserResponse;
  stats: ProfileStatsResponse | null;
  recentMatches?: ProfileRecentMatch[];
}
