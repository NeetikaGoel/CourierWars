import { mountLandingPage } from "./pages/landing/LandingPage";
import { mountLoginPage } from "./pages/auth/login/LoginPage";
import { mountRegisterPage } from "./pages/auth/register/RegisterPage";
import { mountGuestEntryPage } from "./pages/auth/guest/GuestEntryPage";
import { mountHomeSetupPage } from "./pages/home/HomeSetupPage";
import { mountProfilePage } from "./pages/profile/ProfilePage";
import { mountAuthLoadingPage } from "./pages/auth/auth-loading/AuthLoadingPage";
import { mountMatchWaitingPage, type MatchWaitingPageToLoadingData } from "./pages/match/match-waiting/MatchWaitingPage";
import { mountMatchLoadingPage } from "./pages/match/match-loading/MatchLoadingPage";
import { mountMatchGamePage } from "./pages/match/match-game/MatchGamePage";
import { mountMatchDisconnectedPage } from "./pages/match/match-disconnected/MatchDisconnectedPage";
import { mountMatchResultPage } from "./pages/match/result/MatchResultPage";
import { authApi } from "./common/api/AuthApi";
import { profileApi } from "./common/api/ProfileApi";
import { matchApi as backendMatchApi } from "./common/api/MatchApi";
import { gameInfoApi } from "./common/api/GameInfoApi";
import { mapApi } from "./common/api/MapApi";
import { CityMatchGameController } from "./game/city/CityMatchGameController";
import { reducedMotionApply } from "./pages/shared/SettingsFeaturesPanel";
import { stageFitInstall } from "./pages/shared/ui/StageFit";
import { appBrandHandlerSet } from "./pages/shared/ui/AppHeader";
import type { ApiClientRequestOptions } from "./common/api/ApiClient";
import type { MatchCreateRequest } from "./common/apiType/MatchApiType";
import { FrontendMatchStatusValue } from "./constants/FrontendMatchStatusValue";

const appRootElement = document.querySelector<HTMLDivElement>("#app");

if (appRootElement === null) {
  throw new Error("App root not found");
}

const appRoot: HTMLDivElement = appRootElement;
stageFitInstall();
appBrandHandlerSet(() => goToLanding());
reducedMotionApply(); // Settings > Reduce motion, remembered per browser

type PlayableRole = "courier" | "saboteur";
type CurrentProfile = Awaited<ReturnType<typeof profileApi.getProfile>>;
type SessionType = "guest" | "registered";

interface MatchSetupRouteData {
  assignedRole: string;
  opponentRole?: string;
  rolePreference: string;
  difficulty: string;
  mapId: string;
  mapName: string;
  mapVersion: string;
  mapGenerationVersion: string;
  stateVersion?: number;
}

const HOME_MAP_VERSION = "v2";
const HOME_MAP_GENERATION_VERSION = "city_map_generation_v8";
const HOME_MAP_ID = "neo-city";
const HOME_MAP_NAME = "Neo City";

let currentCleanup: (() => void) | null = null;
let currentProfile: CurrentProfile | null = null;
let currentMatchAssignedRole: PlayableRole = "courier";
let currentMatchDifficulty = "medium";
let currentMatchSetupData: MatchWaitingPageToLoadingData | null = null;
let lastMatchCreateRequest: MatchCreateRequest | null = null; // "Play again" repeats it

async function pageMount(mountFunction: () => Promise<() => void>): Promise<void> {
  currentCleanup?.();
  currentCleanup = await mountFunction();
}

function currentPlayerNameGet(): string {
  return currentProfile?.user.name || currentProfile?.user.username || "Player";
}

function currentSessionTypeGet(): SessionType {
  return currentProfile?.user.isGuest ? "guest" : "registered";
}

function oppositeRoleGet(role: PlayableRole): PlayableRole {
  return role === "courier" ? "saboteur" : "courier";
}

function playableRoleFromValueGet(value: string | undefined): PlayableRole {
  return value === "saboteur" ? "saboteur" : "courier";
}

function optionalPlayableRoleFromValueGet(value: string | undefined): PlayableRole | null {
  if (value === "courier" || value === "saboteur") {
    return value;
  }

  return null;
}

function textSet(selector: string, value: string): void {
  const element = appRoot.querySelector<HTMLElement>(selector);

  if (element) {
    element.textContent = value;
  }
}

