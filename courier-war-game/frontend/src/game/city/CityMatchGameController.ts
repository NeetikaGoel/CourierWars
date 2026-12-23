// The match screen's map: the isometric city renderer (public/city) driven by the server's match
// state. The server stays authoritative; this controller only draws and sends actions.
//
// Courier: the arrow keys are the four road directions on screen (↑ up-right, → down-right,
// ↓ down-left, ← up-left). The courier keeps riding; a key pressed early is used at the next
// junction where that road exists, the opposite key turns around. It stops by itself at dead
// ends, closed roads, red lights and barriers; pressing the same way again runs the light or
// crashes the barrier (the server takes the life). Space holds the courier. Steps are sent at
// the server's pace (nextMoveAtMs) and animated between tiles; each animation is stretched by the
// measured gap before the next step, so the ride stays continuous instead of stop-start.
//
// Saboteur: a wide camera that follows the courier's last radar ping, a green or red preview of
// the selected hurdle under the mouse; a click places it. Dragging, the wheel, the arrow keys or
// the minimap take the camera for a few seconds; C hands it back to the follow.
import "./CityMatchGame.css";
import { iconSvg } from "../../pages/shared/ui/Icons";

import type { BackendMatchStateResponse } from "../../common/apiType/MatchApiType";
import type { GameConfigResponse, SaboteurHurdleConfig } from "../../common/apiType/GameInfoApiType";
import type { MatchGamePageGameController } from "../../pages/match/match-game/MatchGamePage";
import type { BackendCityMapPayload } from "../v7/types/BackendCityMapPayloadType";
import type { CoordinateTilePoint } from "../v7/types/CoordinateType";
import { energyPredict, matchLiveViewCreate, serverNowGet, type MatchLiveView } from "../v7/scene/MatchLiveView";
import { gridHurdleFootprint, gridIsWalkable, gridTileCost, rulesGridIsValid, type MatchRulesGrid } from "../v7/rules/MatchRulesGridClient";
import { cityMapDataCreate } from "./CityMapDataConverter";
import { cityRuntimeLoad, citySpritesLoad } from "./CityScriptLoader";
import type { CityCourierView, CityHurdle, CityModel, CityRenderer, CityRuntime, CitySessionView, CityTraffic, CityVehicle } from "./CityRuntimeType";

type StartPayload = Parameters<MatchGamePageGameController["start"]>[0];
type Direction = "up" | "right" | "down" | "left";
type StopReason = "start" | "edge" | "closed" | "red" | "barrier" | "hold" | null;

const DIRECTION_DELTA: Record<Direction, [number, number]> = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] };
const DIRECTION_GLYPH: Record<Direction, string> = { up: "↑", right: "→", down: "↓", left: "←" };
const KEY_DIRECTION: Record<string, Direction> = { ArrowUp: "up", ArrowRight: "right", ArrowDown: "down", ArrowLeft: "left" };
const RENDERER_HURDLE_TYPE: Record<string, CityHurdle["type"]> = {
  roadBlock: "roadblock",
  trafficJam: "jam",
  redTrafficLight: "red",
  movingBarrier: "barrier",
  closedGate: "gate",
};
const MATCH_STATUS_ACTIVE = 2;
const STEP_SEND_LEAD_MS = 60; // inside the server's early tolerance (80 ms)
const STEP_GAP_MAX_MS = 400; // a longer pause is a stop, not network latency
const SABOTEUR_ZOOM = 0.85; // wider than the courier's 1.25, close enough to place hurdles
const SABOTEUR_MANUAL_CAMERA_MS = 5000;
const LANE_OFFSET = 0.2; // the courier rides on the right-hand side of the tile
const DRAG_THRESHOLD_PX = 6;
const CAMERA_PAN_PX = 16;

// courier, saboteur and the shared display settings (day / night, traffic) the page can change
export interface CityDisplaySettings {
  night: boolean;
  traffic: boolean;
}

const DISPLAY_STORAGE_KEY = "courierWar.display";

export function cityDisplaySettingsGet(): CityDisplaySettings {
  try {
    const saved = JSON.parse(localStorage.getItem(DISPLAY_STORAGE_KEY) ?? "{}") as Partial<CityDisplaySettings>;
    return { night: saved.night === true, traffic: saved.traffic !== false };
  } catch {
    return { night: false, traffic: true };
  }
}

export function cityDisplaySettingsSave(settings: CityDisplaySettings): void {
  localStorage.setItem(DISPLAY_STORAGE_KEY, JSON.stringify(settings));
}

function errorMessageGet(errorObject: unknown, fallback: string): string {
  return errorObject instanceof Error ? errorObject.message : fallback;
}

function stateRecordGet(value: unknown): BackendMatchStateResponse {
  return value && typeof value === "object" ? (value as BackendMatchStateResponse) : {};
}

function directionOf(dx: number, dy: number): Direction {
  return (Object.keys(DIRECTION_DELTA) as Direction[]).find((name) => DIRECTION_DELTA[name][0] === dx && DIRECTION_DELTA[name][1] === dy) ?? "up";
}

// the hurdle effects on the map right now, by tile index
interface HurdleEffects {
  blocked: Set<number>;
  red: Map<number, string>;
  hazard: Map<number, string>;
}

