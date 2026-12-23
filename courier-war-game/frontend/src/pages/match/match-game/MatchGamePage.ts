import "./MatchGamePage.css";
import "../../shared/InfoPanel.css";
import matchGamePageHtml from "./MatchGamePage.html?raw";
import { pageErrorClear, pageErrorShow } from "../../shared/PageErrorBox";
import { confirmPanelOpen, htmlEscape, infoNoticeShow } from "../../shared/InfoPanel";
import {
  FrontendMatchStatusValue,
  frontendMatchStatusLabelGet,
} from "../../../constants/FrontendMatchStatusValue";
import { MatchStatePoller } from "../../../common/state/MatchStatePoller";
import { MatchResultNavigationGuard } from "../../../common/state/MatchResultNavigationGuard";
import { difficultyProfileFind } from "../../../common/api/GameInfoApi";
import { clockTextFromMs, difficultyLabel, routeHelpShortLabel, secondsTextFromMs } from "../../../common/format/GameTextFormatter";
import { cityPlanInfoGet } from "../../shared/ui/CityPreview";
import { emblemSvg } from "../../shared/ui/Emblems";
import { iconSvg } from "../../shared/ui/Icons";
import { gridDistanceToDelivery, rulesGridIsValid, type MatchRulesGrid } from "../../../game/v7/rules/MatchRulesGridClient";
import { energyPredict, matchLiveViewCreate, serverClockReset, serverNowGet, type MatchLiveView } from "../../../game/v7/scene/MatchLiveView";
import type { CoordinateTilePoint } from "../../../game/v7/types/CoordinateType";
import type {
  CourierAbilityConfig,
  DifficultyProfile,
  GameConfigResponse,
  SaboteurHurdleConfig,
} from "../../../common/apiType/GameInfoApiType";
import type {
  BackendActiveAbilityState,
  BackendDrawOfferState,
  BackendMatchEvent,
  BackendMatchStateResponse,
  CourierAbilityRequest,
  CourierMoveRequest,
  DrawOfferRequest,
  DrawRespondRequest,
  MatchForfeitRequest,
  SaboteurHurdleRequest,
} from "../../../common/apiType/MatchApiType";

export interface MatchGamePageMatchState extends BackendMatchStateResponse {}

export interface MatchGamePageMatchApi {
  getMatchState: (matchId: string | number, knownVersion: number) => Promise<BackendMatchStateResponse>;
  courierMove: (matchId: string | number, payload: CourierMoveRequest) => Promise<BackendMatchStateResponse>;
  courierAbility: (matchId: string | number, payload: CourierAbilityRequest) => Promise<BackendMatchStateResponse>;
  saboteurHurdle: (matchId: string | number, payload: SaboteurHurdleRequest) => Promise<BackendMatchStateResponse>;
  offerDraw: (matchId: string | number, payload: DrawOfferRequest) => Promise<BackendMatchStateResponse>;
  respondDraw: (matchId: string | number, payload: DrawRespondRequest) => Promise<BackendMatchStateResponse>;
  forfeit: (matchId: string | number, payload?: MatchForfeitRequest) => Promise<BackendMatchStateResponse>;
}

export interface MatchGamePageGameController {
  start: (payload: {
    container: HTMLElement;
    hud: HTMLElement;
    matchId: string | number;
    mapPayload: unknown;
    matchState: unknown;
    matchApi: MatchGamePageMatchApi;
    onStateAccepted?: (matchState: BackendMatchStateResponse) => void;
    onActionRejected?: (message: string) => void;
    onCourierDelivered?: (matchId?: string | number) => void;
    gameConfig?: GameConfigResponse | null;
    onHurdlePlaced?: (hurdleType: string) => void;
    minimapSlot?: HTMLElement | null;
  }) => void;

  applyState: (matchState: unknown) => void;
  selectSaboteurHurdle?: (hurdleType: string | null) => void;
  cameraRecenter?: () => void;
  stop: () => void;
}

export interface MatchGamePageDependencies {
  matchId: string | number;
  mapPayload: unknown;
  initialMatchState: unknown;
  pollIntervalMs: number;
  matchApi: MatchGamePageMatchApi;
  gameController: MatchGamePageGameController;
  // rules and tunables from GET /game/config; every number on this page comes from here or from match state
  gameConfigLoad: () => Promise<GameConfigResponse>;
  actions: {
    goToResult: (matchId: string | number) => void;
    goToDisconnected: (matchId: string | number) => void;
    goToLanding?: () => void;
  };
}

type MatchGameRole = "courier" | "saboteur";

// presentation only: the icon shown on each card; rules and text come from config
const ABILITY_ICON_BY_TYPE: Record<string, string> = { speedBoost: "bolt", shield: "shield", revealRoute: "eye" };
const HURDLE_ICON_BY_EFFECT: Record<string, string> = { block: "block", slow: "jam", hazard: "barrier", signal: "light", misdirect: "gate" };

function hurdleIconGet(hurdle: SaboteurHurdleConfig | undefined): string {
  return iconSvg(HURDLE_ICON_BY_EFFECT[hurdle?.effect ?? ""] ?? "barrier");
}

const HUD_TICK_MS = 200;
const START_GO_VISIBLE_MS = 900;
const POLL_FAILURE_COUNT_DISCONNECTED = 24;
const COURIER_NEARBY_HURDLE_LIST_MAX = 3;

function errorMessageGet(errorObject: unknown, fallbackMessage: string): string {
  return errorObject instanceof Error ? errorObject.message : fallbackMessage;
}

function matchStateIsEnded(matchState: BackendMatchStateResponse): boolean {
  return matchState.status === FrontendMatchStatusValue.Completed || matchState.status === FrontendMatchStatusValue.Draw;
}

function roleFromStateGet(matchState: BackendMatchStateResponse): MatchGameRole {
  return matchState.assignedRole === "saboteur" ? "saboteur" : "courier";
}

function activeDrawOfferGet(matchState: BackendMatchStateResponse): BackendDrawOfferState | null {
  return matchState.drawOffer && typeof matchState.drawOffer === "object" ? matchState.drawOffer : null;
}

function setText(root: ParentNode, selector: string, value: string): void {
  root.querySelectorAll<HTMLElement>(selector).forEach((element) => {
    if (element.textContent !== value) {
      element.textContent = value;
    }
  });
}

function setProgress(root: ParentNode, selector: string, value: number): void {
  const safeValue = Math.max(0, Math.min(100, value));

  root.querySelectorAll<HTMLElement>(selector).forEach((element) => {
    element.style.width = `${safeValue.toFixed(1)}%`;
  });
}

function setHtmlIfChanged(element: HTMLElement | null, html: string): void {
  if (element && element.innerHTML !== html) {
    element.innerHTML = html;
  }
}

