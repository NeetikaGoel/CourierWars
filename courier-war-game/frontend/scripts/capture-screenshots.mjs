// Captures the screenshots in docs/screenshots by playing real two-player matches in a headless browser.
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
// It plays two matches: the first ends in a Courier delivery (the Saboteur stops placing hurdles
// once the in-match screenshots are taken), the second in a Saboteur win (the Courier stands still).
// It takes about four minutes and exits non-zero if either outcome or any browser error is wrong.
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

// Home: match setup, rules panel and profile page.
await courier.click('[data-home-role-option="courier"]');
await courier.click(`[data-home-difficulty-option="${difficulty}"]`);
await pageWait(courier, 400);
await screenshotTake(courier, "05-home-setup");
await courier.click("[data-nav='how-to-play']");
await pageWait(courier, 600);
await screenshotTake(courier, "06-how-to-play");
await infoPanelClose(courier);
// the profile page replaces the old stats panel; its Play button returns to the setup
await courier.click("[data-nav='profile']");
await courier.waitForSelector("[data-profile-dashboard] .pd-hero", { timeout: 15000 });
await pageWait(courier, 800);
await screenshotTake(courier, "07-player-stats");
await courier.click("[data-nav='play']");
await courier.waitForSelector("[data-home-start-match]", { timeout: 15000 });
await courier.click('[data-home-role-option="courier"]');
await courier.click(`[data-home-difficulty-option="${difficulty}"]`);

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

await matchStartWait();
await screenshotTake(courier, "10-courier-countdown");

// Match 1: the Saboteur attacks until the in-match screenshots are taken, then stops, so the
// Courier can deliver and the README shows a Courier win. If the Courier still loses, the
// next match is retried with the Saboteur idle the whole time.
let outcome = await matchPlay({ saboteurAttacksUntilShots: true, courierWalks: true, takeShots: true });
for (let retry = 0; outcome.winnerRole !== "courier" && retry < 2; retry += 1) {
  console.log(`courier did not win (${outcome.endReason}); playing again with an idle Saboteur`);
  await rematchQueue();
  outcome = await matchPlay({ saboteurAttacksUntilShots: false, courierWalks: true, takeShots: false });
}
if (outcome.winnerRole === "courier") {
  await resultScreensCheck(courier, saboteur);
  await screenshotTake(courier, "14-result-courier-wins");
} else {
  errors.push(`no Courier win after retries (last: ${outcome.winnerRole}, ${outcome.endReason})`);
}

// Match 2: the Courier stands still while the Saboteur keeps placing hurdles, so the timer
// runs out and the README shows a Saboteur win from the Saboteur's screen.
await rematchQueue();
outcome = await matchPlay({ saboteurAttacksUntilShots: false, saboteurAlwaysAttacks: true, courierWalks: false, takeShots: false });
if (outcome.winnerRole === "saboteur") {
  await resultScreensCheck(saboteur, courier);
  await screenshotTake(saboteur, "15-result-saboteur-wins");
} else {
  errors.push(`expected a Saboteur win in match 2 (got ${outcome.winnerRole}, ${outcome.endReason})`);
}

console.log(`hurdles accepted: ${hurdlesAccepted}`);
console.log(errors.length > 0 ? `errors:\n${errors.join("\n")}` : "errors: none");
await browser.close();
process.exitCode = errors.length > 0 ? 1 : 0;

// The winner's result screen must say "Victory" and the loser's "Defeat". Waits for the
// end-of-match notices to fade so the screenshot is clean.
async function resultScreensCheck(winnerPage, loserPage) {
  for (const page of [winnerPage, loserPage]) {
    await page.waitForFunction(() => !document.querySelector(".info-notice-stack > *"), null, { timeout: 8000 }).catch(() => null);
  }
  const winnerLabel = (await winnerPage.textContent("[data-result-outcome-label]"))?.trim();
  const loserLabel = (await loserPage.textContent("[data-result-outcome-label]"))?.trim();
  if (winnerLabel !== "Victory" || loserLabel !== "Defeat") {
    errors.push(`result labels: winner sees "${winnerLabel}", loser sees "${loserLabel}" (expected Victory / Defeat)`);
  }
}

// Waits until both players see the map and the server's start time has passed the countdown.
// the city canvas is on screen and its sprites have loaded (the loading line is gone)
async function matchStartWait() {
  for (const [page, label] of [[courier, "courier"], [saboteur, "saboteur"]]) {
    try {
      await page.waitForSelector(".city-match-canvas", { timeout: 40000 });
      await page.waitForFunction(() => !document.querySelector(".city-match-status"), null, { timeout: 40000 });
    } catch (error) {
      await page.screenshot({ path: resolve(outputDir, `debug-${label}-match-start.jpg`), quality: 70 }).catch(() => {});
      throw error;
    }
  }
  await pageWait(courier, 800);
}

