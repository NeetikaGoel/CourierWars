import "./HomeSetupPage.css";
import homeSetupPageHtml from "./HomeSetupPage.html?raw";
import { pageErrorClear, pageErrorShow } from "../shared/PageErrorBox";
import { pageLoadingSet } from "../shared/PageLoadingSpinner";
import { FrontendMatchStatusValue } from "../../constants/FrontendMatchStatusValue";
import type { DifficultyProfile, GameConfigResponse, MatchmakingStatsResponse } from "../../common/apiType/GameInfoApiType";
import type { MapCurrentResponse } from "../../common/apiType/MapApiType";
import type { ProfileResponse } from "../../common/apiType/ProfileApiType";
import { clockTextFromMs, difficultyLabel, livesText, routeHelpShortLabel, secondsTextFromMs } from "../../common/format/GameTextFormatter";
import { htmlEscape } from "../shared/InfoPanel";
import { cityDisplaySettingsGet, cityDisplaySettingsSave } from "../../game/city/CityMatchGameController";
import { appHeaderBind, appHeaderHtml, gameConfigCachedGet } from "../shared/ui/AppHeader";
import { iconSvg } from "../shared/ui/Icons";
import { emblemSvg } from "../shared/ui/Emblems";
import { CITY_PLANS, cityPlanInfoGet, cityPreviewSvg } from "../shared/ui/CityPreview";
import { playerSummaryGet } from "../shared/ui/PlayerProgress";

export interface HomeSetupPageProfileApi {
  getProfile: () => Promise<ProfileResponse>;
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
    mode?: string;
    botIntensity?: string;
    timerSeconds?: number;
    cityPlan?: string;
  }) => Promise<HomeSetupPageMatchCreateResponse>;
}

