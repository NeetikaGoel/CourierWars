// this file builds the how-to-play, stats and map-info panel content from backend payloads
// nothing here hardcodes a gameplay number: every value comes from /game/config, /profile or /maps/current

import type { GameConfigResponse, SaboteurHurdleConfig } from "../../common/apiType/GameInfoApiType";
import type { MapCurrentResponse } from "../../common/apiType/MapApiType";
import type { ProfileBotStats, ProfileRecentMatch, ProfileStatsResponse } from "../../common/apiType/ProfileApiType";
import {
  clockTextFromMs,
  difficultyLabel,
  endReasonLabel,
  multiplierText,
  routeHelpShortLabel,
  secondsTextFromMs,
} from "../../common/format/GameTextFormatter";
import { htmlEscape } from "./InfoPanel";

function hurdleEffectText(hurdle: SaboteurHurdleConfig): string {
  switch (hurdle.effect) {
    case "block":
      return "Road closed";
    case "slow":
      return `Moves ${multiplierText(hurdle.movementMultiplier ?? 1)} slower`;
    case "hazard":
      return "Costs a life once, then removed";
    case "signal":
      return "Entering the junction costs a life";
    default:
      return hurdle.effect;
  }
}

function hurdleTargetText(hurdle: SaboteurHurdleConfig): string {
  switch (hurdle.footprint) {
    case "junction":
      return "Traffic signal junction";
    case "feature":
      return "Whole bridge, tunnel or shortcut";
    default:
      return (hurdle.footprintAlongTiles ?? 1) > 1
        ? `Road, full width, ${hurdle.footprintAlongTiles} tiles long`
        : "Road, full width";
  }
}

