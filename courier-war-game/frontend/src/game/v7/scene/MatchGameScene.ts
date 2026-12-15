// this scene renders a backend generated courier war city and the live match on top of it
// the server owns every rule; the scene paces input, previews placements and draws what the server sends

import Phaser from "phaser";
import { phaserGameConfig } from "../config/PhaserGameConfig";
import type { CityMapGenerated, CityTile } from "../types/CityMapType";
import type { MatchPrototypeStateShape } from "../types/MatchRuntimeStateType";
import type { SaboteurHurdlePlacementResult } from "../types/SaboteurHurdleType";
import { PlayerRole, type PlayerRole as PlayerRoleName } from "../types/PlayerRoleType";
import { DirectionName, type DirectionName as DirectionNameValue } from "../types/DirectionType";
import type { CoordinateTilePoint } from "../types/CoordinateType";
import { backendCityMapPayloadConvert } from "../backendPayload/BackendCityMapPayloadConverter";
import { backendMatchStateApplyToPrototypeState } from "../backendPayload/BackendMatchStatePayloadConverter";
import type { MatchGameSceneLaunchData } from "./SceneLaunchDataType";
import { MatchPrototypeState } from "../cityMap/runtime/MatchPrototypeState";
import { TrafficSignalStateStore } from "../cityMap/runtime/TrafficSignalStateStore";
import { ActiveHurdleStateStore } from "../cityMap/runtime/ActiveHurdleStateStore";
import { CourierTrailStateStore } from "../cityMap/runtime/CourierTrailStateStore";
import { PointerTileInputResolver } from "../cityMap/input/PointerTileInputResolver";
import { CourierMovementInputController } from "../cityMap/input/CourierMovementInputController";
import { SaboteurPlacementInputController } from "../cityMap/input/SaboteurPlacementInputController";
import { CameraGameController } from "../cityMap/camera/CameraGameController";
import { CityMapRenderer } from "../cityMap/rendering/CityMapRenderer";
import { CourierRenderer } from "../cityMap/rendering/CourierRenderer";
import { MatchOverlayRenderer, type MatchPlacementPreview } from "../cityMap/rendering/MatchOverlayRenderer";
import { isometricTileCenterWorldPointGet } from "../iso/IsometricCoordinateCalculator";
import { gridHurdleFootprint, gridPointFromIndex, rulesGridIsValid, type MatchRulesGrid } from "../rules/MatchRulesGridClient";
import { energyPredict, matchLiveViewCreate, serverNowGet, type MatchLiveView } from "./MatchLiveView";
import type { BackendMatchStateResponse } from "../../../common/apiType/MatchApiType";
import type { SaboteurHurdleConfig } from "../../../common/apiType/GameInfoApiType";
import { matchStateVersionAdvances } from "../../../common/state/MatchStateVersionGate";

const MATCH_STATUS_ACTIVE = 2;

// play feel; gameplay numbers come from the server
const SCENE_FEEL = {
  // steps are sent this much before the server's allowed time, inside its 80 ms tolerance
  stepSendLeadMs: 45,
  courierZoom: 1.05,
  saboteurZoom: 0.62,
  cameraFollowLerp: 0.14,
  stepTweenMinMs: 90,
  stepTweenMaxMs: 750,
  dragStopFollowPixels: 6,
  runtimeLayerRefreshMs: 500,
} as const;

function playerRoleFromValueGet(value: string | undefined): PlayerRoleName {
  return value === PlayerRole.Saboteur ? PlayerRole.Saboteur : PlayerRole.Courier;
}

function matchStateRecordGet(matchState: unknown): BackendMatchStateResponse {
  return matchState && typeof matchState === "object" ? (matchState as BackendMatchStateResponse) : {};
}

function errorMessageGet(errorObject: unknown, fallbackMessage: string): string {
  return errorObject instanceof Error ? errorObject.message : fallbackMessage;
}

function directionNameGet(value: string): DirectionNameValue {
  const known: string[] = [DirectionName.Left, DirectionName.Right, DirectionName.Up, DirectionName.Down];

  return known.includes(value) ? (value as DirectionNameValue) : DirectionName.None;
}

function targetHintGet(target: string): string {
  switch (target) {
    case "signal":
      return "Pick a junction with a traffic signal";
    case "feature":
      return "Pick a bridge, tunnel or shortcut";
    default:
      return "Pick a road tile";
  }
}