export interface HomeSetupPageActions {
  goToLanding: () => void;
  goToProfile?: () => void;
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

const QUEUE_STATS_REFRESH_MS = 5000;
const ANY_CITY_CYCLE_MS = 3600; // "Any City" shows each plan in turn
const HOME_SETUP_STORAGE_KEY = "courierWar.homeSetup";

type HomeMode = "online" | "bot" | "practice";

const HOME_MODE_TEXT: Record<HomeMode, { label: string; start: string }> = {
  online: { label: "Online", start: "Find Match" },
  bot: { label: "Vs Bot", start: "Play Vs Bot" },
  practice: { label: "Practice", start: "Start Practice" },
};

const BOT_STRENGTH_LABEL: Record<string, string> = { casual: "Casual", steady: "Steady", intense: "Intense" };
const ROLE_NAME: Record<string, string> = { courier: "Courier", saboteur: "Saboteur", any: "Any role" };
const ROLE_COLOR: Record<string, string> = { courier: "var(--cw-cyan)", saboteur: "var(--cw-red)", any: "var(--cw-violet)" };
const ROUTE_HELP_FACT: Record<string, string> = { safestRoute: "Safest", shortestRoute: "Shortest", none: "None" };

function routeHelpFact(routeHelp: string): string {
  return ROUTE_HELP_FACT[routeHelp] ?? routeHelpShortLabel(routeHelp).replace(/ route$/i, "");
}

function heartsText(lives: number): string {
  return "♥".repeat(Math.max(0, Math.min(5, lives)));
}

interface HomeSetupChoices {
  mode: HomeMode;
  intensity: string;
  city: string;
  role: string;
  difficulty: string;
  customTimer: boolean;
  timerSeconds: number;
}

const HOME_SETUP_DEFAULTS: HomeSetupChoices = {
  mode: "online",
  intensity: "steady",
  city: "any",
  role: "any",
  difficulty: "medium",
  customTimer: false,
  timerSeconds: 90,
};

function homeSetupChoicesGet(): HomeSetupChoices {
  try {
    const stored = JSON.parse(window.localStorage.getItem(HOME_SETUP_STORAGE_KEY) ?? "{}") as Partial<HomeSetupChoices>;
    const pick = (value: unknown, allowed: string[], fallback: string): string =>
      allowed.includes(String(value)) ? String(value) : fallback;

    return {
      mode: pick(stored.mode, ["online", "bot", "practice"], "online") as HomeMode,
      intensity: pick(stored.intensity, ["casual", "steady", "intense"], HOME_SETUP_DEFAULTS.intensity),
      city: pick(stored.city, ["any", ...CITY_PLANS.map((plan) => plan.id)], "any"),
      role: pick(stored.role, ["courier", "saboteur", "any"], "any"),
      difficulty: pick(stored.difficulty, ["easy", "medium", "hard"], "medium"),
      customTimer: stored.customTimer === true,
      timerSeconds: Math.min(600, Math.max(45, Math.round(Number(stored.timerSeconds) || HOME_SETUP_DEFAULTS.timerSeconds))),
    };
  } catch {
    return { ...HOME_SETUP_DEFAULTS };
  }
}

function homeSetupChoicesSave(choices: HomeSetupChoices): void {
  try {
    window.localStorage.setItem(HOME_SETUP_STORAGE_KEY, JSON.stringify(choices));
  } catch {
    // private mode: choices are simply not remembered
  }
}

interface HomeMapVersion {
  mapVersion: string;
  mapGenerationVersion: string;
}

function setText(root: HTMLElement, selector: string, value: string): void {
  const element = root.querySelector<HTMLElement>(selector);

  if (element) {
    element.textContent = value;
  }
}

function mapVersionFromInfoGet(info: MapCurrentResponse): HomeMapVersion | null {
  const mapVersion = info.map?.mapVersion;
  const mapGenerationVersion = info.map?.mapGenerationVersion;

  return mapVersion && mapGenerationVersion ? { mapVersion, mapGenerationVersion } : null;
}

function iconsFill(html: string): string {
  return html
    .replace(/\{emblem:(\w+)\}/g, (_match, role: string) => emblemSvg(role, 70))
    .replace(/\{(\w+)\}/g, (_match, name: string) => iconSvg(name));
}

function queueText(stats: MatchmakingStatsResponse | null, difficulty: string, mode: HomeMode): string {
  if (mode === "practice") return "Counts toward your bot record";
  if (mode === "bot") return "The bot is ready";
  if (!stats) return "Checking the queue...";

  const courierCount = stats.waitingByRole.courier?.[difficulty] ?? 0;
  const saboteurCount = stats.waitingByRole.saboteur?.[difficulty] ?? 0;
  const label = difficultyLabel(difficulty);

  return courierCount + saboteurCount === 0
    ? `${label} queue is quiet · a bot can step in`
    : `${label} queue: ${courierCount} Courier · ${saboteurCount} Saboteur`;
}

export async function mountHomeSetupPage(root: HTMLElement, deps: HomeSetupPageDependencies): Promise<() => void> {
  root.innerHTML = iconsFill(homeSetupPageHtml).replace("<!--app-header-->", appHeaderHtml("play"));

  const choices = homeSetupChoicesGet();
  const page = root.querySelector<HTMLElement>(".home");
  const stageMap = root.querySelector<HTMLElement>("[data-home-stage-map]");
  const startButton = root.querySelector<HTMLButtonElement>("[data-home-start-match]");
  const timerInput = root.querySelector<HTMLInputElement>("[data-home-timer-input]");
  const timerCustomInput = root.querySelector<HTMLInputElement>("[data-home-timer-custom]");
  const botOptions = root.querySelector<HTMLElement>("[data-home-bot-options]");
  let gameConfig: GameConfigResponse | null = null;
  let mapVersion: HomeMapVersion | null = null;
  let queueStats: MatchmakingStatsResponse | null = null;
  let isMounted = true;
  let anyCityIndex = 0;
  const intervals: number[] = [];

  const selectedProfileGet = (): DifficultyProfile | null =>
    gameConfig?.difficulties.find((profile) => profile.id === choices.difficulty) ?? null;

  // ---------- the live city ----------

  const stageRender = (): void => {
    const display = cityDisplaySettingsGet();
    const plan = choices.city === "any" ? CITY_PLANS[anyCityIndex % CITY_PLANS.length].id : choices.city;

    page?.classList.toggle("is-night", display.night);

    if (stageMap) {
      stageMap.innerHTML = cityPreviewSvg(plan, { cells: 26, night: display.night, traffic: display.traffic });
    }
  };

  const thumbsRender = (): void => {
    const night = cityDisplaySettingsGet().night;

    root.querySelectorAll<HTMLElement>("[data-home-city-thumb]").forEach((thumb) => {
      const plan = thumb.dataset.homeCityThumb ?? "grid";
      thumb.innerHTML = cityPreviewSvg(plan === "any" ? "grid" : plan, { cells: 14, night, traffic: false, animated: false, route: false, seed: plan === "any" ? 4242 : undefined });
    });
  };

  // ---------- rules strip and difficulty tiles ----------

  const rulesRender = (): void => {
    const profile = selectedProfileGet();
    const timerText = choices.mode === "practice"
      ? "Untimed"
      : choices.mode === "bot" && choices.customTimer
        ? clockTextFromMs(choices.timerSeconds * 1000)
        : profile ? clockTextFromMs(profile.timerMs) : "--:--";

    setText(root, "[data-home-rule-timer]", timerText);

    if (!profile || !gameConfig) {
      return;
    }

    setText(root, "[data-home-rule-lives]", heartsText(profile.courierLives) || livesText(profile.courierLives));
    setText(root, "[data-home-rule-radar]", secondsTextFromMs(profile.radarPingIntervalMs));
    setText(root, "[data-home-rule-route]", routeHelpFact(profile.routeHelp));
    setText(root, "[data-home-setting-deck-value]", `${profile.activeHurdleCountMax} max`);
  };

  const difficultyTilesRender = (config: GameConfigResponse): void => {
    config.difficulties.forEach((profile) => {
      setText(root, `[data-home-difficulty-timer="${profile.id}"]`, choices.mode === "practice" ? "∞" : clockTextFromMs(profile.timerMs));
      setText(root, `[data-home-difficulty-route-help="${profile.id}"]`, `${routeHelpFact(profile.routeHelp)} · ${heartsText(profile.courierLives)}`);
      const tile = root.querySelector<HTMLElement>(`[data-home-difficulty-option="${profile.id}"]`);
      if (tile) tile.title = profile.description;
    });
  };

  // ---------- everything that follows from the choices ----------

  const pressedSet = (selector: string, attribute: string, value: string): void => {
    root.querySelectorAll<HTMLButtonElement>(selector).forEach((button) => {
      button.setAttribute("aria-pressed", String(button.getAttribute(attribute) === value));
    });
  };

  const choicesRender = (): void => {
    const plan = cityPlanInfoGet(choices.city);
    const display = cityDisplaySettingsGet();

    pressedSet("[data-home-city-option]", "data-home-city-option", choices.city);
    pressedSet("[data-home-mode-option]", "data-home-mode-option", choices.mode);
    pressedSet("[data-home-intensity-option]", "data-home-intensity-option", choices.intensity);
    pressedSet("[data-home-role-option]", "data-home-role-option", choices.role);
    pressedSet("[data-home-difficulty-option]", "data-home-difficulty-option", choices.difficulty);

    setText(root, "[data-home-city-name]", plan?.name ?? "Any City");
    setText(root, "[data-home-city-caption]", plan ? plan.tagline : "A new city every match");
    const cityTitle = root.querySelector<HTMLElement>("[data-home-city-caption]");
    if (cityTitle) cityTitle.title = choices.mode === "online" && plan ? "Joining someone else's match plays their city." : "";

    const traits = root.querySelector<HTMLElement>("[data-home-city-traits]");
    if (traits) {
      traits.innerHTML = (plan?.traits ?? ["5 plans", "Surprise"]).map((trait) => `<span class="cw-chip cw-chip-gold">${htmlEscape(trait)}</span>`).join("");
    }

    // practice is untimed: the time-limit control stays in view but locked, reading "Untimed",
    // and the difficulty tiles show no clock
    const isPractice = choices.mode === "practice";
    if (botOptions) botOptions.hidden = choices.mode === "online";
    const timerRow = root.querySelector<HTMLElement>("[data-home-timer-row]");
    timerRow?.toggleAttribute("hidden", choices.mode === "online");
    timerRow?.classList.toggle("is-locked", isPractice);
    if (timerRow) timerRow.title = isPractice ? "Practice has no time limit" : "";
    root.querySelector<HTMLElement>("[data-home-untimed]")?.setAttribute("hidden", "");
    if (gameConfig) difficultyTilesRender(gameConfig);
    setText(root, "[data-home-fact-mode]", HOME_MODE_TEXT[choices.mode].label);
    versusRender();

    if (timerInput) {
      timerInput.value = String(choices.timerSeconds);
      timerInput.disabled = isPractice || !choices.customTimer;
    }

    if (timerCustomInput) {
      timerCustomInput.checked = !isPractice && choices.customTimer;
      timerCustomInput.disabled = isPractice;
    }
    setText(root, "[data-home-timer-value]", isPractice ? "Untimed" : choices.customTimer ? clockTextFromMs(choices.timerSeconds * 1000) : "Auto");
    setText(root, "[data-home-start-match] span", HOME_MODE_TEXT[choices.mode].start);
    setText(root, "[data-home-queue-text]", queueText(queueStats, choices.difficulty, choices.mode));

    setText(root, "[data-home-traffic-value]", display.traffic ? "On" : "Off");
    root.querySelector("[data-home-setting-traffic]")?.setAttribute("aria-pressed", String(display.traffic));
    root.querySelector("[data-home-night]")?.setAttribute("aria-pressed", String(display.night));
    setText(root, "[data-home-night-label]", display.night ? "Night" : "Day");
    const nightIcon = root.querySelector<HTMLElement>("[data-home-night-icon]");
    if (nightIcon) nightIcon.innerHTML = iconSvg(display.night ? "moon" : "sun");

    rulesRender();
  };

  // the side you chose against the side you will face
  const versusRender = (): void => {
    const versus = root.querySelector<HTMLElement>("[data-home-versus]");
    if (!versus) return;

    const mine = choices.role;
    const theirs = mine === "courier" ? "saboteur" : mine === "saboteur" ? "courier" : "any";
    const rival = choices.mode === "online" ? "Rival" : choices.mode === "practice" ? "Practice bot" : `${BOT_STRENGTH_LABEL[choices.intensity] ?? "Steady"} bot`;

    versus.style.setProperty("--vs-left", ROLE_COLOR[mine]);
    versus.style.setProperty("--vs-right", ROLE_COLOR[theirs]);
    versus.innerHTML = `
      <div class="home-vs-side">${emblemSvg(mine, 54)}<b>You</b><small>${ROLE_NAME[mine]}</small></div>
      <span class="home-vs-mark">VS</span>
      <div class="home-vs-side">${emblemSvg(theirs, 54)}<b>${rival}</b><small>${theirs === "any" ? "The other side" : ROLE_NAME[theirs]}</small></div>`;
  };

  const choiceSet = (change: Partial<HomeSetupChoices>): void => {
    const cityChanged = change.city !== undefined && change.city !== choices.city;
    Object.assign(choices, change);
    homeSetupChoicesSave(choices);
    pageErrorClear(root);
    choicesRender();

    if (cityChanged) {
      anyCityIndex = 0;
      stageRender();
    }
  };

  const onClick = (event: Event): void => {
    const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>("button");

    if (!button || !root.contains(button)) return;

    const data = button.dataset;
    if (data.homeCityOption) choiceSet({ city: data.homeCityOption });
    else if (data.homeModeOption) choiceSet({ mode: data.homeModeOption as HomeMode });
    else if (data.homeIntensityOption) choiceSet({ intensity: data.homeIntensityOption });
    else if (data.homeRoleOption) choiceSet({ role: data.homeRoleOption });
    else if (data.homeDifficultyOption) choiceSet({ difficulty: data.homeDifficultyOption });
    else if (button.hasAttribute("data-home-night") || button.hasAttribute("data-home-setting-traffic")) {
      const display = cityDisplaySettingsGet();
      cityDisplaySettingsSave(button.hasAttribute("data-home-night")
        ? { ...display, night: !display.night }
        : { ...display, traffic: !display.traffic });
      choicesRender();
      stageRender();
      if (button.hasAttribute("data-home-night")) thumbsRender();
    } else if (button.hasAttribute("data-home-start-match")) {
      void onStartMatch();
    }
  };

  const onTimerInput = (): void => choiceSet({ timerSeconds: Number(timerInput?.value ?? HOME_SETUP_DEFAULTS.timerSeconds) });
  const onTimerCustomChange = (): void => choiceSet({ customTimer: timerCustomInput?.checked === true });

  // ---------- profile ----------

  const profileRender = (profile: ProfileResponse): void => {
    const summary = playerSummaryGet(profile);

    setText(root, "[data-home-profile-name]", summary.name);
    const nameElement = root.querySelector<HTMLElement>("[data-home-profile-name]");
    if (nameElement) nameElement.title = summary.name;
    setText(root, "[data-home-player-initial]", summary.initial);
    setText(root, "[data-home-player-rank]", summary.rank);
    setText(root, "[data-home-player-level]", String(summary.level));
    setText(root, "[data-home-player-xp-text]", `${summary.levelXp} / ${summary.levelSpan} XP`);
    setText(root, "[data-home-stat-total-matches]", String(summary.totalMatches));
    setText(root, "[data-home-stat-total-wins]", String(summary.totalWins));
    setText(root, "[data-home-stat-win-rate]", `${summary.winRatePct}%`);

    const fill = root.querySelector<HTMLElement>("[data-home-player-xp-fill]");
    if (fill) fill.style.width = `${Math.round((summary.levelXp * 100) / summary.levelSpan)}%`;

    const form = root.querySelector<HTMLElement>("[data-home-player-form]");
    if (form) {
      form.innerHTML = summary.recent
        .slice(0, 6)
        .map((match) => `<span class="is-${htmlEscape(match.result)}" title="${htmlEscape(match.result)}">${htmlEscape(match.result.charAt(0).toUpperCase())}</span>`)
        .join("");
    }
  };

  // ---------- start ----------

  async function onStartMatch(): Promise<void> {
    pageErrorClear(root);

    try {
      startButton?.setAttribute("disabled", "true");
      pageLoadingSet(root, true, choices.mode === "online" ? "Opening the match..." : "Calling the bot...");

      if (deps.matchApi && !mapVersion && deps.mapApi) {
        mapVersion = mapVersionFromInfoGet(await deps.mapApi.currentMapGet());
      }

      if (deps.matchApi && !mapVersion) {
        pageErrorShow(root, "Map details are unavailable. Check that the game server is running.");
        return;
      }

      const response = deps.matchApi && mapVersion
        ? await deps.matchApi.create({
            difficulty: choices.difficulty,
            rolePreference: choices.role,
            mapVersion: mapVersion.mapVersion,
            mapGenerationVersion: mapVersion.mapGenerationVersion,
            mode: choices.mode,
            botIntensity: choices.intensity,
            timerSeconds: choices.mode === "bot" && choices.customTimer ? choices.timerSeconds : 0,
            cityPlan: choices.city,
          })
        : { matchId: "", status: undefined, assignedRole: undefined };
      const matchId = String(response.matchId ?? "");

      if (!matchId) {
        pageErrorShow(root, "The match could not be created. Try again.");
        return;
      }

      const assignedRole = response.assignedRole ?? (choices.role === "any" ? "courier" : choices.role);

      if (response.status === FrontendMatchStatusValue.Waiting && deps.actions.goToMatchWaiting) {
        deps.actions.goToMatchWaiting(matchId, {
          assignedRole,
          rolePreference: choices.role,
          difficulty: choices.difficulty,
          mapId: choices.city,
          mapName: cityPlanInfoGet(choices.city)?.name ?? "Any City",
          mapVersion: mapVersion?.mapVersion ?? "",
          mapGenerationVersion: mapVersion?.mapGenerationVersion ?? "",
        });
      } else {
        deps.actions.goToMatchLoading?.(matchId);
      }
    } catch (errorObject) {
      pageErrorShow(root, errorObject instanceof Error ? errorObject.message : "Unable to create match");
    } finally {
      startButton?.removeAttribute("disabled");
      pageLoadingSet(root, false);
    }
  }

  // ---------- wiring ----------

  root.addEventListener("click", onClick);
  timerInput?.addEventListener("input", onTimerInput);
  timerCustomInput?.addEventListener("change", onTimerCustomChange);
  const headerCleanup = appHeaderBind(root, {
    home: () => undefined,
    play: () => undefined,
    profile: () => deps.actions.goToProfile?.(),
  });

  choicesRender();
  thumbsRender();
  stageRender();

  intervals.push(window.setInterval(() => {
    if (choices.city === "any" && document.visibilityState === "visible") {
      anyCityIndex += 1;
      stageRender();
    }
  }, ANY_CITY_CYCLE_MS));

  const queueStatsRefresh = async (): Promise<void> => {
    if (!deps.gameInfoApi || !isMounted || document.visibilityState !== "visible") return;

    try {
      queueStats = await deps.gameInfoApi.matchmakingStatsGet();
      if (isMounted) setText(root, "[data-home-queue-text]", queueText(queueStats, choices.difficulty, choices.mode));
    } catch {
      // the queue line is optional; keep the previous text
    }
  };

  void queueStatsRefresh();
  intervals.push(window.setInterval(() => void queueStatsRefresh(), QUEUE_STATS_REFRESH_MS));

  gameConfigCachedGet()
    .then((config) => {
      if (!isMounted) return;
      gameConfig = config;
      difficultyTilesRender(config);
      rulesRender();
    })
    .catch(() => {
      if (isMounted) pageErrorShow(root, "Game rules could not be loaded. Check that the game server is running.");
    });

  deps.mapApi
    ?.currentMapGet()
    .then((info) => {
      if (isMounted) mapVersion = mapVersionFromInfoGet(info);
    })
    .catch(() => {
      // retried when the player starts a match
    });

  if (deps.profileApi) {
    try {
      profileRender(await deps.profileApi.getProfile());
    } catch {
      deps.actions.goToLanding();
    }
  } else {
    deps.actions.goToLanding();
  }

  return () => {
    isMounted = false;
    intervals.forEach((id) => window.clearInterval(id));
    root.removeEventListener("click", onClick);
    timerInput?.removeEventListener("input", onTimerInput);
    timerCustomInput?.removeEventListener("change", onTimerCustomChange);
    headerCleanup();
  };
}
