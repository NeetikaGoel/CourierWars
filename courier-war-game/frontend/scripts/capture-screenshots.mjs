// Captures the README screenshots by playing one real two-player match in a headless browser.
//
// Needs the full stack running (scripts/start-all.sh) and a Chromium-based browser installed
// on this machine (Edge on Windows, Chrome elsewhere). playwright-core does not download browsers.
//
//   npm run screenshots
//
// Settings (environment variables):
//   CW_BASE_URL        frontend address            default http://127.0.0.1:5173/
//   CW_BROWSER_CHANNEL msedge | chrome | chromium  default msedge on Windows, chrome elsewhere
//   CW_DIFFICULTY      easy | medium | hard        default easy
//   CW_SCREENSHOT_DIR  output folder               default ../../docs/screenshots (repo docs folder)
//
// The two guest players queue for the chosen difficulty. If someone else is waiting in the same
// queue on this server, one of them may be paired with that person instead: run it on a quiet stack.

import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const baseUrl = process.env.CW_BASE_URL ?? "http://127.0.0.1:5173/";
const channel = process.env.CW_BROWSER_CHANNEL ?? (process.platform === "win32" ? "msedge" : "chrome");
const difficulty = process.env.CW_DIFFICULTY ?? "easy";
const outputDir = resolve(process.env.CW_SCREENSHOT_DIR ?? resolve(scriptDir, "../../../docs/screenshots"));
const viewport = { width: 1440, height: 900 };
const matchLimitMs = 130000;

mkdirSync(outputDir, { recursive: true });

const browser = await chromium.launch({ channel });
const errors = [];
let courierState = null;
let hurdlesAccepted = 0;

async function screenshotTake(page, name) {
  // JPEG keeps the 15 README images under 3 MB in total instead of about 12 MB as PNG
  await page.screenshot({ path: resolve(outputDir, `${name}.jpg`), type: "jpeg", quality: 85 });
  console.log(`saved ${name}.jpg`);
}

async function pageOpen(label, watchCourierState, watchHurdles = false) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(`[${label}] ${error.message}`));
  // rejected moves and placements (4xx) are normal gameplay; only unexpected failures count as errors
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("status of 4")) errors.push(`[${label}] ${message.text()}`);
  });
  page.on("response", (response) => {
    const status = response.status();
    if (status === 404 || status >= 500) errors.push(`[${label}] ${status} ${response.url()}`);
  });
  if (watchHurdles) {
    page.on("response", (response) => {
      if (response.request().method() === "POST" && response.url().includes("/saboteur/hurdle") && response.ok()) {
        hurdlesAccepted += 1;
      }
    });
  }
  if (watchCourierState) {
    page.on("response", async (response) => {
      if (!response.url().includes("/api/v1/matches")) return;
      const body = await response.json().catch(() => null);
      const state = body?.data;
      if (state?.assignedRole === "courier" && state.courier?.position) {
        if (!courierState || (state.stateVersion ?? 0) >= (courierState.stateVersion ?? 0)) courierState = state;
      }
    });
  }
  await page.goto(baseUrl);
  await page.waitForSelector("[data-guest-button]");
  return page;
}

async function guestSignIn(page, name) {
  await page.click("[data-guest-button]");
  await page.fill("[data-guest-name]", name);
  await page.click(".guest-primary-button");
  await page.waitForSelector("[data-home-start-match]", { timeout: 20000 });
  await page.waitForTimeout(800);
}

async function infoPanelClose(page) {
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
}

// Landing and sign-in screens.
const courier = await pageOpen("courier", true);
await pageWait(courier, 600);
await screenshotTake(courier, "01-landing");
await courier.click("[data-login-button]");
await pageWait(courier, 500);
await screenshotTake(courier, "02-login");
await courier.click("[data-register-tab]");
await pageWait(courier, 500);
await screenshotTake(courier, "03-register");
await courier.goto(baseUrl);
await courier.waitForSelector("[data-guest-button]");
await courier.click("[data-guest-button]");
await courier.fill("[data-guest-name]", "Rider");
await pageWait(courier, 300);
await screenshotTake(courier, "04-guest");
await courier.click(".guest-primary-button");
await courier.waitForSelector("[data-home-start-match]", { timeout: 20000 });
await pageWait(courier, 1000);

// Home: match setup, rules panel and stats panel.
await courier.click('[data-home-role-option="courier"]');
await courier.click(`[data-home-difficulty-option="${difficulty}"]`);
await pageWait(courier, 400);
await screenshotTake(courier, "05-home-setup");
await courier.click("[data-home-nav-how-to-play]");
await pageWait(courier, 600);
await screenshotTake(courier, "06-how-to-play");
await infoPanelClose(courier);
await courier.click("[data-home-nav-stats]");
await pageWait(courier, 800);
await screenshotTake(courier, "07-player-stats");
await infoPanelClose(courier);

// Queue the Courier alone first so the waiting screen is visible.
await courier.click("[data-home-start-match]");
await courier.waitForSelector("[data-waiting-heading]", { timeout: 15000 });
await pageWait(courier, 1500);
await screenshotTake(courier, "08-waiting");

