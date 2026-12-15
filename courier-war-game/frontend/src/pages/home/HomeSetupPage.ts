import "./HomeSetupPage.css";
import homeSetupPageHtml from "./HomeSetupPage.html?raw";
import { pageErrorClear, pageErrorShow } from "../shared/PageErrorBox";
import { pageLoadingSet } from "../shared/PageLoadingSpinner";
import { FrontendMatchStatusValue } from "../../constants/FrontendMatchStatusValue";
import type { DifficultyProfile, GameConfigResponse, MatchmakingStatsResponse } from "../../common/apiType/GameInfoApiType";
import type { MapCurrentResponse } from "../../common/apiType/MapApiType";
import type { ProfileRecentMatch } from "../../common/apiType/ProfileApiType";
import {
  clockTextFromMs,
  difficultyLabel,
  livesText,
  multiplierText,
  routeHelpLabel,
  secondsTextFromMs,
} from "../../common/format/GameTextFormatter";
import { comingSoonShow, infoPanelOpen, infoNoticeShow } from "../shared/InfoPanel";
import { howToPlayHtml, mapInfoHtml, profileStatsHtml } from "../shared/GameGuideContent";

export interface HomeSetupPageProfileStats {
  totalMatches?: number;
  totalWins?: number;
  totalLosses?: number;
  courierMatches?: number;
  courierWins?: number;
  courierLosses?: number;
  saboteurMatches?: number;
  saboteurWins?: number;
  saboteurLosses?: number;
  fastestDeliveryMs?: number | null;
  bestSaboteurDelayMs?: number | null;
  preferredRole?: string;
  lastPlayedRole?: string | null;
}

export interface HomeSetupPageProfile {
  user?: {
    userId?: number;
    username?: string;
    name?: string | null;
    email?: string | null;
    isGuest?: boolean;
    createdAt?: string;
    updatedAt?: string;
  };
  stats?: HomeSetupPageProfileStats | null;
  recentMatches?: ProfileRecentMatch[];
}

export interface HomeSetupPageProfileApi {
  getProfile: () => Promise<HomeSetupPageProfile>;
}

export interface HomeSetupPageMatchCreateResponse {
  matchId?: string | number;
  status?: number;
  assignedRole?: string;
}

export interface HomeSetupPageMatchApi {
  create: (payload: {
    difficulty: string;
    rolePreference: string;
    mapVersion: string;
    mapGenerationVersion: string;
  }) => Promise<HomeSetupPageMatchCreateResponse>;
}

export interface HomeSetupPageActions {
  goToLanding: () => void;
  goToMatchWaiting?: (
    matchId: string,
    launchData: {
      assignedRole: string;
      rolePreference: string;
      difficulty: string;
      mapId: string;
      mapName: string;
      mapVersion: string;
      mapGenerationVersion: string;
    }
  ) => void;
  goToMatchLoading?: (matchId: string) => void;
}

export interface HomeSetupPageGameInfoApi {
  gameConfigGet: () => Promise<GameConfigResponse>;
  matchmakingStatsGet: () => Promise<MatchmakingStatsResponse>;
}

export interface HomeSetupPageMapApi {
  currentMapGet: () => Promise<MapCurrentResponse>;
}

export interface HomeSetupPageDependencies {
  profileApi?: HomeSetupPageProfileApi;
  matchApi?: HomeSetupPageMatchApi;
  gameInfoApi?: HomeSetupPageGameInfoApi;
  mapApi?: HomeSetupPageMapApi;
  actions: HomeSetupPageActions;
}

// the city is generated per match; this id/name only labels the single map card
const HOME_MAP_ID = "neo-city";
const HOME_MAP_NAME = "Neo City";
const QUEUE_STATS_REFRESH_MS = 5000;

interface HomeMapVersion {
  mapVersion: string;
  mapGenerationVersion: string;
}

