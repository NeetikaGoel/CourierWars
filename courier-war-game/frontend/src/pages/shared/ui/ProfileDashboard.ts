import "./ProfileDashboard.css";
import type { GameConfigResponse } from "../../../common/apiType/GameInfoApiType";
import { clockTextFromMs, difficultyLabel, endReasonLabel } from "../../../common/format/GameTextFormatter";
import { htmlEscape } from "../InfoPanel";
import { cityPlanNameGet } from "./CityPreview";
import { iconSvg } from "./Icons";
import { playerSummaryGet, type PlayerProfileInput } from "./PlayerProgress";

// The player's stats as cards and small charts. Used by the Profile page and, in compact
// form, by the stats overlay on the matchmaking and loading screens.
// Charts follow the shared rules: thin bars with a rounded end, the two role colours
// (validated pair), text in text colours, and every value also written out.

const esc = htmlEscape;

function ringGauge(percent: number, label: string, colour = "var(--cw-gold)"): string {
  const radius = 34;
  const length = 2 * Math.PI * radius;
  const filled = (Math.max(0, Math.min(100, percent)) / 100) * length;

  return `<svg class="pd-ring" viewBox="0 0 84 84" role="img" aria-label="${esc(label)}: ${percent}%">
    <circle cx="42" cy="42" r="${radius}" fill="none" stroke="var(--cw-chart-track)" stroke-width="8"/>
    ${filled > 0 ? `<circle cx="42" cy="42" r="${radius}" fill="none" stroke="${colour}" stroke-width="8" stroke-linecap="round"
      stroke-dasharray="${filled.toFixed(1)} ${length.toFixed(1)}" transform="rotate(-90 42 42)"/>` : ""}
    <text x="42" y="47" text-anchor="middle">${percent}%</text>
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

function kpi(label: string, value: string, note = "", icon = ""): string {
  return `<div class="pd-kpi">
    <span class="pd-kpi-label">${icon ? iconSvg(icon) : ""}${esc(label)}</span>
    <strong>${esc(value)}</strong>
    ${note ? `<small>${esc(note)}</small>` : ""}
  </div>`;
}

function relativeTime(value: string): string {
  const time = new Date(value.replace(" ", "T")).getTime();

  if (!Number.isFinite(time)) return "";

  const minutes = Math.round((Date.now() - time) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

export function profileHeroHtml(profile: PlayerProfileInput): string {
  const summary = playerSummaryGet(profile);
  const levelPct = Math.round((summary.levelXp * 100) / summary.levelSpan);
  const favourite = summary.favouriteRole === "courier" ? "Courier" : summary.favouriteRole === "saboteur" ? "Saboteur" : "-";

  return `<section class="pd-hero">
    <div class="pd-hero-id">
      <div class="pd-hero-avatar" style="--pd-level:${levelPct}">
        <span>${esc(summary.initial)}</span>
        <b>${summary.level}</b>
      </div>
      <div class="pd-hero-text">
        <p class="cw-label">${summary.isGuest ? "Guest player" : "Player"}${summary.memberSinceYear ? ` · since ${summary.memberSinceYear}` : ""}</p>
        <h1 class="cw-title">${esc(summary.name)}</h1>
        <div class="pd-hero-chips">
          <span class="cw-chip cw-chip-gold">${iconSvg("trophy")}${esc(summary.rank)}</span>
          <span class="cw-chip">Level <strong>${summary.level}</strong></span>
          <span class="cw-chip">Plays <strong>${esc(favourite)}</strong></span>
        </div>
        <div class="pd-xp" title="Level comes from matches played and won">
          <span class="pd-xp-track"><span style="width:${levelPct}%"></span></span>
          <small>${summary.levelXp} / ${summary.levelSpan} XP to level ${summary.level + 1}</small>
        </div>
      </div>
    </div>
    <div class="pd-hero-kpis">
      <div class="pd-hero-ring">${ringGauge(summary.winRatePct, "Win rate")}<span>Win rate</span></div>
      ${kpi("Matches", String(summary.totalMatches), "online and bots", "play")}
      ${kpi("Wins", String(summary.totalWins), `${summary.totalMatches - summary.totalWins} not won`, "trophy")}
      ${kpi("Win streak", String(summary.currentStreak), `best ${summary.bestStreak}`, "bolt")}
      ${kpi("Average match", clockTextFromMs(summary.averageMatchMs), "recent matches", "clock")}
    </div>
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
  const maxCount = Math.max(1, ...counts);
  const colour = isCourier ? "var(--cw-chart-courier)" : "var(--cw-chart-saboteur)";
  const record = isCourier
    ? { label: "Fastest delivery", value: clockTextFromMs(fastestOf(stats.fastestDeliveryMs, profile.botStats?.fastestDeliveryMs)) }
    : { label: "Best delay", value: clockTextFromMs(stats.bestSaboteurDelayMs ?? null) };

  return `<article class="pd-card pd-role pd-role-${role}">
    <header>
      <img src="/assets/homepage/${role}.png" alt="" />
      <div><p class="cw-label">Role</p><h2 class="cw-title">${isCourier ? "Courier" : "Saboteur"}</h2></div>
      ${ringGauge(rate, `${isCourier ? "Courier" : "Saboteur"} win rate`, colour)}
    </header>
    <div class="pd-role-numbers">
      ${kpi("Played", String(matches))}
      ${kpi("Won", String(wins))}
      ${kpi(record.label, record.value)}
    </div>
    <p class="pd-mini-title">Online wins by difficulty</p>
    ${difficultyIds.map((id, index) => barRow(difficultyLabel(id), counts[index], maxCount, colour)).join("")}
  </article>`;
}

