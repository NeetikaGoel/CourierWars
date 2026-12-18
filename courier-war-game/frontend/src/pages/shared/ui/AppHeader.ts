import "./AppTheme.css";
import { iconSvg } from "./Icons";
import { gameInfoApi } from "../../../common/api/GameInfoApi";
import type { GameConfigResponse } from "../../../common/apiType/GameInfoApiType";
import { howToPlayHtml } from "../GameGuideContent";
import { infoNoticeShow, infoPanelOpen } from "../InfoPanel";
import { featuresPanelOpen, settingsPanelOpen } from "../SettingsFeaturesPanel";
import { tutorialPlayerMount } from "./TutorialPlayer";

// One header for every signed-in page: brand, the five sections, and the player chip.
// main.ts fills [data-current-profile-name] / [data-current-profile-status] and wires
// [data-session-end-button]; pages pass handlers for the items they route.

export type AppNavId = "play" | "profile" | "how-to-play" | "features" | "settings";

export const APP_NAV_ITEMS: { id: AppNavId; label: string; icon: string }[] = [
  { id: "play", label: "Play", icon: "play" },
  { id: "profile", label: "Profile", icon: "profile" },
  { id: "how-to-play", label: "How To Play", icon: "book" },
  { id: "features", label: "Features", icon: "spark" },
  { id: "settings", label: "Settings", icon: "gear" },
];

export function appHeaderHtml(active: AppNavId | null, options: { sessionButton?: boolean } = {}): string {
  const items = APP_NAV_ITEMS.map(
    (item) =>
      `<button class="cw-nav-item${item.id === active ? " is-active" : ""}" type="button" data-nav="${item.id}"${item.id === active ? ' aria-current="page"' : ""}>${iconSvg(item.icon)}<span>${item.label}</span></button>`
  ).join("");
  const sessionButton = options.sessionButton === false
    ? ""
    : `<button class="cw-icon-btn" type="button" data-session-end-button data-session-icon title="Log out" aria-label="Log out">${iconSvg("power")}</button>`;

  return `
    <header class="cw-header">
      <button class="cw-brand" type="button" data-nav="home" aria-label="Courier War home">
        <img src="/assets/brand/courier-war-logo.png" alt="" />
        <span class="cw-brand-text"><b>Courier</b><i>War</i></span>
      </button>
      <nav class="cw-nav" aria-label="Main">${items}</nav>
      <div class="cw-player-chip">
        <span class="cw-avatar" data-current-profile-initial aria-hidden="true">P</span>
        <span class="cw-player-chip-text">
          <strong data-current-profile-name>Player</strong>
          <small data-current-profile-status>Online</small>
        </span>
        ${sessionButton}
      </div>
    </header>`;
}

export type AppNavHandlers = Partial<Record<AppNavId | "home", () => void>>;

let gameConfigPromise: Promise<GameConfigResponse> | null = null;

// the rules come from the server once per page load and are shared by every page
export function gameConfigCachedGet(): Promise<GameConfigResponse> {
  gameConfigPromise ??= gameInfoApi.gameConfigGet().catch((error: unknown) => {
    gameConfigPromise = null;
    throw error;
  });

  return gameConfigPromise;
}

export async function howToPlayPanelOpen(): Promise<void> {
  try {
    const handle = infoPanelOpen("How To Play", howToPlayHtml(await gameConfigCachedGet()), "Watch a 30-second match, then pick your side", "wide");
    tutorialPlayerMount(handle.bodyElement);
  } catch {
    infoNoticeShow("Game rules could not be loaded. Check that the game server is running.", "warning");
  }
}

const APP_NAV_DEFAULTS: AppNavHandlers = {
  "how-to-play": () => void howToPlayPanelOpen(),
  features: featuresPanelOpen,
  settings: settingsPanelOpen,
};

// binds every [data-nav] in root; items without a handler fall back to the shared panels
export function appHeaderBind(root: HTMLElement, handlers: AppNavHandlers): () => void {
  const onClick = (event: Event): void => {
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-nav]");
    const id = target?.dataset.nav as AppNavId | "home" | undefined;

    if (!target || !id || !root.contains(target)) {
      return;
    }

    const handler = handlers[id] ?? APP_NAV_DEFAULTS[id];
    handler?.();
  };

  root.addEventListener("click", onClick);

  return () => root.removeEventListener("click", onClick);
}