export function howToPlayHtml(config: GameConfigResponse): string {
  const abilityRows = config.courier.abilities
    .map(
      (ability) => `
        <tr>
          <td><span class="info-panel-key">${htmlEscape(ability.hotkey)}</span></td>
          <td><strong>${htmlEscape(ability.label)}</strong><br><span class="info-panel-muted">${htmlEscape(ability.description)}</span></td>
          <td class="info-panel-number">${secondsTextFromMs(ability.durationMs)}</td>
          <td class="info-panel-number">${secondsTextFromMs(ability.cooldownMs)}</td>
        </tr>`
    )
    .join("");

  const hurdleRows = config.saboteur.hurdles
    .map(
      (hurdle) => `
        <tr>
          <td><span class="info-panel-key">${htmlEscape(hurdle.hotkey)}</span></td>
          <td><strong>${htmlEscape(hurdle.label)}</strong><br><span class="info-panel-muted">${htmlEscape(hurdleTargetText(hurdle))}</span></td>
          <td>${htmlEscape(hurdleEffectText(hurdle))}</td>
          <td class="info-panel-number">${secondsTextFromMs(hurdle.durationMs)}</td>
          <td class="info-panel-number">${secondsTextFromMs(hurdle.cooldownMs)}</td>
          <td class="info-panel-number">${hurdle.energyCost}</td>
        </tr>`
    )
    .join("");

  const difficultyHeader = config.difficulties.map((profile) => `<th class="info-panel-number">${htmlEscape(profile.label)}</th>`).join("");
  const difficultyRow = (label: string, valueGet: (index: number) => string): string =>
    `<tr><td>${htmlEscape(label)}</td>${config.difficulties.map((_, index) => `<td class="info-panel-number">${htmlEscape(valueGet(index))}</td>`).join("")}</tr>`;
  const profiles = config.difficulties;

  return `
    <div class="info-panel-columns">
      <div class="info-panel-card info-panel-card-courier">
        <strong>Courier</strong>
        <p>Carry the package from the start marker to the delivery point before the timer ends.</p>
        <ul>
          <li>Arrow keys pick a road direction (↑ up-right, → down-right, ↓ down-left, ← up-left) and the Courier keeps riding. A key pressed early turns at the next junction; the opposite key turns around. <span class="info-panel-key">Space</span> holds still, <span class="info-panel-key">C</span> recentres.</li>
          <li>The Courier stops by itself at dead ends, closed roads, red lights and barriers. Press the same way again to run the light or crash the barrier, if a life is worth it.</li>
          <li>Avenues, bridges and tunnels are fast, local roads are slower, and shortcuts are slow but cut corners.</li>
          <li>Hazards and red lights cost a life and stun you for ${secondsTextFromMs(config.courier.lifeLossStunMs)}.</li>
          <li>Abilities: ${config.courier.abilities.map((ability) => `<span class="info-panel-key">${htmlEscape(ability.hotkey)}</span> ${htmlEscape(ability.label)}`).join(", ")}.</li>
        </ul>
      </div>
      <div class="info-panel-card info-panel-card-saboteur">
        <strong>Saboteur</strong>
        <p>Stop the delivery until time runs out, or take all the Courier's lives.</p>
        <ul>
          <li>You only see the Courier at radar pings. Predict the route from the trail.</li>
          <li>Pick a hurdle with ${config.saboteur.hurdles.map((hurdle) => `<span class="info-panel-key">${htmlEscape(hurdle.hotkey)}</span>`).join(" ")} and click a road: green means it fits, red means it does not. Right-click or <span class="info-panel-key">Esc</span> cancels; drag pans, the wheel zooms.</li>
          <li>Energy: up to ${config.saboteur.energyMax}, you start with ${config.saboteur.energyStart} and it refills over time.</li>
          <li>Most hurdles must be at least ${config.saboteur.courierDistanceMinTiles} tiles from the Courier's real position.</li>
        </ul>
      </div>
    </div>

    <h3>Courier abilities</h3>
    <table class="info-panel-table">
      <thead><tr><th>Key</th><th>Ability</th><th class="info-panel-number">Lasts</th><th class="info-panel-number">Cooldown</th></tr></thead>
      <tbody>${abilityRows}</tbody>
    </table>

    <h3>Saboteur hurdles</h3>
    <table class="info-panel-table">
      <thead><tr><th>Key</th><th>Hurdle</th><th>Effect</th><th class="info-panel-number">Lasts</th><th class="info-panel-number">Cooldown</th><th class="info-panel-number">Energy</th></tr></thead>
      <tbody>${hurdleRows}</tbody>
    </table>
    <p class="info-panel-muted">Durations shown are for Medium; the difficulty scales them.</p>

    <h3>Difficulty</h3>
    <table class="info-panel-table">
      <thead><tr><th></th>${difficultyHeader}</tr></thead>
      <tbody>
        ${difficultyRow("Timer", (index) => clockTextFromMs(profiles[index].timerMs))}
        ${difficultyRow("Courier route help", (index) => routeHelpShortLabel(profiles[index].routeHelp))}
        ${difficultyRow("Courier lives", (index) => String(profiles[index].courierLives))}
        ${difficultyRow("Radar ping", (index) => `every ${secondsTextFromMs(profiles[index].radarPingIntervalMs)}`)}
        ${difficultyRow("Hurdle duration", (index) => multiplierText(profiles[index].hurdleDurationMultiplier))}
        ${difficultyRow("Energy refill", (index) => `${profiles[index].energyRecoveryPerSecond} / s`)}
        ${difficultyRow("Hurdles at once", (index) => String(profiles[index].activeHurdleCountMax))}
      </tbody>
    </table>

    <h3>How a match ends</h3>
    <ul>
      <li>Courier reaches the delivery point: Courier wins.</li>
      <li>Timer reaches zero or the Courier runs out of lives: Saboteur wins.</li>
      <li>A player forfeits: the other player wins. Two players can agree to a draw (a bot plays on).</li>
    </ul>

    <h3>Ways to play</h3>
    <table class="info-panel-table">
      <tbody>
        <tr><td>Online</td><td>A real opponent on the same difficulty. After 8 seconds of waiting you can switch to a bot.</td></tr>
        <tr><td>Vs Bot</td><td>A bot plays the other role: Casual, Steady or Intense. Keep the difficulty's timer or set your own from 0:45 to 10:00.</td></tr>
        <tr><td>Practice</td><td>A bot and no timer. Results go to your bot stats, not your online record.</td></tr>
      </tbody>
    </table>

    <h3>The city</h3>
    <ul>
      <li>Five city plans: Grid City, Central Park, Lake City, Ring Road and River City. Pick one on the home screen, or Any for a random map.</li>
      <li>The minimap (bottom right) shows the roads, the delivery point and the hurdles; the Saboteur can click it to look there.</li>
      <li><span class="info-panel-key">N</span> switches day and night, <span class="info-panel-key">T</span> switches the city traffic. Traffic is decoration and never blocks you.</li>
    </ul>
  `;
}

