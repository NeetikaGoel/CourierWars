import "./ProfilePage.css";
import type { ProfileResponse } from "../../common/apiType/ProfileApiType";
import type { GameConfigResponse } from "../../common/apiType/GameInfoApiType";
import { appHeaderBind, appHeaderHtml, gameConfigCachedGet } from "../shared/ui/AppHeader";
import { iconSvg } from "../shared/ui/Icons";
import { profileDashboardHtml } from "../shared/ui/ProfileDashboard";
import { pageErrorShow } from "../shared/PageErrorBox";

export interface ProfilePageDependencies {
  profileApi: { getProfile: () => Promise<ProfileResponse> };
  actions: {
    goToHome: () => void;
    goToLanding: () => void;
  };
}

export async function mountProfilePage(root: HTMLElement, deps: ProfilePageDependencies): Promise<() => void> {
  root.innerHTML = `<div class="cw-app profile">
    ${appHeaderHtml("profile")}
    <main class="cw-main profile-main">
      <div class="profile-wrap">
        <div class="profile-bar cw-rise">
          <h2 class="cw-title">Player Profile</h2>
          <div class="profile-bar-actions">
            <button class="cw-btn cw-btn-primary" type="button" data-nav="play">${iconSvg("play")}Play Now</button>
          </div>
        </div>
        <div data-profile-dashboard><div class="profile-loading">Loading your record...</div></div>
      </div>
    </main>
    <div class="cw-error" data-page-error hidden></div>
  </div>`;

  let disposed = false;
  const headerCleanup = appHeaderBind(root, {
    home: deps.actions.goToHome,
    play: deps.actions.goToHome,
    profile: () => undefined,
  });

  let config: GameConfigResponse | null = null;
  try {
    config = await gameConfigCachedGet();
  } catch {
    // labels fall back to the raw type names
  }

  try {
    const profile = await deps.profileApi.getProfile();
    const target = root.querySelector<HTMLElement>("[data-profile-dashboard]");

    if (!disposed && target) {
      target.innerHTML = profileDashboardHtml(profile, config);
      target.classList.add("cw-rise");
    }
  } catch (errorObject) {
    if (!disposed) {
      pageErrorShow(root, errorObject instanceof Error ? errorObject.message : "The profile could not be loaded");
    }
  }

  return () => {
    disposed = true;
    headerCleanup();
  };
}
