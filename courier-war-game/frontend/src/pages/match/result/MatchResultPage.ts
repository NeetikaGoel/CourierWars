import "./MatchResultPage.css";
import matchResultPageHtml from "./MatchResultPage.html?raw";
import { pageErrorShow } from "../../shared/PageErrorBox";
import { pageLoadingSet } from "../../shared/PageLoadingSpinner";
import { htmlEscape, infoNoticesClear } from "../../shared/InfoPanel";
import { clockTextFromMs, difficultyLabel } from "../../../common/format/GameTextFormatter";
import type { MatchResultResponse } from "../../../common/apiType/MatchApiType";
import type { GameConfigResponse } from "../../../common/apiType/GameInfoApiType";
import { HURDLE_ICON_BY_EFFECT } from "../../shared/ui/ProfileDashboard";
import { appHeaderBind, appHeaderHtml, guestCtaHtml } from "../../shared/ui/AppHeader";
import { emblemSvg } from "../../shared/ui/Emblems";
import { iconSvg } from "../../shared/ui/Icons";
import { cityPlanInfoGet, cityPreviewSvg } from "../../shared/ui/CityPreview";

export type MatchResultData = MatchResultResponse;

function resultModeLabelGet(result: MatchResultResponse): string {
  if (result.mode === "practice") return "Practice";
  if (result.opponentIsBot) return `Vs ${difficultyLabel(result.botIntensity ?? "") || "Steady"} Bot`;
  return "Online";
}

export interface MatchResultPageDependencies {
  matchId: string | number;
  matchApi: {
    getResult: (matchId: string | number) => Promise<MatchResultData>;
  };
  actions: {
    goToHome: () => void;
    goToProfile?: () => void;
    playAgain: () => void;
    exitMatch?: () => void;
  };
  sessionType?: "guest" | "registered";
  currentPlayerName?: string;
  // hurdle labels and the deck come from GET /game/config
  gameConfigLoad?: () => Promise<GameConfigResponse>;
}

function textSet(root: HTMLElement, selector: string, value: string): void {
  const element = root.querySelector<HTMLElement>(selector);

  if (element) {
    element.textContent = value;
  }
}

function stringGet(value: unknown, fallbackValue: string): string {
  if (typeof value === "string" && value.length > 0) {
    return value;
  }

  return fallbackValue;
}

function reasonTextGet(endReason: string): string {
  if (endReason === "delivered") {
    return "Package delivered successfully";
  }

  if (endReason === "timerExpired") {
    return "Timer reached zero";
  }

  if (endReason === "courierLivesZero") {
    return "Courier lives reached zero";
  }

  if (endReason === "drawAgreement") {
    return "Both players agreed to draw";
  }

  if (endReason === "draw") {
    return "Match ended in a draw";
  }

  if (endReason === "forfeit") {
    return "A player forfeited the match";
  }

  if (endReason === "cancelled") {
    return "Matchmaking was cancelled";
  }

  return endReason || "Match completed";
}

// gold for the viewer's win, red for a loss, grey for a draw; the winning side's card lights up
function themeApply(root: HTMLElement, winnerRole: string, viewerRole = ""): void {
  const page = root.querySelector<HTMLElement>("[data-match-result-page]");
  const isPlayer = viewerRole === "courier" || viewerRole === "saboteur";

  page?.classList.toggle("is-draw", winnerRole === "draw");
  page?.classList.toggle("is-loss", winnerRole !== "draw" && isPlayer && winnerRole !== viewerRole);
  page?.classList.toggle("is-win", winnerRole !== "draw" && (!isPlayer || winnerRole === viewerRole));

  (["courier", "saboteur"] as const).forEach((role) => {
    // the player plate and that player's half of the scoreboard
    root.querySelectorAll<HTMLElement>(`.result-side-${role}, .result-board-${role}`).forEach((side) => {
      side.classList.toggle("is-winner", winnerRole === role);
      side.classList.toggle("is-loser", winnerRole !== "draw" && winnerRole !== role && (winnerRole === "courier" || winnerRole === "saboteur"));
    });
  });
}

// the small label is from the viewer's side: the winner reads "Victory", the other player "Defeat"
function outcomeLabelGet(winnerRole: string, viewerRole: string): string {
  if (viewerRole !== "courier" && viewerRole !== "saboteur") {
    return "Match Over";
  }

  return winnerRole === viewerRole ? "Victory" : "Defeat";
}

