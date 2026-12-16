import "./MatchWaitingPage.css";
import matchWaitingPageHtml from "./MatchWaitingPage.html?raw";
import { pageErrorClear, pageErrorShow } from "../../shared/PageErrorBox";
import { FrontendMatchStatusValue } from "../../../constants/FrontendMatchStatusValue";
import type { GameConfigResponse, MatchmakingStatsResponse } from "../../../common/apiType/GameInfoApiType";
import type { MatchCreateRequest, MatchCreateResponse } from "../../../common/apiType/MatchApiType";
import type { ProfileRecentMatch, ProfileStatsResponse } from "../../../common/apiType/ProfileApiType";
import { clockTextFromMs, difficultyLabel, routeHelpShortLabel, secondsTextFromMs } from "../../../common/format/GameTextFormatter";
import { infoNoticeShow, infoPanelOpen } from "../../shared/InfoPanel";
import { featuresPanelOpen, settingsPanelOpen } from "../../shared/SettingsFeaturesPanel";
import { howToPlayHtml, profileStatsHtml } from "../../shared/GameGuideContent";

export interface MatchWaitingPageMatchState {
  matchId?: string | number;
  status?: number;
  assignedRole?: "courier" | "saboteur" | "any" | string;
  opponentRole?: "courier" | "saboteur" | string;
  stateVersion?: number;
  mapId?: string;
  mapVersion?: string;
  mapGenerationVersion?: string;
}

export interface MatchWaitingPageMatchApi {
  getState?: (matchId: string, knownVersion: number) => Promise<MatchWaitingPageMatchState>;
  cancelMatch?: (matchId: string) => Promise<unknown>;
  // starts a bot match in place of the search (the "play a bot instead" button)
  createMatch?: (payload: MatchCreateRequest) => Promise<MatchCreateResponse>;
}

export interface MatchWaitingPageGameInfoApi {
  gameConfigGet: () => Promise<GameConfigResponse>;
  matchmakingStatsGet: () => Promise<MatchmakingStatsResponse>;
}

export interface MatchWaitingPageProfileApi {
  getProfile: () => Promise<{ stats?: ProfileStatsResponse | null; recentMatches?: ProfileRecentMatch[] }>;
}

export interface MatchWaitingPageToLoadingData {
  matchId: string;
  assignedRole: "courier" | "saboteur";
  opponentRole: "courier" | "saboteur";
  rolePreference: string;
  difficulty: string;
  mapId: string;
  mapName: string;
  mapVersion: string;
  mapGenerationVersion: string;
  stateVersion: number;
}

export interface MatchWaitingPageActions {
  goToHome: () => void;
  goToMatchLoading: (launchData: MatchWaitingPageToLoadingData) => void;
}

export interface MatchWaitingPageLaunchData {
  matchId: string;
  assignedRole?: "courier" | "saboteur" | "any" | string;
  rolePreference?: "courier" | "saboteur" | "any" | string;
  difficulty?: "easy" | "medium" | "hard" | string;
  mapId?: string;
  mapName?: string;
  mapVersion?: string;
  mapGenerationVersion?: string;
  estimatedWaitSeconds?: number;
  playerName?: string;
}

export interface MatchWaitingPageDependencies {
  launchData: MatchWaitingPageLaunchData;
  matchApi?: MatchWaitingPageMatchApi;
  gameInfoApi?: MatchWaitingPageGameInfoApi;
  profileApi?: MatchWaitingPageProfileApi;
  actions: MatchWaitingPageActions;
}

type MatchWaitingRole = "courier" | "saboteur";

const MATCH_WAITING_BOT_OFFER_MS = 8000; // after this long without an opponent, offer a bot match
const MATCH_WAITING_SIMULATED_SECONDS = 10;
const MATCH_WAITING_PROGRESS_INTERVAL_MS = 100;
const MATCH_WAITING_POLL_INTERVAL_MS = 1000;
const MATCH_WAITING_FOUND_PAUSE_MS = 900;
// the bar sweeps once per cycle; matchmaking has no real eta
const MATCH_WAITING_SWEEP_MS = 8000;
const MATCH_WAITING_QUEUE_REFRESH_MS = 4000;
// a poll older than this marks the connection as unstable
const MATCH_WAITING_CONNECTION_STALE_MS = 3500;