function sessionButtonWire(): () => void {
  const buttonList = Array.from(appRoot.querySelectorAll<HTMLButtonElement>("[data-session-end-button]"));
  const label = currentSessionTypeGet() === "registered" ? "Logout" : "Forget Session";

  const onClick = (): void => {
    void sessionEndAndGoLanding();
  };

  buttonList.forEach((button) => {
    // the header's round icon button keeps its icon and only names the action
    if (button.hasAttribute("data-session-icon")) {
      button.title = label;
      button.setAttribute("aria-label", label);
    } else {
      button.textContent = label;
    }
    button.addEventListener("click", onClick);
  });

  // guests are invited to log in or register from the menus (the guest session stays until they do)
  const isGuest = currentSessionTypeGet() === "guest";
  appRoot.querySelectorAll<HTMLElement>("[data-guest-cta]").forEach((element) => {
    element.hidden = !isGuest;
  });
  const onAccountClick = (event: Event): void => {
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-account-go]");

    if (!target) return;
    if (target.dataset.accountGo === "login") goToLogin();
    else goToRegister();
  };
  appRoot.addEventListener("click", onAccountClick);

  return () => {
    appRoot.removeEventListener("click", onAccountClick);
    buttonList.forEach((button) => {
      button.removeEventListener("click", onClick);
    });
  };
}

function profileHeaderHydrate(): void {
  textSet("[data-current-profile-name]", currentPlayerNameGet());
  appRoot.querySelectorAll<HTMLElement>("[data-current-profile-name]").forEach((element) => {
    element.title = currentPlayerNameGet();
  });
  textSet("[data-current-profile-status]", currentSessionTypeGet() === "guest" ? "Guest" : "Player");
  textSet("[data-current-profile-initial]", currentPlayerNameGet().trim().charAt(0).toUpperCase() || "P");
}

function setupDataNormalize(matchId: string | number, setupData: MatchSetupRouteData): MatchWaitingPageToLoadingData {
  const assignedRole = playableRoleFromValueGet(setupData.assignedRole);
  const opponentRole = optionalPlayableRoleFromValueGet(setupData.opponentRole) ?? oppositeRoleGet(assignedRole);

  return {
    matchId: String(matchId),
    assignedRole,
    opponentRole,
    rolePreference: setupData.rolePreference,
    difficulty: setupData.difficulty,
    mapId: setupData.mapId,
    mapName: setupData.mapName,
    mapVersion: setupData.mapVersion,
    mapGenerationVersion: setupData.mapGenerationVersion,
    stateVersion: setupData.stateVersion ?? 0,
  };
}

function matchWaitingFallbackDataGet(
  matchId: string | number,
  assignedRole: PlayableRole,
  opponentRole: PlayableRole
): MatchWaitingPageToLoadingData {
  return {
    matchId: String(matchId),
    assignedRole,
    opponentRole,
    rolePreference: currentMatchSetupData?.rolePreference ?? assignedRole,
    difficulty: currentMatchSetupData?.difficulty ?? currentMatchDifficulty,
    mapId: currentMatchSetupData?.mapId ?? HOME_MAP_ID,
    mapName: currentMatchSetupData?.mapName ?? HOME_MAP_NAME,
    mapVersion: currentMatchSetupData?.mapVersion ?? HOME_MAP_VERSION,
    mapGenerationVersion: currentMatchSetupData?.mapGenerationVersion ?? HOME_MAP_GENERATION_VERSION,
    stateVersion: currentMatchSetupData?.stateVersion ?? 0,
  };
}

const trackedProfileApi = {
  getProfile: async (options: ApiClientRequestOptions = {}): Promise<CurrentProfile> => {
    currentProfile = await profileApi.getProfile(options);

    return currentProfile;
  },
};

const trackedAuthApi = {
  login: async (payload: { identifier: string; password: string }): Promise<void> => {
    await authApi.login(payload);
    currentProfile = await trackedProfileApi.getProfile();
  },

  register: async (payload: {
    username: string;
    email: string;
    password: string;
    name?: string;
    preferredRole: string;
  }): Promise<void> => {
    await authApi.register(payload);
    currentProfile = await trackedProfileApi.getProfile();
  },

  guest: async (payload: { name?: string }): Promise<void> => {
    await authApi.guest(payload);
    currentProfile = await trackedProfileApi.getProfile();
  },

  refresh: async (): Promise<void> => {
    await authApi.refresh();
  },

  logout: async (): Promise<void> => {
    await authApi.logout();
    currentProfile = null;
  },

  forgetGuest: async (): Promise<void> => {
    await authApi.forgetGuest();
    currentProfile = null;
  },
};