function secondsLeftText(remainingMs: number): string {
  const seconds = Math.max(0, remainingMs) / 1000;

  return seconds >= 10 ? `${Math.ceil(seconds)}s` : `${seconds.toFixed(1)}s`;
}

function tileDistance(from: CoordinateTilePoint, toList: CoordinateTilePoint[]): number {
  return toList.reduce((best, point) => Math.min(best, Math.abs(point.x - from.x) + Math.abs(point.y - from.y)), Number.POSITIVE_INFINITY);
}

function hurdleEffectText(hurdle: SaboteurHurdleConfig | undefined, effect: string): string {
  switch (effect) {
    case "block":
      return "Blocks road";
    case "slow":
      return hurdle?.movementMultiplier ? `Slow ×${hurdle.movementMultiplier}` : "Slows";
    case "hazard":
      return "−1 life";
    case "signal":
      return "Red: −1 life";
    default:
      return effect || "Hurdle";
  }
}

function hurdleFootprintText(hurdle: SaboteurHurdleConfig, config: GameConfigResponse): string {
  if (hurdle.footprint === "junction") {
    const size = config.saboteur.signalJunctionRadiusTiles * 2 + 1;
    return `Whole junction (${size}×${size})`;
  }

  if (hurdle.footprint === "feature") {
    return "Whole gate, bridge or tunnel";
  }

  const alongTiles = hurdle.footprintAlongTiles ?? 1;

  return `Road width × ${alongTiles} tile${alongTiles === 1 ? "" : "s"}`;
}

function abilityActiveGet(view: BackendMatchStateResponse, abilityType: string): BackendActiveAbilityState | null {
  const activeMap = view.courier?.abilitiesActive;

  if (!activeMap || Array.isArray(activeMap)) {
    return null;
  }

  return activeMap[abilityType] ?? null;
}

function cooldownUntilGet(cooldowns: Record<string, number> | number[] | undefined, key: string): number {
  if (!cooldowns || Array.isArray(cooldowns)) {
    return 0;
  }

  const value = cooldowns[key];

  return typeof value === "number" ? value : 0;
}

function modalIsOpen(root: HTMLElement): boolean {
  if (document.querySelector(".info-panel-overlay")) {
    return true;
  }

  return Array.from(root.querySelectorAll<HTMLElement>(".match-game-draw-modal")).some((modal) => !modal.hidden);
}

