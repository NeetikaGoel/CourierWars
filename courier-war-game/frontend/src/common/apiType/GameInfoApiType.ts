// this file stores frontend types for GET /game/config and GET /matchmaking/stats
// every gameplay number shown in the ui should come from these payloads, not from frontend constants

export type DifficultyId = "easy" | "medium" | "hard";
export type RouteHelpMode = "safestRoute" | "shortestRoute" | "none";
export type HurdleEffect = "block" | "slow" | "hazard" | "signal" | "misdirect";
export type HurdleTarget = "road" | "signal" | "feature" | "intersection";
export type HurdleFootprint = "road" | "junction" | "feature";

export interface DifficultyProfile {
  id: DifficultyId | string;
  label: string;
  description: string;
  timerMs: number;
  routeHelp: RouteHelpMode | string;
  radarPingIntervalMs: number;
  hurdleDurationMultiplier: number;
  energyRecoveryPerSecond: number;
  activeHurdleCountMax: number;
  courierLives: number;
}

export interface CourierAbilityConfig {
  type: string;
  hotkey: string;
  label: string;
  description: string;
  durationMs: number;
  cooldownMs: number;
  movementMultiplier?: number;
  blockedEffectCount?: number;
}

export interface SaboteurHurdleConfig {
  type: string;
  hotkey: string;
  label: string;
  description: string;
  effect: HurdleEffect | string;
  target: HurdleTarget | string;
  footprint: HurdleFootprint | string;
  footprintAlongTiles?: number;
  movementMultiplier?: number;
  courierDistanceMinTiles: number;
  durationMs: number;
  durationMsMin: number;
  durationMsMax: number;
  cooldownMs: number;
  energyCost: number;
}

export interface GameConfigResponse {
  difficulties: DifficultyProfile[];
  courier: {
    baseMoveDurationMs: number;
    moveEarlyToleranceMs: number;
    lifeLossStunMs: number;
    abilities: CourierAbilityConfig[];
  };
  saboteur: {
    energyMax: number;
    energyStart: number;
    courierDistanceMinTiles: number;
    courierZoneProtected: boolean;
    roadFootprintWidthMaxTiles: number;
    signalJunctionRadiusTiles: number;
    hurdles: SaboteurHurdleConfig[];
    disabledHurdleTypes: string[];
  };
  radar: {
    trailPingCount: number;
  };
  match: {
    drawOfferTtlMs: number;
  };
  polling: {
    intervalMsByStatus: number[];
    inactiveTabIntervalMs: number;
  };
}

export interface MatchmakingStatsResponse {
  waitingByRole: Record<string, Record<string, number>>;
  waitingTotal: number;
}