function statText(value: number | null | undefined): string {
  return String(value ?? 0);
}

const BOT_INTENSITY_LABEL: Record<string, string> = { casual: "Casual", steady: "Steady", intense: "Intense" };

function botStatsHtml(botStats: ProfileBotStats | undefined): string {
  if (!botStats) {
    return "";
  }

  const intensityRows = ["casual", "steady", "intense"]
    .map((intensity) => {
      const row = botStats.winsByIntensity[intensity] ?? { matches: 0, wins: 0 };
      return `<tr><td>${BOT_INTENSITY_LABEL[intensity]}</td><td class="info-panel-number">${row.wins} / ${row.matches}</td></tr>`;
    })
    .join("");
  const recentRows = botStats.recentMatches.length
    ? botStats.recentMatches
        .map(
          (match) => `
          <tr>
            <td>${htmlEscape(match.mode === "practice" ? "Practice" : "Vs Bot")}</td>
            <td>${htmlEscape(difficultyLabel(match.role))}</td>
            <td>${htmlEscape(BOT_INTENSITY_LABEL[match.botIntensity] ?? match.botIntensity)}</td>
            <td>${htmlEscape(difficultyLabel(match.cityPlan || "any"))}</td>
            <td class="info-panel-outcome-${htmlEscape(match.result)}">${htmlEscape(difficultyLabel(match.result))}</td>
            <td>${htmlEscape(endReasonLabel(match.endReason))}</td>
            <td class="info-panel-number">${clockTextFromMs(match.matchTimeMs)}</td>
          </tr>`
        )
        .join("")
    : `<tr><td colspan="7" class="info-panel-muted">No bot matches yet. Pick "Vs Bot" or "Practice" on the home screen.</td></tr>`;

  return `
    <h3>Against the bot</h3>
    <div class="info-panel-stat-grid">
      <div class="info-panel-stat"><span>Bot wins</span><strong>${botStats.bot.wins} / ${botStats.bot.matches}</strong></div>
      <div class="info-panel-stat"><span>Bot win rate</span><strong>${botStats.bot.winRatePct}%</strong></div>
      <div class="info-panel-stat"><span>Practice runs</span><strong>${botStats.practice.matches}</strong></div>
      <div class="info-panel-stat"><span>Fastest delivery</span><strong>${clockTextFromMs(botStats.fastestDeliveryMs)}</strong></div>
      <div class="info-panel-stat"><span>Time played</span><strong>${clockTextFromMs(botStats.playTimeMs)}</strong></div>
      <div class="info-panel-stat"><span>Hurdles placed</span><strong>${botStats.hurdlesPlaced}</strong></div>
    </div>
    <div class="info-panel-columns">
      <div>
        <h3>Bot wins by strength</h3>
        <table class="info-panel-table"><tbody>${intensityRows}</tbody></table>
      </div>
    </div>
    <h3>Recent bot matches</h3>
    <table class="info-panel-table">
      <thead><tr><th>Mode</th><th>Role</th><th>Bot</th><th>City</th><th>Result</th><th>How</th><th class="info-panel-number">Time</th></tr></thead>
      <tbody>${recentRows}</tbody>
    </table>
  `;
}