export async function mountMatchGamePage(
  root: HTMLElement,
  deps: MatchGamePageDependencies
): Promise<() => void> {
  root.innerHTML = matchGamePageHtml.replace(/\{(\w+)\}/g, (_match, name: string) => iconSvg(name));

  let gameConfig: GameConfigResponse | null = null;

  try {
    gameConfig = await deps.gameConfigLoad();
  } catch (errorObject) {
    infoNoticeShow(errorMessageGet(errorObject, "Game rules could not be loaded"), "error", 5000);
  }

  const initialState = (deps.initialMatchState ?? {}) as BackendMatchStateResponse;
  const role = roleFromStateGet(initialState);
  const profile: DifficultyProfile | null = gameConfig ? difficultyProfileFind(gameConfig, initialState.difficulty) : null;
  const rulesGridCandidate = (deps.mapPayload as { rulesGrid?: unknown } | null)?.rulesGrid;
  const rulesGrid: MatchRulesGrid | null = rulesGridIsValid(rulesGridCandidate) ? rulesGridCandidate : null;
  const deckHurdleList: SaboteurHurdleConfig[] = gameConfig
    ? gameConfig.saboteur.hurdles.filter((hurdle) => !gameConfig?.saboteur.disabledHurdleTypes.includes(hurdle.type))
    : [];
  const abilityList: CourierAbilityConfig[] = gameConfig ? gameConfig.courier.abilities : [];
  const hurdleConfigByType = new Map(deckHurdleList.map((hurdle) => [hurdle.type, hurdle]));
  const abilityConfigByType = new Map(abilityList.map((ability) => [ability.type, ability]));

  let disposed = false;
  serverClockReset();
  let latestState: BackendMatchStateResponse = initialState;
  let liveView: MatchLiveView = matchLiveViewCreate(initialState);
  let knownVersion = liveView.stateVersion;
  let lastEventId = (initialState.events ?? []).reduce((maxId, event) => Math.max(maxId, Number(event.id) || 0), 0);
  let pollIntervalId = 0;
  let hudIntervalId = 0;
  let drawRequestActive = false;
  let forfeitRequestActive = false;
  let selectedHurdleType: string | null = null;
  let pollFailureCount = 0;
  let startedShownAtLocalMs: number | null = null;
  // local time of the last state that came back from one of this player's own actions
  let actionStateAtLocalMs = 0;
  const abilityRequestActive = new Set<string>();
  const resultNavigationGuard = new MatchResultNavigationGuard();

  const page = root.querySelector<HTMLElement>("[data-match-game-page]");
  const container = root.querySelector<HTMLElement>("[data-phaser-container]");
  const hud = root.querySelector<HTMLElement>("[data-match-hud]");
  const homeButton = root.querySelector<HTMLButtonElement>("[data-match-home-button]");
  const drawButtonList = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-match-draw-button]"));
  const forfeitButtonList = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-match-forfeit-button]"));
  const drawOfferModal = root.querySelector<HTMLElement>("[data-draw-offer-modal]");
  const drawOfferExpiry = root.querySelector<HTMLElement>("[data-draw-offer-expiry]");
  const drawOfferAcceptButton = root.querySelector<HTMLButtonElement>("[data-draw-offer-accept]");
  const drawOfferRejectButton = root.querySelector<HTMLButtonElement>("[data-draw-offer-reject]");
  const drawConfirmModal = root.querySelector<HTMLElement>("[data-draw-confirm-modal]");
  const drawConfirmCancelButton = root.querySelector<HTMLButtonElement>("[data-draw-confirm-cancel]");
  const drawConfirmSendButton = root.querySelector<HTMLButtonElement>("[data-draw-confirm-send]");
  const abilityDock = root.querySelector<HTMLElement>("[data-match-ability-dock]");
  const hurdleDock = root.querySelector<HTMLElement>("[data-match-hurdle-dock]");
  const countdownElement = root.querySelector<HTMLElement>("[data-match-countdown]");

  if (!container || !hud) {
    throw new Error("Match game container missing");
  }

  page?.classList.toggle("match-game-page-courier", role === "courier");
  page?.classList.toggle("match-game-page-saboteur", role === "saboteur");

  // ---------- static values that do not change during a match ----------

  setText(root, "[data-match-id]", `#CW-${String(deps.matchId).toUpperCase()}`);
  setText(root, "[data-match-difficulty]", profile?.label ?? difficultyLabel(initialState.difficulty));
  setText(root, "[data-match-role]", role === "courier" ? "Courier" : "Saboteur");
  const opponentName = (role === "courier" ? initialState.saboteurName : initialState.courierName) ?? "Opponent";
  setText(root, "[data-match-opponent]", initialState.opponentIsBot ? `${opponentName} (bot)` : opponentName);

  // the match facts panel: mode, city, difficulty with its time limit, and the role's help
  const rivalCrest = root.querySelector<HTMLElement>("[data-mg-rival-crest]");
  if (rivalCrest) rivalCrest.innerHTML = emblemSvg(role === "courier" ? "saboteur" : "courier", 40);
  const modeText = initialState.mode === "practice"
    ? "Practice"
    : initialState.opponentIsBot ? `Vs ${difficultyLabel(initialState.botIntensity ?? "") || "Steady"} Bot` : "Online";
  setText(root, "[data-mg-mode]", modeText);
  setText(root, "[data-mg-city]", cityPlanInfoGet(initialState.cityPlan)?.name ?? "Generated city");
  const timerTotalMs = initialState.timerTotalMs ?? profile?.timerMs ?? 0;
  setText(root, "[data-mg-timer-total]", initialState.timerEnabled === false ? " · Untimed" : timerTotalMs > 0 ? ` · ${clockTextFromMs(timerTotalMs)}` : "");
  if (role === "courier") {
    setText(root, "[data-mg-help-label]", "Route help");
    setText(root, "[data-mg-help]", profile ? routeHelpShortLabel(profile.routeHelp) : "-");
  } else {
    setText(root, "[data-mg-help-label]", "Radar ping");
    setText(root, "[data-mg-help]", profile ? `every ${secondsTextFromMs(profile.radarPingIntervalMs)}` : "-");
  }
  setText(root, "[data-match-countdown-hint]", role === "courier"
    ? "Arrow keys move · follow the yellow arrow to the flag"
    : "Press 1-5 to pick a hurdle, then click a road ahead of the Courier");

  if (gameConfig && profile) {
    const recoveryText = `+${profile.energyRecoveryPerSecond} / sec`;
    setText(root, "[data-match-energy-rate]", recoveryText);
    setText(
      root,
      "[data-match-saboteur-tip]",
      `Pick a hurdle with 1-${deckHurdleList.length} and click a road at least ${gameConfig.saboteur.courierDistanceMinTiles} tiles from the last ping. ` +
        `Up to ${profile.activeHurdleCountMax} hurdles can be active. Esc clears the selection.`
    );
  }

  const legendElement = root.querySelector<HTMLElement>("[data-match-obstacle-legend]");

  setHtmlIfChanged(
    legendElement,
    deckHurdleList
      .map(
        (hurdle) =>
          `<div class="match-game-list-row"><strong>${htmlEscape(hurdle.label)}</strong><span>${htmlEscape(hurdleEffectText(hurdle, hurdle.effect))}</span></div>`
      )
      .join("") || '<p class="match-game-muted">Rules are loading.</p>'
  );

  // ---------- courier ability cards ----------

  const abilityButtonByType = new Map<string, HTMLButtonElement>();

  abilityList
    .slice()
    .reverse()
    .forEach((ability) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "match-game-ability-card";
      button.dataset.abilityType = ability.type;
      button.title = `${ability.label} (${ability.hotkey})`;
      button.innerHTML = `
        <span>${iconSvg(ABILITY_ICON_BY_TYPE[ability.type] ?? "spark")}</span>
        <strong>${htmlEscape(ability.label)} <b class="match-game-hotkey">${htmlEscape(ability.hotkey)}</b></strong>
        <p>${htmlEscape(ability.description)}</p>
        <em data-ability-status>Ready</em>
        <i class="match-game-card-cooldown" aria-hidden="true"></i>`;
      abilityDock?.prepend(button);
      abilityButtonByType.set(ability.type, button);
    });

  // ---------- saboteur hurdle deck ----------

  const hurdleButtonByType = new Map<string, HTMLButtonElement>();

  deckHurdleList.forEach((hurdle) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "match-game-hurdle-card";
    button.dataset.hurdleType = hurdle.type;
    button.innerHTML = `
      <span aria-hidden="true">${hurdleIconGet(hurdle)}</span>
      <strong>${htmlEscape(hurdle.label)}</strong>
      <em>ϟ ${htmlEscape(hurdle.energyCost)}</em>
      <b class="match-game-hotkey">${htmlEscape(hurdle.hotkey)}</b>
      <i class="match-game-card-cooldown" aria-hidden="true"></i>`;
    hurdleDock?.append(button);
    hurdleButtonByType.set(hurdle.type, button);
  });

  const hurdleSelect = (hurdleType: string | null): void => {
    selectedHurdleType = hurdleType && hurdleConfigByType.has(hurdleType) ? hurdleType : null;

    hurdleButtonByType.forEach((button, type) => {
      button.classList.toggle("match-game-hurdle-card-active", type === selectedHurdleType);
    });

    const hurdle = selectedHurdleType ? hurdleConfigByType.get(selectedHurdleType) : undefined;

    if (!hurdle || !gameConfig) {
      root.querySelectorAll<HTMLElement>("[data-selected-hurdle-symbol]").forEach((element) => setHtmlIfChanged(element, iconSvg("target")));
      setText(root, "[data-selected-hurdle-name]", "None");
      setText(root, "[data-selected-hurdle-description]", `Press 1-${deckHurdleList.length} or click a card, then click a road on the map.`);
      setText(root, "[data-selected-hurdle-effect]", "-");
      setText(root, "[data-selected-hurdle-footprint]", "");
      setText(root, "[data-hurdle-energy-cost]", "-");
    } else {
      const durationMs = hurdle.durationMs * (profile?.hurdleDurationMultiplier ?? 1);
      root.querySelectorAll<HTMLElement>("[data-selected-hurdle-symbol]").forEach((element) => setHtmlIfChanged(element, hurdleIconGet(hurdle)));
      setText(root, "[data-selected-hurdle-name]", hurdle.label);
      setText(root, "[data-selected-hurdle-description]", hurdle.description);
      setText(root, "[data-selected-hurdle-effect]", `${hurdleEffectText(hurdle, hurdle.effect)} · ${(durationMs / 1000).toFixed(durationMs % 1000 === 0 ? 0 : 1)}s`);
      setText(
        root,
        "[data-selected-hurdle-footprint]",
        `${hurdleFootprintText(hurdle, gameConfig)} · ${hurdle.courierDistanceMinTiles}+ tiles from the ping · Esc to clear`
      );
      setText(root, "[data-hurdle-energy-cost]", String(hurdle.energyCost));
    }

    deps.gameController.selectSaboteurHurdle?.(selectedHurdleType);
  };

  // ---------- draw, forfeit and leaving ----------

  const drawOfferModalHide = (): void => {
    if (drawOfferModal) {
      drawOfferModal.hidden = true;
    }
  };

  const drawConfirmModalHide = (): void => {
    if (drawConfirmModal) {
      drawConfirmModal.hidden = true;
    }
  };

  const drawButtonStateRender = (): void => {
    const drawOffer = activeDrawOfferGet(latestState);
    const offeredByMe = drawOffer?.offeredByRole === role;
    const serverNowMs = serverNowGet(liveView);
    let buttonText = "Offer Draw";
    let disabled = false;

    if (drawRequestActive) {
      buttonText = "Sending...";
      disabled = true;
    } else if (matchStateIsEnded(latestState)) {
      buttonText = "Match Ended";
      disabled = true;
    } else if (drawOffer && offeredByMe) {
      const leftMs = (drawOffer.expiresAtMs ?? 0) - serverNowMs;
      buttonText = leftMs > 0 ? `Offered · ${Math.ceil(leftMs / 1000)}s` : "Draw Offered";
      disabled = true;
    } else if (drawOffer) {
      buttonText = "Respond In Popup";
      disabled = true;
    }

    drawButtonList.forEach((button) => {
      const label = button.querySelector("span") ?? button;
      if (label.textContent !== buttonText) {
        label.textContent = buttonText;
      }

      button.disabled = disabled;
    });

    forfeitButtonList.forEach((button) => {
      button.disabled = forfeitRequestActive || matchStateIsEnded(latestState);
    });
  };

  const drawOfferModalRender = (): void => {
    const drawOffer = activeDrawOfferGet(latestState);

    if (!drawOffer || drawOffer.offeredByRole === role || matchStateIsEnded(latestState)) {
      drawOfferModalHide();
      return;
    }

    setText(root, "[data-draw-offer-name]", drawOffer.offeredByName || "Opponent");
    drawConfirmModalHide();

    if (drawOfferAcceptButton) {
      drawOfferAcceptButton.disabled = drawRequestActive;
    }

    if (drawOfferRejectButton) {
      drawOfferRejectButton.disabled = drawRequestActive;
    }

    if (drawOfferModal) {
      const wasHidden = drawOfferModal.hidden;
      drawOfferModal.hidden = false;

      if (wasHidden) {
        drawOfferAcceptButton?.focus();
      }
    }
  };

  const drawOfferExpiryRender = (serverNowMs: number): void => {
    const drawOffer = activeDrawOfferGet(latestState);

    if (!drawOfferExpiry || !drawOffer || typeof drawOffer.expiresAtMs !== "number") {
      return;
    }

    const leftMs = drawOffer.expiresAtMs - serverNowMs;
    setText(root, "[data-draw-offer-expiry]", leftMs > 0 ? `This offer expires in ${Math.ceil(leftMs / 1000)}s.` : "This offer has expired.");
  };

  // ---------- events from the server become short notices ----------

  // the Courier gets a big alert over the map: which hurdle the Saboteur just placed
  const hurdleAlert = root.querySelector<HTMLElement>("[data-match-hurdle-alert]");
  let hurdleAlertTimer = 0;
  const hurdleAlertShow = (hurdleType: string): void => {
    if (!hurdleAlert) return;
    const hurdle = hurdleConfigByType.get(hurdleType);
    hurdleAlert.dataset.effect = hurdle?.effect ?? "";
    hurdleAlert.innerHTML = `<i>${hurdleIconGet(hurdle)}</i><small>Saboteur placed</small><b>${htmlEscape(hurdle?.label ?? "A hurdle")}</b><span>${htmlEscape(hurdleEffectText(hurdle, hurdle?.effect ?? ""))}</span>`;
    hurdleAlert.hidden = false;
    hurdleAlert.classList.remove("is-shown");
    void hurdleAlert.offsetWidth; // restart the entrance animation
    hurdleAlert.classList.add("is-shown");
    window.clearTimeout(hurdleAlertTimer);
    hurdleAlertTimer = window.setTimeout(() => {
      hurdleAlert.hidden = true;
    }, 2600);
  };

  const eventNoticeShow = (event: BackendMatchEvent): void => {
    const hurdleLabel = (type: unknown): string => hurdleConfigByType.get(String(type))?.label ?? "A hurdle";
    const abilityLabel = (type: unknown): string => abilityConfigByType.get(String(type))?.label ?? "An ability";
    const livesRemaining = typeof event.livesRemaining === "number" ? event.livesRemaining : null;
    const livesSuffix = livesRemaining === null ? "" : ` ${livesRemaining} ${livesRemaining === 1 ? "life" : "lives"} left.`;

    switch (event.type) {
      case "lifeLost":
        infoNoticeShow(
          role === "courier" ? `${hurdleLabel(event.cause)} hit you!${livesSuffix}` : `${hurdleLabel(event.cause)} hit the Courier!${livesSuffix}`,
          role === "courier" ? "error" : "info",
          2600
        );
        break;
      case "shieldAbsorbed":
        infoNoticeShow(
          role === "courier" ? `Shield absorbed ${hurdleLabel(event.cause)}.` : `The Courier's shield absorbed ${hurdleLabel(event.cause)}.`,
          role === "courier" ? "info" : "warning",
          2400
        );
        break;
      case "hurdlePlaced":
        if (role === "courier") {
          hurdleAlertShow(String(event.hurdleType ?? ""));
          break;
        }
        infoNoticeShow(`${hurdleLabel(event.hurdleType)} placed.`, "info", 1400);
        break;
      case "abilityUsed":
        infoNoticeShow(
          role === "courier" ? `${abilityLabel(event.abilityType)} active.` : `The Courier used ${abilityLabel(event.abilityType)}.`,
          role === "courier" ? "info" : "warning",
          role === "courier" ? 1400 : 2200
        );
        break;
      case "delivered":
        infoNoticeShow("Package delivered!", role === "courier" ? "info" : "warning", 2600);
        break;
      case "drawDeclined":
        infoNoticeShow(`${opponentName} declined the draw: it thinks it is winning. Play on!`, "warning", 3200);
        break;
      default:
        break;
    }
  };

  const eventsProcess = (state: BackendMatchStateResponse): void => {
    (state.events ?? [])
      .slice()
      .sort((first, second) => Number(first.id) - Number(second.id))
      .forEach((event) => {
        const eventId = Number(event.id) || 0;

        if (eventId > lastEventId) {
          lastEventId = eventId;
          eventNoticeShow(event);
        }
      });
  };

  // ---------- state handling ----------

  const stateAccept = (state: BackendMatchStateResponse): boolean => {
    const incomingVersion = typeof state.stateVersion === "number" ? state.stateVersion : 0;

    // never let an old or out-of-order response overwrite newer state
    if (incomingVersion < knownVersion) {
      return false;
    }

    latestState = state;
    liveView = matchLiveViewCreate(state);
    knownVersion = incomingVersion;

    // the scene keeps its own version gate; radar pings and energy change between versions, so it gets every state
    deps.gameController.applyState(state);
    eventsProcess(state);
    hudRender();

    if (matchStateIsEnded(state)) {
      drawOfferModalHide();
      drawConfirmModalHide();
      resultNavigationGuard.startOnce(resultOrLandingGo);
      return true;
    }

    drawOfferModalRender();
    return true;
  };

  const actionReject = (message: string): void => {
    infoNoticeShow(message, "warning", 2200);
  };

  // leaving by the Courier War logo forfeits, then opens the start screen instead of the result
  let leaveToLanding = false;
  const resultOrLandingGo = (): void => {
    if (leaveToLanding && deps.actions.goToLanding) deps.actions.goToLanding();
    else deps.actions.goToResult(deps.matchId);
  };

  const forfeitConfirmAndSend = async (title: string, toLanding = false): Promise<void> => {
    if (forfeitRequestActive || matchStateIsEnded(latestState)) {
      return;
    }

    const confirmed = await confirmPanelOpen(
      title,
      "Forfeiting ends the match now. Your opponent wins and the result is saved to both players' stats.",
      "Forfeit",
      "Keep Playing"
    );

    if (!confirmed || disposed) {
      return;
    }

    leaveToLanding = toLanding;
    forfeitRequestActive = true;
    drawButtonStateRender();

    try {
      const state = await deps.matchApi.forfeit(deps.matchId);

      if (disposed) {
        return;
      }

      if (!stateAccept(state) || !matchStateIsEnded(state)) {
        resultNavigationGuard.startOnce(resultOrLandingGo);
      }
    } catch (errorObject) {
      if (!disposed) {
        infoNoticeShow(errorMessageGet(errorObject, "Forfeit was rejected"), "error", 3200);
      }
    } finally {
      forfeitRequestActive = false;

      if (!disposed) {
        drawButtonStateRender();
      }
    }
  };

  const drawOfferRespond = async (accepted: boolean): Promise<void> => {
    const drawOffer = activeDrawOfferGet(latestState);

    if (drawRequestActive || !drawOffer || drawOffer.offeredByRole === role) {
      drawOfferModalHide();
      return;
    }

    try {
      drawRequestActive = true;
      drawButtonStateRender();
      drawOfferModalRender();

      const state = await deps.matchApi.respondDraw(deps.matchId, { knownStateVersion: knownVersion, accepted });

      if (!disposed) {
        stateAccept(state);
      }
    } catch (errorObject) {
      if (!disposed) {
        infoNoticeShow(errorMessageGet(errorObject, "Draw response was rejected"), "error", 3000);
      }
    } finally {
      drawRequestActive = false;

      if (!disposed) {
        drawButtonStateRender();
        drawOfferModalRender();
      }
    }
  };

  const drawOfferSend = async (): Promise<void> => {
    if (drawRequestActive) {
      return;
    }

    drawConfirmModalHide();

    try {
      drawRequestActive = true;
      drawButtonStateRender();

      const state = await deps.matchApi.offerDraw(deps.matchId, { knownStateVersion: knownVersion });

      if (!disposed) {
        stateAccept(state);
        // a bot answers at once: the match ends as a draw, or a "drawDeclined" event explains the refusal
        if (latestState.opponentIsBot !== true) infoNoticeShow("Draw offer sent.", "info", 1800);
      }
    } catch (errorObject) {
      if (!disposed) {
        infoNoticeShow(errorMessageGet(errorObject, "Draw offer was rejected"), "error", 3000);
      }
    } finally {
      drawRequestActive = false;

      if (!disposed) {
        drawButtonStateRender();
      }
    }
  };

  const abilityUse = async (abilityType: string): Promise<void> => {
    const ability = abilityConfigByType.get(abilityType);

    if (!ability || abilityRequestActive.has(abilityType) || role !== "courier") {
      return;
    }

    const serverNowMs = serverNowGet(liveView);

    if (liveView.startedAtMs !== null && serverNowMs < liveView.startedAtMs) {
      actionReject("The match has not started yet.");
      return;
    }

    const cooldownUntilMs = cooldownUntilGet(latestState.courier?.cooldowns, abilityType);

    if (cooldownUntilMs > serverNowMs) {
      actionReject(`${ability.label} is ready in ${secondsLeftText(cooldownUntilMs - serverNowMs)}.`);
      return;
    }

    abilityRequestActive.add(abilityType);
    hudRender();

    try {
      const state = await deps.matchApi.courierAbility(deps.matchId, { knownStateVersion: knownVersion, abilityType });

      if (!disposed) {
        stateAccept(state);
      }
    } catch (errorObject) {
      if (!disposed) {
        actionReject(errorMessageGet(errorObject, "Ability was rejected"));
      }
    } finally {
      abilityRequestActive.delete(abilityType);

      if (!disposed) {
        hudRender();
      }
    }
  };

  // ---------- hud rendering (runs on every state and every HUD tick) ----------

  const timerRemainingGet = (serverNowMs: number): number => {
    const totalMs = latestState.timerTotalMs ?? profile?.timerMs ?? 0;

    if (latestState.status === FrontendMatchStatusValue.Active && liveView.startedAtMs !== null) {
      return Math.max(0, totalMs - Math.max(0, serverNowMs - liveView.startedAtMs));
    }

    return latestState.timerRemainingMs ?? totalMs;
  };

  const countdownRender = (serverNowMs: number): void => {
    if (!countdownElement) {
      return;
    }

    const startedAtMs = liveView.startedAtMs;
    const active = latestState.status === FrontendMatchStatusValue.Active;

    if (!active || startedAtMs === null) {
      countdownElement.hidden = true;
      return;
    }

    if (serverNowMs < startedAtMs) {
      countdownElement.hidden = false;
      countdownElement.classList.remove("match-game-countdown-go");
      setText(countdownElement, "[data-match-countdown-value]", String(Math.ceil((startedAtMs - serverNowMs) / 1000)));
      setText(countdownElement, "small", "Match starts in");
      startedShownAtLocalMs = null;
      return;
    }

    // a short "GO" right after the start, only if the player saw the countdown
    if (startedShownAtLocalMs === null && !countdownElement.hidden) {
      startedShownAtLocalMs = Date.now();
      countdownElement.classList.add("match-game-countdown-go");
      setText(countdownElement, "[data-match-countdown-value]", "GO");
      setText(countdownElement, "small", role === "courier" ? "Deliver the package" : "Stop the Courier");
    }

    if (startedShownAtLocalMs === null || Date.now() - startedShownAtLocalMs > START_GO_VISIBLE_MS) {
      countdownElement.hidden = true;
    }
  };

  const courierHudRender = (serverNowMs: number): void => {
    const lives = latestState.courierLivesRemaining ?? latestState.courier?.lives ?? 0;
    const livesMax = profile?.courierLives ?? lives;
    const progressPct = latestState.deliveryProgressPct ?? 0;
    const position = liveView.courierPosition;
    const costLeft = rulesGrid ? gridDistanceToDelivery(rulesGrid, position) : null;
    const baseMoveMs = gameConfig?.courier.baseMoveDurationMs ?? 0;

    setText(root, "[data-match-life-row]", Array.from({ length: Math.max(0, livesMax) }, (_, index) => (index < lives ? "♥" : "♡")).join(" "));
    setText(root, "[data-match-lives-text]", `${lives} / ${livesMax}`);
    setText(root, "[data-match-progress-percent]", `${Math.round(progressPct)}%`);
    setText(root, "[data-match-progress-side]", `${Math.round(progressPct)}%`);
    setProgress(root, "[data-match-progress-fill]", progressPct);
    setProgress(root, "[data-match-progress-fill-side]", progressPct);

    const walkText = costLeft !== null && baseMoveMs > 0 ? `≈ ${Math.ceil((costLeft * baseMoveMs) / 1000)}s` : "-";
    setText(root, "[data-match-destination-text]", walkText);
    setText(
      root,
      "[data-match-objective-detail]",
      costLeft !== null && baseMoveMs > 0
        ? `About ${Math.ceil((costLeft * baseMoveMs) / 1000)}s away at normal speed. Follow the yellow arrow.`
        : "Follow the yellow arrow to the flag."
    );

    const stunnedMs = liveView.nextMoveAtMs - serverNowMs;
    const stunned = gameConfig !== null && stunnedMs > gameConfig.courier.baseMoveDurationMs * 2;
    let progressCopy = "Head for the flag. Hurdles appear ahead of you.";

    if (stunned) {
      progressCopy = `Stunned! Moving again in ${secondsLeftText(stunnedMs)}.`;
    } else if (progressPct >= 85) {
      progressCopy = "Final stretch. Don't run a red light now!";
    } else if (progressPct >= 50) {
      progressCopy = "More than halfway. Keep your lives safe.";
    } else if (progressPct >= 20) {
      progressCopy = "Good pace. Watch the roads ahead.";
    }

    setText(root, "[data-match-progress-copy]", progressCopy);

    // route assist
    const routeMode = liveView.routeMode;
    const difficultyMode = latestState.routeHelp?.difficultyMode ?? profile?.routeHelp ?? "none";
    const revealActive = abilityActiveGet(latestState, "revealRoute") !== null && routeMode !== difficultyMode;
    let routeCopy = "No route line on this difficulty. Reveal Route shows one for a few seconds.";

    if (revealActive) {
      routeCopy = "Reveal Route is on: the cyan line avoids active hurdles.";
    } else if (routeMode === "safestRoute") {
      routeCopy = "The cyan line avoids active hurdles.";
    } else if (routeMode === "shortestRoute") {
      routeCopy = "The cyan line is the shortest path. It ignores hurdles.";
    }

    setText(root, "[data-match-route-mode]", routeHelpShortLabel(routeMode));
    setText(root, "[data-match-route-copy]", routeCopy);
    setText(root, "[data-match-map-chip-courier]", stunned ? "Stunned" : "Arrow keys move · C recentres");

    const nextPingAtMs = liveView.radar.nextPingAtMs;
    const intervalMs = liveView.radar.intervalMs;

    if (nextPingAtMs !== null && intervalMs > 0 && liveView.startedAtMs !== null && serverNowMs >= liveView.startedAtMs) {
      const leftMs = Math.max(0, nextPingAtMs - serverNowMs);
      setText(root, "[data-match-courier-ping]", `in ${secondsLeftText(leftMs)}`);
      setProgress(root, "[data-match-courier-ping-fill]", 100 - (leftMs / intervalMs) * 100);
    } else {
      setText(root, "[data-match-courier-ping]", intervalMs > 0 ? `every ${(intervalMs / 1000).toFixed(1)}s` : "-");
      setProgress(root, "[data-match-courier-ping-fill]", 0);
    }

    // nearby hurdles
    const nearbyList = liveView.hurdles
      .filter((hurdle) => hurdle.expiresAtMs <= 0 || hurdle.expiresAtMs > serverNowMs)
      .map((hurdle) => ({ hurdle, distance: tileDistance(position, hurdle.tilePoints) }))
      .sort((first, second) => first.distance - second.distance)
      .slice(0, COURIER_NEARBY_HURDLE_LIST_MAX);

    setHtmlIfChanged(
      root.querySelector<HTMLElement>("[data-match-courier-hurdle-list]"),
      nearbyList.length === 0
        ? '<p class="match-game-muted">No hurdles on the map right now.</p>'
        : nearbyList
            .map(({ hurdle, distance }) => {
              const config = hurdleConfigByType.get(hurdle.hurdleType);
              return `<div class="match-game-obstacle-row match-game-effect-${htmlEscape(hurdle.effect)}">
                <span aria-hidden="true">${hurdleIconGet(config)}</span>
                <p><strong>${htmlEscape(config?.label ?? hurdle.hurdleType)}</strong><small>${htmlEscape(hurdleEffectText(config, hurdle.effect))} · ${distance} tiles away</small><em>${htmlEscape(secondsLeftText(hurdle.expiresAtMs - serverNowMs))}</em></p>
              </div>`;
            })
            .join("")
    );

    // active effects
    const effectRowList: string[] = [];

    abilityList.forEach((ability) => {
      const active = abilityActiveGet(latestState, ability.type);

      if (!active || (active.expiresAtMs ?? 0) <= serverNowMs) {
        return;
      }

      const detail =
        ability.type === "shield" && typeof active.remainingBlockCount === "number"
          ? `${active.remainingBlockCount} block${active.remainingBlockCount === 1 ? "" : "s"} left`
          : ability.description;
      effectRowList.push(
        `<div class="match-game-effect-row"><span>${iconSvg(ABILITY_ICON_BY_TYPE[ability.type] ?? "spark")}</span><p><strong>${htmlEscape(ability.label)}</strong><small>${htmlEscape(detail)}</small></p><em>${htmlEscape(secondsLeftText((active.expiresAtMs ?? 0) - serverNowMs))}</em></div>`
      );
    });

    if (stunned) {
      effectRowList.push(
        `<div class="match-game-effect-row match-game-effect-bad"><span>✕</span><p><strong>Stunned</strong><small>You lost a life</small></p><em>${htmlEscape(secondsLeftText(stunnedMs))}</em></div>`
      );
    }

    setHtmlIfChanged(
      root.querySelector<HTMLElement>("[data-match-effect-list]"),
      effectRowList.length === 0 ? '<p class="match-game-muted">No active effects. Q / W / E use abilities.</p>' : effectRowList.join("")
    );

    // ability cards
    abilityButtonByType.forEach((button, abilityType) => {
      const ability = abilityConfigByType.get(abilityType);
      const active = abilityActiveGet(latestState, abilityType);
      const activeLeftMs = active ? (active.expiresAtMs ?? 0) - serverNowMs : 0;
      const cooldownLeftMs = cooldownUntilGet(latestState.courier?.cooldowns, abilityType) - serverNowMs;
      const notStarted = liveView.startedAtMs !== null && serverNowMs < liveView.startedAtMs;
      let statusText = "Ready";

      if (abilityRequestActive.has(abilityType)) {
        statusText = "...";
      } else if (activeLeftMs > 0) {
        statusText = `On ${secondsLeftText(activeLeftMs)}`;
      } else if (cooldownLeftMs > 0) {
        statusText = secondsLeftText(cooldownLeftMs);
      } else if (notStarted) {
        statusText = "Wait";
      }

      const cooldownRatio = ability && cooldownLeftMs > 0 && activeLeftMs <= 0 ? Math.min(1, cooldownLeftMs / ability.cooldownMs) : 0;

      setText(button, "[data-ability-status]", statusText);
      button.classList.toggle("match-game-card-active-effect", activeLeftMs > 0);
      button.classList.toggle("match-game-card-unavailable", cooldownLeftMs > 0 || notStarted || matchStateIsEnded(latestState));
      button.style.setProperty("--cooldown-ratio", cooldownRatio.toFixed(3));
    });
  };

  const saboteurHudRender = (serverNowMs: number): void => {
    const energyMax = liveView.energyMax || gameConfig?.saboteur.energyMax || 0;
    const energy = profile ? energyPredict(liveView, profile.energyRecoveryPerSecond) : liveView.energyCurrent;
    const activeHurdleList = liveView.hurdles.filter((hurdle) => hurdle.expiresAtMs <= 0 || hurdle.expiresAtMs > serverNowMs);
    const activeMax = liveView.activeHurdleCountMax || profile?.activeHurdleCountMax || 0;
    const notStarted = liveView.startedAtMs !== null && serverNowMs < liveView.startedAtMs;

    setText(root, "[data-match-energy-current]", String(Math.floor(energy)));
    setText(root, "[data-match-energy-max]", String(energyMax));
    setProgress(root, "[data-match-energy-fill]", energyMax > 0 ? (energy / energyMax) * 100 : 0);

    if (profile) {
      setText(root, "[data-match-energy-rate]", energy >= energyMax ? "Full" : `+${profile.energyRecoveryPerSecond} / sec`);
    }

    setText(root, "[data-match-hurdle-count]", String(activeHurdleList.length));
    setText(root, "[data-match-hurdle-max]", String(activeMax));

    setHtmlIfChanged(
      root.querySelector<HTMLElement>("[data-match-saboteur-hurdle-list]"),
      activeHurdleList.length === 0
        ? '<p class="match-game-muted">No hurdles active. Place one ahead of the Courier.</p>'
        : activeHurdleList
            .slice()
            .sort((first, second) => first.expiresAtMs - second.expiresAtMs)
            .map((hurdle) => {
              const config = hurdleConfigByType.get(hurdle.hurdleType);
              return `<div class="match-game-list-row"><strong>${htmlEscape(config?.label ?? hurdle.hurdleType)}</strong><span>${htmlEscape(secondsLeftText(hurdle.expiresAtMs - serverNowMs))}</span></div>`;
            })
            .join("")
    );

    // radar
    const radar = liveView.radar;

    if (radar.lastPingAtMs !== null && radar.position) {
      const sinceMs = Math.max(0, serverNowMs - radar.lastPingAtMs);
      const nextLeftMs = radar.nextPingAtMs !== null ? Math.max(0, radar.nextPingAtMs - serverNowMs) : 0;
      setText(root, "[data-match-radar-title]", `Pinged ${secondsLeftText(sinceMs)} ago`);
      setText(root, "[data-match-radar-detail]", `Next ping in ${secondsLeftText(nextLeftMs)} · trail shows the last ${radar.trail.length + 1}`);
      setProgress(root, "[data-match-radar-fill]", radar.intervalMs > 0 ? 100 - (nextLeftMs / radar.intervalMs) * 100 : 0);
    } else {
      setText(root, "[data-match-radar-title]", notStarted ? "Radar starts with the match" : "Waiting for first ping");
      setText(root, "[data-match-radar-detail]", radar.intervalMs > 0 ? `One ping every ${(radar.intervalMs / 1000).toFixed(1)}s` : "");
      setProgress(root, "[data-match-radar-fill]", 0);
    }

    // hurdle cards
    hurdleButtonByType.forEach((button, hurdleType) => {
      const hurdle = hurdleConfigByType.get(hurdleType);

      if (!hurdle) {
        return;
      }

      const cooldownLeftMs = (liveView.hurdleCooldownUntilByType[hurdleType] ?? 0) - serverNowMs;
      const tooExpensive = energy < hurdle.energyCost;
      const atMax = activeMax > 0 && activeHurdleList.length >= activeMax;
      let reason = "";

      if (notStarted) {
        reason = "Match has not started";
      } else if (cooldownLeftMs > 0) {
        reason = `Ready in ${secondsLeftText(cooldownLeftMs)}`;
      } else if (atMax) {
        reason = `${activeMax} hurdles already active`;
      } else if (tooExpensive) {
        reason = `Needs ${hurdle.energyCost} energy`;
      }

      button.classList.toggle("match-game-card-unavailable", reason !== "");
      button.title = reason ? `${hurdle.label}: ${reason}` : `${hurdle.label} (${hurdle.hotkey})`;
      button.style.setProperty("--cooldown-ratio", cooldownLeftMs > 0 ? Math.min(1, cooldownLeftMs / hurdle.cooldownMs).toFixed(3) : "0");
      setText(button, "em", cooldownLeftMs > 0 ? secondsLeftText(cooldownLeftMs) : `ϟ ${hurdle.energyCost}`);
    });

    setText(
      root,
      "[data-match-map-chip-saboteur]",
      selectedHurdleType ? `Placing ${hurdleConfigByType.get(selectedHurdleType)?.label ?? ""} · Esc cancels` : "Pick a hurdle · drag to pan · C recentres"
    );

  };

  function hudRender(): void {
    if (disposed) {
      return;
    }

    const serverNowMs = serverNowGet(liveView);
    const timerRemainingMs = timerRemainingGet(serverNowMs);

    setText(root, "[data-match-status]", frontendMatchStatusLabelGet(latestState.status));
    const timerShown = latestState.timerEnabled !== false; // practice has no timer to beat
    setText(root, "[data-match-timer]", timerShown ? clockTextFromMs(timerRemainingMs) : "∞");
    setText(root, "[data-match-timer-side]", timerShown ? clockTextFromMs(timerRemainingMs) : "No Limit");
    setText(root, "[data-match-timer-label]", timerShown ? "Time left" : "Practice");
    root.querySelector(".mg-clock")?.classList.toggle("match-game-timer-low", timerShown && timerRemainingMs > 0 && timerRemainingMs <= 10000);

    countdownRender(serverNowMs);

    if (role === "courier") {
      courierHudRender(serverNowMs);
    } else {
      saboteurHudRender(serverNowMs);
    }

    drawButtonStateRender();
    drawOfferExpiryRender(serverNowMs);
  }

  // ---------- input ----------

  const onAbilityDockClick = (event: Event): void => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-ability-type]");

    if (button?.dataset.abilityType) {
      void abilityUse(button.dataset.abilityType);
    }
  };

  const onHurdleDockClick = (event: Event): void => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-hurdle-type]");

    if (button?.dataset.hurdleType) {
      hurdleSelect(button.dataset.hurdleType === selectedHurdleType ? null : button.dataset.hurdleType);
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || modalIsOpen(root)) {
      return;
    }

    const target = event.target as HTMLElement | null;

    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
      return;
    }

    const key = event.key.toUpperCase();

    if (role === "courier") {
      const ability = abilityList.find((entry) => entry.hotkey.toUpperCase() === key);

      if (ability) {
        event.preventDefault();
        void abilityUse(ability.type);
      }

      return;
    }

    if (event.key === "Escape") {
      hurdleSelect(null);
      return;
    }

    const hurdle = deckHurdleList.find((entry) => entry.hotkey.toUpperCase() === key);

    if (hurdle) {
      event.preventDefault();
      hurdleSelect(hurdle.type === selectedHurdleType ? null : hurdle.type);
    }
  };

  const onHome = (): void => {
    void forfeitConfirmAndSend("Leave the match?", true);
  };

  const onForfeitClick = (): void => {
    void forfeitConfirmAndSend("Forfeit the match?");
  };

  const onDrawClick = (): void => {
    if (drawRequestActive) {
      return;
    }

    drawOfferModalHide();

    if (drawConfirmCancelButton) {
      drawConfirmCancelButton.disabled = false;
    }

    if (drawConfirmSendButton) {
      drawConfirmSendButton.disabled = false;
    }

    setText(
      root,
      "[data-draw-confirm-copy]",
      latestState.opponentIsBot === true
        ? "The bot answers at once. It accepts unless it is clearly winning; a draw ends the match for both sides."
        : "The other player will receive a draw request. If they accept, the match ends immediately and both players go to the result screen as a draw."
    );

    if (drawConfirmModal) {
      drawConfirmModal.hidden = false;
      drawConfirmSendButton?.focus();
    }
  };

  const onDrawOfferAcceptClick = (): void => void drawOfferRespond(true);
  const onDrawOfferRejectClick = (): void => void drawOfferRespond(false);
  const onDrawConfirmCancelClick = (): void => drawConfirmModalHide();
  const onDrawConfirmSendClick = (): void => void drawOfferSend();

  homeButton?.addEventListener("click", onHome);
  drawButtonList.forEach((button) => button.addEventListener("click", onDrawClick));
  forfeitButtonList.forEach((button) => button.addEventListener("click", onForfeitClick));
  abilityDock?.addEventListener("click", onAbilityDockClick);
  hurdleDock?.addEventListener("click", onHurdleDockClick);
  drawOfferAcceptButton?.addEventListener("click", onDrawOfferAcceptClick);
  drawOfferRejectButton?.addEventListener("click", onDrawOfferRejectClick);
  drawConfirmCancelButton?.addEventListener("click", onDrawConfirmCancelClick);
  drawConfirmSendButton?.addEventListener("click", onDrawConfirmSendClick);
  window.addEventListener("keydown", onKeyDown);

  deps.gameController.start({
    container,
    minimapSlot: root.querySelector<HTMLElement>("[data-match-minimap-slot]"),
    hud,
    matchId: deps.matchId,
    mapPayload: deps.mapPayload,
    matchState: deps.initialMatchState,
    matchApi: deps.matchApi,
    gameConfig,
    onStateAccepted: (state: BackendMatchStateResponse) => {
      actionStateAtLocalMs = Date.now();
      stateAccept(state);
    },
    onActionRejected: actionReject,
    onCourierDelivered: () => {
      resultNavigationGuard.startOnce(resultOrLandingGo);
    },
  });

  hurdleSelect(null);
  hudRender();

  const statePoller = new MatchStatePoller(
    () => deps.matchApi.getMatchState(deps.matchId, knownVersion),
    (state) => {
      if (!disposed) {
        if (pollFailureCount > 0) {
          pageErrorClear(root);
        }

        pollFailureCount = 0;
        stateAccept(state);
      }
    },
    (errorObject) => {
      if (disposed) {
        return;
      }

      pollFailureCount++;
      pageErrorShow(root, `Connection problem: ${errorMessageGet(errorObject, "match state could not be refreshed")}. Retrying...`);

      if (pollFailureCount >= POLL_FAILURE_COUNT_DISCONNECTED) {
        deps.actions.goToDisconnected(deps.matchId);
      }
    }
  );

  // the server publishes the active-match poll interval; the page value is only a fallback
  const pollIntervalMs = gameConfig?.polling.intervalMsByStatus[FrontendMatchStatusValue.Active] ?? deps.pollIntervalMs;
  // a Courier who is moving gets a full state with every step, so the poll is skipped while those are fresh
  pollIntervalId = window.setInterval(() => {
    if (Date.now() - actionStateAtLocalMs < pollIntervalMs) {
      return;
    }

    void statePoller.poll();
  }, pollIntervalMs);
  hudIntervalId = window.setInterval(hudRender, HUD_TICK_MS);
  void statePoller.poll();

  return () => {
    disposed = true;
    window.clearTimeout(hurdleAlertTimer);
    window.clearInterval(pollIntervalId);
    window.clearInterval(hudIntervalId);
    statePoller.stop();

    homeButton?.removeEventListener("click", onHome);
    drawButtonList.forEach((button) => button.removeEventListener("click", onDrawClick));
    forfeitButtonList.forEach((button) => button.removeEventListener("click", onForfeitClick));
    abilityDock?.removeEventListener("click", onAbilityDockClick);
    hurdleDock?.removeEventListener("click", onHurdleDockClick);
    drawOfferAcceptButton?.removeEventListener("click", onDrawOfferAcceptClick);
    drawOfferRejectButton?.removeEventListener("click", onDrawOfferRejectClick);
    drawConfirmCancelButton?.removeEventListener("click", onDrawConfirmCancelClick);
    drawConfirmSendButton?.removeEventListener("click", onDrawConfirmSendClick);
    window.removeEventListener("keydown", onKeyDown);

    deps.gameController.stop();
  };
}