const MATCH_WAITING_TIPS = [
  "Use abilities wisely. Timing and strategy are the keys to victory.",
  "A good route can beat a strong hurdle if you react fast.",
  "Saboteur wins by prediction, not random placement.",
  "Courier wins by rerouting calmly under pressure.",
];

// cities that have a preview image under /assets/homepage/cities/
const MATCH_WAITING_CITY_PREVIEWS = ["grid", "central-park", "lake", "ring", "river"];

function isPlayableRole(value: string | undefined): value is MatchWaitingRole {
  return value === "courier" || value === "saboteur";
}

function roleFromLaunchData(assignedRole: string | undefined, rolePreference: string | undefined): MatchWaitingRole {
  if (isPlayableRole(assignedRole)) {
    return assignedRole;
  }

  if (isPlayableRole(rolePreference)) {
    return rolePreference;
  }

  return "courier";
}

function roleFromValue(value: string | undefined): MatchWaitingRole {
  return value === "saboteur" ? "saboteur" : "courier";
}

function oppositeRole(role: MatchWaitingRole): MatchWaitingRole {
  return role === "courier" ? "saboteur" : "courier";
}

function roleTitle(role: MatchWaitingRole): string {
  return role === "courier" ? "Courier" : "Saboteur";
}

function roleImage(role: MatchWaitingRole): string {
  return role === "courier" ? "/assets/homepage/courier.png" : "/assets/homepage/saboteur.png";
}

function roleCopy(role: MatchWaitingRole, isSelf: boolean): string {
  if (role === "courier") {
    return isSelf
      ? "Deliver the package before time runs out. Find the safest route."
      : "Moves fast, reroutes quickly, and tries to complete the delivery.";
  }

  return isSelf
    ? "Predict the Courier's route and place hurdles before they arrive."
    : "Predicts your route and places hurdles to stop the delivery.";
}


function setText(root: HTMLElement, selector: string, value: string): void {
  const element = root.querySelector<HTMLElement>(selector);

  if (element) {
    element.textContent = value;
  }
}

function setRoleCard(root: HTMLElement, role: MatchWaitingRole, isSelf: boolean): void {
  const cardSelector = isSelf ? "[data-waiting-self-card]" : "[data-waiting-opponent-card]";
  const imageSelector = isSelf ? "[data-waiting-self-role-image]" : "[data-waiting-opponent-role-image]";
  const titleSelector = isSelf ? "[data-waiting-self-role-title]" : "[data-waiting-opponent-role-title]";
  const copySelector = isSelf ? "[data-waiting-self-role-copy]" : "[data-waiting-opponent-role-copy]";

  const card = root.querySelector<HTMLElement>(cardSelector);
  const image = root.querySelector<HTMLImageElement>(imageSelector);

  if (card) {
    card.classList.remove("match-waiting-role-card-courier");
    card.classList.remove("match-waiting-role-card-saboteur");
    card.classList.add(role === "courier" ? "match-waiting-role-card-courier" : "match-waiting-role-card-saboteur");
  }

  if (image) {
    image.src = roleImage(role);
  }

  setText(root, titleSelector, roleTitle(role));
  setText(root, copySelector, roleCopy(role, isSelf));
}

function setProgress(root: HTMLElement, progress: number): void {
  const fill = root.querySelector<HTMLElement>("[data-waiting-progress-fill]");
  const safeProgress = Math.max(0, Math.min(100, progress));

  if (fill) {
    fill.style.width = `${safeProgress}%`;
  }
}

function shouldLeaveWaiting(state: MatchWaitingPageMatchState): boolean {
  // this leaves waiting when backend says map/game can start
  return state.status === FrontendMatchStatusValue.Ready || state.status === FrontendMatchStatusValue.Active;
}