function difficultyCardsRender(root: HTMLElement, config: GameConfigResponse): void {
  config.difficulties.forEach((profile) => {
    const id = profile.id;
    setText(root, `[data-home-difficulty-timer="${id}"]`, clockTextFromMs(profile.timerMs));
    setText(root, `[data-home-difficulty-timer-label="${id}"]`, `${Math.round(profile.timerMs / 1000)} Seconds`);
    setText(root, `[data-home-difficulty-route-help="${id}"]`, routeHelpLabel(profile.routeHelp));
    setText(
      root,
      `[data-home-difficulty-summary="${id}"]`,
      `${livesText(profile.courierLives)} · radar ${secondsTextFromMs(profile.radarPingIntervalMs)} · hurdles ${multiplierText(profile.hurdleDurationMultiplier)}`
    );

    const card = root.querySelector<HTMLElement>(`[data-home-difficulty-option="${id}"]`);

    if (card) {
      card.title = profile.description;
    }
  });
}

function matchSettingsRender(root: HTMLElement, config: GameConfigResponse, profile: DifficultyProfile | null): void {
  if (!profile) {
    return;
  }

  setText(root, "[data-home-setting-lives-value]", livesText(profile.courierLives));
  setText(root, "[data-home-setting-deck-value]", `${config.saboteur.hurdles.length} Hurdles · ${profile.activeHurdleCountMax} Active Max`);
}

function queueTextRender(root: HTMLElement, stats: MatchmakingStatsResponse, difficulty: string): void {
  const courierCount = stats.waitingByRole.courier?.[difficulty] ?? 0;
  const saboteurCount = stats.waitingByRole.saboteur?.[difficulty] ?? 0;
  const label = difficultyLabel(difficulty);

  setText(
    root,
    "[data-home-queue-text]",
    courierCount + saboteurCount === 0
      ? `Nobody is waiting on ${label} right now. Start a match and share the link with a friend.`
      : `Waiting on ${label}: ${courierCount} Courier · ${saboteurCount} Saboteur`
  );
}

function numberText(value: number | undefined | null): string {
  return String(value ?? 0);
}

function percentageText(value: number): string {
  return `${Math.max(0, Math.min(100, Math.round(value)))}%`;
}

