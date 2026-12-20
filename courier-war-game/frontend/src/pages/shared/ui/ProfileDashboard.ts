import "./ProfileDashboard.css";
import type { GameConfigResponse } from "../../../common/apiType/GameInfoApiType";
import { clockTextFromMs, difficultyLabel, endReasonLabel } from "../../../common/format/GameTextFormatter";
import { htmlEscape } from "../InfoPanel";
import { guestCtaHtml } from "./AppHeader";
import { cityPlanNameGet } from "./CityPreview";
import { emblemSvg } from "./Emblems";
import { iconSvg } from "./Icons";
import { playerSummaryGet, type PlayerProfileInput } from "./PlayerProgress";

// The player's record on one fitted screen, read at a glance: a hero card (crest in an XP ring,
// name, rank, four medallion numbers and the last five results) over four cards: Courier and
// Saboteur (a big win-rate ring, wins per difficulty as three pillars, the arsenal as icon tiles),
// the bot record (one ring per bot strength) and recent matches. Used by the Profile page and,
// compact (no recent column), by the stats overlay on the waiting screen. Marks use the validated
// role pair; every number is also written out and named in a tooltip.

const esc = htmlEscape;

export const ABILITY_ICON_BY_TYPE: Record<string, string> = { speedBoost: "bolt", shield: "shield", revealRoute: "eye" };
export const HURDLE_ICON_BY_EFFECT: Record<string, string> = { block: "block", slow: "jam", hazard: "barrier", signal: "light", misdirect: "gate" };

function ringGauge(percent: number, label: string, colour: string, size: number, caption = ""): string {
  const stroke = size > 90 ? 10 : 7;
  const radius = (size - stroke) / 2 - 2;
  const centre = size / 2;
  const length = 2 * Math.PI * radius;
  const filled = (Math.max(0, Math.min(100, percent)) / 100) * length;

  return `<svg class="pd-ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(label)}: ${percent}%">
    <circle cx="${centre}" cy="${centre}" r="${radius}" fill="none" stroke="var(--cw-chart-track)" stroke-width="${stroke}"/>
    ${filled > 0 ? `<circle cx="${centre}" cy="${centre}" r="${radius}" fill="none" stroke="${colour}" stroke-width="${stroke}" stroke-linecap="round"
      stroke-dasharray="${filled.toFixed(1)} ${length.toFixed(1)}" transform="rotate(-90 ${centre} ${centre})"/>` : ""}
    <text x="${centre}" y="${centre + (caption ? 2 : size * 0.1)}" text-anchor="middle" class="pd-ring-value" font-size="${Math.round(size * 0.27)}">${percent}%</text>
    ${caption ? `<text x="${centre}" y="${centre + size * 0.2}" text-anchor="middle" class="pd-ring-caption">${esc(caption)}</text>` : ""}
  </svg>`;
}

function medal(icon: string, value: string, label: string, extra = ""): string {
  return `<div class="pd-kpi" title="${esc(label)}: ${esc(value)}">${iconSvg(icon)}<strong>${esc(value)}</strong><span>${esc(label)}</span>${extra}</div>`;
}

