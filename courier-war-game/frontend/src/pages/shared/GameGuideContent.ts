// this file builds the how-to-play and map-info panel content from backend payloads
// nothing here hardcodes a gameplay number: every value comes from /game/config or /maps/current

import type { GameConfigResponse, SaboteurHurdleConfig } from "../../common/apiType/GameInfoApiType";
import type { MapCurrentResponse } from "../../common/apiType/MapApiType";
import { clockTextFromMs, multiplierText, secondsTextFromMs } from "../../common/format/GameTextFormatter";
import { htmlEscape } from "./InfoPanel";
import { emblemSvg } from "./ui/Emblems";
import { iconSvg } from "./ui/Icons";
import { tutorialPlayerHtml } from "./ui/TutorialPlayer";

function hurdleEffectText(hurdle: SaboteurHurdleConfig): string {
  switch (hurdle.effect) {
    case "block":
      return "Closes the road";
    case "slow":
      return `${multiplierText(hurdle.movementMultiplier ?? 1)} slower`;
    case "hazard":
      return "Costs a life";
    case "signal":
      return "Red light: a life";
    case "misdirect":
      return "Sends them astray";
    default:
      return hurdle.effect;
  }
}

const ABILITY_ICON: Record<string, string> = { speedBoost: "bolt", shield: "shield", revealRoute: "eye" };
const HURDLE_ICON: Record<string, string> = { block: "block", slow: "jam", hazard: "barrier", signal: "light", misdirect: "gate" };
const ROUTE_HELP_TEXT: Record<string, string> = { safestRoute: "Safest", shortestRoute: "Shortest", none: "None" };

// How To Play: the animated tutorial on the left, the two roles as icon cards on the right and
// the difficulty strip below. Every number comes from /game/config; AppHeader mounts the player.
export function howToPlayHtml(config: GameConfigResponse): string {
  const abilities = config.courier.abilities
    .map(
      (ability) => `
        <div class="htp-move" title="${htmlEscape(ability.description)}">
          <kbd>${htmlEscape(ability.hotkey.toUpperCase())}</kbd>${iconSvg(ABILITY_ICON[ability.type] ?? "spark")}
          <b>${htmlEscape(ability.label)}</b>
          <small>${secondsTextFromMs(ability.durationMs)} · every ${secondsTextFromMs(ability.cooldownMs)}</small>
        </div>`
    )
    .join("");
  const hurdles = config.saboteur.hurdles
    .filter((hurdle) => !config.saboteur.disabledHurdleTypes.includes(hurdle.type))
    .map(
      (hurdle) => `
        <div class="htp-move" title="${htmlEscape(hurdle.description)}">
          <kbd>${htmlEscape(hurdle.hotkey)}</kbd>${iconSvg(HURDLE_ICON[hurdle.effect] ?? "block")}
          <b>${htmlEscape(hurdle.label)}</b>
          <small>${htmlEscape(hurdleEffectText(hurdle))} · ${hurdle.energyCost} energy</small>
        </div>`
    )
    .join("");
  const difficulties = config.difficulties
    .map(
      (profile) => `
        <div class="htp-diff">
          <b>${htmlEscape(profile.label)}</b>
          <span title="Time limit">${iconSvg("timer")}${clockTextFromMs(profile.timerMs)}</span>
          <span title="Lives">${iconSvg("heart")}${profile.courierLives}</span>
          <span title="Route help">${iconSvg("route")}${htmlEscape(ROUTE_HELP_TEXT[profile.routeHelp] ?? profile.routeHelp)}</span>
          <span title="Radar ping">${iconSvg("radar")}${secondsTextFromMs(profile.radarPingIntervalMs)}</span>
        </div>`
    )
    .join("");

  return `
    <div class="htp">
      ${tutorialPlayerHtml()}
      <div class="htp-roles">
        <section class="htp-role htp-role-courier">
          <header>${emblemSvg("courier", 40)}<div><b>Courier</b><span>Deliver before time runs out · arrows steer</span></div></header>
          <div class="htp-moves">${abilities}</div>
        </section>
        <section class="htp-role htp-role-saboteur">
          <header>${emblemSvg("saboteur", 40)}<div><b>Saboteur</b><span>Energy ${config.saboteur.energyStart} of ${config.saboteur.energyMax} · click a road</span></div></header>
          <div class="htp-moves">${hurdles}</div>
        </section>
      </div>
    </div>
    <div class="htp-diffs">${difficulties}</div>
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
