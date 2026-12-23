import "./MatchLoadingPage.css";
import matchLoadingPageHtml from "./MatchLoadingPage.html?raw";
import { FrontendMatchStatusValue } from "../../../constants/FrontendMatchStatusValue";
import { pageErrorShow } from "../../shared/PageErrorBox";
import type { GameConfigResponse } from "../../../common/apiType/GameInfoApiType";
import { difficultyLabel, routeHelpShortLabel, secondsTextFromMs } from "../../../common/format/GameTextFormatter";
import { confirmPanelOpen, infoNoticeShow } from "../../shared/InfoPanel";
import { cityRuntimeLoad, citySpritesLoad } from "../../../game/city/CityScriptLoader";
import { cityDisplaySettingsGet } from "../../../game/city/CityMatchGameController";
import { appHeaderBind, appHeaderHtml } from "../../shared/ui/AppHeader";
import { cityPlanInfoGet, cityPreviewSvg } from "../../shared/ui/CityPreview";
import { rolePortraitHtml } from "../../shared/ui/Emblems";
import { roleBriefGet, roleBriefItemsHtml } from "../../shared/ui/RoleBrief";

export interface MatchLoadingPageMatchState {
  status?: number;
  mode?: string;
  opponentIsBot?: boolean;
  botIntensity?: string | null;
  cityPlan?: string;
  courierName?: string;
  saboteurName?: string;
  timerEnabled?: boolean;
}

type MatchLoadingRole = "courier" | "saboteur";

export interface MatchLoadingPageLaunchData {
  assignedRole?: MatchLoadingRole;
  opponentRole?: MatchLoadingRole;
  playerName?: string;
  sessionType?: "guest" | "registered";
  difficulty?: string;
}

export interface MatchLoadingPageDependencies {
  matchId: string | number;
  launchData?: MatchLoadingPageLaunchData;
  matchApi: {
    getMatchMap: (matchId: string | number) => Promise<unknown>;
    getMatchState: (matchId: string | number, knownVersion: number) => Promise<MatchLoadingPageMatchState>;
    forfeit?: (matchId: string | number) => Promise<unknown>;
  };
  gameInfoApi?: {
    gameConfigGet: () => Promise<GameConfigResponse>;
  };
  actions: {
    cancelSearch?: () => void;
    goToLanding?: () => void;
    goToMatchWaiting: (matchId: string | number) => void;
    goToMatchGame: (matchId: string | number, mapPayload: unknown, matchState: unknown) => void;
    goToDisconnected: (matchId: string | number) => void;
  };
}

// the server starts the round after a short countdown, so loading covers the real downloads:
// match state, the city map, the city renderer and its sprites (shared with the match screen)
const MATCH_LOADING_MIN_VISIBLE_MS = 3600; // an unhurried build; still inside the 5 s server start countdown (MatchConfig)
const MATCH_LOADING_FINAL_PAUSE_MS = 600;

const BOT_LABEL: Record<string, string> = { casual: "Casual Bot", steady: "Steady Bot", intense: "Intense Bot" };

function modeLabelGet(state: MatchLoadingPageMatchState): string {
  if (state.mode === "practice") return "Practice · no timer";
  if (state.opponentIsBot) return `Vs ${BOT_LABEL[state.botIntensity ?? ""] ?? "Bot"}`;
  return "Online match";
}