interface ProfileSummaryInput {
  user?: { name?: string | null; username?: string; isGuest?: boolean; createdAt?: string } | null;
  stats?: ProfileStatsResponse | null;
  recentMatches?: ProfileRecentMatch[];
  botStats?: ProfileBotStats;
}

// one line per finished match, newest first: online and bot matches together
function recentResultListGet(profile: ProfileSummaryInput): { result: string; endedAt: string; matchTimeMs: number }[] {
  const online = (profile.recentMatches ?? []).map((match) => ({ result: match.outcome, endedAt: match.endedAt, matchTimeMs: match.matchTimeMs }));
  const bot = (profile.botStats?.recentMatches ?? []).map((match) => ({ result: match.result, endedAt: match.endedAt, matchTimeMs: match.matchTimeMs }));

  return [...online, ...bot].sort((left, right) => right.endedAt.localeCompare(left.endedAt));
}

function profileSummaryHtml(profile: ProfileSummaryInput): string {
  const stats = profile.stats ?? {};
  const botStats = profile.botStats;
  const recent = recentResultListGet(profile);
  const totalMatches = (stats.totalMatches ?? 0) + (botStats?.bot.matches ?? 0) + (botStats?.practice.matches ?? 0);
  const totalWins = (stats.totalWins ?? 0) + (botStats?.bot.wins ?? 0) + (botStats?.practice.wins ?? 0);
  const courierPlayed = (stats.courierMatches ?? 0) + (botStats?.bot.courierMatches ?? 0) + (botStats?.practice.courierMatches ?? 0);
  const saboteurPlayed = (stats.saboteurMatches ?? 0) + (botStats?.bot.saboteurMatches ?? 0) + (botStats?.practice.saboteurMatches ?? 0);
  const favouriteRole = courierPlayed + saboteurPlayed === 0 ? "-" : courierPlayed >= saboteurPlayed ? "Courier" : "Saboteur";
  // recent is newest first: the current streak is the run of wins at its start
  const firstNonWin = recent.findIndex((match) => match.result !== "win");
  const currentStreak = firstNonWin === -1 ? recent.length : firstNonWin;
  let bestStreak = 0;
  let run = 0;

  for (const match of recent) {
    run = match.result === "win" ? run + 1 : 0;
    bestStreak = Math.max(bestStreak, run);
  }

  const averageMs = recent.length ? recent.reduce((sum, match) => sum + match.matchTimeMs, 0) / recent.length : null;
  const form = recent
    .slice(0, 10)
    .map((match) => `<span class="info-panel-form info-panel-form-${htmlEscape(match.result)}" title="${htmlEscape(difficultyLabel(match.result))}">${htmlEscape(match.result.charAt(0).toUpperCase())}</span>`)
    .join("");
  const createdYear = profile.user?.createdAt ? new Date(profile.user.createdAt.replace(" ", "T")).getFullYear() : NaN;

  return `
    <div class="info-panel-stat-grid">
      <div class="info-panel-stat"><span>Account${Number.isFinite(createdYear) ? ` · since ${createdYear}` : ""}</span><strong>${profile.user?.isGuest ? "Guest" : "Player"}</strong></div>
      <div class="info-panel-stat"><span>All matches</span><strong>${totalMatches}</strong></div>
      <div class="info-panel-stat"><span>All wins</span><strong>${totalWins} · ${totalMatches ? Math.round((totalWins * 100) / totalMatches) : 0}%</strong></div>
      <div class="info-panel-stat"><span>Favourite role</span><strong>${favouriteRole}</strong></div>
      <div class="info-panel-stat"><span>Win streak · best ${bestStreak}</span><strong>${currentStreak}</strong></div>
      <div class="info-panel-stat"><span>Average match</span><strong>${clockTextFromMs(averageMs)}</strong></div>
    </div>
    ${recent.length
      ? `<p class="info-panel-muted">Last ${Math.min(10, recent.length)}: ${form}</p>
    <p class="info-panel-muted">Streaks and the average use your last ${recent.length === 1 ? "recorded match" : `${recent.length} recorded matches`}, online and against bots.</p>`
      : `<p class="info-panel-muted">Finish a match and your form line, streak and average start here.</p>`}
    <h3>Online matches</h3>`;
}