export class CityMatchGameController implements MatchGamePageGameController {
  private payload: StartPayload | null = null;
  private root: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private minimap: HTMLCanvasElement | null = null;
  private stopBanner: HTMLElement | null = null;
  private stopBannerKey = "";
  private status: HTMLElement | null = null;
  private hint: HTMLElement | null = null;
  private runtime: CityRuntime | null = null;
  private model: CityModel | null = null;
  private renderer: CityRenderer | null = null;
  private traffic: CityTraffic | null = null;
  private grid: MatchRulesGrid | null = null;
  private view: MatchLiveView | null = null;
  private state: BackendMatchStateResponse = {};
  private knownStateVersion = 0;
  private role: "courier" | "saboteur" = "courier";
  private disposed = false;
  private frameId = 0;
  private lastFrameMs = 0;
  private cleanup: (() => void)[] = [];
  private display: CityDisplaySettings = cityDisplaySettingsGet();

  // courier driving
  private tile: CoordinateTilePoint = { x: 0, y: 0 };
  private dir: [number, number] = [0, -1];
  private queued: [number, number] | null = null;
  private stopReason: StopReason = "start";
  private pressOn = false;
  private hold = false;
  private pending = false;
  private animation: { from: CoordinateTilePoint; to: CoordinateTilePoint; startMs: number; durationMs: number } | null = null;
  private stepGapMs = 0; // running average of the pause between one step's planned end and the next send
  private stepPlannedEndMs = 0;
  private trail: [number, number][] = [];
  private effects: HurdleEffects = { blocked: new Set(), red: new Map(), hazard: new Map() };
  private effectsKey = "";
  private sessionView: CitySessionView;
  private courierView: CityCourierView;

  // saboteur
  private selectedHurdleType: string | null = null;
  private pointer: { x: number; y: number } | null = null;
  private cameraTile: { x: number; y: number } | null = null; // where the follow camera looks
  private manualCameraUntilMs = 0;
  private drag: { x: number; y: number; moved: boolean } | null = null;

  constructor() {
    // getters, so the renderer reads live values every frame
    const controller = this;
    this.sessionView = {
      hurdles: [],
      trail: this.trail,
      revealRoute: null,
      stunFor: 0,
      explored: new Uint8Array(1),
      revealLog: [],
      active: (abilityId: string) => controller.abilityActive(abilityId),
    };
    this.courierView = {
      auto: false,
      get dir() {
        return controller.dir;
      },
      get queued() {
        return controller.queued;
      },
      get next() {
        return controller.animation ? ([controller.animation.to.x, controller.animation.to.y] as [number, number]) : null;
      },
      get vehicle() {
        return controller.vehicleGet();
      },
      placement: () => controller.placementGet(),
      exits: () => controller.exitsGet(),
    };
  }

  start(payload: StartPayload): void {
    this.stop();
    this.disposed = false;
    this.payload = payload;
    this.state = stateRecordGet(payload.matchState);
    this.role = this.state.assignedRole === "saboteur" ? "saboteur" : "courier";
    this.knownStateVersion = typeof this.state.stateVersion === "number" ? this.state.stateVersion : 0;

    const mapPayload = payload.mapPayload as BackendCityMapPayload;
    this.grid = rulesGridIsValid(mapPayload.rulesGrid) ? mapPayload.rulesGrid : null;

    const root = document.createElement("div");
    root.className = `city-match city-match-${this.role}`;
    root.innerHTML = `
      <canvas class="city-match-canvas" tabindex="0" aria-label="City map"></canvas>
      <canvas class="city-match-minimap" aria-label="Minimap: roads, delivery, hurdles"></canvas>
      <div class="city-match-display" role="group" aria-label="Display">
        <button type="button" class="city-match-toggle" data-city-night title="Day / night (N)"></button>
        <button type="button" class="city-match-toggle" data-city-traffic title="City traffic on / off (T)"></button>
      </div>
      <div class="city-match-hint" aria-live="polite"></div>
      <div class="city-match-stop" role="status" aria-live="assertive" hidden><i></i><b></b><span></span><em></em></div>
      <div class="city-match-status">Loading the city…</div>`;
    payload.container.replaceChildren(root);
    this.root = root;
    this.canvas = root.querySelector<HTMLCanvasElement>(".city-match-canvas");
    this.minimap = root.querySelector<HTMLCanvasElement>(".city-match-minimap");
    this.status = root.querySelector<HTMLElement>(".city-match-status");
    this.hint = root.querySelector<HTMLElement>(".city-match-hint");
    this.stopBanner = root.querySelector<HTMLElement>(".city-match-stop");
    // the page may give the minimap a place of its own (the right rail) instead of a corner of the map
    if (payload.minimapSlot && this.minimap) payload.minimapSlot.replaceChildren(this.minimap);
    this.displayButtonsUpdate();

    void this.boot(mapPayload).catch((errorObject: unknown) => {
      if (this.status) {
        this.status.textContent = `The city could not load: ${errorMessageGet(errorObject, "unknown error")}`;
      }
    });
  }

