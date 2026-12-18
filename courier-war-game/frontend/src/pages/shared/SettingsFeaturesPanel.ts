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

const keys = (...names: string[]): string => names.map((name) => `<kbd>${name}</kbd>`).join("");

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
      <section class="set-control-card">
        <header>${emblemSvg("courier", 30)}Courier</header>
        <ul>
          <li>${keys("↑", "→", "↓", "←")} Steer</li>
          <li>${keys("Space")} Hold still</li>
          <li>${keys("Q", "W", "E")} Abilities</li>
          <li>${keys("C")} Recentre</li>
        </ul>
      </section>
      <section class="set-control-card">
        <header>${emblemSvg("saboteur", 30)}Saboteur</header>
        <ul>
          <li>${keys("1", "–", "5")} Pick a hurdle, click a road</li>
          <li>${keys("Esc")} Cancel · right-click too</li>
          <li>${iconSvg("mouse")} Drag to pan · wheel to zoom</li>
          <li>${iconSvg("map")} Click the minimap to look there</li>
        </ul>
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

const medal = (icon: string, value: string, label: string): string =>
  `<div class="feat-medal"><span class="feat-medal-icon">${iconSvg(icon)}</span><div><strong>${value}</strong><span>${label}</span></div></div>`;

const mode = (icon: string, title: string, line: string): string =>
  `<div class="feat-mode">${iconSvg(icon)}<b>${title}</b><small>${line}</small></div>`;

const badge = (icon: string, line: string): string => `<div class="feat-badge">${iconSvg(icon)}<span>${line}</span></div>`;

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
    <div class="feat-hero">
      ${medal("users", "3", "Ways to play")}
      ${medal("map", "5", "City plans")}
      ${medal("barrier", "5", "Hurdle cards")}
      ${medal("bolt", "3", "Courier powers")}
    </div>

    <h3>Ways to play</h3>
    <div class="feat-modes">
      ${mode("users", "Online", "A real rival · a bot steps in if the queue is quiet")}
      ${mode("bot", "Vs Bot", "Casual, Steady or Intense · your own timer")}
      ${mode("infinity", "Practice", "Untimed · learn the roads and the deck")}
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
