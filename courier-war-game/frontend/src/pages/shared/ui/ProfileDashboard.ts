import "./ProfileDashboard.css";
import type { GameConfigResponse } from "../../../common/apiType/GameInfoApiType";
import { clockTextFromMs, difficultyLabel, endReasonLabel } from "../../../common/format/GameTextFormatter";
import { htmlEscape } from "../InfoPanel";
import { cityPlanNameGet } from "./CityPreview";
import { emblemSvg } from "./Emblems";
import { iconSvg } from "./Icons";
import { playerSummaryGet, type PlayerProfileInput } from "./PlayerProgress";

// The player's record on one fitted screen: a hero band (crest, name, rank, XP, headline
// numbers) over four columns (Courier, Saboteur, bot record, recent matches). Used by the
// Profile page and, compact (no recent column), by the stats overlay on the waiting screen.
// Charts follow the shared rules: thin bars with a rounded end, the two role colours
// (validated pair), text in text colours, and every value also written out.

const esc = htmlEscape;

function ringGauge(percent: number, label: string, colour = "var(--cw-gold)"): string {
  const radius = 34;
  const length = 2 * Math.PI * radius;
  const filled = (Math.max(0, Math.min(100, percent)) / 100) * length;

  return `<svg class="pd-ring" viewBox="0 0 84 84" role="img" aria-label="${esc(label)}: ${percent}%">
    <circle cx="42" cy="42" r="${radius}" fill="none" stroke="var(--cw-chart-track)" stroke-width="7"/>
    ${filled > 0 ? `<circle cx="42" cy="42" r="${radius}" fill="none" stroke="${colour}" stroke-width="7" stroke-linecap="round"
      stroke-dasharray="${filled.toFixed(1)} ${length.toFixed(1)}" transform="rotate(-90 42 42)"/>` : ""}
    <text x="42" y="48" text-anchor="middle">${percent}%</text>
  </svg>`;
}

// one labelled horizontal bar; the value is written at the end and in the tooltip
function barRow(label: string, value: number, max: number, colourVar: string, valueText = String(value), tooltip = `${label}: ${valueText}`): string {
  const width = max > 0 ? Math.max(value > 0 ? 3 : 0, Math.round((value * 100) / max)) : 0;

  return `<div class="pd-bar" title="${esc(tooltip)}">
    <span class="pd-bar-label">${esc(label)}</span>
    <span class="pd-bar-track"><span style="width:${width}%;background:${colourVar}"></span></span>
    <span class="pd-bar-value">${esc(valueText)}</span>
  </div>`;
}

function stat(label: string, value: string, icon = ""): string {
  return `<div class="pd-stat">${icon ? iconSvg(icon) : ""}<strong>${esc(value)}</strong><span>${esc(label)}</span></div>`;
}