const saboteur = await pageOpen("saboteur", false, true);
await guestSignIn(saboteur, "Wrecker");
await saboteur.click('[data-home-role-option="saboteur"]');
await saboteur.click(`[data-home-difficulty-option="${difficulty}"]`);
await saboteur.click("[data-home-start-match]");

await saboteur.waitForSelector("[data-loading-progress-fill]", { timeout: 20000 }).catch(() => null);
await pageWait(saboteur, 300);
await screenshotTake(saboteur, "09-loading");

await courier.waitForSelector("canvas", { timeout: 40000 });
await saboteur.waitForSelector("canvas", { timeout: 40000 });
await pageWait(courier, 800);
await screenshotTake(courier, "10-courier-countdown");

while (!courierState || (courierState.serverNowMs ?? 0) < (courierState.startedAtMs ?? Infinity)) {
  await pageWait(courier, 200);
}
await pageWait(courier, 300);

// Play: the Courier follows its route help, the Saboteur places a hurdle every two seconds near
// the radar ping. Screenshots are taken along the way; the match runs until it ends.
const saboteurHurdleKeys = ["1", "2", "4", "2", "3", "1", "5"];
const keyFor = (from, to) =>
  to.x > from.x ? "ArrowRight" : to.x < from.x ? "ArrowLeft" : to.y > from.y ? "ArrowDown" : "ArrowUp";
const canvasBox = await (await saboteur.$("canvas")).boundingBox();
const startedAt = Date.now();
let heldKey = null;
let saboteurTurn = 0;
const taken = new Set();

while (Date.now() - startedAt < matchLimitMs && (courierState?.status ?? 0) < 3) {
  const elapsedMs = Date.now() - startedAt;
  const route = courierState?.routeHelp?.tilePoints ?? [];
  const position = courierState?.courier?.position;
  if (position && route.length > 0) {
    const key = keyFor(position, route[0]);
    if (key !== heldKey) {
      if (heldKey) await courier.keyboard.up(heldKey);
      await courier.keyboard.down(key);
      heldKey = key;
    }
  } else if (heldKey) {
    await courier.keyboard.up(heldKey);
    heldKey = null;
  }
  await pageWait(courier, 60);

  if (elapsedMs > saboteurTurn * 2500) {
    // try a few spots around the map centre (the last radar ping) until the server accepts one
    saboteurTurn += 1;
    await saboteur.keyboard.press(saboteurHurdleKeys[(saboteurTurn - 1) % saboteurHurdleKeys.length]);
    const acceptedBefore = hurdlesAccepted;
    for (let attempt = 0; attempt < 6 && hurdlesAccepted === acceptedBefore; attempt += 1) {
      const x = canvasBox.x + canvasBox.width * (0.5 + (Math.random() - 0.5) * 0.5);
      const y = canvasBox.y + canvasBox.height * (0.5 + (Math.random() - 0.5) * 0.5);
      await saboteur.mouse.move(x, y);
      await pageWait(saboteur, 120);
      if (saboteurTurn >= 3 && !taken.has("preview")) {
        taken.add("preview");
        await pageWait(saboteur, 200);
        await screenshotTake(saboteur, "12-saboteur-hurdle-preview");
      }
      await saboteur.mouse.click(x, y);
      await pageWait(saboteur, 280);
    }
    if (hurdlesAccepted > acceptedBefore && hurdlesAccepted >= 3 && elapsedMs > 15000 && !taken.has("mid")) {
      taken.add("mid");
      await pageWait(saboteur, 900);
      await screenshotTake(courier, "11-courier-match");
      await screenshotTake(saboteur, "13-saboteur-match");
    }
  }
  if (elapsedMs > 7000 && !taken.has("boost")) {
    taken.add("boost");
    await courier.keyboard.press("q");
  }
  if (elapsedMs > 40000 && !taken.has("mid")) {
    taken.add("mid");
    await screenshotTake(courier, "11-courier-match");
    await screenshotTake(saboteur, "13-saboteur-match");
  }
}
if (heldKey) await courier.keyboard.up(heldKey).catch(() => {});

await courier.waitForSelector("[data-match-result-page]", { timeout: 20000 }).catch(() => null);
await saboteur.waitForSelector("[data-match-result-page]", { timeout: 20000 }).catch(() => null);
await pageWait(courier, 1500);
await screenshotTake(courier, "14-result-courier");
await screenshotTake(saboteur, "15-result-saboteur");

console.log(
  `match ended: status ${courierState?.status}, winner ${courierState?.winnerRole ?? "-"}, reason ${courierState?.endReason ?? "-"}`
);
console.log(`hurdles accepted: ${hurdlesAccepted}`);
console.log(errors.length > 0 ? `browser errors:\n${errors.join("\n")}` : "browser errors: none");
await browser.close();
process.exitCode = errors.length > 0 ? 1 : 0;

function pageWait(page, ms) {
  return page.waitForTimeout(ms);
}