export class MatchGameScene extends Phaser.Scene {
  private launchData!: MatchGameSceneLaunchData;
  private cityMapGenerated!: CityMapGenerated;
  private matchPrototypeStateOwner!: MatchPrototypeState;
  private matchPrototypeState!: MatchPrototypeStateShape;
  private trafficSignalStateStore!: TrafficSignalStateStore;
  private activeHurdleStateStore!: ActiveHurdleStateStore;
  private courierTrailStateStore!: CourierTrailStateStore;
  private pointerTileInputResolver!: PointerTileInputResolver;
  private courierMovementInputController!: CourierMovementInputController;
  private cameraGameController!: CameraGameController;
  private cityMapRenderer!: CityMapRenderer;
  private courierRenderer!: CourierRenderer;
  private overlayRenderer!: MatchOverlayRenderer;
  private courierGameObject!: Phaser.GameObjects.Container;
  private rulesGrid: MatchRulesGrid | null = null;
  private liveView: MatchLiveView | null = null;
  private knownStateVersion = 0;
  private selectedHurdleType: string | null = null;
  private placementPreview: MatchPlacementPreview | null = null;
  private recenterKey?: Phaser.Input.Keyboard.Key;
  private recenterAltKey?: Phaser.Input.Keyboard.Key;
  private cameraFollowing = false;
  private dragStartPoint: { x: number; y: number } | null = null;

  // true once create() finished; the page controller only talks to a ready scene
  sceneReady = false;
  private runtimeLayerDirty = true;
  private runtimeLayerDrawnAtMs = 0;

  constructor() {
    super(phaserGameConfig.scene.key);
  }

  init(data: MatchGameSceneLaunchData): void {
    this.launchData = data;
  }