function relativeTime(value: string): string {
  const time = new Date(value.replace(" ", "T")).getTime();

  if (!Number.isFinite(time)) return "";

  const minutes = Math.round((Date.now() - time) / 60000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

// long names get a smaller size so the whole name stays visible
function nameSizeClass(name: string): string {
  return name.length > 18 ? " pd-name-long" : name.length > 12 ? " pd-name-mid" : "";
}

export function profileHeroHtml(profile: PlayerProfileInput, action = ""): string {
  const summary = playerSummaryGet(profile);
  const levelPct = Math.round((summary.levelXp * 100) / summary.levelSpan);
  const favourite = summary.favouriteRole ?? "any";
  const form = summary.recent
    .slice(0, 5)
    .map((match) => `<i class="pd-form-${esc(match.result)}" title="${esc(match.result)}">${esc(match.result.charAt(0).toUpperCase())}</i>`)
    .join("");

  return `<section class="pd-hero">
    <div class="pd-medal" style="--pd-level:${levelPct}" title="Level ${summary.level}: ${summary.levelXp} of ${summary.levelSpan} XP">
      ${emblemSvg(favourite, 76)}
      <b>${summary.level}</b>
    </div>
    <div class="pd-id">
      <p class="pd-id-tag">${summary.isGuest ? "Guest" : "Player"}${summary.memberSinceYear ? ` · since ${summary.memberSinceYear}` : ""}</p>
      <h1 class="pd-name${nameSizeClass(summary.name)}" title="${esc(summary.name)}">${esc(summary.name)}</h1>
      <div class="pd-id-row">
        <span class="pd-rank">${iconSvg("crown")}${esc(summary.rank)}</span>
        <span class="pd-xp" title="Level comes from matches played and won"><span style="width:${levelPct}%"></span></span>
        <small>${summary.levelXp} / ${summary.levelSpan} XP</small>
      </div>
    </div>
    <div class="pd-headline">
      <div class="pd-headline-ring">${ringGauge(summary.winRatePct, "Win rate")}<span>Win rate</span></div>
      ${stat("Matches", String(summary.totalMatches), "play")}
      ${stat("Wins", String(summary.totalWins), "trophy")}
      ${stat(`Streak · best ${summary.bestStreak}`, String(summary.currentStreak), "bolt")}
      ${stat("Avg match", clockTextFromMs(summary.averageMatchMs), "clock")}
      <div class="pd-form" title="Last five matches">${form || '<em>No matches yet</em>'}</div>
    </div>
    ${action}
  </section>`;
}

// the faster of the online and bot records; null when neither exists
function fastestOf(...values: (number | null | undefined)[]): number | null {
  const times = values.filter((value): value is number => typeof value === "number" && value > 0);
  return times.length ? Math.min(...times) : null;
}

function roleCardHtml(profile: PlayerProfileInput, role: "courier" | "saboteur", config: GameConfigResponse | null): string {
  const summary = playerSummaryGet(profile);
  const stats = profile.stats ?? {};
  const isCourier = role === "courier";
  const matches = isCourier ? summary.courierMatches : summary.saboteurMatches;
  const wins = isCourier ? summary.courierWins : summary.saboteurWins;
  const rate = matches ? Math.round((wins * 100) / matches) : 0;
  const byDifficulty = (isCourier ? stats.courierWinsByDifficulty : stats.saboteurWinsByDifficulty) ?? {};
  const difficultyIds = config?.difficulties.map((entry) => entry.id) ?? ["easy", "medium", "hard"];
  const counts = difficultyIds.map((id) => byDifficulty[id as "easy" | "medium" | "hard"] ?? 0);
  const colour = isCourier ? "var(--cw-chart-courier)" : "var(--cw-chart-saboteur)";
  const record = isCourier
    ? { label: "Fastest", value: clockTextFromMs(fastestOf(stats.fastestDeliveryMs, profile.botStats?.fastestDeliveryMs)) }
    : { label: "Best delay", value: clockTextFromMs(stats.bestSaboteurDelayMs ?? null) };

  // the role's arsenal: abilities for the Courier, hurdles for the Saboteur (online matches)
  const labels = new Map<string, string>(
    isCourier
      ? (config?.courier.abilities.map((entry) => [entry.type, entry.label]) ?? [])
      : (config?.saboteur.hurdles.map((entry) => [entry.type, entry.label]) ?? [])
  );
  const used = isCourier ? (stats.abilityCounts ?? {}) : (stats.hurdleCounts ?? {});
  // retired types only show when they were actually used
  const arsenal = [...new Set([...labels.keys(), ...Object.keys(used).filter((type) => (used[type] ?? 0) > 0)])].map((type) => [type, used[type] ?? 0] as const);
  const arsenalMax = Math.max(1, ...arsenal.map(([, count]) => count));

  return `<article class="pd-card pd-role pd-role-${role}">
    <header>
      ${emblemSvg(role, 46)}
      <div><h2>${isCourier ? "Courier" : "Saboteur"}</h2><small>${wins} won of ${matches}</small></div>
      ${ringGauge(rate, `${isCourier ? "Courier" : "Saboteur"} win rate`, colour)}
    </header>
    <div class="pd-trio">
      ${stat("Played", String(matches))}
      ${stat("Won", String(wins))}
      ${stat(record.label, record.value)}
    </div>
    <p class="pd-mini">Online wins by difficulty</p>
    ${difficultyIds.map((id, index) => barRow(difficultyLabel(id), counts[index], Math.max(1, ...counts), colour)).join("")}
    <p class="pd-mini">${isCourier ? "Abilities used" : "Hurdles placed"}</p>
    ${arsenal.length ? arsenal.map(([type, count]) => barRow(labels.get(type) ?? type, count, arsenalMax, colour)).join("") : '<p class="pd-empty">None yet</p>'}
  </article>`;
}

function botCardHtml(profile: PlayerProfileInput): string {
  const bot = profile.botStats;

  if (!bot) {
    return `<article class="pd-card pd-bot"><h2>${iconSvg("bot")}Vs Bot</h2><p class="pd-empty">Bot stats are unavailable.</p></article>`;
  }

  const rows = ["casual", "steady", "intense"].map((id) => {
    const entry = bot.winsByIntensity[id] ?? { matches: 0, wins: 0 };
    const pct = entry.matches ? Math.round((entry.wins * 100) / entry.matches) : 0;
    return barRow(difficultyLabel(id), pct, 100, "var(--cw-chart-single)", `${entry.wins} / ${entry.matches}`, `${difficultyLabel(id)} bot: ${entry.wins} wins from ${entry.matches} matches (${pct}%)`);
  });

  return `<article class="pd-card pd-bot">
    <header>
      <span class="pd-bot-icon">${iconSvg("bot")}</span>
      <div><h2>Vs Bot</h2><small>${bot.bot.wins} won of ${bot.bot.matches}</small></div>
      ${ringGauge(bot.bot.winRatePct, "Bot win rate")}
    </header>
    <div class="pd-trio">
      ${stat("Practice", String(bot.practice.matches))}
      ${stat("Time played", clockTextFromMs(bot.playTimeMs, "00:00"))}
      ${stat("Fastest", clockTextFromMs(bot.fastestDeliveryMs))}
    </div>
    <p class="pd-mini">Wins by bot strength</p>
    ${rows.join("")}
    <div class="pd-bot-foot">
      ${stat("Hurdles placed", String(bot.hurdlesPlaced), "barrier")}
      ${stat("Energy spent", String(profile.stats?.totalObstacleEnergySpent ?? 0), "bolt")}
    </div>
  </article>`;
}

function recentHtml(profile: PlayerProfileInput, limit: number): string {
  const recent = playerSummaryGet(profile).recent.slice(0, limit);
  const rows = recent
    .map((match) => {
      const modeText = match.mode === "online" ? "Online" : match.mode === "practice" ? "Practice" : "Bot";
      const meta = [modeText, difficultyLabel(match.difficulty), match.cityPlan ? cityPlanNameGet(match.cityPlan) : ""].filter(Boolean).join(" · ");
      return `<li class="pd-match pd-match-${esc(match.result)}" title="${esc(endReasonLabel(match.endReason))}">
        <span class="pd-match-crest">${emblemSvg(match.role === "saboteur" ? "saboteur" : "courier", 30)}</span>
        <span class="pd-match-main"><strong>vs ${esc(match.opponent || "Opponent")}</strong><small>${esc(meta)}</small></span>
        <span class="pd-match-end"><b>${esc(match.result === "win" ? "Won" : match.result === "loss" ? "Lost" : "Draw")}</b><small>${clockTextFromMs(match.matchTimeMs)} · ${esc(relativeTime(match.endedAt))}</small></span>
      </li>`;
    })
    .join("");

  return `<article class="pd-card pd-recent">
    <h2>${iconSvg("clock")}Recent</h2>
    ${recent.length ? `<ul class="pd-match-list">${rows}</ul>` : `<div class="pd-recent-empty">${emblemSvg("any", 64)}<p>Your matches will appear here</p></div>`}
  </article>`;
}

export function profileDashboardHtml(profile: PlayerProfileInput, config: GameConfigResponse | null, options: { compact?: boolean; action?: string } = {}): string {
  return `<div class="pd${options.compact ? " pd-compact" : ""}">
    ${profileHeroHtml(profile, options.action)}
    <div class="pd-grid">
      ${roleCardHtml(profile, "courier", config)}
      ${roleCardHtml(profile, "saboteur", config)}
      ${botCardHtml(profile)}
      ${options.compact ? "" : recentHtml(profile, 8)}
    </div>
  </div>`;
}
