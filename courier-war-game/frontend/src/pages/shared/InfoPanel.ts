// this file shows a themed overlay panel (how to play, stats, map info) and short notices
// panels are appended to document.body so page layout never shifts underneath them

import "./InfoPanel.css";

export type InfoNoticeTone = "info" | "warning" | "error";

export interface InfoPanelHandle {
  close: () => void;
  bodyElement: HTMLElement;
}

let openPanel: InfoPanelHandle | null = null;

export function htmlEscape(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export type InfoPanelSize = "normal" | "wide";

export function infoPanelOpen(title: string, bodyHtml: string, subtitle = "", size: InfoPanelSize = "normal"): InfoPanelHandle {
  openPanel?.close();

  const overlay = document.createElement("div");
  overlay.className = "info-panel-overlay";
  overlay.innerHTML = `
    <section class="info-panel${size === "wide" ? " info-panel-wide" : ""}" role="dialog" aria-modal="true" aria-label="${htmlEscape(title)}">
      <header class="info-panel-header">
        <div>
          <h2>${htmlEscape(title)}</h2>
          ${subtitle ? `<p>${htmlEscape(subtitle)}</p>` : ""}
        </div>
        <button class="info-panel-close" type="button" aria-label="Close" data-info-panel-close>&times;</button>
      </header>
      <div class="info-panel-body" data-info-panel-body>${bodyHtml}</div>
    </section>
  `;

  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const closeButton = overlay.querySelector<HTMLButtonElement>("[data-info-panel-close]");
  const bodyElement = overlay.querySelector<HTMLElement>("[data-info-panel-body]") ?? overlay;

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      handle.close();
    }
  };

  const onOverlayClick = (event: MouseEvent): void => {
    if (event.target === overlay) {
      handle.close();
    }
  };

  const handle: InfoPanelHandle = {
    bodyElement,
    close: () => {
      document.removeEventListener("keydown", onKeyDown, true);
      overlay.removeEventListener("click", onOverlayClick);
      overlay.remove();

      if (openPanel === handle) {
        openPanel = null;
      }

      previousFocus?.focus();
    },
  };

  closeButton?.addEventListener("click", () => handle.close());
  overlay.addEventListener("click", onOverlayClick);
  document.addEventListener("keydown", onKeyDown, true);
  document.body.appendChild(overlay);
  closeButton?.focus();
  openPanel = handle;

  return handle;
}

export function infoPanelCloseAll(): void {
  openPanel?.close();
}

// match-event notices belong to the match; screens after it start clean
export function infoNoticesClear(): void {
  document.querySelector(".info-notice-stack")?.replaceChildren();
}

// short notice in the top centre, used for "coming soon" and rejected actions
export function infoNoticeShow(message: string, tone: InfoNoticeTone = "info", durationMs = 2600): void {
  let stack = document.querySelector<HTMLElement>(".info-notice-stack");

  if (!stack) {
    stack = document.createElement("div");
    stack.className = "info-notice-stack";
    stack.setAttribute("role", "status");
    stack.setAttribute("aria-live", "polite");
    document.body.appendChild(stack);
  }

  // repeated identical notices replace each other instead of stacking up
  stack.querySelectorAll<HTMLElement>(".info-notice").forEach((existing) => {
    if (existing.dataset.message === message) {
      existing.remove();
    }
  });

  const notice = document.createElement("div");
  notice.className = `info-notice info-notice-${tone}`;
  notice.dataset.message = message;
  notice.textContent = message;
  stack.appendChild(notice);

  while (stack.children.length > 3) {
    stack.firstElementChild?.remove();
  }

  window.setTimeout(() => {
    notice.classList.add("info-notice-leaving");
    window.setTimeout(() => notice.remove(), 250);
  }, durationMs);
}

export function comingSoonShow(featureName: string): void {
  infoNoticeShow(`${featureName}: coming soon`, "info");
}

// themed yes/no prompt; resolves false when closed with Esc, the x or a click outside
export function confirmPanelOpen(title: string, message: string, confirmLabel: string, cancelLabel = "Stay"): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (value: boolean): void => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };

    const handle = infoPanelOpen(
      title,
      `
        <p>${htmlEscape(message)}</p>
        <div class="info-panel-actions">
          <button class="info-panel-button" type="button" data-info-panel-cancel>${htmlEscape(cancelLabel)}</button>
          <button class="info-panel-button info-panel-button-danger" type="button" data-info-panel-confirm>${htmlEscape(confirmLabel)}</button>
        </div>
      `
    );
    const originalClose = handle.close;

    handle.close = () => {
      originalClose();
      settle(false);
    };

    handle.bodyElement.closest(".info-panel")?.classList.add("info-panel-compact");
    handle.bodyElement.querySelector<HTMLButtonElement>("[data-info-panel-cancel]")?.addEventListener("click", () => handle.close());
    handle.bodyElement.querySelector<HTMLButtonElement>("[data-info-panel-confirm]")?.addEventListener("click", () => {
      settle(true);
      handle.close();
    });
    handle.bodyElement.querySelector<HTMLButtonElement>("[data-info-panel-cancel]")?.focus();
  });
}
