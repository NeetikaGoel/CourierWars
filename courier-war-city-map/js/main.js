// Wires the page: loads the sprites, builds the chosen map, runs the game loop and handles the
// keyboard, mouse and toolbar. Play mode (default) is a courier run with the game's rules; the map
// viewer (?mode=view) shows the whole city with a free camera. URL options:
//   ?seed=20260531  map to play       &mode=view   map viewer       &night=1   start at night
//   &auto=1 autopilot   &saboteur=0 no saboteur bot   &traffic=0   &grid=1   &ui=0 (hide panels)
//   viewer only: &tile=48,48 (or downtown, start, delivery) &zoom=1.2 &routes=0 &follow=1
(function (CityMap) {
  "use strict";

  const parameters = new URLSearchParams(window.location.search);
  const element = (id) => document.getElementById(id);
  const canvas = element("cityCanvas");
  const loading = element("loading");
  const tooltip = element("tooltip");
  const stats = element("stats");
  const minimap = element("minimap");
  const mapSelect = element("mapSelect");

  const viewer = { ready: null, renderer: null, model: null, decorator: null, traffic: null, courier: null, session: null, bot: null, framesDrawn: 0 };
  window.cityViewer = viewer;

  function fail(message) {
    loading.classList.add("error");
    loading.style.display = "flex";
    loading.innerHTML = `<div><strong>The city map could not start.</strong><br>${message}<br><br>Run <code>node tools/build-assets.mjs</code> and <code>php tools/export-maps.php</code> from the <code>courier-war-city-map</code> folder, then reload.</div>`;
  }

  if (!window.CityMapData || !window.CityMapData.length) {
    fail("maps/city-maps.js is missing or empty.");
    return;
  }
  if (!window.CityAssetManifest) {
    fail("assets/asset-manifest.js is missing.");
    return;
  }

  const sprites = new CityMap.SpriteLibrary(window.CityAssetManifest, "assets/");
  const renderer = new CityMap.CityRenderer(canvas, sprites);
  viewer.renderer = renderer;

  for (const map of window.CityMapData) {
    const option = document.createElement("option");
    option.value = String(map.seed);
    option.textContent = `${map.label || "Map"} · seed ${map.seed}`;
    mapSelect.appendChild(option);
  }

  // the timer: half a second per tile of the shortest drive plus 40 s for traffic and hurdles
  const timeLimitFor = (data) => Math.ceil(((data.routeLength || 170) / 2 + 40) / 5) * 5;

  function mapShow(seed) {
    const data = window.CityMapData.find((map) => String(map.seed) === String(seed)) || window.CityMapData[0];
    mapSelect.value = String(data.seed);
    const model = viewer.model && viewer.model.seed === data.seed ? viewer.model : new CityMap.CityMapModel(data);
    const decorator = viewer.decorator && viewer.model === model ? viewer.decorator : new CityMap.CityDecorator(model).build();
    const traffic = new CityMap.TrafficSimulation(model);
    const session = new CityMap.GameSession(model, timeLimitFor(data));
    const courier = new CityMap.CourierDriver(model, traffic, session);
    const bot = new CityMap.SaboteurBot(model, traffic, session);
    bot.enabled = element("saboteurToggle").checked;
    if (parameters.get("auto") === "1") courier.auto = true;
    Object.assign(viewer, { model, decorator, traffic, courier, session, bot, hurdleVersion: -1 });
    renderer.mapSet(model, decorator, traffic, courier, session);
    if (renderer.options.play) {
      renderer.camera.zoom = Number(parameters.get("zoom")) || 1.5;
      renderer.cameraSnap = true;
    }
    element("endCard").style.display = "none";
    optionsApply();
  }

  function optionsApply() {
    const play = renderer.options.play;
    document.body.classList.toggle("night", renderer.options.night);
    document.body.classList.toggle("play-mode", play);
    element("nightButton").classList.toggle("active", renderer.options.night);
    element("nightButton").textContent = renderer.options.night ? "Day" : "Night";
    element("followButton").classList.toggle("active", renderer.options.follow);
    element("modeButton").textContent = play ? "Map viewer" : "Play";
    element("autoButton").classList.toggle("active", Boolean(viewer.courier && viewer.courier.auto));
  }

  // ---------- HUD ----------

  const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

  function hudRender() {
    const { session, courier, model } = viewer;
    const vehicle = courier.vehicle;
    element("hudTimer").textContent = session.state === "countdown" ? clock(session.timeLimit) : clock(Math.ceil(session.timeLeft));
    element("hudTimer").classList.toggle("low", session.playing && session.timeLeft < 15);
    element("hudLives").innerHTML = Array.from({ length: session.maxLives }, (_, index) => `<span class="${index < session.lives ? "on" : ""}">♥</span>`).join("");
    element("hudSpeed").textContent = `${Math.round(vehicle.speed * 12)} km/h`;
    const metres = Math.round(Math.hypot(model.delivery.x + 0.5 - vehicle.x, model.delivery.y + 0.5 - vehicle.y) * 10);
    element("hudDistance").textContent = `Delivery ${metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${metres} m`} away`;
    element("hudMode").textContent = courier.auto ? "Autopilot (P)" : "Manual";
    element("hudMode").classList.toggle("auto", courier.auto);
    const indicator = courier.indicator;
    const blink = Math.floor(performance.now() / 350) % 2 === 0;
    element("hudIndicator").textContent = indicator ? `${indicator === "left" ? "◀" : ""} turning ${indicator} at the next junction ${indicator === "right" ? "▶" : ""}` : "";
    element("hudIndicator").classList.toggle("blink", Boolean(indicator) && blink);
    element("hudHint").textContent = session.stunFor > 0 ? "Stunned!" : courier.hint;
    for (const ability of Object.values(session.abilities)) {
      const button = element(`ability-${ability.id}`);
      const fill = ability.active > 0 ? ability.active / ability.duration : ability.wait > 0 ? 1 - ability.wait / ability.cooldown : 1;
      button.classList.toggle("active", ability.active > 0);
      button.classList.toggle("ready", ability.wait <= 0);
      button.querySelector(".bar").style.width = `${Math.round(fill * 100)}%`;
      button.querySelector(".time").textContent = ability.active > 0 ? `${Math.ceil(ability.active)}s` : ability.wait > 0 ? `${Math.ceil(ability.wait)}s` : "ready";
    }
    element("countdown").style.display = session.state === "countdown" ? "flex" : "none";
    element("countdown").textContent = Math.ceil(session.countdown);
    element("toasts").innerHTML = session.toasts.map((toast) => `<div class="toast ${toast.tone}">${toast.text}</div>`).join("");
    if ((session.state === "won" || session.state === "lost") && element("endCard").style.display !== "block") endShow();
  }

  function endShow() {
    const { session } = viewer;
    const won = session.state === "won";
    element("endTitle").textContent = won ? "Delivered!" : "Delivery failed";
    element("endTitle").className = won ? "won" : "lost";
    element("endReason").textContent = won ? `Delivered in ${clock(session.elapsed)} with ${clock(session.timeLeft)} to spare.` : `${session.reason}.`;
    element("endStats").innerHTML = [
      ["Lives left", `${session.lives} / ${session.maxLives}`],
      ["Distance ridden", `${(session.stats.distance / 100).toFixed(2)} km`],
      ["Red lights run", session.stats.redLightsRun],
      ["Road blocks hit", session.stats.roadBlocksHit],
      ["Abilities used", session.stats.abilitiesUsed],
      ["Map explored", `${Math.round((100 * session.revealLog.length) / session.explored.length)}%`],
    ]
      .map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`)
      .join("");
    element("endCard").style.display = "block";
  }

  function statsRender(fps) {
    const { model, decorator, traffic } = viewer;
    const visibleCars = traffic.cars.filter((car) => car.alpha > 0.01).length;
    stats.innerHTML =
      `<strong>${model.label}</strong> · seed ${model.seed}<br>` +
      `${decorator.counts.buildings.toLocaleString()} buildings · ${decorator.counts.trees.toLocaleString()} trees<br>` +
      `${decorator.counts.lamps} street lamps · ${model.signalList.length} traffic lights<br>` +
      `${renderer.options.traffic ? visibleCars : 0} vehicles · ${fps} fps`;
  }

  // ---------- loop ----------

  let lastTime = performance.now();
  let fpsFrames = 0;
  let fpsTime = lastTime;
  let fps = 0;
  const clockStart = lastTime;

  function tick(now) {
    const delta = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;
    const time = (now - clockStart) / 1000;
    const { session, courier, traffic, bot } = viewer;
    if (renderer.options.play) {
      session.update(delta);
      bot.update(delta, courier.vehicle);
    }
    if (viewer.hurdleVersion !== session.hurdleVersion) {
      traffic.hurdlesSet(session.blockedTiles(), session.redSignals());
      viewer.hurdleVersion = session.hurdleVersion;
    }
    if (renderer.options.play) courier.update(delta);
    if (renderer.options.traffic) traffic.update(delta, time);
    renderer.frame(time);
    renderer.minimapDraw(minimap);
    if (renderer.options.play && viewer.framesDrawn % 3 === 0) hudRender();
    viewer.framesDrawn += 1;
    fpsFrames += 1;
    if (now - fpsTime > 500) {
      fps = Math.round((fpsFrames * 1000) / (now - fpsTime));
      fpsFrames = 0;
      fpsTime = now;
      statsRender(fps);
    }
    window.requestAnimationFrame(tick);
  }

  // ---------- mouse ----------

  let drag = null;
  canvas.addEventListener("pointerdown", (event) => {
    if (renderer.options.play) return;
    drag = { x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add("dragging");
  });
  canvas.addEventListener("pointermove", (event) => {
    if (drag) {
      if (renderer.options.follow) {
        renderer.options.follow = false;
        optionsApply();
      }
      renderer.panBy(event.clientX - drag.x, event.clientY - drag.y);
      drag = { x: event.clientX, y: event.clientY };
      tooltip.style.display = "none";
      return;
    }
    hoverUpdate(event.clientX, event.clientY);
  });
  const dragEnd = () => {
    drag = null;
    canvas.classList.remove("dragging");
  };
  canvas.addEventListener("pointerup", dragEnd);
  canvas.addEventListener("pointercancel", dragEnd);
  canvas.addEventListener("pointerleave", () => {
    renderer.hover = null;
    tooltip.style.display = "none";
  });
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      renderer.zoomAt(Math.exp(-event.deltaY * 0.0015), event.clientX, event.clientY);
    },
    { passive: false },
  );

  function hoverUpdate(screenX, screenY) {
    const tile = renderer.tileAt(screenX, screenY);
    if (renderer.options.play || !tile) {
      renderer.hover = null;
      tooltip.style.display = "none";
      return;
    }
    renderer.hover = tile;
    const info = viewer.model.describe(tile.x, tile.y);
    const index = viewer.model.index(tile.x, tile.y);
    const building = viewer.decorator.buildingName[index];
    const lot = viewer.decorator.lotType[index];
    const asset = building ? window.CityAssetManifest.assets.find((entry) => entry.name === building) : null;
    const lines = [`<strong>${info.title}</strong>`, `Tile ${tile.x}, ${tile.y} · ${info.district} (${info.zone})`];
    if (asset) lines.push(asset.label);
    else if (lot && lot !== "building") lines.push({ parking: "Parking lot", plaza: "Plaza", garden: "Garden", pool: "Back yard with pool", portal: "Tunnel portal" }[lot] || lot);
    for (const detail of info.details) lines.push(detail);
    tooltip.innerHTML = lines.join("<br>");
    tooltip.style.display = "block";
    tooltip.style.left = `${Math.min(screenX + 16, window.innerWidth - tooltip.offsetWidth - 8)}px`;
    tooltip.style.top = `${Math.min(screenY + 16, window.innerHeight - tooltip.offsetHeight - 8)}px`;
  }

  minimap.addEventListener("click", (event) => {
    if (renderer.options.play) return;
    const box = minimap.getBoundingClientRect();
    const [wx, wy] = renderer.minimapToWorld(((event.clientX - box.left) / box.width) * minimap.width, ((event.clientY - box.top) / box.height) * minimap.height);
    renderer.camera.x = wx;
    renderer.camera.y = wy;
  });

  // ---------- toolbar ----------

  const zoomCentre = (factor) => renderer.zoomAt(factor, renderer.viewWidth / 2, renderer.viewHeight / 2);
  const goTo = (point) => renderer.centreOnTile(point.x + 0.5, point.y + 0.5, Math.max(renderer.camera.zoom, 1.4));
  const restart = () => mapShow(viewer.model.seed);
  const nextMap = () => {
    const list = window.CityMapData;
    const index = list.findIndex((map) => map.seed === viewer.model.seed);
    mapShow(list[(index + 1) % list.length].seed);
  };

  element("zoomInButton").addEventListener("click", () => zoomCentre(1.3));
  element("zoomOutButton").addEventListener("click", () => zoomCentre(1 / 1.3));
  element("fitButton").addEventListener("click", () => renderer.fit());
  element("startButton").addEventListener("click", () => goTo(viewer.model.start));
  element("deliveryButton").addEventListener("click", () => goTo(viewer.model.delivery));
  element("followButton").addEventListener("click", () => {
    renderer.options.follow = !renderer.options.follow;
    if (renderer.options.follow) renderer.camera.zoom = Math.max(renderer.camera.zoom, 1.3);
    optionsApply();
  });
  element("modeButton").addEventListener("click", () => {
    renderer.options.play = !renderer.options.play;
    if (renderer.options.play) {
      renderer.camera.zoom = 1.5;
      renderer.cameraSnap = true;
    } else {
      renderer.fit();
    }
    optionsApply();
  });
  element("autoButton").addEventListener("click", () => {
    viewer.courier.autoSet(!viewer.courier.auto);
    optionsApply();
  });
  element("restartButton").addEventListener("click", restart);
  element("againButton").addEventListener("click", restart);
  element("nextButton").addEventListener("click", nextMap);
  element("nightButton").addEventListener("click", () => {
    renderer.options.night = !renderer.options.night;
    renderer.minimapFog = null;
    optionsApply();
  });
  element("trafficToggle").addEventListener("change", (event) => (renderer.options.traffic = event.target.checked));
  element("saboteurToggle").addEventListener("change", (event) => (viewer.bot.enabled = event.target.checked));
  element("featuresToggle").addEventListener("change", (event) => (renderer.options.features = event.target.checked));
  element("gridToggle").addEventListener("change", (event) => (renderer.options.grid = event.target.checked));
  mapSelect.addEventListener("change", () => {
    mapShow(mapSelect.value);
    mapSelect.blur();
  });
  for (const id of ["boost", "shield", "reveal"]) element(`ability-${id}`).addEventListener("click", () => viewer.session.abilityUse(id));

  // ---------- keyboard ----------

  const held = new Set();
  const driveKeys = { arrowup: "up", arrowdown: "down" };
  window.addEventListener("keydown", (event) => {
    const typing = event.target instanceof HTMLInputElement && event.target.type !== "checkbox";
    if (event.target instanceof HTMLSelectElement || typing) return;
    const key = event.key.toLowerCase();
    const play = renderer.options.play;
    if (play && key.startsWith("arrow")) event.preventDefault();
    if (key === "n") element("nightButton").click();
    else if (key === "+" || key === "=") zoomCentre(1.25);
    else if (key === "-" || key === "_") zoomCentre(1 / 1.25);
    else if (play) {
      const courier = viewer.courier;
      if (driveKeys[key]) courier.input[driveKeys[key]] = true;
      else if ((key === "arrowleft" || key === "arrowright") && !event.repeat) courier.steer(key === "arrowleft" ? "left" : "right");
      else if (key === "q") viewer.session.abilityUse("boost");
      else if (key === "w") viewer.session.abilityUse("shield");
      else if (key === "e") viewer.session.abilityUse("reveal");
      else if (key === "p") element("autoButton").click();
      else if (key === "r") restart();
      else if (key === "enter" && element("endCard").style.display === "block") nextMap();
    } else if (key === "f") renderer.fit();
    else if (key === "c") element("followButton").click();
    else if (key === "s" && event.shiftKey) goTo(viewer.model.start);
    else if (key === "d" && event.shiftKey) goTo(viewer.model.delivery);
    else held.add(key);
  });
  window.addEventListener("keyup", (event) => {
    const key = event.key.toLowerCase();
    held.delete(key);
    if (driveKeys[key] && viewer.courier) viewer.courier.input[driveKeys[key]] = false;
  });
  window.addEventListener("blur", () => {
    held.clear();
    if (viewer.courier) viewer.courier.input = { up: false, down: false };
  });
  window.setInterval(() => {
    if (renderer.options.play) return;
    const step = 14;
    if (held.has("arrowleft") || held.has("a")) renderer.panBy(step, 0);
    if (held.has("arrowright") || held.has("d")) renderer.panBy(-step, 0);
    if (held.has("arrowup") || held.has("w")) renderer.panBy(0, step);
    if (held.has("arrowdown") || held.has("s")) renderer.panBy(0, -step);
  }, 16);

  window.addEventListener("resize", () => renderer.resize());

  // ---------- start ----------

  viewer.ready = sprites
    .load((done, total) => {
      loading.textContent = `Loading city assets… ${done} / ${total}`;
    })
    .then(() => {
      renderer.options.play = parameters.get("mode") !== "view";
      renderer.options.night = parameters.get("night") === "1";
      renderer.options.traffic = parameters.get("traffic") !== "0";
      renderer.options.features = parameters.get("routes") !== "0";
      renderer.options.grid = parameters.get("grid") === "1";
      renderer.options.follow = parameters.get("follow") === "1";
      element("trafficToggle").checked = renderer.options.traffic;
      element("featuresToggle").checked = renderer.options.features;
      element("gridToggle").checked = renderer.options.grid;
      element("saboteurToggle").checked = parameters.get("saboteur") !== "0";
      mapShow(parameters.get("seed") || window.CityMapData[0].seed);
      if (!renderer.options.play) {
        if (renderer.options.follow) renderer.camera.zoom = Number(parameters.get("zoom")) || 1.6;
        if (parameters.get("tile")) {
          const named = { downtown: viewer.model.downtown, start: viewer.model.start, delivery: viewer.model.delivery }[parameters.get("tile")];
          const [x, y] = named ? [named.x, named.y] : parameters.get("tile").split(",").map(Number);
          renderer.centreOnTile(x + 0.5, y + 0.5, Number(parameters.get("zoom")) || 1.2);
        } else if (parameters.get("zoom")) {
          renderer.camera.zoom = Number(parameters.get("zoom"));
        }
      }
      if (parameters.get("ui") === "0") document.body.classList.add("no-ui");
      optionsApply();
      loading.style.display = "none";
      statsRender(0);
      window.requestAnimationFrame(tick);
    })
    .catch((error) => {
      fail(`${error.message}. If you opened the file directly and your browser blocks local files, serve the folder instead: <code>php -S 127.0.0.1:5190</code>.`);
      throw error;
    });
})((window.CityMap = window.CityMap || {}));