function relativeTime(value: string): string {
  const time = new Date(value.replace(" ", "T")).getTime();

  if (!Number.isFinite(time)) return "";

  const minutes = Math.round((Date.now() - time) / 60000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

// long names get a smaller size so the whole name stays visible
function nameSizeClass(name: string): string {
  return name.length > 18 ? " pd-name-long" : name.length > 12 ? " pd-name-mid" : "";
}

function formPips(results: string[]): string {
  const pips = results.map((result) => `<i class="pd-pip pd-pip-${esc(result)}" title="${esc(result === "win" ? "Won" : result === "loss" ? "Lost" : "Draw")}">${esc(result.charAt(0).toUpperCase())}</i>`);

  while (pips.length < 5) pips.push('<i class="pd-pip pd-pip-empty" aria-hidden="true"></i>');

  return pips.join("");
}

export function profileHeroHtml(profile: PlayerProfileInput, action = ""): string {
  const summary = playerSummaryGet(profile);
  const levelPct = Math.round((summary.levelXp * 100) / summary.levelSpan);
  const favourite = summary.favouriteRole ?? "any";

  return `<section class="pd-hero pd-hero-${favourite}">
    <div class="pd-medal" style="--pd-level:${levelPct}" title="Level ${summary.level}: ${summary.levelXp} of ${summary.levelSpan} XP">
      ${emblemSvg(favourite, 78)}
      <b>${summary.level}</b>
    </div>
    <div class="pd-id">
      <p class="pd-id-tag">${summary.isGuest ? "Guest" : "Player"}${summary.memberSinceYear ? ` · since ${summary.memberSinceYear}` : ""}</p>
      <h1 class="pd-name${nameSizeClass(summary.name)}" title="${esc(summary.name)}">${esc(summary.name)}</h1>
      <div class="pd-id-row">
        <span class="pd-rank">${iconSvg("crown")}${esc(summary.rank)}</span>
        <span class="pd-xp" title="${summary.levelXp} / ${summary.levelSpan} XP to the next level"><span style="width:${levelPct}%"></span></span>
        <small>${summary.levelXp}/${summary.levelSpan} XP</small>
      </div>
      ${summary.isGuest ? guestCtaHtml("panel", "Keep this record") : ""}
    </div>
    <div class="pd-kpis">
      ${medal("play", String(summary.totalMatches), "Matches")}
      ${medal("trophy", String(summary.totalWins), "Wins")}
      <div class="pd-kpi pd-kpi-ring" title="Win rate: ${summary.winRatePct}%">${ringGauge(summary.winRatePct, "Win rate", "var(--cw-gold)", 78)}<span>Win rate</span></div>
      ${medal("bolt", String(summary.currentStreak), "Streak", `<em>best ${summary.bestStreak}</em>`)}
    </div>
    <div class="pd-form" title="Last five matches, newest first">
      <span>Form</span>
      <div>${formPips(summary.recent.slice(0, 5).map((match) => match.result))}</div>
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
  const name = isCourier ? "Courier" : "Saboteur";
  const matches = isCourier ? summary.courierMatches : summary.saboteurMatches;
  const wins = isCourier ? summary.courierWins : summary.saboteurWins;
  const rate = matches ? Math.round((wins * 100) / matches) : 0;
  const byDifficulty = (isCourier ? stats.courierWinsByDifficulty : stats.saboteurWinsByDifficulty) ?? {};
  const difficultyIds = config?.difficulties.map((entry) => entry.id) ?? ["easy", "medium", "hard"];
  const counts = difficultyIds.map((id) => byDifficulty[id as "easy" | "medium" | "hard"] ?? 0);
  const countMax = Math.max(1, ...counts);
  const colour = isCourier ? "var(--cw-chart-courier)" : "var(--cw-chart-saboteur)";
  const record = isCourier
    ? { label: "Fastest delivery", value: clockTextFromMs(fastestOf(stats.fastestDeliveryMs, profile.botStats?.fastestDeliveryMs)) }
    : { label: "Best delay", value: clockTextFromMs(stats.bestSaboteurDelayMs ?? null) };

  // the role's arsenal: abilities for the Courier, hurdles for the Saboteur (online matches)
  const entries = new Map<string, { label: string; icon: string }>(
    isCourier
      ? (config?.courier.abilities.map((entry) => [entry.type, { label: entry.label, icon: ABILITY_ICON_BY_TYPE[entry.type] ?? "spark" }]) ?? [])
      : (config?.saboteur.hurdles.map((entry) => [entry.type, { label: entry.label, icon: HURDLE_ICON_BY_EFFECT[entry.effect] ?? "barrier" }]) ?? [])
  );
  const used = isCourier ? (stats.abilityCounts ?? {}) : (stats.hurdleCounts ?? {});
  // retired types only show when they were actually used
  const arsenal = [...new Set([...entries.keys(), ...Object.keys(used).filter((type) => (used[type] ?? 0) > 0)])];
  const arsenalMax = Math.max(0, ...arsenal.map((type) => used[type] ?? 0));
  const pillars = difficultyIds
    .map((id, index) => {
      const height = Math.round((counts[index] * 100) / countMax);
      return `<div class="pd-pillar" title="${esc(difficultyLabel(id))}: ${counts[index]} online wins"><b>${counts[index]}</b><span><i style="height:${counts[index] ? Math.max(8, height) : 0}%;background:${colour}"></i></span><small>${esc(difficultyLabel(id).charAt(0))}</small></div>`;
    })
    .join("");
  const tiles = arsenal
    .map((type) => {
      const entry = entries.get(type) ?? { label: type, icon: isCourier ? "spark" : "barrier" };
      const count = used[type] ?? 0;
      return `<div class="pd-tool${count > 0 && count === arsenalMax ? " is-top" : ""}" title="${esc(entry.label)}: ${count}">${iconSvg(entry.icon)}<b>${count}</b><small>${esc(entry.label)}</small></div>`;
    })
    .join("");

  return `<article class="pd-card pd-role pd-role-${role}">
    <header>
      ${emblemSvg(role, 46)}
      <div><h2>${name}</h2><small><b>${wins}</b> W · <b>${matches - wins}</b> L</small></div>
      <span class="pd-chip" title="${esc(record.label)}">${iconSvg(isCourier ? "timer" : "hourglass")}${esc(record.value)}</span>
    </header>
    <div class="pd-role-body">
      ${ringGauge(rate, `${name} win rate`, colour, 150, "WIN RATE")}
      <div class="pd-pillars" aria-label="Online wins by difficulty">${pillars}</div>
    </div>
    <div class="pd-tools pd-tools-${arsenal.length > 3 ? "many" : "few"}" aria-label="${isCourier ? "Abilities used" : "Hurdles placed"}">${tiles || '<p class="pd-empty">None yet</p>'}</div>
  </article>`;
}

function botCardHtml(profile: PlayerProfileInput): string {
  const bot = profile.botStats;

  if (!bot) {
    return `<article class="pd-card pd-bot"><header><span class="pd-bot-icon">${iconSvg("bot")}</span><div><h2>Vs Bot</h2><small>Unavailable</small></div></header></article>`;
  }

  const medals = ["casual", "steady", "intense"]
    .map((id, index) => {
      const entry = bot.winsByIntensity[id] ?? { matches: 0, wins: 0 };
      const pct = entry.matches ? Math.round((entry.wins * 100) / entry.matches) : 0;
      return `<div class="pd-bot-medal" title="${esc(difficultyLabel(id))} bot: ${entry.wins} wins from ${entry.matches} matches">
        ${ringGauge(pct, `${difficultyLabel(id)} bot win rate`, "var(--cw-chart-single)", 64)}
        <strong>${esc(difficultyLabel(id))}</strong><small>${"◆".repeat(index + 1)} · ${entry.wins}/${entry.matches}</small>
      </div>`;
    })
    .join("");

  return `<article class="pd-card pd-bot">
    <header>
      <span class="pd-bot-icon">${iconSvg("bot")}</span>
      <div><h2>Vs Bot</h2><small><b>${bot.bot.wins}</b> W · <b>${bot.bot.matches - bot.bot.wins}</b> L</small></div>
      <span class="pd-chip" title="Time played against bots">${iconSvg("clock")}${clockTextFromMs(bot.playTimeMs, "00:00")}</span>
    </header>
    <div class="pd-bot-medals">${medals}</div>
    <div class="pd-bot-foot">
      <div title="Practice matches">${iconSvg("target")}<b>${bot.practice.matches}</b><small>Practice</small></div>
      <div title="Hurdles placed against bots">${iconSvg("barrier")}<b>${bot.hurdlesPlaced}</b><small>Hurdles</small></div>
      <div title="Fastest delivery against a bot">${iconSvg("timer")}<b>${clockTextFromMs(bot.fastestDeliveryMs)}</b><small>Fastest</small></div>
    </div>
  </article>`;
}

function recentHtml(profile: PlayerProfileInput, limit: number): string {
  const recent = playerSummaryGet(profile).recent.slice(0, limit);
  const rows = recent
    .map((match) => {
      const modeText = match.mode === "online" ? "Online" : match.mode === "practice" ? "Practice" : "Bot";
      const meta = [modeText, match.cityPlan ? cityPlanNameGet(match.cityPlan) : difficultyLabel(match.difficulty)].filter(Boolean).join(" · ");
      const resultText = match.result === "win" ? "Won" : match.result === "loss" ? "Lost" : "Draw";
      return `<li class="pd-match pd-match-${esc(match.result)}" title="${esc(resultText)} · ${esc(endReasonLabel(match.endReason))} · ${clockTextFromMs(match.matchTimeMs)}">
        <span class="pd-match-crest">${emblemSvg(match.role === "saboteur" ? "saboteur" : "courier", 30)}</span>
        <span class="pd-match-main"><strong>${esc(match.opponent || "Opponent")}</strong><small>${esc(meta)}</small></span>
        <span class="pd-match-end"><b>${esc(resultText)}</b><small>${esc(relativeTime(match.endedAt))}</small></span>
      </li>`;
    })
    .join("");

  return `<article class="pd-card pd-recent">
    <header><span class="pd-bot-icon">${iconSvg("clock")}</span><div><h2>Recent</h2><small>Last ${recent.length || "matches"}</small></div></header>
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
      ${options.compact ? "" : recentHtml(profile, 7)}
    </div>
  </div>`;
}