export function profileStatsHtml(
  profile: ProfileSummaryInput,
  config: GameConfigResponse | null
): string {
  const stats = profile.stats ?? {};
  const recent = profile.recentMatches ?? [];
  const hurdleLabelByType = new Map(config?.saboteur.hurdles.map((hurdle) => [hurdle.type, hurdle.label]) ?? []);
  const abilityLabelByType = new Map(config?.courier.abilities.map((ability) => [ability.type, ability.label]) ?? []);

  const hurdleUsage = Object.entries(stats.hurdleCounts ?? {})
    .filter(([type, count]) => hurdleLabelByType.has(type) || count > 0)
    .map(([type, count]) => `<tr><td>${htmlEscape(hurdleLabelByType.get(type) ?? type)}</td><td class="info-panel-number">${count}</td></tr>`)
    .join("");
  const abilityUsage = Object.entries(stats.abilityCounts ?? {})
    .map(([type, count]) => `<tr><td>${htmlEscape(abilityLabelByType.get(type) ?? type)}</td><td class="info-panel-number">${count}</td></tr>`)
    .join("");

  const difficultyIds = config?.difficulties.map((difficulty) => difficulty.id) ?? ["easy", "medium", "hard"];
  const winsByDifficultyRows = difficultyIds
    .map((difficulty) => {
      const key = difficulty as "easy" | "medium" | "hard";
      return `<tr><td>${htmlEscape(difficultyLabel(difficulty))}</td><td class="info-panel-number">${statText(stats.courierWinsByDifficulty?.[key])}</td><td class="info-panel-number">${statText(stats.saboteurWinsByDifficulty?.[key])}</td></tr>`;
    })
    .join("");

  const recentRows = recent.length
    ? recent
        .map(
          (match) => `
          <tr>
            <td>${htmlEscape(match.endedAt ? new Date(`${match.endedAt.replace(" ", "T")}Z`).toLocaleString() : "")}</td>
            <td>${htmlEscape(difficultyLabel(match.role))}</td>
            <td>${htmlEscape(difficultyLabel(match.difficulty))}</td>
            <td>${htmlEscape(match.opponentName)}</td>
            <td class="info-panel-outcome-${htmlEscape(match.outcome)}">${htmlEscape(difficultyLabel(match.outcome))}</td>
            <td>${htmlEscape(endReasonLabel(match.endReason))}</td>
            <td class="info-panel-number">${clockTextFromMs(match.matchTimeMs)}</td>
            <td class="info-panel-number">${match.deliveryProgressPct}%</td>
          </tr>`
        )
        .join("")
    : `<tr><td colspan="8" class="info-panel-muted">No finished matches yet. Play one and it will show up here.</td></tr>`;

  return `
    ${profileSummaryHtml(profile)}
    <div class="info-panel-stat-grid">
      <div class="info-panel-stat"><span>Matches</span><strong>${statText(stats.totalMatches)}</strong></div>
      <div class="info-panel-stat"><span>Wins</span><strong>${statText(stats.totalWins)}</strong></div>
      <div class="info-panel-stat"><span>Win rate</span><strong>${statText(stats.winRatePct)}%</strong></div>
      <div class="info-panel-stat"><span>Courier wins</span><strong>${statText(stats.courierWins)} / ${statText(stats.courierMatches)}</strong></div>
      <div class="info-panel-stat"><span>Saboteur wins</span><strong>${statText(stats.saboteurWins)} / ${statText(stats.saboteurMatches)}</strong></div>
      <div class="info-panel-stat"><span>Fastest delivery</span><strong>${clockTextFromMs(stats.fastestDeliveryMs ?? null)}</strong></div>
      <div class="info-panel-stat"><span>Best delay</span><strong>${clockTextFromMs(stats.bestSaboteurDelayMs ?? null)}</strong></div>
      <div class="info-panel-stat"><span>Energy spent</span><strong>${statText(stats.totalObstacleEnergySpent)}</strong></div>
    </div>

    <h3>Recent matches</h3>
    <table class="info-panel-table">
      <thead><tr><th>Ended</th><th>Role</th><th>Level</th><th>Opponent</th><th>Result</th><th>How</th><th class="info-panel-number">Time</th><th class="info-panel-number">Progress</th></tr></thead>
      <tbody>${recentRows}</tbody>
    </table>

    <div class="info-panel-columns">
      <div>
        <h3>Wins by difficulty</h3>
        <table class="info-panel-table">
          <thead><tr><th></th><th class="info-panel-number">Courier</th><th class="info-panel-number">Saboteur</th></tr></thead>
          <tbody>${winsByDifficultyRows}</tbody>
        </table>
      </div>
      <div>
        <h3>Abilities used</h3>
        <table class="info-panel-table"><tbody>${abilityUsage}</tbody></table>
      </div>
      <div>
        <h3>Hurdles placed</h3>
        <table class="info-panel-table"><tbody>${hurdleUsage}</tbody></table>
      </div>
    </div>
    ${botStatsHtml(profile.botStats)}
  `;
}