const trackedMatchApi = {
  ...backendMatchApi,

  create: async (payload: MatchCreateRequest) => {
    const response = await backendMatchApi.create(payload);
    lastMatchCreateRequest = payload;

    currentMatchAssignedRole = playableRoleFromValueGet(response.assignedRole);
    currentMatchDifficulty = response.difficulty || payload.difficulty;

    currentMatchSetupData = setupDataNormalize(response.matchId, {
      assignedRole: response.assignedRole,
      opponentRole: response.opponentRole,
      rolePreference: payload.rolePreference,
      difficulty: response.difficulty || payload.difficulty,
      mapId: payload.cityPlan || HOME_MAP_ID,
      mapName: HOME_MAP_NAME,
      mapVersion: response.mapVersion || payload.mapVersion,
      mapGenerationVersion: response.mapGenerationVersion || payload.mapGenerationVersion,
      stateVersion: response.stateVersion ?? 0,
    });

    return response;
  },
};

async function sessionEndAndGoLanding(): Promise<void> {
  try {
    if (currentProfile?.user.isGuest) {
      await authApi.forgetGuest();
    } else if (currentProfile) {
      await authApi.logout();
    }
  } catch {
    // ignore auth cleanup failure and still return to landing
  } finally {
    currentProfile = null;
    currentMatchSetupData = null;
    goToLanding();
  }
}

function goToLanding(): void {
  void pageMount(() =>
    mountLandingPage(appRoot, {
      goToLogin,
      goToRegister,
      goToGuest,
    })
  );
}

function goToAuthLoading(): void {
  void pageMount(() =>
    mountAuthLoadingPage(appRoot, {
      authApi: trackedAuthApi,
      profileApi: trackedProfileApi,
      actions: {
        goToHome,
        goToLanding,
      },
    })
  );
}

function goToMatchWaiting(matchId: string, setupData: MatchSetupRouteData): void {
  const waitingData = setupDataNormalize(matchId, setupData);

  currentMatchSetupData = waitingData;
  currentMatchAssignedRole = waitingData.assignedRole;
  currentMatchDifficulty = waitingData.difficulty;

  void pageMount(async () => {
    const cleanup = await mountMatchWaitingPage(appRoot, {
      launchData: {
        ...waitingData,
        playerName: currentPlayerNameGet(),
      },
      matchApi: {
        getState: backendMatchApi.getState,
        cancelMatch: backendMatchApi.cancel,
        createMatch: trackedMatchApi.create,
      },
      gameInfoApi,
      profileApi: trackedProfileApi,
      actions: {
        goToHome,
        goToMatchLoading,
        goToLanding,
      },
    });

    profileHeaderHydrate();
    const sessionCleanup = sessionButtonWire();

    return () => {
      sessionCleanup();
      cleanup();
    };
  });
}

function goToMatchLoading(loadingData: MatchWaitingPageToLoadingData | string | number): void {
  const matchId = typeof loadingData === "object" ? loadingData.matchId : loadingData;

  if (typeof loadingData === "object") {
    currentMatchSetupData = loadingData;
    currentMatchAssignedRole = loadingData.assignedRole;
    currentMatchDifficulty = loadingData.difficulty;
  }

  const assignedRole = currentMatchSetupData?.assignedRole ?? currentMatchAssignedRole;
  const opponentRole = currentMatchSetupData?.opponentRole ?? oppositeRoleGet(assignedRole);

  void pageMount(async () => {
    const cleanup = await mountMatchLoadingPage(appRoot, {
      matchId,
      launchData: {
        assignedRole,
        opponentRole,
        playerName: currentPlayerNameGet(),
        sessionType: currentSessionTypeGet(),
        difficulty: currentMatchSetupData?.difficulty ?? currentMatchDifficulty,
      },
      matchApi: backendMatchApi,
      gameInfoApi,
      actions: {
        cancelSearch: goToHome,
        goToLanding,
        goToMatchWaiting: (waitingMatchId) => {
          const waitingData = matchWaitingFallbackDataGet(waitingMatchId, assignedRole, opponentRole);

          currentMatchSetupData = waitingData;
          goToMatchWaiting(String(waitingMatchId), waitingData);
        },
        goToMatchGame,
        goToDisconnected: goToMatchDisconnected,
      },
    });

    profileHeaderHydrate();
    const sessionCleanup = sessionButtonWire();

    return () => {
      sessionCleanup();
      cleanup();
    };
  });
}