function botCardHtml(profile: PlayerProfileInput): string {
  const bot = profile.botStats;

  if (!bot) {
    return `<article class="pd-card"><p class="cw-label">Against the bot</p><p class="pd-empty">Bot stats are unavailable.</p></article>`;
  }

  const strengths = ["casual", "steady", "intense"];
  const rows = strengths.map((id) => {
    const entry = bot.winsByIntensity[id] ?? { matches: 0, wins: 0 };
    const pct = entry.matches ? Math.round((entry.wins * 100) / entry.matches) : 0;
    return barRow(difficultyLabel(id), pct, 100, "var(--cw-chart-single)", `${entry.wins} / ${entry.matches}`, `${difficultyLabel(id)} bot: ${entry.wins} wins from ${entry.matches} matches (${pct}%)`);
  });

  return `<article class="pd-card pd-bot">
    <p class="cw-label">${iconSvg("bot")} Against the bot</p>
    <div class="pd-role-numbers">
      ${kpi("Bot wins", `${bot.bot.wins} / ${bot.bot.matches}`, `${bot.bot.winRatePct}%`)}
      ${kpi("Practice runs", String(bot.practice.matches))}
      ${kpi("Time played", clockTextFromMs(bot.playTimeMs, "00:00"))}
    </div>
    <p class="pd-mini-title">Win rate by bot strength (wins / played)</p>
    ${rows.join("")}
    <p class="pd-foot">Fastest delivery ${clockTextFromMs(bot.fastestDeliveryMs)} · ${bot.hurdlesPlaced} hurdles placed</p>
  </article>`;
}

function arsenalCardHtml(profile: PlayerProfileInput, config: GameConfigResponse | null): string {
  const stats = profile.stats ?? {};
  const abilityLabel = new Map(config?.courier.abilities.map((entry) => [entry.type, entry.label]) ?? []);
  const hurdleLabel = new Map(config?.saboteur.hurdles.map((entry) => [entry.type, entry.label]) ?? []);
  const abilities = Object.entries(stats.abilityCounts ?? {});
  const hurdles = Object.entries(stats.hurdleCounts ?? {}).filter(([type, count]) => hurdleLabel.has(type) || count > 0);
  const abilityMax = Math.max(1, ...abilities.map(([, count]) => count));
  const hurdleMax = Math.max(1, ...hurdles.map(([, count]) => count));

  return `<article class="pd-card pd-arsenal">
    <p class="cw-label">${iconSvg("bolt")} Arsenal · online matches</p>
    <div class="pd-arsenal-cols">
      <div>
        <p class="pd-mini-title">Courier abilities used</p>
        ${abilities.length ? abilities.map(([type, count]) => barRow(abilityLabel.get(type) ?? type, count, abilityMax, "var(--cw-chart-courier)")).join("") : '<p class="pd-empty">None yet</p>'}
      </div>
      <div>
        <p class="pd-mini-title">Saboteur hurdles placed</p>
        ${hurdles.length ? hurdles.map(([type, count]) => barRow(hurdleLabel.get(type) ?? type, count, hurdleMax, "var(--cw-chart-saboteur)")).join("") : '<p class="pd-empty">None yet</p>'}
      </div>
    </div>
    <p class="pd-foot">Energy spent as Saboteur: ${stats.totalObstacleEnergySpent ?? 0}</p>
  </article>`;
}

function recentHtml(profile: PlayerProfileInput, limit: number): string {
  const recent = playerSummaryGet(profile).recent.slice(0, limit);

  if (recent.length === 0) {
    return `<article class="pd-card pd-recent"><p class="cw-label">${iconSvg("clock")} Recent matches</p><p class="pd-empty">No finished matches yet. Play one and it shows up here.</p></article>`;
  }

  const rows = recent
    .map((match) => {
      const modeText = match.mode === "online" ? "Online" : match.mode === "practice" ? "Practice" : "Vs bot";
      return `<li class="pd-match pd-match-${esc(match.result)}">
        <span class="pd-match-result">${esc(match.result.charAt(0).toUpperCase())}</span>
        <span class="pd-match-role pd-match-role-${esc(match.role)}">${esc(match.role === "saboteur" ? "Saboteur" : "Courier")}</span>
        <span class="pd-match-main"><strong>vs ${esc(match.opponent || "Opponent")}</strong><small>${esc(endReasonLabel(match.endReason))}</small></span>
        <span class="pd-match-meta">${esc(modeText)} · ${esc(difficultyLabel(match.difficulty))}${match.cityPlan ? ` · ${esc(cityPlanNameGet(match.cityPlan))}` : ""}</span>
        <span class="pd-match-time">${clockTextFromMs(match.matchTimeMs)}</span>
        <span class="pd-match-when">${esc(relativeTime(match.endedAt))}</span>
      </li>`;
    })
    .join("");

  return `<article class="pd-card pd-recent">
    <p class="cw-label">${iconSvg("clock")} Recent matches</p>
    <ul class="pd-match-list">${rows}</ul>
  </article>`;
}

export function profileDashboardHtml(profile: PlayerProfileInput, config: GameConfigResponse | null, options: { compact?: boolean } = {}): string {
  return `<div class="pd${options.compact ? " pd-compact" : ""}">
    ${profileHeroHtml(profile)}
    <div class="pd-grid">
      ${roleCardHtml(profile, "courier", config)}
      ${roleCardHtml(profile, "saboteur", config)}
      ${botCardHtml(profile)}
    </div>
    <div class="pd-grid pd-grid-wide">
      ${recentHtml(profile, options.compact ? 6 : 12)}
      ${arsenalCardHtml(profile, config)}
    </div>
  </div>`;
}