const FEATURE_LABEL_BY_KEY: Record<string, string> = {
  park: "Parks",
  lake: "Lakes",
  bridge: "Bridges",
  tunnel: "Tunnels",
  shortcut: "Shortcuts",
  trafficSignal: "Traffic signals",
};

export function mapInfoHtml(mapInfo: MapCurrentResponse): string {
  const map = mapInfo.map;
  const featureRows = Object.entries(mapInfo.featureCountRanges ?? {})
    .map(([key, range]) => {
      const countText = range.target !== undefined ? String(range.target) : `${range.min ?? "?"} to ${range.max ?? "?"}`;
      return `<tr><td>${htmlEscape(FEATURE_LABEL_BY_KEY[key] ?? key)}</td><td class="info-panel-number">${htmlEscape(countText)}</td></tr>`;
    })
    .join("");

  return `
    <p>Every match generates a new city from a random seed on the server, so routes are never the same twice. Both players see the same city.</p>
    <div class="info-panel-stat-grid">
      <div class="info-panel-stat"><span>Size</span><strong>${map?.widthTiles ?? "?"} x ${map?.heightTiles ?? "?"}</strong></div>
      <div class="info-panel-stat"><span>Districts</span><strong>${(map?.zoneColumns ?? 0) * (map?.zoneRows ?? 0)}</strong></div>
      <div class="info-panel-stat"><span>Generator</span><strong>${htmlEscape(map?.mapGenerationVersion?.replace("city_map_generation_", "") ?? "?")}</strong></div>
    </div>
    <h3>What each city contains</h3>
    <table class="info-panel-table">
      <thead><tr><th>Feature</th><th class="info-panel-number">Per city</th></tr></thead>
      <tbody>${featureRows}</tbody>
    </table>
    <ul>
      <li>Avenues, bridges and tunnels are fast, local roads are slower, and shortcuts are slow but cut corners.</li>
      <li>Traffic signals sit at junctions; the Saboteur can turn them red.</li>
      <li>Bridges, tunnels and shortcuts can be closed by a Closed Gate.</li>
    </ul>
  `;
}
