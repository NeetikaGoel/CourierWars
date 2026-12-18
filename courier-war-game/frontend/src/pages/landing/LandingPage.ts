import landingPageHtml from "./LandingPage.html?raw";
import { howToPlayPanelOpen } from "../shared/ui/AppHeader";
import { entryShellHtml } from "../shared/ui/EntryShell";
import { infoNoticeShow } from "../shared/InfoPanel";
import { featuresPanelOpen, settingsPanelOpen } from "../shared/SettingsFeaturesPanel";

export interface LandingPageActions {
  goToLogin: () => void;
  goToRegister: () => void;
  goToGuest: () => void;
}

export async function mountLandingPage(root: HTMLElement, actions: LandingPageActions): Promise<() => void> {
  root.innerHTML = entryShellHtml("landing", landingPageHtml);

  const loginButton = root.querySelector<HTMLButtonElement>("[data-login-button]");
  const registerButton = root.querySelector<HTMLButtonElement>("[data-register-button]");
  const guestButton = root.querySelector<HTMLButtonElement>("[data-guest-button]");

  const signInFirst = (what: string): void => {
    infoNoticeShow(`Sign in, register or continue as a guest to ${what}.`, "info");
    actions.goToLogin();
  };

  const navHandlers: Record<string, () => void> = {
    home: () => undefined,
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