function clockFromSeconds(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(whole / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function oppositeRoleGet(role: MatchLoadingRole): MatchLoadingRole {
  return role === "courier" ? "saboteur" : "courier";
}

function roleTitleGet(role: MatchLoadingRole): string {
  return role === "courier" ? "Courier" : "Saboteur";
}

function roleCopyGet(role: MatchLoadingRole, isSelf: boolean): string {
  if (role === "courier") {
    return isSelf
      ? "Deliver the package before time runs out. Find the safest route and reach the destination."
      : "Moves fast, reroutes under pressure, and tries to complete the delivery.";
  }

  return isSelf
    ? "Predict the Courier's route and place hurdles before they arrive."
    : "Places timed hurdles, blocks routes, and tries to delay the delivery.";
}

function setText(root: HTMLElement, selector: string, value: string): void {
  const element = root.querySelector<HTMLElement>(selector);

  if (element) {
    element.textContent = value;
  }
}

function setProgress(root: HTMLElement, progress: number): void {
  const safeProgress = Math.max(0, Math.min(100, Math.round(progress)));
  const fill = root.querySelector<HTMLElement>("[data-loading-progress-fill]");

  if (fill) {
    fill.style.width = `${safeProgress}%`;
  }

  setText(root, "[data-loading-progress-percent]", `${safeProgress}%`);
}

function setActiveStep(root: HTMLElement, stepIndex: number): void {
  root.querySelectorAll<HTMLElement>("[data-loading-step]").forEach((step) => {
    const currentIndex = Number(step.dataset.loadingStep ?? 0);

    step.classList.toggle("match-loading-step-active", currentIndex === stepIndex);
    step.classList.toggle("match-loading-step-complete", currentIndex < stepIndex);
  });
}

function roleCardSet(root: HTMLElement, role: MatchLoadingRole, isSelf: boolean): void {
  const cardSelector = isSelf ? "[data-loading-self-role-card]" : "[data-loading-opponent-role-card]";
  const artSelector = isSelf ? "[data-loading-self-role-art]" : "[data-loading-opponent-role-art]";
  const titleSelector = isSelf ? "[data-loading-self-role-title]" : "[data-loading-opponent-role-title]";
  const copySelector = isSelf ? "[data-loading-self-role-copy]" : "[data-loading-opponent-role-copy]";

  const card = root.querySelector<HTMLElement>(cardSelector);
  const art = root.querySelector<HTMLElement>(artSelector);

  if (card) {
    card.classList.toggle("match-loading-side-card-blue", role === "courier");
    card.classList.toggle("match-loading-side-card-red", role === "saboteur");
  }

  if (art) {
    art.innerHTML = rolePortraitHtml(role);
  }

  setText(root, titleSelector, roleTitleGet(role));
  setText(root, copySelector, roleCopyGet(role, isSelf));
}

export async function mountMatchLoadingPage(root: HTMLElement, deps: MatchLoadingPageDependencies): Promise<() => void> {
  let cancelled = false;
  const loadingStartedAtMs = Date.now();

  root.innerHTML = matchLoadingPageHtml.replace("<!--app-header-->", appHeaderHtml(null, { guestCta: false }));

  const selfRole = deps.launchData?.assignedRole ?? "courier";
  const opponentRole = deps.launchData?.opponentRole ?? oppositeRoleGet(selfRole);

  const cancelButton = root.querySelector<HTMLButtonElement>("[data-loading-cancel-button]");

  // the opponent is already in this match, so leaving it counts as a forfeit
  const goHome = (toLanding: unknown = false): void => {
    void (async () => {
      const confirmed = await confirmPanelOpen(
        "Leave match?",
        "Your opponent is already here. Leaving now counts as a forfeit.",
        "Leave and forfeit"
      );

      if (!confirmed || cancelled) {
        return;
      }

      try {
        await deps.matchApi.forfeit?.(deps.matchId);
      } catch {
        // the match may already be over; go home anyway
      }

      if (toLanding === true && deps.actions.goToLanding) deps.actions.goToLanding();
      else deps.actions.cancelSearch?.();
    })();
  };

  deps.gameInfoApi
    ?.gameConfigGet()
    .then((config) => {
      const profile = config.difficulties.find((entry) => entry.id === deps.launchData?.difficulty);

      if (cancelled || !profile) {
        return;
      }

      const level = difficultyLabel(profile.id);

      setText(
        root,
        "[data-loading-did-you-know]",
        selfRole === "courier"
          ? `${level}: ${routeHelpShortLabel(profile.routeHelp).toLowerCase()} help, ${profile.courierLives} lives and ${Math.round(profile.timerMs / 1000)} seconds to deliver.`
          : `${level}: radar every ${secondsTextFromMs(profile.radarPingIntervalMs)}, up to ${profile.activeHurdleCountMax} hurdles at once, ${profile.energyRecoveryPerSecond} energy per second.`
      );
      setText(
        root,
        "[data-loading-tip]",
        selfRole === "courier"
          ? `Abilities: ${config.courier.abilities.map((ability) => `${ability.hotkey} ${ability.label}`).join(", ")}. Arrow keys ride; Space holds still.`
          : `Hurdles: ${config.saboteur.hurdles.map((hurdle) => `${hurdle.hotkey} ${hurdle.label}`).join(", ")}. Esc cancels a selection.`
      );
    })
    .catch(() => {
      // tips keep their default text
    });

  cancelButton?.addEventListener("click", goHome);
  // leaving now is a forfeit, so Home and Play ask first; the panels open over the loading screen
  const headerCleanup = appHeaderBind(root, {
    home: () => goHome(),
    play: () => goHome(),
    brand: () => goHome(true),
    profile: () => infoNoticeShow("The match is about to start. Your profile is one click away afterwards.", "info"),
  });

  setText(root, "[data-loading-profile-name]", deps.launchData?.playerName ?? "Player");
  setText(root, "[data-loading-profile-status]", deps.launchData?.sessionType === "guest" ? "GUEST ONLINE" : "ONLINE");
  roleCardSet(root, selfRole, true);
  roleCardSet(root, opponentRole, false);
  setText(root, "[data-loading-brief-title]", roleBriefGet(selfRole).title);
  const briefList = root.querySelector<HTMLElement>("[data-loading-brief]");
  if (briefList) briefList.innerHTML = roleBriefItemsHtml(selfRole);
  // the city assembles with the real phases: roads with the map, buildings with the sprites
  const cityStage = (stage: "roads" | "buildings" | "ready"): void => {
    const svg = root.querySelector<SVGElement>("[data-loading-city-art] .cp");
    svg?.classList.add(`cp-stage-${stage}`);
    if (stage !== "ready") return;
    root.querySelector(".loading")?.classList.add("is-ready");
    root.querySelector('[data-loading-step="4"]')?.classList.replace("match-loading-step-active", "match-loading-step-complete");
  };

  const phaseSet = (index: number, label: string, progress: number): void => {
    if (cancelled) return;
    setActiveStep(root, index);
    setText(root, "[data-loading-phase-label]", label);
    setProgress(root, progress);
    setText(root, "[data-loading-estimated-time]", clockFromSeconds((Date.now() - loadingStartedAtMs) / 1000));
  };

  // who and where: the opponent (or bot), the mode and the city preview
  const matchInfoRender = (state: MatchLoadingPageMatchState): void => {
    const opponentName = opponentRole === "courier" ? state.courierName : state.saboteurName;
    const city = cityPlanInfoGet(state.cityPlan);
    const art = root.querySelector<HTMLElement>("[data-loading-city-art]");

    setText(root, "[data-loading-opponent-heading]", state.opponentIsBot ? "Bot Opponent" : "Opponent");

    if (opponentName) {
      setText(root, "[data-loading-opponent-role-title]", `${roleTitleGet(opponentRole)} · ${opponentName}`);
    }

    if (art) {
      // a pool map has no plan; the grid plan stands in for its picture
      art.innerHTML = cityPreviewSvg(city?.id ?? "grid", { cells: 26, night: cityDisplaySettingsGet().night, build: true });
    }

    setText(root, "[data-loading-city-name]", city?.name ?? "Generated city");
    setText(root, "[data-loading-mode-label]", modeLabelGet(state));
    setText(root, "[data-loading-title]", city ? `Building ${city.name}` : "Building The City");
  };

  phaseSet(0, "Match Details", 6);

  const loadMatch = async (): Promise<void> => {
    try {
      const statePromise = deps.matchApi.getMatchState(deps.matchId, 0);
      void cityRuntimeLoad().catch(() => undefined); // starts the renderer download alongside the map
      const matchState = await statePromise;
      matchInfoRender(matchState);

      phaseSet(1, "City Map", 22);
      const mapPayload = await deps.matchApi.getMatchMap(deps.matchId);
      cityStage("roads");
      // let the roads fade in before the buildings rise; it counts toward the minimum visible time
      await delay(500);

      phaseSet(2, "City Engine", 48);
      await cityRuntimeLoad();

      phaseSet(3, "Buildings & Props", 56);
      cityStage("buildings");
      await citySpritesLoad((done, total) => {
        setText(root, "[data-loading-sprite-count]", `${done} / ${total} sprites`);
        if (!cancelled) setProgress(root, 56 + Math.round((done / Math.max(1, total)) * 40));
      });

      if (cancelled) {
        return;
      }

      const elapsedMs = Date.now() - loadingStartedAtMs;
      const remainingVisibleMs = Math.max(0, MATCH_LOADING_MIN_VISIBLE_MS - elapsedMs);

      if (remainingVisibleMs > 0) {
        await delay(remainingVisibleMs);
      }

      if (cancelled) {
        return;
      }

      phaseSet(4, "Ready", 100);
      cityStage("ready");

      window.setTimeout(() => {
        if (cancelled) {
          return;
        }

        if (matchState.status === FrontendMatchStatusValue.Waiting) {
          deps.actions.goToMatchWaiting(deps.matchId);
          return;
        }

        deps.actions.goToMatchGame(deps.matchId, mapPayload, matchState);
      }, MATCH_LOADING_FINAL_PAUSE_MS);
    } catch (errorObject) {
      if (!cancelled) {
        pageErrorShow(root, errorObject instanceof Error ? errorObject.message : "Match loading failed");
        window.setTimeout(() => deps.actions.goToDisconnected(deps.matchId), 900);
      }
    }
  };

  void loadMatch();

  return () => {
    cancelled = true;
    cancelButton?.removeEventListener("click", goHome);
    headerCleanup();
  };
}