  private async boot(mapPayload: BackendCityMapPayload): Promise<void> {
    const { runtime } = await cityRuntimeLoad();
    const sprites = await citySpritesLoad((done, total) => {
      if (this.status) this.status.textContent = `Loading the city… ${done} / ${total}`;
    });

    if (this.disposed || !this.canvas) {
      return;
    }

    this.runtime = runtime;
    const model = new runtime.CityMapModel(cityMapDataCreate(mapPayload));
    const decorator = new runtime.CityDecorator(model).build();
    const traffic = new runtime.TrafficSimulation(model);
    const renderer = new runtime.CityRenderer(this.canvas, sprites);
    this.model = model;
    this.traffic = traffic;
    this.renderer = renderer;
    this.sessionView.explored = new Uint8Array(model.width * model.height);

    renderer.options.play = true;
    renderer.options.followCamera = this.role === "courier";
    renderer.options.courierTag = this.role === "courier" ? "YOU" : "LAST SEEN";
    renderer.options.night = this.display.night;
    renderer.options.traffic = this.display.traffic;
    renderer.options.features = false;
    renderer.mapSet(model, decorator, traffic, this.courierView, this.sessionView);

    this.tile = { ...(this.state.courier?.position ?? model.start) };
    this.dir = this.startDirectionGet();
    this.stateApplyInternal(this.state, true);

    if (this.role === "courier") {
      renderer.camera.zoom = 1.25;
      renderer.cameraSnap = true;
    } else {
      renderer.fit();
      const ping = this.view?.radar.position ?? this.state.courier?.position ?? model.start;
      this.cameraTile = { x: ping.x + 0.5, y: ping.y + 0.5 };
      renderer.centreOnTile(this.cameraTile.x, this.cameraTile.y, Math.max(renderer.camera.zoom, SABOTEUR_ZOOM));
    }

    this.inputBind();
    this.status?.remove();
    this.status = null;
    this.lastFrameMs = performance.now();
    this.frameId = window.requestAnimationFrame((now) => this.frame(now));
  }

  applyState(matchState: unknown): void {
    const state = stateRecordGet(matchState);

    if (typeof state.stateVersion === "number" && state.stateVersion < this.knownStateVersion) {
      return;
    }

    this.state = state;

    if (this.payload) {
      this.payload.matchState = matchState;
    }

    if (this.renderer) {
      this.stateApplyInternal(state, false);
    } else if (typeof state.stateVersion === "number") {
      this.knownStateVersion = state.stateVersion;
    }
  }

  selectSaboteurHurdle(hurdleType: string | null): void {
    this.selectedHurdleType = hurdleType;
    this.previewUpdate();
  }

  cameraRecenter(): void {
    const renderer = this.renderer;

    if (!renderer) return;

    if (this.role === "courier") {
      renderer.cameraSnap = true;
      return;
    }

    this.manualCameraUntilMs = 0; // back to following the courier
    const ping = this.view?.radar.position;
    if (ping) {
      this.cameraTile = { x: ping.x + 0.5, y: ping.y + 0.5 };
      renderer.centreOnTile(this.cameraTile.x, this.cameraTile.y, Math.max(renderer.camera.zoom, SABOTEUR_ZOOM));
    } else renderer.fit();
  }

  private cameraManual(): void {
    this.manualCameraUntilMs = performance.now() + SABOTEUR_MANUAL_CAMERA_MS;
  }

  // the saboteur's camera eases toward the courier's last radar ping
  private cameraFollow(nowMs: number, dt: number): void {
    const renderer = this.renderer;
    const ping = this.view?.radar.position;

    if (!renderer || !ping || nowMs < this.manualCameraUntilMs) {
      this.cameraTile = null; // pick up from wherever the player left the camera
      return;
    }

    if (!this.cameraTile) {
      const [wx, wy] = [renderer.camera.x, renderer.camera.y];
      this.cameraTile = { x: (wx / 32 + wy / 16) / 2, y: (wy / 16 - wx / 32) / 2 };
    }

    const k = 1 - Math.exp(-dt * 2.5);
    this.cameraTile.x += (ping.x + 0.5 - this.cameraTile.x) * k;
    this.cameraTile.y += (ping.y + 0.5 - this.cameraTile.y) * k;
    renderer.centreOnTile(this.cameraTile.x, this.cameraTile.y);
  }

  // day / night and traffic, from the page's display buttons; remembered for the next match
  displaySet(settings: Partial<CityDisplaySettings>): CityDisplaySettings {
    this.display = { ...this.display, ...settings };
    cityDisplaySettingsSave(this.display);

    if (this.renderer) {
      this.renderer.options.night = this.display.night;
      this.renderer.options.traffic = this.display.traffic;
    }

    this.displayButtonsUpdate();
    return this.display;
  }

  private displayButtonsUpdate(): void {
    const night = this.root?.querySelector<HTMLButtonElement>("[data-city-night]");
    const traffic = this.root?.querySelector<HTMLButtonElement>("[data-city-traffic]");

    if (night) {
      night.textContent = this.display.night ? "☾ Night" : "☀ Day";
      night.setAttribute("aria-pressed", String(this.display.night));
    }

    if (traffic) {
      traffic.textContent = this.display.traffic ? "Traffic on" : "Traffic off";
      traffic.setAttribute("aria-pressed", String(this.display.traffic));
    }
  }

  displayGet(): CityDisplaySettings {
    return { ...this.display };
  }