function msToClockText(value: number | null | undefined): string {
  if (!value || value <= 0) {
    return "--:--";
  }

  const totalSeconds = Math.floor(value / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function setText(root: HTMLElement, selector: string, value: string): void {
  const element = root.querySelector<HTMLElement>(selector);

  if (element) {
    element.textContent = value;
  }
}

function setSelectedButton(buttonList: HTMLButtonElement[], selectedButton: HTMLButtonElement): void {
  buttonList.forEach((button) => {
    const isSelected = button === selectedButton;
    button.classList.toggle("home-setup-choice-selected", isSelected);
    button.setAttribute("aria-pressed", String(isSelected));
  });
}

function safeStats(profile: HomeSetupPageProfile): Required<HomeSetupPageProfileStats> {
  const stats = profile.stats ?? {};
  const totalMatches = stats.totalMatches ?? 0;
  const totalWins = stats.totalWins ?? 0;
  const courierMatches = stats.courierMatches ?? 0;
  const courierWins = stats.courierWins ?? 0;
  const totalLosses = stats.totalLosses ?? Math.max(0, totalMatches - totalWins);
  const courierLosses = stats.courierLosses ?? Math.max(0, courierMatches - courierWins);
  const saboteurMatches = stats.saboteurMatches ?? Math.max(0, totalMatches - courierMatches);
  const saboteurWins = stats.saboteurWins ?? Math.max(0, totalWins - courierWins);
  const saboteurLosses = stats.saboteurLosses ?? Math.max(0, saboteurMatches - saboteurWins);

  return {
    totalMatches,
    totalWins,
    totalLosses,
    courierMatches,
    courierWins,
    courierLosses,
    saboteurMatches,
    saboteurWins,
    saboteurLosses,
    fastestDeliveryMs: stats.fastestDeliveryMs ?? null,
    bestSaboteurDelayMs: stats.bestSaboteurDelayMs ?? null,
    preferredRole: stats.preferredRole ?? "any",
    lastPlayedRole: stats.lastPlayedRole ?? null,
  };
}

function renderProfile(root: HTMLElement, profile: HomeSetupPageProfile): void {
  const user = profile.user ?? {};
  const stats = safeStats(profile);
  const name = user.name || user.username || "Player";
  const shownRole = stats.lastPlayedRole || stats.preferredRole || "any";
  const winRate = stats.totalMatches > 0 ? (stats.totalWins / stats.totalMatches) * 100 : 0;

  setText(root, "[data-home-profile-name]", name);
  setText(root, "[data-home-sidebar-name]", name);
  setText(root, "[data-home-sidebar-role]", shownRole.toUpperCase());
  setText(root, "[data-home-profile-status]", user.isGuest ? "GUEST ONLINE" : "ONLINE");

  setText(root, "[data-home-stat-total-matches]", numberText(stats.totalMatches));
  setText(root, "[data-home-stat-total-wins]", numberText(stats.totalWins));
  setText(root, "[data-home-stat-total-losses]", numberText(stats.totalLosses));
  setText(root, "[data-home-stat-win-rate]", percentageText(winRate));

  setText(root, "[data-home-stat-courier-wins]", numberText(stats.courierWins));
  setText(root, "[data-home-stat-courier-losses]", numberText(stats.courierLosses));
  setText(root, "[data-home-stat-saboteur-wins]", numberText(stats.saboteurWins));
  setText(root, "[data-home-stat-saboteur-losses]", numberText(stats.saboteurLosses));

  setText(root, "[data-home-stat-fastest-delivery]", msToClockText(stats.fastestDeliveryMs));
  setText(root, "[data-home-stat-best-saboteur-delay]", msToClockText(stats.bestSaboteurDelayMs));

  if (user.createdAt) {
    const year = new Date(user.createdAt).getFullYear();
    setText(root, "[data-home-member-since]", Number.isFinite(year) ? `Member since ${year}` : "Member since 2026");
  }
}

function mapVersionFromInfoGet(info: MapCurrentResponse): HomeMapVersion | null {
  const mapVersion = info.map?.mapVersion;
  const mapGenerationVersion = info.map?.mapGenerationVersion;

  return mapVersion && mapGenerationVersion ? { mapVersion, mapGenerationVersion } : null;
}

function assignedRoleFromResponseGet(response: HomeSetupPageMatchCreateResponse, selectedRole: string): string {
  if (response.assignedRole) {
    return response.assignedRole;
  }

  if (selectedRole === "any") {
    return "courier";
  }

  return selectedRole;
}

function goToWaitingOrLoading(
  deps: HomeSetupPageDependencies,
  matchId: string,
  assignedRole: string,
  selectedRole: string,
  selectedDifficulty: string,
  status: number | undefined,
  mapVersion: HomeMapVersion | null
): void {
  if (status === FrontendMatchStatusValue.Waiting && deps.actions.goToMatchWaiting) {
    deps.actions.goToMatchWaiting(matchId, {
      assignedRole,
      rolePreference: selectedRole,
      difficulty: selectedDifficulty,
      mapId: HOME_MAP_ID,
      mapName: HOME_MAP_NAME,
      mapVersion: mapVersion?.mapVersion ?? "",
      mapGenerationVersion: mapVersion?.mapGenerationVersion ?? "",
    });
    return;
  }

  if (deps.actions.goToMatchLoading) {
    deps.actions.goToMatchLoading(matchId);
    return;
  }

  pageErrorShow(document.body, "Match page route is not connected yet");
}

export async function mountHomeSetupPage(root: HTMLElement, deps: HomeSetupPageDependencies): Promise<() => void> {
  root.innerHTML = homeSetupPageHtml;

  let selectedRole = "any";
  let selectedDifficulty = "medium";

  const roleButtons = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-home-role-option]"));
  const difficultyButtons = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-home-difficulty-option]"));
  const startButton = root.querySelector<HTMLButtonElement>("[data-home-start-match]");
  const backButton = root.querySelector<HTMLButtonElement>("[data-home-back-button]");
  const backButtonSecondary = root.querySelector<HTMLButtonElement>("[data-home-back-button-secondary]");
  const mapCard = root.querySelector<HTMLButtonElement>("[data-home-map-option]");
  const mapInfoButton = root.querySelector<HTMLElement>("[data-home-map-info]");
  const comingSoonButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("[data-home-nav-features], [data-home-nav-settings]")
  );
  const howToPlayButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>(
      "[data-home-nav-how-to-play], [data-home-setting-mode], [data-home-setting-lives], [data-home-setting-cooldown]"
    )
  );
  const statsNavButton = root.querySelector<HTMLButtonElement>("[data-home-nav-stats]");
  let gameConfig: GameConfigResponse | null = null;
  let mapVersion: HomeMapVersion | null = null;
  let mapInfo: MapCurrentResponse | null = null;
  let latestProfile: HomeSetupPageProfile | null = null;
  let queueStats: MatchmakingStatsResponse | null = null;
  let queueTimerId: number | null = null;
  let isMounted = true;

  const selectedProfileGet = (): DifficultyProfile | null =>
    gameConfig?.difficulties.find((profile) => profile.id === selectedDifficulty) ?? null;

  const queueStatsRefresh = async (): Promise<void> => {
    if (!deps.gameInfoApi || !isMounted) {
      return;
    }

    try {
      queueStats = await deps.gameInfoApi.matchmakingStatsGet();

      if (isMounted) {
        queueTextRender(root, queueStats, selectedDifficulty);
      }
    } catch {
      // the queue line is optional; keep the previous text
    }
  };
  const homeNavButton = root.querySelector<HTMLButtonElement>("[data-home-nav-home]");

  const onRoleClickHandlers = roleButtons.map((button) => {
    const handler = (): void => {
      selectedRole = button.dataset.homeRoleOption || "any";
      setSelectedButton(roleButtons, button);
    };

    button.addEventListener("click", handler);

    return { button, handler };
  });

  const onDifficultyClickHandlers = difficultyButtons.map((button) => {
    const handler = (): void => {
      selectedDifficulty = button.dataset.homeDifficultyOption || "medium";
      setSelectedButton(difficultyButtons, button);

      if (gameConfig) {
        matchSettingsRender(root, gameConfig, selectedProfileGet());
      }

      if (queueStats) {
        queueTextRender(root, queueStats, selectedDifficulty);
      }
    };

    button.addEventListener("click", handler);

    return { button, handler };
  });

  const comingSoonHandlers = comingSoonButtons.map((button) => {
    const handler = (): void => {
      comingSoonShow(button.textContent?.trim() || "This section");
    };

    button.addEventListener("click", handler);

    return { button, handler };
  });

  const onHowToPlay = (): void => {
    if (!gameConfig) {
      infoNoticeShow("Game rules are still loading", "warning");
      return;
    }

    infoPanelOpen("How To Play", howToPlayHtml(gameConfig), "Every number here comes from the live game rules.");
  };

  const onStats = async (): Promise<void> => {
    try {
      if (deps.profileApi) {
        latestProfile = await deps.profileApi.getProfile();
        renderProfile(root, latestProfile);
      }
    } catch {
      // fall back to the last loaded profile
    }

    if (!latestProfile) {
      infoNoticeShow("Stats are unavailable right now", "warning");
      return;
    }

    const name = latestProfile.user?.name || latestProfile.user?.username || "Player";
    infoPanelOpen(`${name} · Stats`, profileStatsHtml(latestProfile, gameConfig));
  };

  const onStatsClick = (): void => {
    void onStats();
  };

  const onStartMatch = async (): Promise<void> => {
    pageErrorClear(root);

    try {
      startButton?.setAttribute("disabled", "true");
      pageLoadingSet(root, true, "Creating match...");

      if (deps.matchApi && !mapVersion && deps.mapApi) {
        mapInfo = await deps.mapApi.currentMapGet();
        mapVersion = mapVersionFromInfoGet(mapInfo);
      }

      if (deps.matchApi && !mapVersion) {
        pageErrorShow(root, "Map details are unavailable. Check that the game server is running.");
        return;
      }

      const response = deps.matchApi && mapVersion
        ? await deps.matchApi.create({
            difficulty: selectedDifficulty,
            rolePreference: selectedRole,
            mapVersion: mapVersion.mapVersion,
            mapGenerationVersion: mapVersion.mapGenerationVersion,
          })
        : {
            matchId: "prototype-match",
            status: FrontendMatchStatusValue.Waiting,
            assignedRole: selectedRole === "any" ? "courier" : selectedRole,
          };

      const matchId = String(response.matchId ?? "");

      if (!matchId) {
        pageErrorShow(root, "Match was created but match id was missing");
        return;
      }

      const assignedRole = assignedRoleFromResponseGet(response, selectedRole);

      goToWaitingOrLoading(
        deps,
        matchId,
        assignedRole,
        selectedRole,
        selectedDifficulty,
        response.status,
        mapVersion
      );
    } catch (errorObject) {
      pageErrorShow(root, errorObject instanceof Error ? errorObject.message : "Unable to create match");
    } finally {
      startButton?.removeAttribute("disabled");
      pageLoadingSet(root, false);
    }
  };

  const onBack = (): void => {
    deps.actions.goToLanding();
  };

  const onMapInfo = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();

    if (!mapInfo) {
      infoNoticeShow("Map details are still loading", "warning");
      return;
    }

    infoPanelOpen(HOME_MAP_NAME, mapInfoHtml(mapInfo), "Generated city map");
  };

  const onMapClick = (): void => {
    pageErrorClear(root);
    mapCard?.classList.add("home-setup-choice-selected");
  };

  startButton?.addEventListener("click", onStartMatch);
  backButton?.addEventListener("click", onBack);
  backButtonSecondary?.addEventListener("click", onBack);
  homeNavButton?.addEventListener("click", onBack);
  mapCard?.addEventListener("click", onMapClick);
  mapInfoButton?.addEventListener("click", onMapInfo);
  statsNavButton?.addEventListener("click", onStatsClick);

  howToPlayButtons.forEach((button) => {
    button.addEventListener("click", onHowToPlay);
  });

  // rules and map details load in the background; the page is usable while they arrive
  if (deps.gameInfoApi) {
    deps.gameInfoApi
      .gameConfigGet()
      .then((config) => {
        if (!isMounted) {
          return;
        }

        gameConfig = config;
        difficultyCardsRender(root, config);
        matchSettingsRender(root, config, selectedProfileGet());
      })
      .catch(() => {
        if (isMounted) {
          pageErrorShow(root, "Game rules could not be loaded. Check that the game server is running.");
        }
      });

    void queueStatsRefresh();
    queueTimerId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void queueStatsRefresh();
      }
    }, QUEUE_STATS_REFRESH_MS);
  }

  if (deps.mapApi) {
    deps.mapApi
      .currentMapGet()
      .then((info) => {
        if (isMounted) {
          mapInfo = info;
          mapVersion = mapVersionFromInfoGet(info);
        }
      })
      .catch(() => {
        // retried when the player starts a match
      });
  }

  if (deps.profileApi) {
    try {
      latestProfile = await deps.profileApi.getProfile();
      renderProfile(root, latestProfile);
    } catch {
      deps.actions.goToLanding();
    }
  } else {
    deps.actions.goToLanding();
  }

  return () => {
    isMounted = false;

    if (queueTimerId !== null) {
      window.clearInterval(queueTimerId);
    }

    startButton?.removeEventListener("click", onStartMatch);
    backButton?.removeEventListener("click", onBack);
    backButtonSecondary?.removeEventListener("click", onBack);
    homeNavButton?.removeEventListener("click", onBack);
    mapCard?.removeEventListener("click", onMapClick);
    mapInfoButton?.removeEventListener("click", onMapInfo);
    statsNavButton?.removeEventListener("click", onStatsClick);

    howToPlayButtons.forEach((button) => {
      button.removeEventListener("click", onHowToPlay);
    });

    comingSoonHandlers.forEach(({ button, handler }) => {
      button.removeEventListener("click", handler);
    });

    onRoleClickHandlers.forEach(({ button, handler }) => {
      button.removeEventListener("click", handler);
    });

    onDifficultyClickHandlers.forEach(({ button, handler }) => {
      button.removeEventListener("click", handler);
    });
  };
}