// the Settings and Features panels behind the nav buttons on the home, waiting and loading screens
import { cityDisplaySettingsGet, cityDisplaySettingsSave } from "../../game/city/CityMatchGameController";
import { infoNoticeShow, infoPanelOpen } from "./InfoPanel";
import { CITY_PLANS, cityPreviewSvg } from "./ui/CityPreview";
import { emblemSvg } from "./ui/Emblems";
import { iconSvg } from "./ui/Icons";

const REDUCED_MOTION_KEY = "courierWar.reducedMotion";
const SAVED_KEYS = ["courierWar.display", "courierWar.homeSetup", REDUCED_MOTION_KEY];

// a body class the pages' CSS can use to stop decorative animation
export function reducedMotionApply(): void {
  let reduced = false;

  try {
    reduced = window.localStorage.getItem(REDUCED_MOTION_KEY) === "1";
  } catch {
    reduced = false;
  }

  document.body.classList.toggle("cw-reduced-motion", reduced);
}

function toggleRowHtml(key: string, icon: string, label: string, help: string, on: boolean): string {
  return `
    <button type="button" class="settings-toggle" data-settings-toggle="${key}" aria-pressed="${on}">
      <span class="settings-toggle-icon" aria-hidden="true">${iconSvg(icon)}</span>
      <span class="settings-toggle-copy"><strong>${label}</strong><small>${help}</small></span>
      <span class="settings-toggle-switch" aria-hidden="true"><i></i></span>
    </button>`;
}

// one key cap with the action's icon and a one-word label under it
const keyIcon = (key: string, icon: string, label: string, wide = false): string =>
  `<span class="set-keycap${wide ? " is-wide" : ""}"><kbd>${key}</kbd>${iconSvg(icon)}<small>${label}</small></span>`;

export function settingsPanelOpen(): void {
  const display = cityDisplaySettingsGet();
  const reduced = document.body.classList.contains("cw-reduced-motion");
  const handle = infoPanelOpen(
    "Settings",
    `
    <h3>Display</h3>
    <div class="set-toggles">
      ${toggleRowHtml("night", "moon", "Night city", "Lamps and lit windows · N", display.night)}
      ${toggleRowHtml("traffic", "car", "City traffic", "Cars on the avenues · T", display.traffic)}
      ${toggleRowHtml("motion", "sparkle", "Reduce motion", "Calmer menus", reduced)}
    </div>

    <h3>Controls</h3>
    <div class="set-controls">
      <section class="set-pad set-pad-courier">
        <header>${emblemSvg("courier", 30)}Courier</header>
        <div class="set-pad-body">
          <figure class="set-arrows">
            <span class="set-key set-key-up">↑</span>
            <span class="set-key">←</span><span class="set-key">↓</span><span class="set-key">→</span>
            <figcaption>Steer</figcaption>
          </figure>
          <div class="set-pad-col">
            <div class="set-keyrow">${keyIcon("Q", "bolt", "Boost")}${keyIcon("W", "shield", "Shield")}${keyIcon("E", "eye", "Route")}</div>
            <div class="set-keyrow">${keyIcon("Space", "pause", "Hold", true)}${keyIcon("C", "target", "Centre")}</div>
          </div>
        </div>
      </section>
      <section class="set-pad set-pad-saboteur">
        <header>${emblemSvg("saboteur", 30)}Saboteur</header>
        <div class="set-pad-body">
          <div class="set-pad-col">
            <div class="set-keyrow">${keyIcon("1", "block", "Block")}${keyIcon("2", "jam", "Jam")}${keyIcon("3", "light", "Light")}${keyIcon("4", "barrier", "Barrier")}${keyIcon("5", "gate", "Gate")}</div>
            <div class="set-keyrow">${keyIcon("Esc", "x", "Cancel")}${keyIcon("C", "target", "Follow")}<span class="set-hint">${iconSvg("map")}Minimap: look there</span></div>
          </div>
          <figure class="set-mouse">
            <svg viewBox="0 0 60 90" aria-hidden="true"><rect x="6" y="4" width="48" height="82" rx="24" fill="none" stroke="currentColor" stroke-width="3"/><path d="M30 4v32M6 36h48" stroke="currentColor" stroke-width="3"/><rect x="26" y="14" width="8" height="14" rx="4" fill="currentColor"/><path d="M6 30a24 24 0 0 1 24-26v32H6z" fill="currentColor" opacity=".35"/></svg>
            <figcaption><b>Click</b> place · <b>Drag</b> pan · <b>Wheel</b> zoom</figcaption>
          </figure>
        </div>
      </section>
    </div>

    <div class="set-footer">
      <span>Your home choices and these settings stay in this browser.</span>
      <button type="button" class="info-panel-button" data-settings-reset>Forget saved choices</button>
    </div>
    `,
    "Changes apply at once and are remembered",
    "wide"
  );

  handle.bodyElement.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>("button");

    if (!button) return;

    if (button.dataset.settingsReset !== undefined) {
      try {
        SAVED_KEYS.forEach((key) => window.localStorage.removeItem(key));
      } catch {
        // storage blocked: nothing to forget
      }

      reducedMotionApply();
      infoNoticeShow("Saved choices forgotten. Reopen the home screen to see the defaults.", "info");
      handle.close();
      return;
    }

    const key = button.dataset.settingsToggle;

    if (!key) return;

    const on = button.getAttribute("aria-pressed") !== "true";
    button.setAttribute("aria-pressed", String(on));

    if (key === "night" || key === "traffic") {
      cityDisplaySettingsSave({ ...cityDisplaySettingsGet(), [key]: on });
    } else if (key === "motion") {
      try {
        window.localStorage.setItem(REDUCED_MOTION_KEY, on ? "1" : "0");
      } catch {
        // storage blocked: applies to this page only
      }

      document.body.classList.toggle("cw-reduced-motion", on);
    }
  });
}