  stop(): void {
    this.disposed = true;
    window.cancelAnimationFrame(this.frameId);
    this.cleanup.forEach((remove) => remove());
    this.cleanup = [];
    this.root?.remove();
    this.root = null;
    this.minimap?.remove(); // it may live in the page's slot
    this.minimap = null;
    this.stopBanner = null;
    this.stopBannerKey = "";
    this.renderer = null;
    this.model = null;
    this.traffic = null;
    this.animation = null;
    this.pending = false;
    this.trail.length = 0;
  }

  // ---------- state ----------

  private stateApplyInternal(state: BackendMatchStateResponse, first: boolean): void {
    const versionAdvanced = typeof state.stateVersion === "number" && state.stateVersion > this.knownStateVersion;

    if (typeof state.stateVersion === "number" && (first || versionAdvanced)) {
      this.knownStateVersion = state.stateVersion;
    }

    const view = matchLiveViewCreate(state);
    this.view = view;
    this.hurdlesApply(view);

    if (this.role === "courier") {
      const position = state.courier?.position;

      if (position && (position.x !== this.tile.x || position.y !== this.tile.y)) {
        const steppedOne = Math.abs(position.x - this.tile.x) + Math.abs(position.y - this.tile.y) === 1;
        const alreadyAnimating = this.animation && this.animation.to.x === position.x && this.animation.to.y === position.y;

        if (steppedOne && !alreadyAnimating) {
          this.animation = { from: { ...this.tile }, to: { ...position }, startMs: performance.now(), durationMs: Math.max(80, view.nextMoveAtMs - view.viewServerNowMs) };
          this.dir = [position.x - this.tile.x, position.y - this.tile.y];
        } else if (!steppedOne) {
          this.animation = null; // a jump (restart, correction): snap
        }

        this.tile = { ...position };
        this.trailAdd(position.x + 0.5, position.y + 0.5);
      }

      this.sessionView.revealRoute = view.routeTilePoints.length > 1 ? view.routeTilePoints.map((point) => [point.x + 0.5, point.y + 0.5]) : null;
    } else {
      // the saboteur sees the radar trail, newest last
      this.sessionView.trail = view.radar.trail.map((point) => [point.x + 0.5, point.y + 0.5]);
      this.sessionView.revealRoute = null;
    }
  }

  private hurdlesApply(view: MatchLiveView): void {
    const serverNowMs = serverNowGet(view);
    const live = view.hurdles.filter((hurdle) => hurdle.expiresAtMs > serverNowMs);
    const signals = this.state.trafficSignals ?? {};
    const redSignalIds = Object.entries(signals)
      .filter(([, signal]) => signal.stateName === "red" && (signal.redUntilMs ?? 0) > serverNowMs)
      .map(([id]) => id);
    const key = live.map((hurdle) => hurdle.id).join(",") + "|" + redSignalIds.join(",");

    if (key === this.effectsKey) {
      return;
    }

    this.effectsKey = key;
    const model = this.model;

    if (!model) return;

    const effects: HurdleEffects = { blocked: new Set(), red: new Map(), hazard: new Map() };
    const rendererHurdles: CityHurdle[] = [];

    for (const hurdle of live) {
      const type = RENDERER_HURDLE_TYPE[hurdle.hurdleType];
      const tiles = hurdle.tilePoints.filter((point) => model.inside(point.x, point.y)).map((point) => model.index(point.x, point.y));

      if (!type || tiles.length === 0) continue;

      for (const index of tiles) {
        if (type === "roadblock" || type === "gate") effects.blocked.add(index);
        else if (type === "red") effects.red.set(index, hurdle.id);
        else if (type === "barrier") effects.hazard.set(index, hurdle.id);
      }

      const anchor = hurdle.anchor;
      const shape = model.roadShape(anchor.x, anchor.y);
      const spreadX = new Set(hurdle.tilePoints.map((point) => point.x)).size > 1;
      const axis: "x" | "y" = shape === "x" ? "y" : shape === "y" ? "x" : spreadX ? "x" : "y";
      const ends =
        type === "gate"
          ? tiles.filter((index) => {
              const x = index % model.width;
              const y = (index - x) / model.width;
              return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => model.isSurface(x + dx, y + dy) && !tiles.includes(model.index(x + dx, y + dy)));
            })
          : undefined;
      rendererHurdles.push({ id: hurdle.id, type, tiles, ends, axis });
    }

