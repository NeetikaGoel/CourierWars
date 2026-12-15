// this file turns backend numbers and ids into short display text

export function clockTextFromMs(valueMs: number | null | undefined, emptyText = "--:--"): string {
  if (valueMs === null || valueMs === undefined || !Number.isFinite(valueMs) || valueMs < 0) {
    return emptyText;
  }

  const totalSeconds = Math.ceil(valueMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

// 2500 -> "2.5 s", 60000 -> "60 s"
export function secondsTextFromMs(valueMs: number): string {
  const seconds = valueMs / 1000;

  return `${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)} s`;
}

export function multiplierText(value: number): string {
  return `x${Number.isInteger(value) ? value.toFixed(1) : String(value)}`;
}

export function routeHelpLabel(mode: string): string {
  switch (mode) {
    case "safestRoute":
      return "Safest Route Help";
    case "shortestRoute":
      return "Shortest Route Help";
    default:
      return "No Route Help";
  }
}

export function routeHelpShortLabel(mode: string): string {
  switch (mode) {
    case "safestRoute":
      return "Safest route";
    case "shortestRoute":
      return "Shortest route";
    default:
      return "No route";
  }
}

export function livesText(lives: number): string {
  return `${lives} ${lives === 1 ? "Life" : "Lives"}`;
}

export function endReasonLabel(endReason: string | null | undefined): string {
  switch (endReason) {
    case "delivered":
      return "Package delivered";
    case "timerExpired":
      return "Time ran out";
    case "courierLivesZero":
      return "Courier out of lives";
    case "forfeit":
      return "Forfeit";
    case "drawAgreement":
      return "Draw agreed";
    case "draw":
      return "Draw";
    case "cancelled":
      return "Cancelled";
    default:
      return endReason ? endReason : "Match ended";
  }
}

export function difficultyLabel(difficulty: string | null | undefined): string {
  if (!difficulty) {
    return "";
  }

  return difficulty.charAt(0).toUpperCase() + difficulty.slice(1);
}
