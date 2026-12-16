// Wires the page: loads the sprites, builds the chosen map, runs the game loop and handles the
// keyboard, mouse and toolbar. Play mode (default) is a courier run with the game's rules: the
// courier rides tile by tile with the arrow keys, the saboteur (bot, or a second player with the
// mouse) plays hurdles from the game's deck. The map viewer (?mode=view) shows the whole city.
//   ?seed=20260531  map to play       &mode=view   map viewer       &night=1   start at night
//   &auto=1 autopilot   &saboteur=bot|player|off   &traffic=0   &grid=1   &ui=0 (hide panels)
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

  const viewer = { ready: null, renderer: null, model: null, decorator: null, traffic: null, courier: null, session: null, deck: null, bot: null, card: null, framesDrawn: 0 };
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
    const courier = new CityMap.TileCourier(model, traffic, session);
    const deck = new CityMap.SaboteurDeck(model, traffic, session);
    const bot = new CityMap.SaboteurBot(model, deck);
    if (parameters.get("auto") === "1") courier.auto = true;
    Object.assign(viewer, { model, decorator, traffic, courier, session, deck, bot, card: null, hurdleVersion: -1 });
    saboteurModeApply();
    renderer.mapSet(model, decorator, traffic, courier, session);
    if (renderer.options.play) {
      renderer.camera.zoom = Number(parameters.get("zoom")) || 1.2;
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
    element("hudHint").textContent = courier.hint;
    saboteurRender();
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
      ["Hurdles played", viewer.deck.placed],
      ["Red lights run", session.stats.redLightsRun],
      ["Closed roads met", session.stats.roadBlocksHit],
      ["Abilities used", session.stats.abilitiesUsed],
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
      viewer.deck.update(delta);
      if (saboteurMode() === "bot") bot.update(delta, courier);
    }
    if (viewer.hurdleVersion !== session.hurdleVersion) {
      traffic.hurdlesSet(session.blockedTiles(), session.redSignals());
      viewer.hurdleVersion = session.hurdleVersion;
    }
    if (renderer.options.play) courier.update(delta);
    if (renderer.options.traffic) traffic.update(delta, time);
    renderer.frame(time);
    renderer.minimapDraw(minimap);
    if (renderer.options.play && viewer.framesDrawn % 3 === 0) {
      hudRender();
      // the map scrolls under a still mouse, so the placement preview follows it
      if (viewer.card && viewer.pointer) hurdlePreview(renderer.tileAt(viewer.pointer.x, viewer.pointer.y));
    }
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
    if (renderer.options.play) {
      if (event.button === 0) hurdleDrop(renderer.tileAt(event.clientX, event.clientY));
      return;
    }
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
    viewer.pointer = { x: event.clientX, y: event.clientY };
    if (renderer.options.play) hurdlePreview(renderer.tileAt(event.clientX, event.clientY));
    else hoverUpdate(event.clientX, event.clientY);
  });
  canvas.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    cardSelect(null);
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
    const box = minimap.getBoundingClientRect();
    const [wx, wy] = renderer.minimapToWorld(((event.clientX - box.left) / box.width) * minimap.width, ((event.clientY - box.top) / box.height) * minimap.height);
    if (renderer.options.play) {
      const x = Math.floor((wx / 32 + wy / 16) / 2);
      const y = Math.floor((wy / 16 - wx / 32) / 2);
      if (viewer.model.inside(x, y)) hurdleDrop({ x, y });
      return;
    }
    renderer.camera.x = wx;
    renderer.camera.y = wy;
  });

  // ---------- saboteur ----------

  const saboteurMode = () => element("saboteurMode").value;

  function saboteurModeApply() {
    const mode = saboteurMode();
    document.body.classList.toggle("saboteur-off", mode === "off");
    document.body.classList.toggle("saboteur-player", mode === "player");
    element("saboteurWho").textContent = { bot: "· bot", player: "· 2nd player", off: "" }[mode];
    element("saboteurHint").textContent = mode === "player" ? "Pick a hurdle (1–5), then click a road on the map or minimap. Right-click cancels." : "The bot plays from the same deck. Switch to 2nd player to play it yourself.";
    cardSelect(null);
  }

  function cardsBuild() {
    element("cards").innerHTML = Object.entries(CityMap.HURDLE_RULES)
      .map(([type, rule]) => `<button type="button" class="card" id="card-${type}" title="${rule.text}"><b>${rule.key}</b> ${rule.label}<small>${rule.cost} energy · <span class="wait"></span></small></button>`)
      .join("");
    for (const type of Object.keys(CityMap.HURDLE_RULES)) element(`card-${type}`).addEventListener("click", () => cardSelect(viewer.card === type ? null : type));
  }

  function cardSelect(type) {
    viewer.card = saboteurMode() === "player" ? type : null;
    renderer.placementPreview = null;
    for (const button of document.querySelectorAll(".card")) button.classList.toggle("selected", button.id === `card-${viewer.card}`);
  }

  function hurdlePreview(tile) {
    if (!viewer.card || !tile) {
      renderer.placementPreview = null;
      return;
    }
    const { reason, place } = viewer.deck.check(viewer.card, tile.x, tile.y, viewer.courier.tile);
    renderer.placementPreview = place ? { tiles: place.tiles, ok: !reason } : null;
    element("saboteurHint").textContent = reason || `Click to play ${CityMap.HURDLE_RULES[viewer.card].label}`;
  }

  function hurdleDrop(tile) {
    if (!viewer.card || !tile) return;
    const reason = viewer.deck.place(viewer.card, tile.x, tile.y, viewer.courier.tile);
    element("saboteurHint").textContent = reason || "Played! Pick the next hurdle.";
    if (!reason) cardSelect(null);
  }

  function saboteurRender() {
    const deck = viewer.deck;
    element("energyFill").style.width = `${(100 * deck.energy) / CityMap.HURDLE_ENERGY_MAX}%`;
    element("energyText").textContent = `${Math.floor(deck.energy)} energy`;
    for (const [type, rule] of Object.entries(CityMap.HURDLE_RULES)) {
      const button = element(`card-${type}`);
      const wait = deck.wait[type];
      button.disabled = saboteurMode() !== "player" || wait > 0 || deck.energy < rule.cost;
      button.querySelector(".wait").textContent = wait > 0 ? `${Math.ceil(wait)} s` : `${rule.duration} s`;
    }
  }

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
      renderer.camera.zoom = 1.2;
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
  element("saboteurMode").addEventListener("change", () => {
    saboteurModeApply();
    element("saboteurMode").blur();
  });
  element("featuresToggle").addEventListener("change", (event) => (renderer.options.features = event.target.checked));
  element("gridToggle").addEventListener("change", (event) => (renderer.options.grid = event.target.checked));
  mapSelect.addEventListener("change", () => {
    mapShow(mapSelect.value);
    mapSelect.blur();
  });
  for (const id of ["boost", "shield", "reveal"]) element(`ability-${id}`).addEventListener("click", () => viewer.session.abilityUse(id));

  // ---------- keyboard ----------

  const held = new Set();
  const arrowNames = { arrowup: "up", arrowright: "right", arrowdown: "down", arrowleft: "left" };
  const cardKeys = Object.fromEntries(Object.entries(CityMap.HURDLE_RULES).map(([type, rule]) => [rule.key, type]));
  window.addEventListener("keydown", (event) => {
    const typing = event.target instanceof HTMLInputElement && event.target.type !== "checkbox";
    if (event.target instanceof HTMLSelectElement || typing) return;
    const key = event.key.toLowerCase();
    const play = renderer.options.play;
    if (play && (key.startsWith("arrow") || key === " ")) event.preventDefault();
    if (key === "n") element("nightButton").click();
    else if (key === "+" || key === "=") zoomCentre(1.25);
    else if (key === "-" || key === "_") zoomCentre(1 / 1.25);
    else if (play) {
      const courier = viewer.courier;
      if (arrowNames[key]) {
        if (!event.repeat) courier.press(arrowNames[key]);
      } else if (key === " ") courier.brake = true;
      else if (cardKeys[key]) cardSelect(viewer.card === cardKeys[key] ? null : cardKeys[key]);
      else if (key === "escape") cardSelect(null);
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
    if (key === " " && viewer.courier) viewer.courier.brake = false;
  });
  window.addEventListener("blur", () => {
    held.clear();
    if (viewer.courier) viewer.courier.brake = false;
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
      const saboteur = parameters.get("saboteur");
      element("saboteurMode").value = saboteur === "0" || saboteur === "off" ? "off" : saboteur === "player" ? "player" : "bot";
      cardsBuild();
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