export async function mountMatchWaitingPage(root: HTMLElement, deps: MatchWaitingPageDependencies): Promise<() => void> {
  root.innerHTML = matchWaitingPageHtml;

  const timeoutList: number[] = [];
  const intervalList: number[] = [];

  let disposed = false;
  let knownVersion = 0;
  let didNavigateToLoading = false;
  let simulatedOpponentReady = false;
  let currentTipIndex = 0;

  const matchId = String(deps.launchData.matchId);
  const rolePreference = deps.launchData.rolePreference ?? deps.launchData.assignedRole ?? "any";
  const estimatedWaitSeconds = deps.launchData.estimatedWaitSeconds ?? MATCH_WAITING_SIMULATED_SECONDS;
  const startedAtMs = Date.now();
  let lastPollOkAtMs = 0;
  let gameConfig: GameConfigResponse | null = null;

  let selfRole = roleFromLaunchData(deps.launchData.assignedRole, deps.launchData.rolePreference);
  let opponentRole = oppositeRole(selfRole);

  const difficulty = deps.launchData.difficulty ?? "medium";
  const mapId = deps.launchData.mapId ?? "";
  const mapName = deps.launchData.mapName ?? "";
  const mapVersion = deps.launchData.mapVersion ?? "";
  const mapGenerationVersion = deps.launchData.mapGenerationVersion ?? "";

  const homeButton = root.querySelector<HTMLButtonElement>("[data-waiting-home-button]");
  const homeNavButton = root.querySelector<HTMLButtonElement>("[data-waiting-home-nav]");
  const cancelButton = root.querySelector<HTMLButtonElement>("[data-waiting-cancel-button]");
  const botButton = root.querySelector<HTMLButtonElement>("[data-waiting-bot-button]");
  const inactiveNavButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("[data-waiting-features-nav], [data-waiting-settings-nav]")
  );
  const statsNavButton = root.querySelector<HTMLButtonElement>("[data-waiting-stats-nav]");
  const howToPlayNavButton = root.querySelector<HTMLButtonElement>("[data-waiting-how-to-play-nav]");

  const playerName = deps.launchData.playerName ?? "Player";
  const cityName = mapName || "Any City";
  const cityImage = root.querySelector<HTMLImageElement>("[data-waiting-city-image]");

  setText(root, "[data-waiting-profile-name]", playerName);
  setText(root, "[data-waiting-self-name]", playerName);
  setText(root, "[data-waiting-city-name]", cityName);
  setText(root, "[data-waiting-city-label]", cityName);

  if (cityImage && MATCH_WAITING_CITY_PREVIEWS.includes(mapId)) {
    cityImage.src = `/assets/homepage/cities/${mapId}.jpg`;
  }
  setRoleCard(root, selfRole, true);
  setRoleCard(root, opponentRole, false);
  setText(root, "[data-waiting-estimated-time]", clockTextFromMs(0));

  const showPrototypeMessage = (event: Event): void => {
    const button = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    if (button?.hasAttribute("data-waiting-settings-nav")) settingsPanelOpen();
    else featuresPanelOpen();
  };

  const onStats = async (): Promise<void> => {
    if (!deps.profileApi) {
      return;
    }

    try {
      infoPanelOpen("Stats", profileStatsHtml(await deps.profileApi.getProfile(), gameConfig));
    } catch {
      infoNoticeShow("Stats are unavailable right now", "warning");
    }
  };

  const onHowToPlay = (): void => {
    if (!gameConfig) {
      infoNoticeShow("Game rules are still loading", "warning");
      return;
    }

    infoPanelOpen("How To Play", howToPlayHtml(gameConfig), "Every number here comes from the live game rules.");
  };

  const onStatsClick = (): void => {
    void onStats();
  };

  const difficultyInfoRender = (): void => {
    const profile = gameConfig?.difficulties.find((entry) => entry.id === difficulty);

    setText(root, "[data-waiting-matches-found]", profile ? `${difficultyLabel(difficulty)} · ${clockTextFromMs(profile.timerMs)}` : difficultyLabel(difficulty));

    if (!profile) {
      return;
    }

    if (selfRole === "courier") {
      setText(root, "[data-waiting-edge-label]", "Route Help");
      setText(root, "[data-waiting-average-time]", routeHelpShortLabel(profile.routeHelp));
    } else {
      setText(root, "[data-waiting-edge-label]", "Radar Ping");
      setText(root, "[data-waiting-average-time]", `every ${secondsTextFromMs(profile.radarPingIntervalMs)}`);
    }
  };

  const queueStatsRefresh = async (): Promise<void> => {
    if (!deps.gameInfoApi || disposed) {
      return;
    }

    try {
      const stats = await deps.gameInfoApi.matchmakingStatsGet();

      if (!disposed) {
        setText(root, "[data-waiting-players-online]", String(stats.waitingTotal));
      }
    } catch {
      // optional status line
    }
  };

  const goToMatchLoadingSoon = (): void => {
    if (disposed || didNavigateToLoading) {
      return;
    }

    didNavigateToLoading = true;

    root.querySelector(".match-waiting-page")?.classList.add("is-found");
    setText(root, "[data-waiting-heading]", "Opponent Found");
    setText(root, "[data-waiting-message]", "Locking roles and preparing the city...");
    setText(root, "[data-waiting-opponent-name]", "Ready");
    setProgress(root, 100);

    const timeoutId = window.setTimeout(() => {
      if (!disposed) {
        deps.actions.goToMatchLoading({
          matchId,
          assignedRole: selfRole,
          opponentRole,
          rolePreference,
          difficulty,
          mapId,
          mapName,
          mapVersion,
          mapGenerationVersion,
          stateVersion: knownVersion,
        });
      }
    }, MATCH_WAITING_FOUND_PAUSE_MS);

    timeoutList.push(timeoutId);
  };

  const updateProgress = (): void => {
    if (didNavigateToLoading) {
      return;
    }

    const elapsedMs = Date.now() - startedAtMs;
    const elapsedSeconds = elapsedMs / 1000;
    const rawProgress = (elapsedSeconds / estimatedWaitSeconds) * 100;
    const progress = deps.matchApi?.getState
      ? ((elapsedMs % MATCH_WAITING_SWEEP_MS) / MATCH_WAITING_SWEEP_MS) * 100
      : Math.min(rawProgress, 100);

    setProgress(root, progress);
    setText(root, "[data-waiting-estimated-time]", clockTextFromMs(elapsedMs));

    if (botButton?.hidden && deps.matchApi?.createMatch && elapsedMs >= MATCH_WAITING_BOT_OFFER_MS) {
      botButton.hidden = false;
      setText(root, "[data-waiting-message]", "Nobody has joined yet. Keep waiting, or play the same match against a bot now.");
    }

    if (deps.matchApi?.getState) {
      const isStable = lastPollOkAtMs > 0 && Date.now() - lastPollOkAtMs < MATCH_WAITING_CONNECTION_STALE_MS;
      setText(root, "[data-waiting-connection]", lastPollOkAtMs === 0 ? "Connecting" : isStable ? "Stable" : "Reconnecting");
    }

    // this simulates matchmaking until real backend matchmaking exists
    if (!deps.matchApi?.getState && progress >= 100 && !simulatedOpponentReady) {
      simulatedOpponentReady = true;
      goToMatchLoadingSoon();
    }
  };

  const updateTip = (): void => {
    if (didNavigateToLoading) {
      return;
    }

    currentTipIndex = (currentTipIndex + 1) % MATCH_WAITING_TIPS.length;
    setText(root, "[data-waiting-tip-text]", MATCH_WAITING_TIPS[currentTipIndex]);
  };

  const pollMatchState = async (): Promise<void> => {
    if (!deps.matchApi?.getState || disposed || didNavigateToLoading) {
      return;
    }

    try {
      const state = await deps.matchApi.getState(matchId, knownVersion);

      if (disposed || didNavigateToLoading) {
        return;
      }

      knownVersion = state.stateVersion ?? knownVersion;
      lastPollOkAtMs = Date.now();
      pageErrorClear(root);

      if (state.assignedRole) {
        selfRole = roleFromValue(state.assignedRole);
        opponentRole = state.opponentRole ? roleFromValue(state.opponentRole) : oppositeRole(selfRole);

        setRoleCard(root, selfRole, true);
        setRoleCard(root, opponentRole, false);
        difficultyInfoRender();
      }

      if (shouldLeaveWaiting(state)) {
        goToMatchLoadingSoon();
      }
    } catch (errorObject) {
      pageErrorShow(root, errorObject instanceof Error ? errorObject.message : "Unable to poll match state");
    }
  };

  const onCancel = async (): Promise<void> => {
    pageErrorClear(root);

    try {
      cancelButton?.setAttribute("disabled", "true");

      if (deps.matchApi?.cancelMatch) {
        await deps.matchApi.cancelMatch(matchId);
      }

      disposed = true;
      deps.actions.goToHome();
    } catch (errorObject) {
      // the opponent may have joined a moment ago; if so, go into the match instead
      await pollMatchState();

      if (!didNavigateToLoading) {
        pageErrorShow(root, errorObject instanceof Error ? errorObject.message : "Unable to cancel matchmaking");
      }
    } finally {
      cancelButton?.removeAttribute("disabled");
    }
  };

  // nobody came: leave the queue and play the same role, difficulty and city against a bot
  const onBotInstead = async (): Promise<void> => {
    if (!deps.matchApi?.createMatch || didNavigateToLoading) {
      return;
    }

    pageErrorClear(root);
    botButton?.setAttribute("disabled", "true");

    try {
      if (deps.matchApi.cancelMatch) {
        await deps.matchApi.cancelMatch(matchId);
      }
    } catch {
      // the opponent may have joined a moment ago; if so, play them instead
      await pollMatchState();

      if (didNavigateToLoading) {
        return;
      }
    }

    try {
      const response = await deps.matchApi.createMatch({
        difficulty,
        rolePreference: selfRole,
        mapVersion,
        mapGenerationVersion,
        mode: "bot",
        cityPlan: mapId || "any",
      });
      const assignedRole = roleFromValue(response.assignedRole);

      disposed = true;
      didNavigateToLoading = true;
      deps.actions.goToMatchLoading({
        matchId: String(response.matchId),
        assignedRole,
        opponentRole: response.opponentRole ? roleFromValue(response.opponentRole) : oppositeRole(assignedRole),
        rolePreference: selfRole,
        difficulty,
        mapId,
        mapName,
        mapVersion,
        mapGenerationVersion,
        stateVersion: response.stateVersion ?? 0,
      });
    } catch (errorObject) {
      pageErrorShow(root, errorObject instanceof Error ? errorObject.message : "Unable to start a bot match");
      botButton?.removeAttribute("disabled");
    }
  };

  const onBotInsteadClick = (): void => {
    void onBotInstead();
  };

  // leaving through the logo or nav also cancels, so the player does not stay in the queue
  const onLeave = (): void => {
    void onCancel();
  };

  homeButton?.addEventListener("click", onLeave);
  homeNavButton?.addEventListener("click", onLeave);
  cancelButton?.addEventListener("click", onCancel);
  botButton?.addEventListener("click", onBotInsteadClick);
  statsNavButton?.addEventListener("click", onStatsClick);
  howToPlayNavButton?.addEventListener("click", onHowToPlay);

  inactiveNavButtons.forEach((button) => {
    button.addEventListener("click", showPrototypeMessage);
  });

  const progressIntervalId = window.setInterval(updateProgress, MATCH_WAITING_PROGRESS_INTERVAL_MS);
  const pollIntervalId = window.setInterval(() => void pollMatchState(), MATCH_WAITING_POLL_INTERVAL_MS);
  const tipIntervalId = window.setInterval(updateTip, 2600);
  const queueIntervalId = window.setInterval(() => void queueStatsRefresh(), MATCH_WAITING_QUEUE_REFRESH_MS);

  intervalList.push(progressIntervalId, pollIntervalId, tipIntervalId, queueIntervalId);

  difficultyInfoRender();
  void queueStatsRefresh();
  deps.gameInfoApi
    ?.gameConfigGet()
    .then((config) => {
      if (!disposed) {
        gameConfig = config;
        difficultyInfoRender();
      }
    })
    .catch(() => {
      // difficulty line keeps its label only
    });

  void pollMatchState();
  updateProgress();

  return () => {
    disposed = true;

    timeoutList.forEach((timeoutId) => window.clearTimeout(timeoutId));
    intervalList.forEach((intervalId) => window.clearInterval(intervalId));

    homeButton?.removeEventListener("click", onLeave);
    homeNavButton?.removeEventListener("click", onLeave);
    cancelButton?.removeEventListener("click", onCancel);
    botButton?.removeEventListener("click", onBotInsteadClick);
    statsNavButton?.removeEventListener("click", onStatsClick);
    howToPlayNavButton?.removeEventListener("click", onHowToPlay);

    inactiveNavButtons.forEach((button) => {
      button.removeEventListener("click", showPrototypeMessage);
    });
  };
}