const mode = (icon: string, title: string, line: string): string =>
  `<div class="feat-mode">${iconSvg(icon)}<b>${title}</b><small>${line}</small></div>`;

const badge = (icon: string, line: string): string => `<div class="feat-badge">${iconSvg(icon)}<span>${line}</span></div>`;

// the hurdle cards, pictured with the sprites the match itself draws
const HURDLE_CARDS: { type: string; label: string; effect: string; sprites: string[] }[] = [
  { type: "roadBlock", label: "Road Block", effect: "Closes the road", sprites: ["hurdles/roadblock-x.svg"] },
  { type: "trafficJam", label: "Traffic Jam", effect: "Slows the Courier", sprites: ["vehicles/car-blue-px.svg", "vehicles/bus-px.svg", "vehicles/car-green-px.svg"] },
  { type: "redTrafficLight", label: "Red Light", effect: "Run it, lose a life", sprites: ["props/traffic-light-red.svg"] },
  { type: "movingBarrier", label: "Moving Barrier", effect: "Hit it, lose a life", sprites: ["hurdles/roadblock-y.svg"] },
  { type: "closedGate", label: "Closed Gate", effect: "Shuts the street", sprites: ["props/bollards.svg"] },
];

export function featuresPanelOpen(): void {
  const cities = CITY_PLANS.map(
    (plan) => `
      <div class="feat-city">
        <div class="feat-city-art">${cityPreviewSvg(plan.id, { cells: 16, animated: false, route: true, seed: 7 })}</div>
        <b>${plan.name}</b>
        <small>${plan.traits[0] ?? ""}</small>
      </div>`
  ).join("");

  infoPanelOpen(
    "Features",
    `
    <h3>Ways to play</h3>
    <div class="feat-modes">
      ${mode("users", "Online", "A real rival · a bot steps in if the queue is quiet")}
      ${mode("bot", "Vs Bot", "Casual, Steady or Intense · your own timer")}
      ${mode("infinity", "Practice", "Untimed · learn the roads and the deck")}
    </div>

    <h3>The Saboteur's hurdles</h3>
    <div class="feat-hurdles">${HURDLE_CARDS.map((card) => `
      <div class="feat-hurdle" data-feat-hurdle="${card.type}">
        <div class="feat-hurdle-art"><span class="feat-road"></span>${card.sprites.map((sprite, index) => `<img src="/city/assets/${sprite}" alt="" style="--i:${index}" />`).join("")}</div>
        <b>${card.label}</b>
        <small>${card.effect}</small>
      </div>`).join("")}
    </div>

    <h3>Five cities, new every match</h3>
    <div class="feat-cities">${cities}</div>

    <h3>Fair by design</h3>
    <div class="feat-fair">
      ${badge("shield", "The server runs every rule and the clock")}
      ${badge("radar", "The Saboteur sees you only at radar pings")}
      ${badge("trophy", "Timers tuned by bot-vs-bot matches")}
      ${badge("flag", "Start and delivery always far apart")}
    </div>
    `,
    "What Courier War has today",
    "wide"
  );
}
