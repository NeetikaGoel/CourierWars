// Wires the page: loads the sprites, builds the chosen map, runs the animation loop and handles
// mouse, keyboard and the toolbar. URL options (handy for screenshots):
//   ?seed=20260531  map to show        &night=1      start at night
//   &tile=48,48     centre on a tile   &zoom=1.2     zoom level
//   &traffic=0 &routes=0 &grid=1 &route=0 (courier route) &follow=1 (follow the courier)
//   &ui=0 (hide the panels)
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

  const viewer = { ready: null, renderer: null, model: null, decorator: null, traffic: null, courier: null, framesDrawn: 0 };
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

  function mapShow(seed) {
    const data = window.CityMapData.find((map) => String(map.seed) === String(seed)) || window.CityMapData[0];
    mapSelect.value = String(data.seed);
    const model = new CityMap.CityMapModel(data);
    const decorator = new CityMap.CityDecorator(model).build();
    const traffic = new CityMap.TrafficSimulation(model);
    const courier = new CityMap.CourierRunner(model);
    Object.assign(viewer, { model, decorator, traffic, courier });
    renderer.mapSet(model, decorator, traffic, courier);
  }

  function optionsApply() {
    document.body.classList.toggle("night", renderer.options.night);
    element("nightButton").classList.toggle("active", renderer.options.night);
    element("nightButton").textContent = renderer.options.night ? "Day" : "Night";
    element("followButton").classList.toggle("active", renderer.options.follow);
  }

  function statsRender(fps) {
    const { model, decorator, traffic, courier } = viewer;
    const courierAt = courier.placement();
    const visibleCars = traffic.cars.filter((car) => car.alpha > 0.01).length;
    stats.innerHTML =
      `<strong>${model.label}</strong> · seed ${model.seed}<br>` +
      `Courier route: ${courier.length} tiles` + (courierAt ? ` · ${courierAt.tilesLeft} to go` : "") + `<br>` +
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
    const delta = (now - lastTime) / 1000;
    lastTime = now;
    const time = (now - clockStart) / 1000;
    if (renderer.options.traffic) viewer.traffic.update(delta, time);
    viewer.courier.update(delta);
    renderer.frame(time);
    renderer.minimapDraw(minimap);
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

  // ---------- input ----------

  let drag = null;
  canvas.addEventListener("pointerdown", (event) => {
    drag = { x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add("dragging");
  });
  canvas.addEventListener("pointermove", (event) => {
    if (drag) {
      if (renderer.options.follow && (event.clientX !== drag.x || event.clientY !== drag.y)) {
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
    renderer.hover = tile;
    if (!tile) {
      tooltip.style.display = "none";
      return;
    }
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
    const left = Math.min(screenX + 16, window.innerWidth - tooltip.offsetWidth - 8);
    const top = Math.min(screenY + 16, window.innerHeight - tooltip.offsetHeight - 8);
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  }

  minimap.addEventListener("click", (event) => {
    const box = minimap.getBoundingClientRect();
    const mx = ((event.clientX - box.left) / box.width) * minimap.width;
    const my = ((event.clientY - box.top) / box.height) * minimap.height;
    const [wx, wy] = renderer.minimapToWorld(mx, my);
    renderer.camera.x = wx;
    renderer.camera.y = wy;
  });

  const zoomCentre = (factor) => renderer.zoomAt(factor, renderer.viewWidth / 2, renderer.viewHeight / 2);
  const goTo = (point) => renderer.centreOnTile(point.x + 0.5, point.y + 0.5, Math.max(renderer.camera.zoom, 1.4));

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
  element("routeToggle").addEventListener("change", (event) => (renderer.options.route = event.target.checked));
  element("nightButton").addEventListener("click", () => {
    renderer.options.night = !renderer.options.night;
    optionsApply();
  });
  element("trafficToggle").addEventListener("change", (event) => (renderer.options.traffic = event.target.checked));
  element("featuresToggle").addEventListener("change", (event) => (renderer.options.features = event.target.checked));
  element("gridToggle").addEventListener("change", (event) => (renderer.options.grid = event.target.checked));
  mapSelect.addEventListener("change", () => mapShow(mapSelect.value));

  const held = new Set();
  window.addEventListener("keydown", (event) => {
    const typing = event.target instanceof HTMLInputElement && event.target.type !== "checkbox";
    if (event.target instanceof HTMLSelectElement || typing) return;
    const key = event.key.toLowerCase();
    if (key === "+" || key === "=") zoomCentre(1.25);
    else if (key === "-" || key === "_") zoomCentre(1 / 1.25);
    else if (key === "f") renderer.fit();
    else if (key === "n") element("nightButton").click();
    else if (key === "c") element("followButton").click();
    else if (key === "s" && event.shiftKey) goTo(viewer.model.start);
    else if (key === "d" && event.shiftKey) goTo(viewer.model.delivery);
    else held.add(key);
  });
  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.setInterval(() => {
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
      mapShow(parameters.get("seed") || window.CityMapData[0].seed);
      renderer.options.night = parameters.get("night") === "1";
      renderer.options.traffic = parameters.get("traffic") !== "0";
      renderer.options.features = parameters.get("routes") !== "0";
      renderer.options.grid = parameters.get("grid") === "1";
      renderer.options.route = parameters.get("route") !== "0";
      renderer.options.follow = parameters.get("follow") === "1";
      element("routeToggle").checked = renderer.options.route;
      if (renderer.options.follow) renderer.camera.zoom = Number(parameters.get("zoom")) || 1.6;
      element("trafficToggle").checked = renderer.options.traffic;
      element("featuresToggle").checked = renderer.options.features;
      element("gridToggle").checked = renderer.options.grid;
      if (parameters.get("tile")) {
        const named = { downtown: viewer.model.downtown, start: viewer.model.start, delivery: viewer.model.delivery }[parameters.get("tile")];
        const [x, y] = named ? [named.x, named.y] : parameters.get("tile").split(",").map(Number);
        renderer.centreOnTile(x + 0.5, y + 0.5, Number(parameters.get("zoom")) || 1.2);
      } else if (parameters.get("zoom")) {
        renderer.camera.zoom = Number(parameters.get("zoom"));
      }
      if (parameters.get("ui") === "0") {
        for (const id of ["toolbar", "stats", "legend", "minimapPanel"]) element(id).style.display = "none";
      }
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
