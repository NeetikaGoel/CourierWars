import "./MatchLoadingPage.css";
import matchLoadingPageHtml from "./MatchLoadingPage.html?raw";
import { FrontendMatchStatusValue } from "../../../constants/FrontendMatchStatusValue";
import { pageErrorShow } from "../../shared/PageErrorBox";
import type { GameConfigResponse } from "../../../common/apiType/GameInfoApiType";
import { difficultyLabel, routeHelpShortLabel, secondsTextFromMs } from "../../../common/format/GameTextFormatter";
import { comingSoonShow, confirmPanelOpen } from "../../shared/InfoPanel";

export interface MatchLoadingPageMatchState {
  status?: number;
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
    goToMatchWaiting: (matchId: string | number) => void;
    goToMatchGame: (matchId: string | number, mapPayload: unknown, matchState: unknown) => void;
    goToDisconnected: (matchId: string | number) => void;
  };
}

// the server starts the round after a short countdown, so loading only needs to cover the download
const MATCH_LOADING_MIN_VISIBLE_MS = 1800;
const MATCH_LOADING_PHASE_INTERVAL_MS = 360;
const MATCH_LOADING_FINAL_PAUSE_MS = 320;

const loadingPhaseList = [
  { label: "System Check", progress: 12 },
  { label: "Creating City", progress: 34 },
  { label: "Routes & Zones", progress: 57 },
  { label: "Props & Obstacles", progress: 78 },
  { label: "Optimizing Map", progress: 92 },
];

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

function roleImageGet(role: MatchLoadingRole): string {
  return role === "courier" ? "/assets/homepage/courier.png" : "/assets/homepage/saboteur.png";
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

  const phase = loadingPhaseList[Math.min(stepIndex, loadingPhaseList.length - 1)];

  setText(root, "[data-loading-phase-label]", phase.label);
}

function roleCardSet(root: HTMLElement, role: MatchLoadingRole, isSelf: boolean): void {
  const cardSelector = isSelf ? "[data-loading-self-role-card]" : "[data-loading-opponent-role-card]";
  const imageSelector = isSelf ? "[data-loading-self-role-image]" : "[data-loading-opponent-role-image]";
  const titleSelector = isSelf ? "[data-loading-self-role-title]" : "[data-loading-opponent-role-title]";
  const copySelector = isSelf ? "[data-loading-self-role-copy]" : "[data-loading-opponent-role-copy]";

  const card = root.querySelector<HTMLElement>(cardSelector);
  const image = root.querySelector<HTMLImageElement>(imageSelector);

  if (card) {
    card.classList.toggle("match-loading-side-card-blue", role === "courier");
    card.classList.toggle("match-loading-side-card-red", role === "saboteur");
  }

  if (image) {
    image.src = roleImageGet(role);
  }

  setText(root, titleSelector, roleTitleGet(role));
  setText(root, copySelector, roleCopyGet(role, isSelf));
}

export async function mountMatchLoadingPage(root: HTMLElement, deps: MatchLoadingPageDependencies): Promise<() => void> {
  let cancelled = false;
  let phaseIndex = 0;
  const loadingStartedAtMs = Date.now();

  root.innerHTML = matchLoadingPageHtml;

  const selfRole = deps.launchData?.assignedRole ?? "courier";
  const opponentRole = deps.launchData?.opponentRole ?? oppositeRoleGet(selfRole);

  const homeButtonList = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-loading-home-button], [data-loading-home-nav]"));
  const inactiveNavButtonList = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-loading-inactive-nav]"));
  const cancelButton = root.querySelector<HTMLButtonElement>("[data-loading-cancel-button]");

  // the opponent is already in this match, so leaving it counts as a forfeit
  const goHome = (): void => {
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

      deps.actions.cancelSearch?.();
    })();
  };

  const showPrototypeMessage = (event: Event): void => {
    const button = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    comingSoonShow(button?.textContent?.trim() || "This section");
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
          ? `Abilities: ${config.courier.abilities.map((ability) => `${ability.hotkey} ${ability.label}`).join(", ")}. Hold an arrow key to keep moving.`
          : `Hurdles: ${config.saboteur.hurdles.map((hurdle) => `${hurdle.hotkey} ${hurdle.label}`).join(", ")}. Esc cancels a selection.`
      );
    })
    .catch(() => {
      // tips keep their default text
    });

  homeButtonList.forEach((button) => button.addEventListener("click", goHome));
  inactiveNavButtonList.forEach((button) => button.addEventListener("click", showPrototypeMessage));
  cancelButton?.addEventListener("click", goHome);

  setText(root, "[data-loading-profile-name]", deps.launchData?.playerName ?? "Player");
  setText(root, "[data-loading-profile-status]", deps.launchData?.sessionType === "guest" ? "GUEST ONLINE" : "ONLINE");
  roleCardSet(root, selfRole, true);
  roleCardSet(root, opponentRole, false);
  setProgress(root, 8);
  setActiveStep(root, 0);

  const intervalId = window.setInterval(() => {
    if (cancelled) {
      return;
    }

    phaseIndex = Math.min(phaseIndex + 1, loadingPhaseList.length - 1);
    setActiveStep(root, phaseIndex);
    setProgress(root, loadingPhaseList[phaseIndex].progress);
    const remainingSeconds = Math.max(0, Math.ceil((MATCH_LOADING_MIN_VISIBLE_MS - (Date.now() - loadingStartedAtMs)) / 1000));
    setText(root, "[data-loading-estimated-time]", `00:${String(remainingSeconds).padStart(2, "0")}`);
  }, MATCH_LOADING_PHASE_INTERVAL_MS);

  const loadMatch = async (): Promise<void> => {
    try {
      const mapPayload = await deps.matchApi.getMatchMap(deps.matchId);
      const matchState = await deps.matchApi.getMatchState(deps.matchId, 0);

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

      setActiveStep(root, 4);
      setProgress(root, 100);
      setText(root, "[data-loading-estimated-time]", "00:00");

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
    window.clearInterval(intervalId);
    homeButtonList.forEach((button) => button.removeEventListener("click", goHome));
    inactiveNavButtonList.forEach((button) => button.removeEventListener("click", showPrototypeMessage));
    cancelButton?.removeEventListener("click", goHome);
  };
}