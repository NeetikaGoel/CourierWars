// this file turns a backend match state response into the typed live values the scene and hud use every frame
// all times are server milliseconds; serverOffsetMs converts them to the local clock

import type { BackendMatchStateResponse } from "../../../common/apiType/MatchApiType";
import type { CoordinateTilePoint } from "../types/CoordinateType";

export type MatchLiveRole = "courier" | "saboteur";

export interface MatchLiveHurdle {
  id: string;
  hurdleType: string;
  effect: string;
  tilePoints: CoordinateTilePoint[];
  anchor: CoordinateTilePoint;
  startedAtMs: number;
  expiresAtMs: number;
}

export interface MatchLiveRadar {
  intervalMs: number;
  lastPingAtMs: number | null;
  nextPingAtMs: number | null;
  position: CoordinateTilePoint | null;
  trail: CoordinateTilePoint[];
}

export interface MatchLiveView {
  role: MatchLiveRole;
  status: number;
  stateVersion: number;
  // server clock minus local clock when the response arrived
  serverOffsetMs: number;
  // server clock at the moment the server built this view
  viewServerNowMs: number;
  startedAtMs: number | null;
  courierPosition: CoordinateTilePoint;
  nextMoveAtMs: number;
  routeMode: string;
  routeTilePoints: CoordinateTilePoint[];
  radar: MatchLiveRadar;
  hurdles: MatchLiveHurdle[];
  energyCurrent: number;
  energyMax: number;
  energyUpdatedAtMs: number | null;
  hurdleCooldownUntilByType: Record<string, number>;
  activeHurdleCountMax: number;
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function pointOrNull(value: unknown): CoordinateTilePoint | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const record = value as Record<string, unknown>;

  return typeof record.x === "number" && typeof record.y === "number" ? { x: record.x, y: record.y } : null;
}

function pointListGet(value: unknown): CoordinateTilePoint[] {
  return Array.isArray(value) ? value.map(pointOrNull).filter((point): point is CoordinateTilePoint => point !== null) : [];
}

// php sends an empty map as [] and a filled one as {}
function numberMapGet(value: unknown): Record<string, number> {
  const result: Record<string, number> = {};

  if (value && typeof value === "object" && !Array.isArray(value)) {
    Object.entries(value as Record<string, unknown>).forEach(([key, entry]) => {
      if (typeof entry === "number" && Number.isFinite(entry)) {
        result[key] = entry;
      }
    });
  }

  return result;
}

// serverNowMs - receivedAt is the true clock offset minus however long the response took to arrive,
// so a slow response makes it too low; the largest sample of the last few seconds is the closest estimate
const CLOCK_SAMPLE_WINDOW_MS = 15000;
const clockSampleList: { offsetMs: number; atLocalMs: number }[] = [];

export function serverClockOffsetObserve(serverNowMs: number, receivedAtLocalMs: number): number {
  clockSampleList.push({ offsetMs: serverNowMs - receivedAtLocalMs, atLocalMs: receivedAtLocalMs });

  while (clockSampleList.length > 1 && receivedAtLocalMs - clockSampleList[0].atLocalMs > CLOCK_SAMPLE_WINDOW_MS) {
    clockSampleList.shift();
  }

  return clockSampleList.reduce((best, sample) => Math.max(best, sample.offsetMs), Number.NEGATIVE_INFINITY);
}

// one estimate per page load; a new match page starts fresh
export function serverClockReset(): void {
  clockSampleList.length = 0;
}

export function matchLiveViewCreate(state: BackendMatchStateResponse, receivedAtLocalMs = Date.now()): MatchLiveView {
  const courier = state.courier ?? {};
  const saboteur = state.saboteur ?? {};
  const radar = state.radar ?? {};
  const hurdleList = Array.isArray(state.activeHurdles) ? state.activeHurdles : Object.values(state.activeHurdles ?? {});

  return {
    role: state.assignedRole === "saboteur" ? "saboteur" : "courier",
    status: numberOr(state.status, -1),
    stateVersion: numberOr(state.stateVersion, 0),
    serverOffsetMs: typeof state.serverNowMs === "number" ? serverClockOffsetObserve(state.serverNowMs, receivedAtLocalMs) : 0,
    viewServerNowMs: typeof state.serverNowMs === "number" ? state.serverNowMs : receivedAtLocalMs,
    startedAtMs: typeof state.startedAtMs === "number" ? state.startedAtMs : null,
    courierPosition: pointOrNull(courier.position) ?? { x: 0, y: 0 },
    nextMoveAtMs: numberOr(courier.nextMoveAtMs, 0),
    routeMode: state.routeHelp?.mode ?? "none",
    routeTilePoints: pointListGet(state.routeHelp?.tilePoints),
    radar: {
      intervalMs: numberOr(radar.intervalMs, 0),
      lastPingAtMs: typeof radar.lastPingAtMs === "number" ? radar.lastPingAtMs : null,
      nextPingAtMs: typeof radar.nextPingAtMs === "number" ? radar.nextPingAtMs : null,
      position: pointOrNull(radar.position),
      trail: pointListGet(radar.trail),
    },
    hurdles: hurdleList.map((hurdle, index) => {
      const anchor = pointOrNull(hurdle.tilePoint) ?? { x: 0, y: 0 };
      const tilePoints = pointListGet(hurdle.tilePoints);

      return {
        id: hurdle.id ?? `hurdle-${index}`,
        hurdleType: String(hurdle.hurdleType ?? ""),
        effect: String(hurdle.effect ?? ""),
        tilePoints: tilePoints.length > 0 ? tilePoints : [anchor],
        anchor,
        startedAtMs: numberOr(hurdle.startedAtMs, 0),
        expiresAtMs: numberOr(hurdle.expiresAtMs, 0),
      };
    }),
    energyCurrent: numberOr(saboteur.energyCurrent, 0),
    energyMax: numberOr(saboteur.energyMax, 0),
    energyUpdatedAtMs: typeof saboteur.energyUpdatedAtMs === "number" ? saboteur.energyUpdatedAtMs : null,
    hurdleCooldownUntilByType: numberMapGet(saboteur.cooldowns),
    activeHurdleCountMax: numberOr(saboteur.activeHurdleCountMax, 0),
  };
}

export function serverNowGet(view: MatchLiveView, localNowMs = Date.now()): number {
  return localNowMs + view.serverOffsetMs;
}

// energy refills between polls at the difficulty's rate; the server value is already settled to viewServerNowMs
export function energyPredict(view: MatchLiveView, recoveryPerSecond: number, localNowMs = Date.now()): number {
  if (view.status !== 2) {
    return view.energyCurrent;
  }

  const serverNowMs = serverNowGet(view, localNowMs);
  const fromMs = Math.max(view.viewServerNowMs, view.startedAtMs ?? view.viewServerNowMs);
  const elapsedSeconds = Math.max(0, serverNowMs - fromMs) / 1000;

  return Math.min(view.energyMax, view.energyCurrent + recoveryPerSecond * elapsedSeconds);
}