  create(): void {
    this.input.mouse?.disableContextMenu();
    this.cityMapGenerated = backendCityMapPayloadConvert(this.launchData.mapPayload);
    this.rulesGrid = rulesGridIsValid(this.launchData.mapPayload.rulesGrid) ? this.launchData.mapPayload.rulesGrid : null;

    this.runtimeStateSetup();
    this.rendererSetup();
    this.matchStateApply(this.launchData.matchState);
    this.cameraSetup();
    this.inputControllerSetup();
    this.cityMapRenderer.cityMapDraw();
    this.cameraInitialFocus();
    this.saboteurHurdleSelect(this.launchData.selectedHurdleType ?? null);
    this.sceneReady = true;
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.sceneReady = false;
    });
  }

  update(): void {
    const currentTimeMs = Date.now();

    this.trafficSignalStateStore.trafficSignalStateUpdate(currentTimeMs);
    this.activeHurdleStateStore.activeHurdleStateUpdate(currentTimeMs);
    this.runtimeStateSync();

    if (this.matchPrototypeState.playerRole === PlayerRole.Courier) {
      this.courierMovementInputController.courierMovementUpdate();
    } else {
      this.placementPreviewUpdate();
    }

    this.cameraKeysUpdate();

    // the old single-tile hover is replaced by the footprint preview
    this.matchPrototypeState.tileInteraction.tilePointHovered = null;

    // the runtime layer covers the whole map, so it is rebuilt when state changes and on a slow timer
    // for signal and hurdle expiry, not every frame (a full rebuild per frame costs most of the frame budget)
    if (this.runtimeLayerDirty || currentTimeMs - this.runtimeLayerDrawnAtMs >= SCENE_FEEL.runtimeLayerRefreshMs) {
      this.cityMapRenderer.cityMapRuntimeLayerRedraw();
      this.runtimeLayerDirty = false;
      this.runtimeLayerDrawnAtMs = currentTimeMs;
    }

    this.overlayRenderer.draw(this.liveView, this.serverNow(), this.placementPreview);
  }

  // every accepted state passes through here; live values update every time, map state only on a newer version
  matchStateApply(matchState: unknown): void {
    const backendMatchState = matchStateRecordGet(matchState);
    const incomingStateVersion = backendMatchState.stateVersion;
    const hasIncomingVersion = typeof incomingStateVersion === "number" && Number.isSafeInteger(incomingStateVersion);

    if (hasIncomingVersion && incomingStateVersion < this.knownStateVersion) {
      return;
    }

    this.liveView = matchLiveViewCreate(backendMatchState);

    const matchStateChanged = matchStateVersionAdvances(incomingStateVersion, this.knownStateVersion);

    // the Saboteur's courier marker follows radar pings, which change without a version bump
    if (this.liveView.role === "saboteur" && this.liveView.radar.position) {
      this.courierMarkerMove(this.liveView.radar.position, 0);
    }

    if (hasIncomingVersion && !matchStateChanged) {
      return;
    }

    const previousCourierTilePoint = { ...this.matchPrototypeState.courier.tilePoint };

    this.launchData.matchState = matchState;

    if (matchStateChanged) {
      this.knownStateVersion = incomingStateVersion as number;
    }

    backendMatchStateApplyToPrototypeState(this.cityMapGenerated, this.matchPrototypeState, backendMatchState);
    this.trafficSignalStateStore.trafficSignalStateByIdSet(this.matchPrototypeState.trafficSignalStateById);
    this.activeHurdleStateStore.activeHurdleByIdSet(this.matchPrototypeState.activeHurdleById);
    this.courierTrailStateStore.courierTrailTileKeySetSet(this.matchPrototypeState.courierVisitedTileKeySet);

    if (this.liveView.role === "courier") {
      const courierTilePoint = this.matchPrototypeState.courier.tilePoint;
      const steppedOneTile =
        Math.abs(previousCourierTilePoint.x - courierTilePoint.x) + Math.abs(previousCourierTilePoint.y - courierTilePoint.y) === 1;
      const stepDurationMs = this.liveView.nextMoveAtMs - this.liveView.viewServerNowMs;

      this.courierMarkerMove(courierTilePoint, steppedOneTile ? stepDurationMs : 0);
    }

    this.runtimeLayerDirty = true;
  }

  // the page deck selects a hurdle (or clears the selection with null)
  saboteurHurdleSelect(hurdleType: string | null): void {
    this.selectedHurdleType = hurdleType;

    if (!hurdleType) {
      this.placementPreview = null;
    }
  }

  // the page asks the scene to centre on the Courier (or the latest radar ping)
  cameraRecenter(): void {
    this.cameraFocusOnPlayerTarget(true);
  }

  private serverNow(): number {
    return this.liveView ? serverNowGet(this.liveView) : Date.now();
  }

  private hurdleRuleGet(hurdleType: string): SaboteurHurdleConfig | null {
    return this.launchData.gameConfig?.saboteur.hurdles.find((hurdle) => hurdle.type === hurdleType) ?? null;
  }

  private courierMarkerMove(tilePoint: CoordinateTilePoint, durationMs: number): void {
    const container = this.courierGameObject;

    if (!container) {
      return;
    }

    const target = isometricTileCenterWorldPointGet(tilePoint);
    this.tweens.killTweensOf(container);

    if (durationMs <= 0) {
      container.setPosition(target.x, target.y);
      return;
    }

    this.tweens.add({
      targets: container,
      x: target.x,
      y: target.y,
      duration: Math.max(SCENE_FEEL.stepTweenMinMs, Math.min(SCENE_FEEL.stepTweenMaxMs, durationMs)),
      ease: "Linear",
    });
  }

  private backendStateAcceptedHandle(matchState: BackendMatchStateResponse): void {
    if (this.launchData.onStateAccepted) {
      this.launchData.onStateAccepted(matchState);
      return;
    }

    this.matchStateApply(matchState);
  }

  private actionRejectedHandle(errorObject: unknown, fallbackMessage: string): void {
    this.launchData.onActionRejected?.(errorMessageGet(errorObject, fallbackMessage));
  }

  private runtimeStateSetup(): void {
    const assignedRole =
      this.launchData.assignedRole ?? (matchStateRecordGet(this.launchData.matchState).assignedRole as string | undefined);

    this.matchPrototypeStateOwner = new MatchPrototypeState(this.cityMapGenerated, playerRoleFromValueGet(assignedRole));
    this.matchPrototypeState = this.matchPrototypeStateOwner.matchPrototypeStateGet();
    this.trafficSignalStateStore = new TrafficSignalStateStore(this.cityMapGenerated.trafficSignalList);
    this.activeHurdleStateStore = new ActiveHurdleStateStore();
    this.courierTrailStateStore = new CourierTrailStateStore();
    this.courierTrailStateStore.courierTrailTileKeySetSet(this.matchPrototypeState.courierVisitedTileKeySet);
    this.runtimeStateSync();
  }

  private rendererSetup(): void {
    this.cityMapRenderer = new CityMapRenderer(this, this.cityMapGenerated, this.matchPrototypeState);
    this.courierRenderer = new CourierRenderer(this);
    this.courierGameObject = this.courierRenderer.courierCreate(this.cityMapGenerated.startTilePoint);
    this.overlayRenderer = new MatchOverlayRenderer(this, this.cityMapGenerated.startTilePoint, this.cityMapGenerated.deliveryTilePoint);
  }

  private cameraSetup(): void {
    this.cameraGameController = new CameraGameController(this, this.cityMapGenerated);
    this.cameraGameController.cameraSetup();

    if (this.input.keyboard) {
      this.recenterKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.C);
      this.recenterAltKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
    }

    // dragging the map stops the Courier camera follow until the player moves or recentres
    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      this.dragStartPoint = { x: pointer.x, y: pointer.y };
    });
    this.input.on("pointermove", (pointer: Phaser.Input.Pointer) => {
      if (!pointer.isDown || !this.dragStartPoint || !this.cameraFollowing) {
        return;
      }

      if (Math.hypot(pointer.x - this.dragStartPoint.x, pointer.y - this.dragStartPoint.y) > SCENE_FEEL.dragStopFollowPixels) {
        this.cameras.main.stopFollow();
        this.cameraFollowing = false;
      }
    });
    this.input.on("pointerup", () => {
      this.dragStartPoint = null;
    });
  }

  private cameraInitialFocus(): void {
    const isCourier = this.matchPrototypeState.playerRole === PlayerRole.Courier;

    this.cameras.main.setZoom(isCourier ? SCENE_FEEL.courierZoom : SCENE_FEEL.saboteurZoom);
    this.cameraFocusOnPlayerTarget(true);
  }

  private cameraFocusOnPlayerTarget(immediate: boolean): void {
    const camera = this.cameras.main;

    if (this.matchPrototypeState.playerRole === PlayerRole.Courier) {
      camera.startFollow(this.courierGameObject, true, SCENE_FEEL.cameraFollowLerp, SCENE_FEEL.cameraFollowLerp);
      this.cameraFollowing = true;
      return;
    }

    const target = isometricTileCenterWorldPointGet(this.liveView?.radar.position ?? this.matchPrototypeState.courier.tilePoint);

    if (immediate) {
      camera.centerOn(target.x, target.y);
    } else {
      camera.pan(target.x, target.y, 300, "Sine.easeInOut");
    }
  }

  private cameraKeysUpdate(): void {
    const pressed =
      (this.recenterKey && Phaser.Input.Keyboard.JustDown(this.recenterKey)) ||
      (this.recenterAltKey && Phaser.Input.Keyboard.JustDown(this.recenterAltKey));

    if (pressed) {
      this.cameraFocusOnPlayerTarget(false);
    }
  }

  // local time when the server will accept the next Courier step
  private courierMoveAllowedAt(): number {
    const view = this.liveView;

    if (!view || view.status !== MATCH_STATUS_ACTIVE) {
      return Number.POSITIVE_INFINITY;
    }

    const allowedServerMs = Math.max(view.nextMoveAtMs, view.startedAtMs ?? 0);

    return allowedServerMs - view.serverOffsetMs - SCENE_FEEL.stepSendLeadMs;
  }

  private placementCheck(cityTile: CityTile | undefined, hurdleType: string): SaboteurHurdlePlacementResult & { tilePoints: CoordinateTilePoint[] } {
    const rule = this.hurdleRuleGet(hurdleType);
    const view = this.liveView;
    const serverNowMs = this.serverNow();

    if (!rule) {
      return { valid: false, message: "That hurdle is not in this match's deck", tilePoints: [] };
    }

    if (!cityTile) {
      return { valid: false, message: targetHintGet(rule.target), tilePoints: [] };
    }

    const roadWidthMax = this.launchData.gameConfig?.saboteur.roadFootprintWidthMaxTiles ?? 1;
    const tilePoints = this.rulesGrid
      ? gridHurdleFootprint(this.rulesGrid, rule, cityTile.x, cityTile.y, roadWidthMax).map((index) =>
          gridPointFromIndex(this.rulesGrid as MatchRulesGrid, index)
        )
      : [{ x: cityTile.x, y: cityTile.y }];
    const invalid = (message: string) => ({ valid: false, message, tilePoints });

    if (tilePoints.length === 0) {
      return { valid: false, message: targetHintGet(rule.target), tilePoints: [{ x: cityTile.x, y: cityTile.y }] };
    }

    if (!view) {
      return { valid: true, tilePoints };
    }

    if (view.startedAtMs !== null && serverNowMs < view.startedAtMs) {
      return invalid("The match has not started yet");
    }

    const liveHurdles = view.hurdles.filter((hurdle) => hurdle.expiresAtMs > serverNowMs);
    const coveredKeys = new Set(liveHurdles.flatMap((hurdle) => hurdle.tilePoints.map((point) => `${point.x},${point.y}`)));

    if (tilePoints.some((point) => coveredKeys.has(`${point.x},${point.y}`))) {
      return invalid("A hurdle is already there");
    }

    if (view.activeHurdleCountMax > 0 && liveHurdles.length >= view.activeHurdleCountMax) {
      return invalid(`Only ${view.activeHurdleCountMax} hurdles can be active at once`);
    }

    const cooldownLeftMs = (view.hurdleCooldownUntilByType[hurdleType] ?? 0) - serverNowMs;

    if (cooldownLeftMs > 0) {
      return invalid(`${rule.label} is recharging (${Math.ceil(cooldownLeftMs / 1000)} s)`);
    }

    const recovery = this.launchData.gameConfig?.difficulties.find(
      (profile) => profile.id === matchStateRecordGet(this.launchData.matchState).difficulty
    )?.energyRecoveryPerSecond ?? 0;

    if (energyPredict(view, recovery) < rule.energyCost) {
      return invalid(`Not enough energy (${rule.label} costs ${rule.energyCost})`);
    }

    return { valid: true, tilePoints };
  }

  private placementPreviewUpdate(): void {
    if (!this.selectedHurdleType) {
      this.placementPreview = null;
      return;
    }

    const pointer = this.input.activePointer;

    if (!pointer || !this.input.isOver) {
      this.placementPreview = null;
      return;
    }

    const cityTile = this.pointerTileInputResolver.pointerTileFromPointerGet(pointer);

    if (!cityTile) {
      this.placementPreview = null;
      return;
    }

    const result = this.placementCheck(cityTile, this.selectedHurdleType);
    this.placementPreview = { tilePoints: result.tilePoints, valid: result.valid };
  }

  private inputControllerSetup(): void {
    this.pointerTileInputResolver = new PointerTileInputResolver(this, this.cityMapGenerated);

    this.courierMovementInputController = new CourierMovementInputController(
      this,
      this.cityMapGenerated,
      this.matchPrototypeState,
      this.courierGameObject,
      {
        courierMoveAllowedAtGet: () => this.courierMoveAllowedAt(),

        courierMovementRequested: async (request) => {
          if (!this.launchData.matchApi || this.launchData.matchId === undefined) {
            return false;
          }

          try {
            const state = await this.launchData.matchApi.courierMove(this.launchData.matchId, {
              knownStateVersion: this.knownStateVersion,
              from: request.from,
              to: request.to,
              direction: directionNameGet(request.direction),
            });

            this.backendStateAcceptedHandle(state);
            return true;
          } catch (errorObject) {
            // a step sent a moment too early is retried by the next frame, so it is not shown
            const message = errorMessageGet(errorObject, "Courier movement was rejected");

            if (!/still moving/i.test(message)) {
              this.actionRejectedHandle(errorObject, "Courier movement was rejected");
            }

            return false;
          }
        },

        courierMovementStarted: () => {
          if (!this.cameraFollowing) {
            this.cameraFocusOnPlayerTarget(false);
          }
        },
      }
    );

    // the controller registers its pointer listeners on the scene; no reference is needed afterwards
    new SaboteurPlacementInputController(
      this,
      this.cityMapGenerated,
      this.matchPrototypeState,
      this.pointerTileInputResolver,
      {
        hurdleTypeSelectedGet: () => this.selectedHurdleType,
        placementCheck: (cityTile, hurdleType) => this.placementCheck(cityTile, hurdleType),

        saboteurPlacementRequested: async (cityTile, hurdleType) => {
          if (!this.launchData.matchApi || this.launchData.matchId === undefined) {
            return false;
          }

          try {
            const state = await this.launchData.matchApi.saboteurHurdle(this.launchData.matchId, {
              knownStateVersion: this.knownStateVersion,
              hurdleType,
              target: { x: cityTile.x, y: cityTile.y },
            });

            this.backendStateAcceptedHandle(state);
            return true;
          } catch (errorObject) {
            this.actionRejectedHandle(errorObject, "Hurdle placement was rejected");
            return false;
          }
        },

        saboteurPlacementRejected: (placementResult) => {
          this.launchData.onActionRejected?.(placementResult.message || "Hurdle placement is not valid");
        },

        saboteurPlacementActivated: (_cityTile, hurdleType) => {
          this.launchData.onHurdlePlaced?.(hurdleType);
        },
      }
    );
  }

  private runtimeStateSync(): void {
    this.matchPrototypeState.trafficSignalStateById = this.trafficSignalStateStore.trafficSignalStateByIdGet();
    this.matchPrototypeState.activeHurdleById = this.activeHurdleStateStore.activeHurdleByIdGet();
    this.matchPrototypeState.courierVisitedTileKeySet = this.courierTrailStateStore.courierTrailTileKeySetGet();
  }
}
