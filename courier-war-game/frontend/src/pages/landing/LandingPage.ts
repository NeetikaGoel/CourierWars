import "./LandingPage.css";
import landingPageHtml from "./LandingPage.html?raw";
import { APP_NAV_ITEMS, howToPlayPanelOpen } from "../shared/ui/AppHeader";
import { iconSvg } from "../shared/ui/Icons";
import { infoNoticeShow } from "../shared/InfoPanel";
import { featuresPanelOpen, settingsPanelOpen } from "../shared/SettingsFeaturesPanel";

export interface LandingPageActions {
  goToLogin: () => void;
  goToRegister: () => void;
  goToGuest: () => void;
}

// the landing nav carries the same five items as the in-game header; Play and Profile need a player first
function landingNavHtml(): string {
  return APP_NAV_ITEMS.map(
    (item) =>
      `<button class="landing-nav-item" type="button" data-landing-nav="${item.id}">
        <span class="landing-nav-icon" aria-hidden="true">${iconSvg(item.icon, "landing-nav-svg")}</span>
        <span>${item.label.toUpperCase()}</span>
      </button>`
  ).join("");
}

export async function mountLandingPage(root: HTMLElement, actions: LandingPageActions): Promise<() => void> {
  root.innerHTML = landingPageHtml.replace("<!--landing-nav-->", landingNavHtml());

  const loginButton = root.querySelector<HTMLButtonElement>("[data-login-button]");
  const registerButton = root.querySelector<HTMLButtonElement>("[data-register-button]");
  const guestButton = root.querySelector<HTMLButtonElement>("[data-guest-button]");

  const signInFirst = (what: string): void => {
    infoNoticeShow(`Sign in, register or continue as a guest to ${what}.`, "info");
    actions.goToLogin();
  };

  const navHandlers: Record<string, () => void> = {
    home: () => root.querySelector(".landing-shell")?.scrollTo({ top: 0, behavior: "smooth" }),
    play: () => signInFirst("start a match"),
    profile: () => signInFirst("see your profile"),
    "how-to-play": () => void howToPlayPanelOpen(),
    features: featuresPanelOpen,
    settings: settingsPanelOpen,
  };

  const onNavClick = (event: Event): void => {
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-landing-nav]") : null;
    const handler = target ? navHandlers[target.dataset.landingNav ?? ""] : undefined;
    handler?.();
  };

  root.addEventListener("click", onNavClick);
  loginButton?.addEventListener("click", actions.goToLogin);
  registerButton?.addEventListener("click", actions.goToRegister);
  guestButton?.addEventListener("click", actions.goToGuest);

  return () => {
    root.removeEventListener("click", onNavClick);
    loginButton?.removeEventListener("click", actions.goToLogin);
    registerButton?.removeEventListener("click", actions.goToRegister);
    guestButton?.removeEventListener("click", actions.goToGuest);
  };
}
