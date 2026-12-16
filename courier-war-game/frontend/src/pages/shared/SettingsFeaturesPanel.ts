// the Settings and Features panels behind the nav buttons on the home, waiting and loading screens
import { cityDisplaySettingsGet, cityDisplaySettingsSave } from "../../game/city/CityMatchGameController";
import { infoNoticeShow, infoPanelOpen } from "./InfoPanel";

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

function toggleRowHtml(key: string, label: string, help: string, on: boolean): string {
  return `
    <button type="button" class="settings-toggle" data-settings-toggle="${key}" aria-pressed="${on}">
      <span class="settings-toggle-copy"><strong>${label}</strong><small>${help}</small></span>
      <span class="settings-toggle-switch" aria-hidden="true"><i></i></span>
    </button>`;
}

export function settingsPanelOpen(): void {
  const display = cityDisplaySettingsGet();
  const reduced = document.body.classList.contains("cw-reduced-motion");
  const handle = infoPanelOpen(
    "Settings",
    `
    <h3>City display</h3>
    <div class="settings-list">
      ${toggleRowHtml("night", "Night city", "Street lamps and lit windows. N switches it during a match.", display.night)}
      ${toggleRowHtml("traffic", "City traffic", "Cars driving through the city. Decoration only; T switches it during a match.", display.traffic)}
    </div>

    <h3>Comfort</h3>
    <div class="settings-list">
      ${toggleRowHtml("motion", "Reduce motion", "Stops the pulsing and sweeping effects on the menus.", reduced)}
    </div>

    <h3>Controls</h3>
    <table class="info-panel-table">
      <tbody>
        <tr><td>Courier</td><td>Arrow keys ride one tile at a time · Space holds still · Q / W / E abilities · C recentres</td></tr>
        <tr><td>Saboteur</td><td>1-5 pick a hurdle · click a road to place it · right-click or Esc cancels · drag to pan · wheel or + / − zoom · click the minimap to look there</td></tr>
        <tr><td>Both</td><td>N night · T traffic</td></tr>
      </tbody>
    </table>

    <h3>Saved on this device</h3>
    <p class="info-panel-muted">Your home screen choices (city, opponent, bot strength, time limit) and these settings are kept in this browser.</p>
    <button type="button" class="info-panel-button" data-settings-reset>Forget saved choices</button>
    `,
    "Changes apply at once and are remembered"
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

export function featuresPanelOpen(): void {
  infoPanelOpen(
    "Features",
    `
    <div class="info-panel-stat-grid">
      <div class="info-panel-stat"><span>Ways To Play</span><strong>3 Modes</strong></div>
      <div class="info-panel-stat"><span>Cities</span><strong>5 plans</strong></div>
      <div class="info-panel-stat"><span>Hurdles</span><strong>5 cards</strong></div>
      <div class="info-panel-stat"><span>Abilities</span><strong>3</strong></div>
    </div>

    <h3>Ways to play</h3>
    <table class="info-panel-table">
      <tbody>
        <tr><td>Online</td><td>A real opponent with the same difficulty. Waiting too long? The waiting screen offers the same match against a bot.</td></tr>
        <tr><td>Vs Bot</td><td>A bot takes the other role and plays to win. Casual, Steady or Intense, with your own time limit from 0:45 to 10:00.</td></tr>
        <tr><td>Practice</td><td>No timer: learn the roads, the deck and the abilities against a bot. Counts in bot stats only.</td></tr>
      </tbody>
    </table>

    <h3>Five city plans</h3>
    <table class="info-panel-table">
      <tbody>
        <tr><td>Grid City</td><td>Avenues on a shifted grid around the downtown towers.</td></tr>
        <tr><td>Central Park</td><td>A big park in the middle; the roads run around it.</td></tr>
        <tr><td>Lake City</td><td>A lake crossed by wide bridges.</td></tr>
        <tr><td>Ring Road</td><td>A fast ring road around downtown.</td></tr>
        <tr><td>River City</td><td>A river splits the city; three bridges cross it.</td></tr>
      </tbody>
    </table>

    <h3>Fair by design</h3>
    <ul>
      <li>The server runs every rule: moves, hurdles, lives, energy and the timer.</li>
      <li>The Saboteur sees the Courier only at radar pings; the Courier sees every hurdle.</li>
      <li>Timers were tuned by simulating matches between bots of equal skill, aiming for about half the wins each.</li>
      <li>Start and delivery sit far apart on every map, and only real roads can be driven.</li>
    </ul>

    <h3>Coming later</h3>
    <p class="info-panel-muted">Ranked play with a leaderboard, invite links for private matches, sound and replays.</p>
    `,
    "What Courier War has today"
  );
}
