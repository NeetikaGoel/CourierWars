import "./AppTheme.css";
import "./EntryShell.css";
import { APP_NAV_ITEMS } from "./AppHeader";
import { cityPreviewSvg } from "./CityPreview";
import { emblemSvg } from "./Emblems";
import { iconSvg } from "./Icons";

// The frame shared by the pages before sign-in (landing, login, register, guest, auth
// loading): the brand header, a live night city behind everything, the two role crests
// on the sides and the page's own card in the middle. Pages keep their own data hooks;
// {icon} and {emblem:role} placeholders in their templates are filled here.

export type EntryPage = "landing" | "login" | "register" | "guest" | "loading";

const SIDE_HTML = {
  courier: { title: "Courier", line: "Deliver against the clock", icons: ["route", "bolt", "flag"] },
  saboteur: { title: "Saboteur", line: "Bend the city to your will", icons: ["barrier", "radar", "light"] },
};

function sideHtml(role: "courier" | "saboteur"): string {
  const side = SIDE_HTML[role];
  return `<aside class="entry-side entry-side-${role}" aria-hidden="true">
    ${emblemSvg(role, 190)}
    <b>${side.title}</b>
    <span class="cw-flourish">${side.line}</span>
    <i class="entry-side-icons">${side.icons.map((icon) => iconSvg(icon)).join("")}</i>
  </aside>`;
}

function tabsHtml(page: EntryPage): string {
  if (page === "landing") {
    return `<nav class="cw-nav" aria-label="Main">${APP_NAV_ITEMS.map(
      (item) => `<button class="cw-nav-item" type="button" data-landing-nav="${item.id}">${iconSvg(item.icon)}<span>${item.label}</span></button>`
    ).join("")}</nav>`;
  }

  if (page === "loading") return "<span></span>";

  const tab = (id: "login" | "register" | "guest", label: string, icon: string): string =>
    `<button class="cw-nav-item${id === page ? " is-active" : ""}" type="button" data-${id}-tab${id === page ? ' aria-current="page"' : ""}>${iconSvg(icon)}<span>${label}</span></button>`;

  return `<nav class="cw-nav" aria-label="Sign in">${tab("login", "Login", "profile")}${tab("register", "Register", "crown")}${tab("guest", "Guest", "ghost")}</nav>`;
}

export function entryTemplateFill(html: string): string {
  return html
    .replace(/\{emblem:(\w+)\}/g, (_match, role: string) => emblemSvg(role, 64))
    .replace(/\{(\w+)\}/g, (_match, name: string) => iconSvg(name));
}

export function entryShellHtml(page: EntryPage, cardHtml: string): string {
  const brandHook = page === "landing" ? 'data-landing-nav="home"' : "tabindex=\"-1\"";
  const right =
    page === "landing" || page === "loading"
      ? "<span></span>"
      : `<button class="cw-btn cw-btn-ghost entry-back" type="button" data-back-button>${iconSvg("arrowLeft")}Back</button>`;

  return `<div class="cw-app entry entry-${page}">
    <div class="entry-city" aria-hidden="true">${cityPreviewSvg("ring", { cells: 26, night: true, traffic: true, route: false, seed: 11 })}</div>
    <div class="entry-shade" aria-hidden="true"></div>
    <header class="cw-header entry-header">
      <button class="cw-brand" type="button" ${brandHook} aria-label="Courier War home">
        <img src="/assets/brand/courier-war-logo.png" alt="" />
        <span class="cw-brand-text"><b>Courier</b><i>War</i></span>
      </button>
      ${tabsHtml(page)}
      <div class="entry-header-right">${right}</div>
    </header>
    <main class="entry-main">
      ${sideHtml("courier")}
      <section class="entry-centre">${entryTemplateFill(cardHtml)}</section>
      ${sideHtml("saboteur")}
    </main>
    <div class="cw-error" data-page-error hidden></div>
    <div class="cw-busy" data-page-loading hidden></div>
  </div>`;
}