function outcomeRender(root: HTMLElement, winnerRole: string, viewerRole: string, reasonText: string): void {
  themeApply(root, winnerRole, viewerRole);
  textSet(root, "[data-result-outcome-reason]", reasonText);

  if (winnerRole === "draw") {
    textSet(root, "[data-result-outcome-label]", "Draw");
    textSet(root, "[data-result-outcome-title]", "Match Drawn");
    textSet(root, "[data-result-courier-headline]", "Courier Draws");
    textSet(root, "[data-result-saboteur-headline]", "Saboteur Draws");
    textSet(root, "[data-result-courier-ribbon]", "Draw");
    textSet(root, "[data-result-saboteur-ribbon]", "Draw");
  } else if (winnerRole === "saboteur") {
    textSet(root, "[data-result-outcome-label]", outcomeLabelGet(winnerRole, viewerRole));
    textSet(root, "[data-result-outcome-title]", "Saboteur Wins");
    textSet(root, "[data-result-courier-headline]", "Courier Loses");
    textSet(root, "[data-result-saboteur-headline]", "Saboteur Wins");
    textSet(root, "[data-result-courier-ribbon]", "Runner-Up");
    textSet(root, "[data-result-saboteur-ribbon]", "Winner");
  } else {
    textSet(root, "[data-result-outcome-label]", outcomeLabelGet(winnerRole, viewerRole));
    textSet(root, "[data-result-outcome-title]", "Courier Wins");
    textSet(root, "[data-result-courier-headline]", "Courier Wins");
    textSet(root, "[data-result-saboteur-headline]", "Saboteur Loses");
    textSet(root, "[data-result-courier-ribbon]", "Winner");
    textSet(root, "[data-result-saboteur-ribbon]", "Runner-Up");
  }
}

// every value shown here comes from GET /matches/{id}/result; missing values show "-" rather than a made-up number
function resultRender(root: HTMLElement, matchId: string | number, result: MatchResultResponse, gameConfig: GameConfigResponse | null): void {
  const winnerRole = stringGet(result.winnerRole, "draw");
  const courierName = stringGet(result.courierName, "Courier");
  const saboteurName = stringGet(result.saboteurName, "Saboteur");
  const numberText = (value: unknown): string => (typeof value === "number" && Number.isFinite(value) ? String(Math.round(value)) : "-");
  const hurdleCounts = result.hurdleCounts && !Array.isArray(result.hurdleCounts) ? result.hurdleCounts : {};
  const hurdleLabelByType = new Map((gameConfig?.saboteur.hurdles ?? []).map((hurdle) => [hurdle.type, hurdle.label]));
  const hurdleIconByType = new Map((gameConfig?.saboteur.hurdles ?? []).map((hurdle) => [hurdle.type, HURDLE_ICON_BY_EFFECT[hurdle.effect] ?? "barrier"]));
  const deckTypeList = (gameConfig?.saboteur.hurdles ?? [])
    .filter((hurdle) => !gameConfig?.saboteur.disabledHurdleTypes.includes(hurdle.type))
    .map((hurdle) => hurdle.type);

  // older matches may have used hurdles that are no longer in the deck; used ones are still listed
  Object.keys(hurdleCounts).forEach((type) => {
    if (!deckTypeList.includes(type) && (hurdleCounts[type] ?? 0) > 0) {
      deckTypeList.push(type);
    }
  });

  outcomeRender(root, winnerRole, stringGet(result.assignedRole, ""), reasonTextGet(stringGet(result.endReason, "")));

  textSet(root, "[data-result-match-id]", `CW-${String(result.matchId ?? matchId).toUpperCase()}`);
  textSet(root, "[data-result-match-time]", clockTextFromMs(result.matchTimeMs));
  textSet(root, "[data-result-mode]", resultModeLabelGet(result));
  textSet(root, "[data-result-city]", cityPlanInfoGet(result.cityPlan)?.name ?? "Generated");

  const cityArt = root.querySelector<HTMLElement>("[data-result-city-art]");
  if (cityArt) {
    cityArt.innerHTML = cityPreviewSvg(result.cityPlan ?? "grid", { cells: 22, night: true, traffic: true });
  }

  const progressFill = root.querySelector<HTMLElement>("[data-result-progress-fill]");
  if (progressFill && typeof result.deliveryProgressPct === "number") {
    progressFill.style.width = `${Math.max(0, Math.min(100, Math.round(result.deliveryProgressPct)))}%`;
  }

  const hearts = root.querySelector<HTMLElement>("[data-result-hearts]");
  if (hearts && typeof result.courierLivesRemaining === "number" && typeof result.courierLivesStart === "number") {
    hearts.innerHTML = Array.from({ length: result.courierLivesStart }, (_unused, index) =>
      iconSvg("heart", index < (result.courierLivesRemaining ?? 0) ? "" : "is-lost")).join("");
  }
  textSet(root, "[data-play-again-button]", result.opponentIsBot ? "Rematch The Bot" : "Play Again");
  textSet(root, "[data-result-courier-name]", courierName);
  textSet(root, "[data-result-saboteur-name]", saboteurName);
  textSet(root, "[data-result-courier-player-line]", `${courierName} - Courier`);
  textSet(root, "[data-result-saboteur-player-line]", `${saboteurName} - Saboteur`);

  textSet(root, "[data-result-time-remaining]", clockTextFromMs(result.timeRemainingMs, "-"));
  textSet(root, "[data-result-delivery-progress]", typeof result.deliveryProgressPct === "number" ? `${Math.round(result.deliveryProgressPct)}%` : "-");
  textSet(
    root,
    "[data-result-lives]",
    typeof result.courierLivesRemaining === "number"
      ? `${result.courierLivesRemaining}${typeof result.courierLivesStart === "number" ? ` / ${result.courierLivesStart}` : ""}`
      : "-"
  );
  textSet(root, "[data-result-lives-lost]", numberText(result.livesLost));
  textSet(root, "[data-result-abilities-used]", numberText(result.abilitiesUsed));
  textSet(root, "[data-result-steps]", numberText(result.courierStepCount));

  textSet(root, "[data-result-hurdles-activated]", numberText(result.hurdlesActivated));
  textSet(root, "[data-result-energy-used]", numberText(result.obstacleEnergySpent));
  textSet(
    root,
    "[data-result-energy-left]",
    typeof result.obstacleEnergyRemaining === "number"
      ? `${result.obstacleEnergyRemaining}${typeof result.obstacleEnergyMax === "number" ? ` / ${result.obstacleEnergyMax}` : ""}`
      : "-"
  );

  const mostUsed = Object.entries(hurdleCounts)
    .filter(([, count]) => typeof count === "number" && count > 0)
    .sort((first, second) => (second[1] as number) - (first[1] as number))[0];
  textSet(root, "[data-result-most-used-hurdle]", mostUsed ? hurdleLabelByType.get(mostUsed[0]) ?? mostUsed[0] : "None");
  textSet(root, "[data-result-difficulty]", difficultyLabel(result.difficulty) || "-");
  textSet(root, "[data-result-history-saved]", result.historySaved === undefined ? "-" : result.historySaved ? "Yes" : "Not yet");

  const hurdleList = root.querySelector<HTMLElement>("[data-result-hurdle-list]");

  if (hurdleList) {
    const countOf = (type: string): number => (typeof hurdleCounts[type] === "number" ? hurdleCounts[type] : 0);
    // one icon per hurdle in the deck with the number placed; unused ones are dimmed
    hurdleList.innerHTML = deckTypeList
      .map((type) => {
        const label = hurdleLabelByType.get(type) ?? type;
        const count = countOf(type);
        return `<span class="result-hurdle${count > 0 ? "" : " is-unused"}" title="${htmlEscape(label)}: ${count}">${iconSvg(hurdleIconByType.get(type) ?? "barrier")}<b>${count}</b></span>`;
      })
      .join("");
  }
}