function goToMatchGame(matchId: string | number, mapPayload: unknown, matchState: unknown): void {
  void pageMount(async () => {
    const cleanup = await mountMatchGamePage(appRoot, {
      matchId,
      mapPayload,
      initialMatchState: matchState,
      pollIntervalMs: 500,
      matchApi: backendMatchApi,
      gameController: new CityMatchGameController(),
      gameConfigLoad: () => gameInfoApi.gameConfigGet(),
      actions: {
        goToResult: goToMatchResult,
        goToDisconnected: goToMatchDisconnected,
        goToLanding,
      },
    });

    textSet("[data-match-player-name]", currentPlayerNameGet());

    const sessionCleanup = sessionButtonWire();

    return () => {
      sessionCleanup();
      cleanup();
    };
  });
}

// the same match settings again: a bot match starts at once, an online one goes back in the queue
async function matchPlayAgain(): Promise<void> {
  const request = lastMatchCreateRequest;

  if (!request) {
    goToHome();
    return;
  }

  try {
    const response = await trackedMatchApi.create(request);
    const matchId = String(response.matchId ?? "");

    if (!matchId) {
      goToHome();
    } else if (response.status === FrontendMatchStatusValue.Waiting && currentMatchSetupData) {
      goToMatchWaiting(matchId, currentMatchSetupData);
    } else {
      goToMatchLoading(matchId);
    }
  } catch {
    goToHome(); // the home screen shows the saved choices and any error
  }
}

function goToMatchResult(matchId: string | number): void {
  void pageMount(async () => {
    const cleanup = await mountMatchResultPage(appRoot, {
      matchId,
      matchApi: backendMatchApi,
      gameConfigLoad: () => gameInfoApi.gameConfigGet(),
      sessionType: currentSessionTypeGet(),
      currentPlayerName: currentPlayerNameGet(),
      actions: {
        goToHome,
        goToProfile,
        playAgain: () => {
          void matchPlayAgain();
        },
        exitMatch: () => {
          void sessionEndAndGoLanding();
        },
      },
    });

    profileHeaderHydrate();
    const sessionCleanup = sessionButtonWire();

    return () => {
      sessionCleanup();
      cleanup();
    };
  });
}

function goToMatchDisconnected(matchId: string | number): void {
  void pageMount(async () => {
    const cleanup = await mountMatchDisconnectedPage(appRoot, {
      matchId,
      actions: {
        goToResult: goToMatchResult,
        goToHome,
        goToProfile,
      },
    });

    profileHeaderHydrate();
    const sessionCleanup = sessionButtonWire();

    return () => {
      sessionCleanup();
      cleanup();
    };
  });
}

function goToLogin(): void {
  void pageMount(() =>
    mountLoginPage(appRoot, {
      authApi: trackedAuthApi,
      actions: {
        goToHome,
        goToLanding,
        goToRegister,
        goToGuest,
      },
    })
  );
}

function goToRegister(): void {
  void pageMount(() =>
    mountRegisterPage(appRoot, {
      authApi: trackedAuthApi,
      actions: {
        goToHome,
        goToLanding,
        goToLogin,
        goToGuest,
      },
    })
  );
}

function goToGuest(): void {
  void pageMount(() =>
    mountGuestEntryPage(appRoot, {
      authApi: trackedAuthApi,
      actions: {
        goToHome,
        goToLanding,
        goToLogin,
        goToRegister,
      },
    })
  );
}

function goToHome(): void {
  void pageMount(async () => {
    const cleanup = await mountHomeSetupPage(appRoot, {
      profileApi: trackedProfileApi,
      matchApi: trackedMatchApi,
      gameInfoApi,
      mapApi,
      actions: {
        goToLanding,
        goToProfile,
        goToMatchWaiting,
        goToMatchLoading: (matchId) => {
          goToMatchLoading(matchId);
        },
      },
    });

    profileHeaderHydrate();
    const sessionCleanup = sessionButtonWire();

    return () => {
      sessionCleanup();
      cleanup();
    };
  });
}

function goToProfile(): void {
  void pageMount(async () => {
    const cleanup = await mountProfilePage(appRoot, {
      profileApi: trackedProfileApi,
      actions: {
        goToHome,
        goToLanding,
      },
    });

    profileHeaderHydrate();
    const sessionCleanup = sessionButtonWire();

    return () => {
      sessionCleanup();
      cleanup();
    };
  });
}

goToAuthLoading();