    this.effects = effects;
    this.sessionView.hurdles = rendererHurdles;
    this.traffic?.hurdlesSet(effects.blocked, new Set(redSignalIds));
  }

  private abilityActive(abilityId: string): boolean {
    const id = abilityId === "boost" ? "speedBoost" : abilityId === "reveal" ? "revealRoute" : abilityId;
    const active = this.state.courier?.abilitiesActive;

    if (!active || Array.isArray(active) || !this.view) return false;

    return (active[id]?.expiresAtMs ?? 0) > serverNowGet(this.view);
  }

  private trailAdd(x: number, y: number): void {
    const last = this.trail[this.trail.length - 1];
    if (!last || last[0] !== x || last[1] !== y) this.trail.push([x, y]);
    if (this.trail.length > 600) this.trail.shift();
  }

  // ---------- courier ----------

  private startDirectionGet(): [number, number] {
    const grid = this.grid;

    if (!grid) return [0, -1];

    let best: [number, number] = [0, -1];
    let bestDistance = Number.POSITIVE_INFINITY;

    for (const [dx, dy] of Object.values(DIRECTION_DELTA)) {
      const x = this.tile.x + dx;
      const y = this.tile.y + dy;

      if (!gridIsWalkable(grid, x, y)) continue;

      const distance = grid.distanceToDelivery[y * grid.widthTiles + x] ?? Number.POSITIVE_INFINITY;

      if (distance < bestDistance) {
        bestDistance = distance;
        best = [dx, dy];
      }
    }

    return best;
  }

  private walkable(x: number, y: number): boolean {
    return this.grid ? gridIsWalkable(this.grid, x, y) : Boolean(this.model?.isSurface(x, y));
  }

  private press(direction: Direction): void {
    const [dx, dy] = DIRECTION_DELTA[direction];

    if (dx === -this.dir[0] && dy === -this.dir[1]) {
      // turn around: the next step goes back the way the courier came
      this.dir = [dx, dy];
      this.queued = null;
      this.stopReason = null;
      return;
    }

    if ((this.stopReason === "red" || this.stopReason === "barrier") && dx === this.dir[0] && dy === this.dir[1]) {
      this.pressOn = true;
    }

    this.queued = [dx, dy];
    this.stopReason = null;
  }

  // what stops the courier from riding into (x, y), or null when it may go
  private stopFor(x: number, y: number): StopReason {
    if (!this.walkable(x, y) || !this.model) return "edge";

    const index = this.model.index(x, y);
    const here = this.model.index(this.tile.x, this.tile.y);

    if (this.effects.blocked.has(index) && !this.abilityActive("shield")) return "closed";

    const red = this.effects.red.get(index);
    if (red && this.effects.red.get(here) !== red && !this.pressOn && !this.abilityActive("shield")) return "red";

    if (this.effects.hazard.has(index) && !this.pressOn && !this.abilityActive("shield")) return "barrier";

    return null;
  }

  private courierUpdate(nowMs: number): void {
    const view = this.view;

    if (!view || this.pending || this.hold || this.stopReason === "start" || view.status !== MATCH_STATUS_ACTIVE) {
      if (this.hold && this.stopReason !== "start") this.stopReason = "hold";
      return;
    }

    if (this.stopReason === "hold") this.stopReason = null;

    const allowedLocalMs = Math.max(view.nextMoveAtMs, view.startedAtMs ?? 0) - view.serverOffsetMs - STEP_SEND_LEAD_MS;

    if (Date.now() < allowedLocalMs) return;

    const options: [number, number][] = this.queued ? [this.queued, this.dir] : [this.dir];
    let reason: StopReason = "edge";

    for (const option of options) {
      const x = this.tile.x + option[0];
      const y = this.tile.y + option[1];

      if (!this.walkable(x, y)) continue;

      this.dir = option;
      reason = this.stopFor(x, y);

      if (reason) break;

      if (option === this.queued) this.queued = null;
      this.pressOn = false;
      this.stopReason = null;
      void this.stepSend({ x, y }, nowMs);
      return;
    }

    this.stopReason = reason;
  }

  private async stepSend(to: CoordinateTilePoint, nowMs: number): Promise<void> {
    const payload = this.payload;

    if (!payload) return;

    const from = { ...this.tile };
    const baseMs = payload.gameConfig?.courier.baseMoveDurationMs ?? 300;
    const cost = this.grid ? gridTileCost(this.grid, to.x, to.y) ?? 1 : 1;
    const stepMs = Math.max(120, baseMs * cost * (this.abilityActive("speedBoost") ? 0.65 : 1));
    const gapMs = nowMs - this.stepPlannedEndMs;

    if (this.stepPlannedEndMs > 0 && gapMs < STEP_GAP_MAX_MS) this.stepGapMs = this.stepGapMs * 0.7 + Math.max(0, gapMs) * 0.3;
    this.stepPlannedEndMs = nowMs + stepMs;
    // start from where the courier is drawn (no jump back) and glide through the expected pause
    const drawn = this.animationPoint(nowMs) ?? from;
    this.pending = true;
    this.animation = { from: drawn, to: { ...to }, startMs: nowMs, durationMs: stepMs + Math.min(this.stepGapMs, stepMs * 0.5) };

    try {
      const state = await payload.matchApi.courierMove(payload.matchId, {
        knownStateVersion: this.knownStateVersion,
        from,
        to,
        direction: directionOf(to.x - from.x, to.y - from.y),
      });
      this.pending = false;

      if (this.disposed) return;

      this.applyState(state);
      payload.onStateAccepted?.(state);
    } catch (errorObject) {
      this.pending = false;

      if (this.disposed) return;

      this.animation = null; // the step did not happen: back to the tile the server has
      const message = errorMessageGet(errorObject, "Courier movement was rejected");

      if (!/still moving|too early/i.test(message)) {
        payload.onActionRejected?.(message);
      }
    }
  }

  // the courier's drawn tile position (fractional) while an animation runs
  private animationPoint(nowMs: number): CoordinateTilePoint | null {
    const animation = this.animation;

    if (!animation) return null;

    const progress = Math.min(1, (nowMs - animation.startMs) / animation.durationMs);
    return { x: animation.from.x + (animation.to.x - animation.from.x) * progress, y: animation.from.y + (animation.to.y - animation.from.y) * progress };
  }

  private vehicleGet(): CityVehicle {
    let x = this.tile.x + 0.5;
    let y = this.tile.y + 0.5;
    const animation = this.animation;
    const nowMs = performance.now();
    const point = this.animationPoint(nowMs);

    if (animation && point) {
      x = point.x + 0.5;
      y = point.y + 0.5;

      if (nowMs - animation.startMs >= animation.durationMs && !this.pending) this.animation = null;
    }

    const [hx, hy] = this.dir;
    const moving = Boolean(animation) && !this.hold;

    return { x: x - hy * LANE_OFFSET, y: y + hx * LANE_OFFSET, hx, hy, speed: moving ? 3.5 : 0 };
  }

  private placementGet(): { x: number; y: number; sprite: string; speed: number } | null {
    if (!this.runtime) return null;

    if (this.role === "saboteur") {
      const ping = this.view?.radar.position;
      return ping ? { x: ping.x + 0.5, y: ping.y + 0.5, sprite: "courier-px", speed: 0 } : null;
    }

    const vehicle = this.vehicleGet();
    return { x: vehicle.x, y: vehicle.y, sprite: `courier-${this.runtime.TrafficSimulation.directionName(vehicle.hx, vehicle.hy)}`, speed: vehicle.speed };
  }

  private exitsGet(): { name: string; glyph: string; x: number; y: number; dx: number; dy: number }[] {
    if (this.role !== "courier") return [];

    const tile = this.animation ? this.animation.to : this.tile;

    return (Object.keys(DIRECTION_DELTA) as Direction[])
      .filter((name) => this.walkable(tile.x + DIRECTION_DELTA[name][0], tile.y + DIRECTION_DELTA[name][1]))
      .map((name) => ({ name, glyph: DIRECTION_GLYPH[name], x: tile.x + 0.5, y: tile.y + 0.5, dx: DIRECTION_DELTA[name][0], dy: DIRECTION_DELTA[name][1] }));
  }

  // a big card over the map when a hurdle stops the courier: what it is, what to do and when it clears
  private stopBannerRender(): boolean {
    const banner = this.stopBanner;
    const reason = this.role === "courier" ? this.stopReason : null;
    const kind = reason === "red" || reason === "closed" || reason === "barrier" ? reason : null;

    if (!banner) return false;

    let clearsText = "";
    if (kind && this.view && this.model) {
      const [dx, dy] = this.queued ?? this.dir;
      const index = this.model.index(this.tile.x + dx, this.tile.y + dy);
      const id = kind === "red" ? this.effects.red.get(index) : kind === "barrier" ? this.effects.hazard.get(index) : null;
      const now = serverNowGet(this.view);
      const hurdle = this.view.hurdles.find((item) => (id ? item.id === id : item.tilePoints.some((point) => this.model!.index(point.x, point.y) === index)));
      const leftMs = hurdle ? hurdle.expiresAtMs - now : 0;
      if (leftMs > 0) clearsText = `${kind === "red" ? "Green" : "Clears"} in ${(leftMs / 1000).toFixed(1)}s`;
    }

    const key = kind ? kind + "|" + clearsText : "";
    if (key === this.stopBannerKey) return kind !== null;
    this.stopBannerKey = key;
    banner.hidden = kind === null;
    if (!kind) return false;

    const copy: Record<string, [string, string, string]> = {
      red: ["light", "Red light!", "Wait for green, turn, or press on to run it (−1 life)"],
      closed: ["block", "Road closed!", "Turn around, or break through with Shield (W)"],
      barrier: ["barrier", "Barrier ahead!", "Turn, wait, or press on to crash through (−1 life)"],
    };
    const [icon, title, text] = copy[kind];
    banner.dataset.kind = kind;
    banner.querySelector("i")!.innerHTML = iconSvg(icon);
    banner.querySelector("b")!.textContent = title;
    banner.querySelector("span")!.textContent = text;
    banner.querySelector("em")!.textContent = clearsText;
    return true;
  }

  // the line under the map: why the courier stopped, or what the saboteur can do
  hintGet(): string {
    if (this.role === "saboteur") {
      return this.selectedHurdleType ? "Click a road to place it · right-click or Esc to cancel" : "Pick a hurdle (1–5) · drag or use the arrow keys to look around";
    }

    const hints: Record<string, string> = {
      start: "Press an arrow key to ride: ↑ ↗ · → ↘ · ↓ ↙ · ← ↖",
      edge: "End of the road: pick another way",
      closed: "Road closed! Turn around or pick another way (Shield breaks through)",
      red: "Red light! Wait, turn, or press on to run it (−1 life)",
      barrier: "Barrier! Turn, wait, or press on to crash through (−1 life)",
      hold: "Holding (Space)",
    };

    if (this.stopReason && hints[this.stopReason]) return hints[this.stopReason];
    if (this.queued) return `Turning ${directionOf(this.queued[0], this.queued[1])} at the next junction`;
    return "";
  }

  // ---------- saboteur ----------

  private hurdleRuleGet(hurdleType: string): SaboteurHurdleConfig | null {
    return this.payload?.gameConfig?.saboteur.hurdles.find((hurdle) => hurdle.type === hurdleType) ?? null;
  }

  private placementCheck(x: number, y: number, hurdleType: string): { valid: boolean; message: string; tiles: number[] } {
    const rule = this.hurdleRuleGet(hurdleType);
    const grid = this.grid;
    const view = this.view;
    const config = this.payload?.gameConfig as GameConfigResponse | null | undefined;

    if (!rule || !grid || !this.model) {
      return { valid: false, message: "That hurdle is not in this match's deck", tiles: [] };
    }

    const tiles = gridHurdleFootprint(grid, rule, x, y, config?.saboteur.roadFootprintWidthMaxTiles ?? 1);
    const invalid = (message: string) => ({ valid: false, message, tiles: tiles.length ? tiles : this.model!.inside(x, y) ? [this.model!.index(x, y)] : [] });

    if (tiles.length === 0) {
      return invalid(rule.target === "signal" ? "Pick a junction with a traffic signal" : rule.target === "feature" ? "Pick a bridge" : "Pick a road tile");
    }

    if (!view) return { valid: true, message: "", tiles };

    const serverNowMs = serverNowGet(view);

    if (view.startedAtMs !== null && serverNowMs < view.startedAtMs) return invalid("The match has not started yet");

    const live = view.hurdles.filter((hurdle) => hurdle.expiresAtMs > serverNowMs);
    const covered = new Set(live.flatMap((hurdle) => hurdle.tilePoints.map((point) => point.y * grid.widthTiles + point.x)));

    if (tiles.some((index) => covered.has(index))) return invalid("A hurdle is already there");
    if (view.activeHurdleCountMax > 0 && live.length >= view.activeHurdleCountMax) return invalid(`Only ${view.activeHurdleCountMax} hurdles can be active at once`);

    const cooldownLeftMs = (view.hurdleCooldownUntilByType[hurdleType] ?? 0) - serverNowMs;
    if (cooldownLeftMs > 0) return invalid(`${rule.label} is recharging (${Math.ceil(cooldownLeftMs / 1000)} s)`);

    const recovery = config?.difficulties.find((profile) => profile.id === this.state.difficulty)?.energyRecoveryPerSecond ?? 0;
    if (energyPredict(view, recovery) < rule.energyCost) return invalid(`Not enough energy (${rule.label} costs ${rule.energyCost})`);

    return { valid: true, message: "", tiles };
  }

  private previewUpdate(): void {
    const renderer = this.renderer;

    if (!renderer) return;

    if (this.role !== "saboteur" || !this.selectedHurdleType || !this.pointer) {
      renderer.placementPreview = null;
      return;
    }

    const tile = renderer.tileAt(this.pointer.x, this.pointer.y);
    const result = tile ? this.placementCheck(tile.x, tile.y, this.selectedHurdleType) : null;
    renderer.placementPreview = result && result.tiles.length ? { tiles: result.tiles, ok: result.valid } : null;
  }

  private async hurdlePlace(x: number, y: number): Promise<void> {
    const payload = this.payload;
    const hurdleType = this.selectedHurdleType;

    if (!payload || !hurdleType) return;

    const check = this.placementCheck(x, y, hurdleType);

    if (!check.valid) {
      payload.onActionRejected?.(check.message || "Hurdle placement is not valid");
      return;
    }

    try {
      const state = await payload.matchApi.saboteurHurdle(payload.matchId, { knownStateVersion: this.knownStateVersion, hurdleType, target: { x, y } });

      if (this.disposed) return;

      this.applyState(state);
      payload.onStateAccepted?.(state);
      payload.onHurdlePlaced?.(hurdleType);
    } catch (errorObject) {
      payload.onActionRejected?.(errorMessageGet(errorObject, "Hurdle placement was rejected"));
    }
  }

  // ---------- input and loop ----------

  private listen<K extends keyof WindowEventMap>(target: Window, type: K, handler: (event: WindowEventMap[K]) => void): void;
  private listen<K extends keyof HTMLElementEventMap>(target: HTMLElement, type: K, handler: (event: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions): void;
  private listen(target: Window | HTMLElement, type: string, handler: (event: Event) => void, options?: AddEventListenerOptions): void {
    target.addEventListener(type, handler, options);
    this.cleanup.push(() => target.removeEventListener(type, handler, options));
  }

  private canvasPoint(event: MouseEvent): { x: number; y: number } {
    const box = this.canvas!.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  private inputBind(): void {
    const canvas = this.canvas!;
    const minimap = this.minimap!;
    const typing = (event: KeyboardEvent) => event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement;

    this.listen(window, "keydown", (event) => {
      if (typing(event) || document.querySelector(".info-panel-overlay")) return;

      const direction = KEY_DIRECTION[event.key];

      if (this.role === "courier") {
        if (direction) {
          event.preventDefault();
          if (!event.repeat) this.press(direction);
        } else if (event.key === " ") {
          event.preventDefault();
          this.hold = true;
        }
      } else if (direction && this.renderer) {
        event.preventDefault();
        const [dx, dy] = { up: [0, 1], down: [0, -1], left: [1, 0], right: [-1, 0] }[direction];
        this.renderer.panBy(dx * CAMERA_PAN_PX * 2, dy * CAMERA_PAN_PX * 2);
        this.cameraManual();
      }

      if (!event.repeat && (event.key === "n" || event.key === "N")) this.displaySet({ night: !this.display.night });
      if (!event.repeat && (event.key === "t" || event.key === "T")) this.displaySet({ traffic: !this.display.traffic });
      if ((event.key === "+" || event.key === "=") && this.renderer) {
        this.renderer.zoomAt(1.2, canvas.clientWidth / 2, canvas.clientHeight / 2);
        this.cameraManual();
      }
      if ((event.key === "-" || event.key === "_") && this.renderer) {
        this.renderer.zoomAt(1 / 1.2, canvas.clientWidth / 2, canvas.clientHeight / 2);
        this.cameraManual();
      }
    });
    this.listen(window, "keyup", (event) => {
      if (event.key === " ") this.hold = false;
    });
    this.listen(window, "blur", () => {
      this.hold = false;
    });
    this.listen(window, "resize", () => this.renderer?.resize());
    this.root?.querySelectorAll<HTMLButtonElement>(".city-match-toggle").forEach((button) => {
      this.listen(button, "click", () => {
        if (button.hasAttribute("data-city-night")) this.displaySet({ night: !this.display.night });
        else this.displaySet({ traffic: !this.display.traffic });
        canvas.focus();
      });
    });

    this.listen(
      canvas,
      "wheel",
      (event) => {
        event.preventDefault();
        const point = this.canvasPoint(event);
        this.renderer?.zoomAt(Math.exp(-event.deltaY * 0.0015), point.x, point.y);
        if (this.role === "saboteur") this.cameraManual();
      },
      { passive: false }
    );
    this.listen(canvas, "pointerdown", (event) => {
      if (event.button !== 0) return;
      this.drag = { ...this.canvasPoint(event), moved: false };
      canvas.setPointerCapture(event.pointerId);
    });
    this.listen(canvas, "pointermove", (event) => {
      const point = this.canvasPoint(event);
      this.pointer = point;

      if (this.drag && this.role === "saboteur" && this.renderer) {
        const dx = point.x - this.drag.x;
        const dy = point.y - this.drag.y;

        if (this.drag.moved || Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
          this.drag = { x: point.x, y: point.y, moved: true };
          this.renderer.panBy(dx, dy);
          this.cameraManual();
          canvas.classList.add("dragging");
        }
      }

      this.previewUpdate();
    });
    this.listen(canvas, "pointerup", (event) => {
      const drag = this.drag;
      this.drag = null;
      canvas.classList.remove("dragging");

      if (!drag || drag.moved || this.role !== "saboteur" || !this.renderer) return;

      const tile = this.renderer.tileAt(this.canvasPoint(event).x, this.canvasPoint(event).y);
      if (tile) void this.hurdlePlace(tile.x, tile.y);
    });
    this.listen(canvas, "pointerleave", () => {
      this.pointer = null;
      this.previewUpdate();
    });
    this.listen(canvas, "contextmenu", (event) => {
      event.preventDefault();
      this.selectedHurdleType = null;
      this.previewUpdate();
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); // the page clears its card too
    });
    // the minimap: the saboteur jumps the camera there (a selected hurdle is placed there)
    this.listen(minimap, "click", (event) => {
      const renderer = this.renderer;
      if (!renderer || !this.model) return;
      const box = minimap.getBoundingClientRect();
      const [wx, wy] = renderer.minimapToWorld(((event.clientX - box.left) / box.width) * minimap.width, ((event.clientY - box.top) / box.height) * minimap.height);
      const x = Math.floor((wx / 32 + wy / 16) / 2);
      const y = Math.floor((wy / 16 - wx / 32) / 2);

      if (this.role === "saboteur" && this.selectedHurdleType && this.model.inside(x, y)) void this.hurdlePlace(x, y);
      else if (this.role === "saboteur") {
        renderer.centreOnTile(x + 0.5, y + 0.5);
        this.cameraManual();
      }
    });
  }

  private frame(nowMs: number): void {
    if (this.disposed || !this.renderer) return;

    const dt = Math.min(0.1, (nowMs - this.lastFrameMs) / 1000);
    this.lastFrameMs = nowMs;

    if (this.view) this.hurdlesApply(this.view); // hurdles expire between polls

    if (this.role === "courier") {
      this.courierUpdate(nowMs);
      this.traffic!.courierAt = this.vehicleGet();
    } else {
      this.traffic!.courierAt = null;
      this.cameraFollow(nowMs, dt);
    }

    if (this.renderer.options.traffic) this.traffic!.update(dt, nowMs / 1000);
    if (this.role === "saboteur" && this.selectedHurdleType) this.previewUpdate();
    this.renderer.frame(nowMs / 1000);
    if (this.minimap) this.renderer.minimapDraw(this.minimap);

    const banner = this.stopBannerRender();
    const hint = banner ? "" : this.hintGet();
    if (this.hint && this.hint.textContent !== hint) {
      this.hint.textContent = hint;
      this.hint.hidden = hint === "";
    }

    this.frameId = window.requestAnimationFrame((next) => this.frame(next));
  }
}
