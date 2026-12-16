import "./MatchResultPage.css";
import matchResultPageHtml from "./MatchResultPage.html?raw";
import { pageErrorShow } from "../../shared/PageErrorBox";
import { pageLoadingSet } from "../../shared/PageLoadingSpinner";
import { htmlEscape } from "../../shared/InfoPanel";
import { clockTextFromMs, difficultyLabel } from "../../../common/format/GameTextFormatter";
import type { MatchResultResponse } from "../../../common/apiType/MatchApiType";
import type { GameConfigResponse } from "../../../common/apiType/GameInfoApiType";

export type MatchResultData = MatchResultResponse;

const RESULT_CITY_LABEL: Record<string, string> = {
  grid: "Grid City",
  "central-park": "Central Park",
  lake: "Lake City",
  ring: "Ring Road",
  river: "River City",
};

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

function themeApply(root: HTMLElement, winnerRole: string): void {
  const page = root.querySelector<HTMLElement>("[data-match-result-page]");

  if (!page) {
    return;
  }

  page.classList.toggle("match-result-page-draw", winnerRole === "draw");
  page.classList.toggle("match-result-page-courier-win", winnerRole === "courier");
  page.classList.toggle("match-result-page-saboteur-win", winnerRole === "saboteur");
}

function initialsGet(label: string): string {
  return label
    .split(/\s+/)
    .map((word) => word.charAt(0))
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

// the small label is from the viewer's side: the winner reads "Victory", the other player "Defeat"
function outcomeLabelGet(winnerRole: string, viewerRole: string): string {
  if (viewerRole !== "courier" && viewerRole !== "saboteur") {
    return "Match Over";
  }

  return winnerRole === viewerRole ? "Victory" : "Defeat";
}

function outcomeRender(root: HTMLElement, winnerRole: string, viewerRole: string, reasonText: string): void {
  themeApply(root, winnerRole);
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
  const deckTypeList = (gameConfig?.saboteur.hurdles ?? [])
    .filter((hurdle) => !gameConfig?.saboteur.disabledHurdleTypes.includes(hurdle.type))
    .map((hurdle) => hurdle.type);

  // older matches may have used hurdles that are no longer in the deck; they are still listed
  Object.keys(hurdleCounts).forEach((type) => {
    if (!deckTypeList.includes(type)) {
      deckTypeList.push(type);
    }
  });

  outcomeRender(root, winnerRole, stringGet(result.assignedRole, ""), reasonTextGet(stringGet(result.endReason, "")));

  textSet(root, "[data-result-match-id]", `CW-${String(result.matchId ?? matchId).toUpperCase()}`);
  textSet(root, "[data-result-match-time]", clockTextFromMs(result.matchTimeMs));
  textSet(root, "[data-result-mode]", resultModeLabelGet(result));
  textSet(root, "[data-result-city]", RESULT_CITY_LABEL[result.cityPlan ?? ""] ?? "Generated");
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
    hurdleList.innerHTML =
      deckTypeList
        .map((type) => {
          const label = hurdleLabelByType.get(type) ?? type;
          const count = typeof hurdleCounts[type] === "number" ? hurdleCounts[type] : 0;
          return `<div class="match-result-hurdle-row"><span>${htmlEscape(initialsGet(label))}</span><p>${htmlEscape(label)}</p><strong>${htmlEscape(count)}</strong></div>`;
        })
        .join("") || '<div class="match-result-hurdle-row"><span>-</span><p>No hurdles placed</p><strong>0</strong></div>';
  }
}

export async function mountMatchResultPage(root: HTMLElement, deps: MatchResultPageDependencies): Promise<() => void> {
  root.innerHTML = matchResultPageHtml;

  const playAgainButton = root.querySelector<HTMLButtonElement>("[data-play-again-button]");
  const homeButtonList = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-home-button]"));
  const exitButton = root.querySelector<HTMLButtonElement>("[data-exit-button]");

  textSet(root, "[data-current-profile-name]", deps.currentPlayerName ?? "Player");
  textSet(root, "[data-current-profile-status]", deps.sessionType === "guest" ? "GUEST ONLINE" : "ONLINE");

  if (exitButton) {
    exitButton.textContent = deps.sessionType === "registered" ? "Logout" : "Forget Session";
  }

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
  exitButton?.addEventListener("click", deps.actions.exitMatch ?? deps.actions.goToHome);

  return () => {
    playAgainButton?.removeEventListener("click", deps.actions.playAgain);
    homeButtonList.forEach((button) => button.removeEventListener("click", deps.actions.goToHome));
    exitButton?.removeEventListener("click", deps.actions.exitMatch ?? deps.actions.goToHome);
  };
}