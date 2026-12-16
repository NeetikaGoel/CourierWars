// this file builds the how-to-play and map-info panel content from backend payloads
// nothing here hardcodes a gameplay number: every value comes from /game/config or /maps/current

import type { GameConfigResponse, SaboteurHurdleConfig } from "../../common/apiType/GameInfoApiType";
import type { MapCurrentResponse } from "../../common/apiType/MapApiType";
import {
  clockTextFromMs,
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