// Both players press Play Again, Courier first. Play Again repeats each player's last request
// (same role, difficulty and city), so the Saboteur joins the Courier's new search.
async function rematchQueue() {
  courierState = null;
  for (const page of [courier, saboteur]) {
    await page.click("[data-play-again-button]");
    await pageWait(page, 800);
  }
  await matchStartWait();
}

// Plays one match to the end and returns { winnerRole, endReason }.
// The Courier follows its route help and uses its abilities; the Saboteur selects a hurdle every
// 2.5 s and tries a few spots around the map centre (the last radar ping) until one is accepted.
async function matchPlay({ saboteurAttacksUntilShots, saboteurAlwaysAttacks = false, courierWalks, takeShots }) {
  while (!courierState || (courierState.serverNowMs ?? 0) < (courierState.startedAtMs ?? Infinity)) {
    await pageWait(courier, 200);
  }
  await pageWait(courier, 300);

  const saboteurHurdleKeys = ["1", "2", "4", "2", "3", "1", "5"];
  const keyFor = (from, to) =>
    to.x > from.x ? "ArrowRight" : to.x < from.x ? "ArrowLeft" : to.y > from.y ? "ArrowDown" : "ArrowUp";
  const canvasBox = await (await saboteur.$(".city-match-canvas")).boundingBox();
  const acceptedAtStart = hurdlesAccepted;
  const startedAt = Date.now();
  const abilityPresses = [[7000, "q"], [12000, "w"], [30000, "q"], [36000, "e"]];
  const taken = new Set();
  let heldKey = null;
  let saboteurTurn = 0;

  while (Date.now() - startedAt < matchLimitMs && (courierState?.status ?? 0) < 3) {
    const elapsedMs = Date.now() - startedAt;
    const route = courierState?.routeHelp?.tilePoints ?? [];
    const position = courierState?.courier?.position;
    if (courierWalks && position && route.length > 0) {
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

    if (courierWalks) {
      for (const [atMs, key] of abilityPresses) {
        if (elapsedMs > atMs && !taken.has(key + atMs)) {
          taken.add(key + atMs);
          await courier.keyboard.press(key);
        }
      }
    }

    const saboteurActive = saboteurAlwaysAttacks || (saboteurAttacksUntilShots && !taken.has("mid"));
    if (saboteurActive && elapsedMs > saboteurTurn * 2500) {
      saboteurTurn += 1;
      await saboteur.keyboard.press(saboteurHurdleKeys[(saboteurTurn - 1) % saboteurHurdleKeys.length]);
      const acceptedBefore = hurdlesAccepted;
      for (let attempt = 0; attempt < 6 && hurdlesAccepted === acceptedBefore; attempt += 1) {
        const x = canvasBox.x + canvasBox.width * (0.5 + (Math.random() - 0.5) * 0.5);
        const y = canvasBox.y + canvasBox.height * (0.5 + (Math.random() - 0.5) * 0.5);
        await saboteur.mouse.move(x, y);
        await pageWait(saboteur, 120);
        if (takeShots && saboteurTurn >= 3 && !taken.has("preview")) {
          taken.add("preview");
          await pageWait(saboteur, 200);
          await screenshotTake(saboteur, "12-saboteur-hurdle-preview");
        }
        await saboteur.mouse.click(x, y);
        await pageWait(saboteur, 280);
      }
      const acceptedThisMatch = hurdlesAccepted - acceptedAtStart;
      if (takeShots && hurdlesAccepted > acceptedBefore && acceptedThisMatch >= 3 && elapsedMs > 15000 && !taken.has("mid")) {
        taken.add("mid");
        await pageWait(saboteur, 900);
        await screenshotTake(courier, "11-courier-match");
        await screenshotTake(saboteur, "13-saboteur-match");
      }
    }
    if (takeShots && elapsedMs > 40000 && !taken.has("mid")) {
      taken.add("mid");
      await screenshotTake(courier, "11-courier-match");
      await screenshotTake(saboteur, "13-saboteur-match");
    }
    if (!saboteurActive && !taken.has("idle")) {
      // clear the selection once so the idle Saboteur's screen is not left in placing mode
      taken.add("idle");
      await saboteur.keyboard.press("Escape").catch(() => {});
    }
  }
  if (heldKey) await courier.keyboard.up(heldKey).catch(() => {});

  await courier.waitForSelector("[data-match-result-page]", { timeout: 20000 }).catch(() => null);
  await saboteur.waitForSelector("[data-match-result-page]", { timeout: 20000 }).catch(() => null);
  await pageWait(courier, 1500);
  const result = { winnerRole: courierState?.winnerRole ?? "-", endReason: courierState?.endReason ?? "-" };
  console.log(`match ended: winner ${result.winnerRole}, reason ${result.endReason}, hurdles ${hurdlesAccepted - acceptedAtStart}`);
  return result;
}

function pageWait(page, ms) {
  return page.waitForTimeout(ms);
}