export async function mountMatchResultPage(root: HTMLElement, deps: MatchResultPageDependencies): Promise<() => void> {
  infoNoticesClear();
  root.innerHTML = matchResultPageHtml
    .replace("<!--app-header-->", appHeaderHtml(null))
    .replace(/\{emblem:(\w+)\}/g, (_match, role: string) => emblemSvg(role, 112))
    .replace(/\{(\w+)\}/g, (_match, name: string) => iconSvg(name))
    .replace("<!--guest-cta-->", guestCtaHtml("panel", "Keep this result: save your record"));

  const playAgainButton = root.querySelector<HTMLButtonElement>("[data-play-again-button]");
  const homeButtonList = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-home-button]"));
  const headerCleanup = appHeaderBind(root, {
    home: deps.actions.goToHome,
    play: deps.actions.goToHome,
    profile: deps.actions.goToProfile ?? deps.actions.goToHome,
  });

  textSet(root, "[data-current-profile-name]", deps.currentPlayerName ?? "Player");
  textSet(root, "[data-current-profile-status]", deps.sessionType === "guest" ? "GUEST ONLINE" : "ONLINE");

  try {
    pageLoadingSet(root, true, "Loading result...");
    const [result, gameConfig] = await Promise.all([
      deps.matchApi.getResult(deps.matchId),
      deps.gameConfigLoad ? deps.gameConfigLoad().catch(() => null) : Promise.resolve(null),
    ]);
    resultRender(root, deps.matchId, result, gameConfig);
  } catch (errorObject) {
    pageErrorShow(root, errorObject instanceof Error ? errorObject.message : "Result loading failed");

    // no invented outcome: the page says the result is unavailable
    themeApply(root, "draw");
    textSet(root, "[data-result-match-id]", `CW-${String(deps.matchId).toUpperCase()}`);
    textSet(root, "[data-result-outcome-label]", "Result");
    textSet(root, "[data-result-outcome-title]", "Result Unavailable");
    textSet(root, "[data-result-outcome-reason]", "The match result could not be loaded. Your stats page shows saved matches.");
    textSet(root, "[data-result-courier-headline]", "Courier");
    textSet(root, "[data-result-saboteur-headline]", "Saboteur");
    textSet(root, "[data-result-courier-ribbon]", "-");
    textSet(root, "[data-result-saboteur-ribbon]", "-");
  } finally {
    pageLoadingSet(root, false);
  }

  playAgainButton?.addEventListener("click", deps.actions.playAgain);
  homeButtonList.forEach((button) => button.addEventListener("click", deps.actions.goToHome));

  return () => {
    playAgainButton?.removeEventListener("click", deps.actions.playAgain);
    homeButtonList.forEach((button) => button.removeEventListener("click", deps.actions.goToHome));
    headerCleanup();
  };
}