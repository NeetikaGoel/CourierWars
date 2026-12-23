// Draws the city on a canvas: cached ground chunks, then every standing sprite (buildings, trees,
// props, cars) in back-to-front order, with night lighting, game-feature overlays and a minimap.
// In play mode the camera follows the courier, unexplored blocks sit under fog (on the map and
// the minimap) and the delivery point shows as a beacon with an arrow at the screen edge.
(function (CityMap) {
  "use strict";

  const HALF_WIDTH = 32;
  const HALF_HEIGHT = 16;
  const CHUNK_TILES = 16;
  const RASTER_SCALE = 2;
  const SLAB_DEPTH = 40;
  const CHUNK_PIXEL_BUDGET = 48e6;
  const MINIMAP_SCALE = 1.25;
  const OVERVIEW_ZOOM = 0.45;
  const OVERVIEW_SCALE = 0.5;
  const COURIER_SCALE = 1.6;
  const RED_SIGNAL_SCALE = 1.7; // a Saboteur red light stands out from the green ones

  function world(x, y) {
    return [(x - y) * HALF_WIDTH, (x + y) * HALF_HEIGHT];
  }

  // ---------- sprites ----------

  class SpriteLibrary {
    constructor(manifest, baseUrl) {
      this.manifest = manifest;
      this.baseUrl = baseUrl;
      this.day = new Map();
      this.night = new Map();
    }

    load(onProgress) {
      const jobs = [];
      for (const asset of this.manifest.assets) {
        jobs.push([asset, asset.file, this.day]);
        jobs.push([asset, asset.nightFile, this.night]);
      }
      let done = 0;
      return Promise.all(
        jobs.map(
          ([asset, file, target]) =>
            new Promise((resolve, reject) => {
              const image = new Image();
              image.onload = () => {
                // a sharp copy for zooming in and a small one that is cheaper to draw zoomed out
                const raster = (scale) => {
                  const canvas = document.createElement("canvas");
                  canvas.width = asset.width * scale;
                  canvas.height = asset.height * scale;
                  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
                  return canvas;
                };
                target.set(asset.name, { canvas: raster(RASTER_SCALE), small: raster(1), width: asset.width, height: asset.height, anchorX: asset.anchorX, anchorY: asset.anchorY });
                done += 1;
                if (onProgress) onProgress(done, jobs.length);
                resolve();
              };
              image.onerror = () => reject(new Error(`Could not load ${this.baseUrl}${file}`));
              image.src = this.baseUrl + file;
            }),
        ),
      );
    }

    get(name, night) {
      return (night ? this.night : this.day).get(name) || this.day.get(name);
    }
  }

  // ---------- renderer ----------

  class CityRenderer {
    constructor(canvas, sprites) {
      this.canvas = canvas;
      this.context = canvas.getContext("2d");
      this.sprites = sprites;
      this.camera = { x: 0, y: 1536, zoom: 0.25 };
      // followCamera: false lets the player move the camera freely (the game's saboteur); courierTag
      // replaces the "YOU" tag over the courier
      this.options = { night: false, traffic: true, features: true, grid: false, follow: false, play: true, followCamera: true, courierTag: "" };
      this.chunks = new Map();
      this.chunkPixels = 0;
      this.hover = null;
      this.glow = this.glowCreate();
      this.resize();
    }

    mapSet(model, decorator, traffic, courier, session) {
      this.model = model;
      this.decorator = decorator;
      this.traffic = traffic;
      this.courier = courier;
      this.session = session;
      this.fogBuild();
      this.painter = new CityMap.GroundPainter(model, decorator);
      this.chunks.clear();
      this.chunkPixels = 0;
      this.overview = null;
      for (const object of decorator.objects) {
        const [wx, wy] = world(object.x, object.y);
        const sprite = this.sprites.get(object.sprite, false);
        object.wx = wx;
        object.wy = wy;
        object.left = wx - sprite.anchorX * object.scale;
        object.top = wy - sprite.anchorY * object.scale;
        object.right = object.left + sprite.width * object.scale;
        object.bottom = object.top + sprite.height * object.scale;
      }
      this.featureTiles = [];
      for (let y = 0; y < model.height; y += 1) {
        for (let x = 0; x < model.width; x += 1) {
          const code = model.code(x, y);
          if (code === "T" || code === "U" || code === "S") this.featureTiles.push({ x, y, code, axis: model.pathAxis(x, y, code === "S" ? ["S"] : ["T", "U"]) });
        }
      }
      this.minimapBuild();
      this.fit();
    }

    resize() {
      const ratio = window.devicePixelRatio || 1;
      this.pixelRatio = ratio;
      this.viewWidth = this.canvas.clientWidth || window.innerWidth;
      this.viewHeight = this.canvas.clientHeight || window.innerHeight;
      this.canvas.width = Math.round(this.viewWidth * ratio);
      this.canvas.height = Math.round(this.viewHeight * ratio);
    }

    mapWorldSize() {
      return { width: (this.model.width + this.model.height) * HALF_WIDTH, height: (this.model.width + this.model.height) * HALF_HEIGHT + SLAB_DEPTH };
    }

    fitZoom() {
      const size = this.mapWorldSize();
      return Math.min(this.viewWidth / (size.width * 1.04), (this.viewHeight - 90) / (size.height * 1.06));
    }

    fit() {
      const size = this.mapWorldSize();
      this.camera.zoom = this.fitZoom();
      this.camera.x = ((this.model.width - this.model.height) * HALF_WIDTH) / 2;
      this.camera.y = size.height / 2 - 30 / this.camera.zoom;
    }

    zoomLimits() {
      return this.options.play && this.options.followCamera ? [0.6, 3] : [Math.min(0.6, this.fitZoom() * 0.7), 3];
    }

    // ---------- fog of war ----------

    // version 3 shows the whole city: the fog code below stays for the lane-driving version only
    fogOn() {
      return false;
    }

    explored(x, y) {
      return !this.fogOn() || this.session.explored[Math.floor(y) * this.model.width + Math.floor(x)] === 1;
    }

    fogBuild() {
      const model = this.model;
      this.fogMask = document.createElement("canvas");
      this.fogMask.width = model.width;
      this.fogMask.height = model.height;
      const context = this.fogMask.getContext("2d");
      context.fillStyle = "#000";
      context.fillRect(0, 0, model.width, model.height);
      this.fogDone = 0;
      this.fogLayer = this.fogLayer || document.createElement("canvas");
      this.minimapFog = null;
      this.clouds = { day: this.cloudsBuild(false), night: this.cloudsBuild(true) };
    }

    cloudsBuild(night) {
      const canvas = document.createElement("canvas");
      canvas.width = 512;
      canvas.height = 512;
      const context = canvas.getContext("2d");
      context.fillStyle = night ? "#121a33" : "#dfe7ec";
      context.fillRect(0, 0, 512, 512);
      const random = CityMap.TrafficSimulation.mulberry(7);
      for (let index = 0; index < 70; index += 1) {
        const x = random() * 512;
        const y = random() * 512;
        const radius = 30 + random() * 110;
        const light = random() < 0.6;
        for (const [ox, oy] of [[0, 0], [512, 0], [-512, 0], [0, 512], [0, -512]]) {
          const gradient = context.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, radius);
          const colour = night ? (light ? "40,52,90" : "5,8,20") : light ? "255,255,255" : "150,165,178";
          gradient.addColorStop(0, `rgba(${colour},${light ? 0.45 : 0.25})`);
          gradient.addColorStop(1, `rgba(${colour},0)`);
          context.fillStyle = gradient;
          context.fillRect(x + ox - radius, y + oy - radius, radius * 2, radius * 2);
        }
      }
      return canvas;
    }

    // newly explored tiles are cut out of the fog masks (main view and minimap)
    fogUpdate() {
      const log = this.session.revealLog;
      if (this.fogDone === log.length) return;
      const context = this.fogMask.getContext("2d");
      const model = this.model;
      const mini = this.minimapFog ? this.minimapFog.getContext("2d") : null;
      for (let index = this.fogDone; index < log.length; index += 1) {
        const x = log[index] % model.width;
        const y = (log[index] - x) / model.width;
        context.clearRect(x, y, 1, 1);
        if (mini) mini.clearRect((x - y + model.height - 1) * MINIMAP_SCALE - 0.5, ((x + y) / 2) * MINIMAP_SCALE - 0.5, 2 * MINIMAP_SCALE + 1, MINIMAP_SCALE + 1);
      }
      this.fogDone = log.length;
    }

    fogDraw(time) {
      const ratio = this.pixelRatio;
      const zoom = this.camera.zoom;
      const layer = this.fogLayer;
      if (layer.width !== this.canvas.width || layer.height !== this.canvas.height) {
        layer.width = this.canvas.width;
        layer.height = this.canvas.height;
      }
      const context = layer.getContext("2d");
      context.globalCompositeOperation = "source-over";
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, layer.width, layer.height);
      const originX = (this.viewWidth / 2 - this.camera.x * zoom) * ratio;
      const originY = (this.viewHeight / 2 - this.camera.y * zoom) * ratio;
      context.setTransform(zoom * ratio, 0, 0, zoom * ratio, originX, originY);
      context.transform(HALF_WIDTH, HALF_HEIGHT, -HALF_WIDTH, HALF_HEIGHT, 0, 0);
      context.imageSmoothingEnabled = true;
      context.drawImage(this.fogMask, 0, 0);
      context.globalCompositeOperation = "source-in";
      context.setTransform(1, 0, 0, 1, 0, 0);
      const pattern = context.createPattern(this.clouds[this.options.night ? "night" : "day"], "repeat");
      pattern.setTransform(new DOMMatrix().translate(originX + time * 6 * ratio, originY).scale(zoom * ratio * 1.5));
      context.fillStyle = pattern;
      context.fillRect(0, 0, layer.width, layer.height);
      const main = this.context;
      main.save();
      main.setTransform(1, 0, 0, 1, 0, 0);
      main.drawImage(layer, 0, 0);
      main.restore();
    }

    zoomAt(factor, screenX, screenY) {
      const [minZoom, maxZoom] = this.zoomLimits();
      const before = this.screenToWorld(screenX, screenY);
      this.camera.zoom = Math.max(minZoom, Math.min(maxZoom, this.camera.zoom * factor));
      const after = this.screenToWorld(screenX, screenY);
      this.camera.x += before[0] - after[0];
      this.camera.y += before[1] - after[1];
    }

    panBy(screenDx, screenDy) {
      this.camera.x -= screenDx / this.camera.zoom;
      this.camera.y -= screenDy / this.camera.zoom;
    }

    centreOnTile(x, y, zoom) {
      const [wx, wy] = world(x, y);
      this.camera.x = wx;
      this.camera.y = wy;
      if (zoom) this.camera.zoom = zoom;
    }

    screenToWorld(screenX, screenY) {
      return [(screenX - this.viewWidth / 2) / this.camera.zoom + this.camera.x, (screenY - this.viewHeight / 2) / this.camera.zoom + this.camera.y];
    }

    tileAt(screenX, screenY) {
      const [wx, wy] = this.screenToWorld(screenX, screenY);
      const u = (wx / HALF_WIDTH + wy / HALF_HEIGHT) / 2;
      const v = (wy / HALF_HEIGHT - wx / HALF_WIDTH) / 2;
      const x = Math.floor(u);
      const y = Math.floor(v);
      return this.model.inside(x, y) ? { x, y } : null;
    }

    viewRect() {
      const [left, top] = this.screenToWorld(0, 0);
      const [right, bottom] = this.screenToWorld(this.viewWidth, this.viewHeight);
      return { left, top, right, bottom };
    }

    // ---------- ground chunks ----------

    chunkBounds(cx, cy) {
      const x0 = cx * CHUNK_TILES;
      const y0 = cy * CHUNK_TILES;
      const x1 = Math.min(x0 + CHUNK_TILES, this.model.width);
      const y1 = Math.min(y0 + CHUNK_TILES, this.model.height);
      return { x0, y0, x1, y1, left: (x0 - y1) * HALF_WIDTH - 2, right: (x1 - y0) * HALF_WIDTH + 2, top: (x0 + y0) * HALF_HEIGHT - 10, bottom: (x1 + y1) * HALF_HEIGHT + 2 };
    }

    chunkGet(cx, cy, scale) {
      const key = `${cx}:${cy}:${scale}`;
      const cached = this.chunks.get(key);
      if (cached) {
        this.chunks.delete(key);
        this.chunks.set(key, cached);
        return cached;
      }
      const bounds = this.chunkBounds(cx, cy);
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil((bounds.right - bounds.left) * scale);
      canvas.height = Math.ceil((bounds.bottom - bounds.top) * scale);
      const context = canvas.getContext("2d");
      context.setTransform(scale, 0, 0, scale, -bounds.left * scale, -bounds.top * scale);
      for (let y = bounds.y0; y < bounds.y1; y += 1) {
        for (let x = bounds.x0; x < bounds.x1; x += 1) this.painter.tilePaint(context, x, y);
      }
      const chunk = { canvas, bounds, pixels: canvas.width * canvas.height };
      this.chunks.set(key, chunk);
      this.chunkPixels += chunk.pixels;
      while (this.chunkPixels > CHUNK_PIXEL_BUDGET && this.chunks.size > 1) {
        const [oldestKey, oldest] = this.chunks.entries().next().value;
        this.chunks.delete(oldestKey);
        this.chunkPixels -= oldest.pixels;
      }
      return chunk;
    }

    groundDraw(view, forcedScale) {
      const context = this.context;
      const want = this.camera.zoom * this.pixelRatio;
      const scale = forcedScale || (want <= 0.5 ? 0.5 : want <= 1 ? 1 : 2);
      const columns = Math.ceil(this.model.width / CHUNK_TILES);
      const rows = Math.ceil(this.model.height / CHUNK_TILES);
      for (let cy = 0; cy < rows; cy += 1) {
        for (let cx = 0; cx < columns; cx += 1) {
          const bounds = this.chunkBounds(cx, cy);
          if (bounds.right < view.left || bounds.left > view.right || bounds.bottom < view.top || bounds.top > view.bottom) continue;
          const chunk = this.chunkGet(cx, cy, scale);
          context.drawImage(chunk.canvas, bounds.left, bounds.top, chunk.canvas.width / scale, chunk.canvas.height / scale);
        }
      }
    }

    slabDraw() {
      const context = this.context;
      const night = this.options.night;
      const [leftX, leftY] = world(0, this.model.height);
      const [bottomX, bottomY] = world(this.model.width, this.model.height);
      const [rightX, rightY] = world(this.model.width, 0);
      const face = (points, colour) => {
        context.beginPath();
        context.moveTo(points[0][0], points[0][1]);
        for (const [px, py] of points.slice(1)) context.lineTo(px, py);
        context.closePath();
        context.fillStyle = colour;
        context.fill();
      };
      face([[leftX, leftY], [bottomX, bottomY], [bottomX, bottomY + SLAB_DEPTH], [leftX, leftY + SLAB_DEPTH]], night ? "#2e2a2a" : "#8a7457");
      face([[bottomX, bottomY], [rightX, rightY], [rightX, rightY + SLAB_DEPTH], [bottomX, bottomY + SLAB_DEPTH]], night ? "#242122" : "#6f5b44");
      face([[leftX, leftY], [bottomX, bottomY], [bottomX, bottomY + 7], [leftX, leftY + 7]], night ? "#2b3d28" : "#5f8f3f");
      face([[bottomX, bottomY], [rightX, rightY], [rightX, rightY + 7], [bottomX, bottomY + 7]], night ? "#223220" : "#4f7a34");
      context.strokeStyle = night ? "rgba(0,0,0,0.25)" : "rgba(60,40,20,0.25)";
      context.lineWidth = 1;
      for (const depth of [18, 29]) {
        context.beginPath();
        context.moveTo(leftX, leftY + depth);
        context.lineTo(bottomX, bottomY + depth);
        context.lineTo(rightX, rightY + depth);
        context.stroke();
      }
    }

    // ---------- overlays ----------

    tileDiamond(x, y, inset = 0) {
      const corner = CityMap.GroundPainter.corner;
      const points = [corner(x, y, inset, inset), corner(x, y, 1 - inset, inset), corner(x, y, 1 - inset, 1 - inset), corner(x, y, inset, 1 - inset)];
      const context = this.context;
      context.beginPath();
      context.moveTo(points[0][0], points[0][1]);
      for (const [px, py] of points.slice(1)) context.lineTo(px, py);
      context.closePath();
    }

    featuresDraw(view) {
      const context = this.context;
      const corner = CityMap.GroundPainter.corner;
      for (const tile of this.featureTiles) {
        const [wx, wy] = world(tile.x + 0.5, tile.y + 0.5);
        if (wx < view.left - 40 || wx > view.right + 40 || wy < view.top - 40 || wy > view.bottom + 40) continue;
        const tunnel = tile.code !== "S";
        this.tileDiamond(tile.x, tile.y, 0.04);
        context.fillStyle = tunnel ? "rgba(255, 170, 40, 0.22)" : "rgba(40, 200, 230, 0.2)";
        context.fill();
        const from = tile.axis === "x" ? corner(tile.x, tile.y, 0, 0.5) : corner(tile.x, tile.y, 0.5, 0);
        const to = tile.axis === "x" ? corner(tile.x, tile.y, 1, 0.5) : corner(tile.x, tile.y, 0.5, 1);
        context.setLineDash(tunnel ? [5, 4] : [2, 4]);
        context.strokeStyle = tunnel ? "rgba(255, 150, 20, 0.95)" : "rgba(20, 170, 210, 0.95)";
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(from[0], from[1]);
        context.lineTo(to[0], to[1]);
        context.stroke();
      }
      context.setLineDash([]);
      for (const [point, colour] of [[this.model.start, "rgba(46, 204, 113, 0.45)"], [this.model.delivery, "rgba(231, 76, 60, 0.45)"]]) {
        this.tileDiamond(point.x, point.y);
        context.fillStyle = colour;
        context.fill();
      }
    }

    gridDraw() {
      const context = this.context;
      const model = this.model;
      context.strokeStyle = this.options.night ? "rgba(255,255,255,0.12)" : "rgba(20,30,40,0.18)";
      context.lineWidth = 1 / this.camera.zoom;
      context.beginPath();
      for (let y = 0; y <= model.height; y += 1) {
        const [ax, ay] = world(0, y);
        const [bx, by] = world(model.width, y);
        context.moveTo(ax, ay);
        context.lineTo(bx, by);
      }
      for (let x = 0; x <= model.width; x += 1) {
        const [ax, ay] = world(x, 0);
        const [bx, by] = world(x, model.height);
        context.moveTo(ax, ay);
        context.lineTo(bx, by);
      }
      context.stroke();
    }

    glowCreate() {
      const canvas = document.createElement("canvas");
      canvas.width = 128;
      canvas.height = 128;
      const context = canvas.getContext("2d");
      const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
      gradient.addColorStop(0, "rgba(255, 214, 140, 0.9)");
      gradient.addColorStop(0.35, "rgba(255, 190, 100, 0.35)");
      gradient.addColorStop(1, "rgba(255, 170, 80, 0)");
      context.fillStyle = gradient;
      context.fillRect(0, 0, 128, 128);
      return canvas;
    }

    glowDraw(wx, wy, width, height, alpha) {
      const context = this.context;
      context.globalAlpha = alpha;
      context.drawImage(this.glow, wx - width / 2, wy - height / 2, width, height);
    }

    // ---------- frame ----------

    frame(time) {
      const context = this.context;
      const ratio = this.pixelRatio;
      const night = this.options.night;
      const zoom = this.camera.zoom;

      context.setTransform(1, 0, 0, 1, 0, 0);
      const sky = context.createLinearGradient(0, 0, 0, this.canvas.height);
      if (night) {
        sky.addColorStop(0, "#070b1f");
        sky.addColorStop(1, "#1b2347");
      } else {
        sky.addColorStop(0, "#bfe0ee");
        sky.addColorStop(1, "#e9f3ea");
      }
      context.fillStyle = sky;
      context.fillRect(0, 0, this.canvas.width, this.canvas.height);

      const courierAt = this.courier ? this.courier.placement() : null;
      const delta = Math.min(0.1, Math.max(0, time - (this.lastTime ?? time)));
      this.lastTime = time;
      if (this.options.play && this.options.followCamera && courierAt) {
        // follow the courier, looking a little ahead of where it rides
        const vehicle = this.courier.vehicle;
        const lead = Math.min(1.8, 0.4 + vehicle.speed * 0.35);
        const [tx, ty] = world(courierAt.x + vehicle.hx * lead, courierAt.y + vehicle.hy * lead);
        const follow = this.cameraSnap ? 1 : 1 - Math.exp(-delta * 4);
        this.cameraSnap = false;
        this.camera.x += (tx - this.camera.x) * follow;
        this.camera.y += (ty - this.camera.y) * follow;
      } else if (this.options.follow && courierAt) {
        [this.camera.x, this.camera.y] = world(courierAt.x, courierAt.y);
      }
      if (this.fogOn()) this.fogUpdate();

      context.setTransform(zoom * ratio, 0, 0, zoom * ratio, (this.viewWidth / 2 - this.camera.x * zoom) * ratio, (this.viewHeight / 2 - this.camera.y * zoom) * ratio);
      context.imageSmoothingEnabled = true;
      const view = this.viewRect();

      const cars = this.carsCollect(view, courierAt);

      if (zoom * ratio <= OVERVIEW_ZOOM && !this.fogOn()) {
        // zoomed out: one cached picture of the still city, cars drawn on top (too small to hide)
        const overview = this.overviewGet();
        context.drawImage(overview.canvas, overview.left, overview.top, overview.canvas.width / OVERVIEW_SCALE, overview.canvas.height / OVERVIEW_SCALE);
        this.courierGroundDraw(courierAt, time);
        for (const entry of cars) {
          context.globalAlpha = entry.car.alpha;
          this.spriteDraw(this.sprites.get(entry.sprite, night), entry.wx, entry.wy, entry.scale);
        }
        context.globalAlpha = 1;
        if (night) this.nightLightsDraw(view, cars, time, false);
      } else {
        this.sceneDraw(view, cars, time, 0, courierAt);
        if (night) this.nightLightsDraw(view, cars, time, true);
        if (this.options.play) this.beaconDraw(time);
        // the courier again, see-through, so it shows when buildings hide it
        const courierEntry = cars.find((entry) => entry.car.kind === "courier");
        if (courierEntry) {
          context.globalAlpha = 0.5;
          this.spriteDraw(this.sprites.get(courierEntry.sprite, night), courierEntry.wx, courierEntry.wy, courierEntry.scale);
          context.globalAlpha = 1;
        }
        // the key arrows go over the buildings so they are never hidden
        if (this.options.play && this.courier && this.courier.exits && !this.courier.auto) this.exitArrowsDraw(time);
      }

      if (this.hover) {
        this.tileDiamond(this.hover.x, this.hover.y);
        context.strokeStyle = night ? "#ffe39b" : "#ffffff";
        context.lineWidth = 2 / zoom;
        context.stroke();
      }

      this.labelsDraw(courierAt, time);
    }

    // the Reveal Route line (dashed) and a pulsing ring under the courier, drawn on the ground
    courierGroundDraw(courierAt, time) {
      if (!this.courier || !courierAt) return;
      const context = this.context;
      const zoom = this.camera.zoom;
      const route = this.session && this.session.revealRoute;
      if (route && route.length > 1) {
        context.beginPath();
        route.forEach(([x, y], index) => {
          const [wx, wy] = world(x, y);
          if (index === 0) context.moveTo(wx, wy);
          else context.lineTo(wx, wy);
        });
        context.lineJoin = "round";
        context.lineCap = "round";
        context.strokeStyle = "rgba(255, 255, 255, 0.85)";
        context.lineWidth = 7 / zoom;
        context.stroke();
        context.setLineDash([12 / zoom, 9 / zoom]);
        context.lineDashOffset = (-time * 30) / zoom;
        context.strokeStyle = "#2e86de";
        context.lineWidth = 4 / zoom;
        context.stroke();
        context.setLineDash([]);
      }
      const [wx, wy] = world(courierAt.x, courierAt.y);
      const pulse = (time * 1.6) % 1;
      context.beginPath();
      context.ellipse(wx, wy, 14 + pulse * 26, (14 + pulse * 26) / 2, 0, 0, Math.PI * 2);
      context.strokeStyle = `rgba(240, 124, 42, ${1 - pulse})`;
      context.lineWidth = Math.max(2, 3 / zoom);
      context.stroke();
      if (this.session && this.session.active("shield")) {
        context.beginPath();
        context.ellipse(wx, wy - 18, 26, 26, 0, 0, Math.PI * 2);
        context.strokeStyle = `rgba(80, 170, 255, ${0.6 + Math.sin(time * 8) * 0.25})`;
        context.lineWidth = 3;
        context.stroke();
      }
    }

    // a ground arrow and key for each road the courier can take from the next tile
    exitArrowsDraw(time) {
      const context = this.context;
      const courier = this.courier;
      const zoom = this.camera.zoom;
      for (const exit of courier.exits()) {
        const reverse = exit.dx === -courier.dir[0] && exit.dy === -courier.dir[1];
        if (reverse && courier.next) continue;
        const queued = courier.queued && courier.queued[0] === exit.dx && courier.queued[1] === exit.dy;
        const ahead = exit.dx === courier.dir[0] && exit.dy === courier.dir[1];
        const [bx, by] = world(exit.x + exit.dx * 0.9, exit.y + exit.dy * 0.9);
        const [tx, ty] = world(exit.x + exit.dx * 1.35, exit.y + exit.dy * 1.35);
        const angle = Math.atan2(ty - by, tx - bx);
        context.save();
        context.translate(tx, ty);
        context.rotate(angle);
        context.beginPath();
        context.moveTo(9, 0);
        context.lineTo(-14, -12);
        context.lineTo(-14, 12);
        context.closePath();
        context.fillStyle = queued ? `rgba(255, 170, 40, ${0.75 + Math.sin(time * 10) * 0.25})` : ahead ? "rgba(255, 255, 255, 0.85)" : "rgba(255, 255, 255, 0.45)";
        context.strokeStyle = "rgba(20, 30, 40, 0.7)";
        context.lineWidth = 1.5;
        context.fill();
        context.stroke();
        context.restore();
        const size = Math.max(13, 16 / Math.sqrt(zoom));
        context.font = `bold ${size}px system-ui, sans-serif`;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.lineWidth = 3;
        context.strokeStyle = "rgba(20, 30, 40, 0.85)";
        context.fillStyle = queued ? "#ffb02e" : "#ffffff";
        const [lx, ly] = world(exit.x + exit.dx * 1.85, exit.y + exit.dy * 1.85);
        context.strokeText(exit.glyph, lx, ly);
        context.fillText(exit.glyph, lx, ly);
      }
    }

    // hurdle tiles tinted on the road, and the saboteur's placement preview under the mouse
    hurdleGroundDraw(time) {
      if (!this.session) return;
      const context = this.context;
      const flash = 0.5 + Math.sin(time * 6) * 0.5;
      const colours = {
        red: `rgba(235, 40, 40, ${0.22 + flash * 0.2})`,
        roadblock: "rgba(200, 30, 30, 0.28)",
        gate: "rgba(200, 30, 30, 0.28)",
        jam: "rgba(255, 150, 30, 0.3)",
        barrier: `rgba(255, 200, 0, ${0.25 + flash * 0.35})`,
      };
      const tilesFill = (tiles, colour) => {
        for (const index of tiles) {
          const x = index % this.model.width;
          this.tileDiamond(x, (index - x) / this.model.width, 0.05);
          context.fillStyle = colour;
          context.fill();
        }
      };
      for (const hurdle of this.session.hurdles) tilesFill(hurdle.tiles, colours[hurdle.type]);
      const preview = this.placementPreview;
      if (preview && preview.tiles) tilesFill(preview.tiles, preview.ok ? "rgba(60, 220, 110, 0.45)" : "rgba(255, 60, 60, 0.4)");
    }

    // a light column over the delivery point, seen through the fog
    beaconDraw(time) {
      const context = this.context;
      const { delivery } = this.model;
      const [wx, wy] = world(delivery.x + 0.5, delivery.y + 0.5);
      const height = 420;
      const gradient = context.createLinearGradient(0, wy - height, 0, wy);
      gradient.addColorStop(0, "rgba(231, 76, 60, 0)");
      gradient.addColorStop(1, `rgba(231, 76, 60, ${0.35 + Math.sin(time * 3) * 0.1})`);
      context.fillStyle = gradient;
      context.fillRect(wx - 9, wy - height, 18, height);
      if (!this.explored(delivery.x, delivery.y)) this.spriteDraw(this.sprites.get("marker-delivery", this.options.night), wx, wy - 2 - Math.sin(time * 2.4) * 3, 1);
    }

    // name tags that keep the same size at every zoom: courier, start, delivery
    labelsDraw(courierAt, time) {
      const context = this.context;
      const ratio = this.pixelRatio;
      const zoom = this.camera.zoom;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const toScreen = (x, y, lift) => {
        const [wx, wy] = world(x, y);
        return [(wx - this.camera.x) * zoom + this.viewWidth / 2, (wy - this.camera.y) * zoom + this.viewHeight / 2 - lift];
      };
      const tag = (text, [sx, sy], background, bob = 0) => {
        if (sx < -80 || sx > this.viewWidth + 80 || sy < -40 || sy > this.viewHeight + 60) return;
        const y = sy - bob;
        context.font = "700 12px 'Segoe UI', system-ui, sans-serif";
        const width = context.measureText(text).width + 16;
        context.fillStyle = background;
        context.strokeStyle = "#ffffff";
        context.lineWidth = 2;
        context.beginPath();
        context.roundRect(sx - width / 2, y - 30, width, 21, 10.5);
        context.fill();
        context.stroke();
        context.beginPath();
        context.moveTo(sx - 6, y - 10);
        context.lineTo(sx + 6, y - 10);
        context.lineTo(sx, y - 2);
        context.closePath();
        context.fill();
        context.fillStyle = "#ffffff";
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(text, sx, y - 19.5);
      };
      tag("START", toScreen(this.model.start.x + 0.5, this.model.start.y + 0.5, 58 * zoom), "#1e9e57");
      const deliveryAt = toScreen(this.model.delivery.x + 0.5, this.model.delivery.y + 0.5, 64 * zoom);
      tag("DELIVERY", deliveryAt, "#d63031");
      if (courierAt) tag(this.options.courierTag || (this.options.play ? "YOU" : "COURIER"), toScreen(courierAt.x, courierAt.y, 30 * COURIER_SCALE * zoom), "#f07c2a", Math.abs(Math.sin(time * 3)) * 4);
      if (this.options.play && this.options.followCamera && courierAt) this.deliveryArrowDraw(deliveryAt, courierAt);
    }

    // an arrow at the screen edge pointing to the delivery when it is off screen
    deliveryArrowDraw([sx, sy], courierAt) {
      const margin = 46;
      const top = 80;
      if (sx > margin && sx < this.viewWidth - margin && sy > top && sy < this.viewHeight - margin) return;
      const cx = this.viewWidth / 2;
      const cy = (this.viewHeight + top) / 2;
      const angle = Math.atan2(sy - cy, sx - cx);
      const scale = Math.min((this.viewWidth / 2 - margin) / Math.abs(Math.cos(angle) || 1e-6), ((this.viewHeight - top) / 2 - margin) / Math.abs(Math.sin(angle) || 1e-6));
      const ax = cx + Math.cos(angle) * scale;
      const ay = cy + Math.sin(angle) * scale;
      const context = this.context;
      context.save();
      context.translate(ax, ay);
      context.fillStyle = "#d63031";
      context.strokeStyle = "#ffffff";
      context.lineWidth = 2;
      context.beginPath();
      context.arc(0, 0, 20, 0, Math.PI * 2);
      context.fill();
      context.stroke();
      context.rotate(angle);
      context.beginPath();
      context.moveTo(28, 0);
      context.lineTo(18, -8);
      context.lineTo(18, 8);
      context.closePath();
      context.fill();
      context.rotate(-angle);
      const metres = Math.round(Math.hypot(this.model.delivery.x + 0.5 - courierAt.x, this.model.delivery.y + 0.5 - courierAt.y) * 10);
      context.fillStyle = "#ffffff";
      context.font = "700 10px 'Segoe UI', system-ui, sans-serif";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(metres >= 1000 ? `${(metres / 1000).toFixed(1)}km` : `${metres}m`, 0, 1);
      context.restore();
    }

    // ground, overlays and standing sprites for one view; used for the live frame and the overview
    sceneDraw(view, cars, time, forcedScale, courierAt) {
      const context = this.context;
      this.slabDraw();
      this.groundDraw(view, forcedScale);
      if (this.options.night) {
        context.save();
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.globalCompositeOperation = "multiply";
        context.fillStyle = "#3a4a7a";
        context.fillRect(0, 0, context.canvas.width, context.canvas.height);
        context.restore();
        if (forcedScale) {
          // the cached picture is transparent around the map: keep only the map and its slab
          const model = this.model;
          const outline = [world(0, 0), world(model.width, 0), world(model.width, 0), world(model.width, model.height), world(0, model.height)];
          outline[2] = [outline[2][0], outline[2][1] + SLAB_DEPTH];
          const bottom = world(model.width, model.height);
          const left = world(0, model.height);
          context.globalCompositeOperation = "destination-in";
          context.beginPath();
          context.moveTo(outline[0][0], outline[0][1]);
          context.lineTo(outline[1][0], outline[1][1]);
          context.lineTo(outline[2][0], outline[2][1]);
          context.lineTo(bottom[0], bottom[1] + SLAB_DEPTH);
          context.lineTo(left[0], left[1] + SLAB_DEPTH);
          context.lineTo(left[0], left[1]);
          context.closePath();
          context.fillStyle = "#000";
          context.fill();
        }
        context.globalCompositeOperation = "lighter";
        for (const lamp of this.decorator.lamps) {
          const [wx, wy] = world(lamp.x, lamp.y);
          if (wx < view.left - 60 || wx > view.right + 60 || wy < view.top - 60 || wy > view.bottom + 60) continue;
          this.glowDraw(wx, wy, 96, 48, 0.55);
        }
        context.globalAlpha = 1;
        context.globalCompositeOperation = "source-over";
      }
      if (this.options.grid) this.gridDraw();
      if (this.options.features) this.featuresDraw(view);
      if (this.hover && !forcedScale) {
        this.tileDiamond(this.hover.x, this.hover.y);
        context.fillStyle = "rgba(255, 255, 255, 0.28)";
        context.fill();
      }
      if (!forcedScale) this.hurdleGroundDraw(time);
      if (!forcedScale && this.fogOn()) this.fogDraw(time);
      if (!forcedScale) this.courierGroundDraw(courierAt, time);
      this.objectsDraw(view, cars, time);
    }

    overviewGet() {
      const key = `${this.options.night}:${this.options.features}:${this.options.grid}`;
      if (this.overview && this.overview.key === key) return this.overview;
      const model = this.model;
      const left = -model.height * HALF_WIDTH - 8;
      const right = model.width * HALF_WIDTH + 8;
      const top = -260;
      const bottom = (model.width + model.height) * HALF_HEIGHT + SLAB_DEPTH + 8;
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil((right - left) * OVERVIEW_SCALE);
      canvas.height = Math.ceil((bottom - top) * OVERVIEW_SCALE);
      const context = canvas.getContext("2d");
      context.setTransform(OVERVIEW_SCALE, 0, 0, OVERVIEW_SCALE, -left * OVERVIEW_SCALE, -top * OVERVIEW_SCALE);
      const saved = this.context;
      const savedZoom = this.camera.zoom;
      this.context = context;
      this.camera.zoom = OVERVIEW_SCALE;
      try {
        const view = { left, top, right, bottom };
        this.sceneDraw(view, [], 0, OVERVIEW_SCALE);
        if (this.options.night) this.nightLightsDraw(view, [], 0, true);
      } finally {
        this.context = saved;
        this.camera.zoom = savedZoom;
      }
      this.overview = { key, canvas, left, top };
      return this.overview;
    }

    carsCollect(view, courierAt) {
      const list = [];
      const lift = (x, y) => (this.model.code(Math.floor(x), Math.floor(y)) === "=" ? CityMap.GroundPainter.BRIDGE_LIFT : 0);
      const inView = (wx, wy) => wx > view.left - 40 && wx < view.right + 40 && wy > view.top - 40 && wy < view.bottom + 40;
      if (courierAt) {
        const [wx, wy] = world(courierAt.x, courierAt.y);
        const stunned = this.session && this.session.stunFor > 0 && Math.floor(performance.now() / 120) % 2 === 0;
        list.push({ car: { alpha: stunned ? 0.35 : 1, kind: "courier" }, key: courierAt.x + courierAt.y + 0.01, wx, wy: wy - lift(courierAt.x, courierAt.y), sprite: courierAt.sprite, scale: COURIER_SCALE });
      }
      for (const car of this.options.traffic && this.traffic ? this.traffic.cars : []) {
        if (car.alpha <= 0.01 || !this.explored(car.x, car.y)) continue;
        const placement = this.traffic.carPlacement(car);
        const [wx, wy] = world(placement.x, placement.y);
        if (!inView(wx, wy)) continue;
        list.push({ car, key: placement.x + placement.y, wx, wy: wy - lift(placement.x, placement.y), sprite: placement.sprite, scale: 1 });
      }
      const colours = ["red", "blue", "white", "green", "taxi"];
      for (const hurdle of this.session ? this.session.hurdles : []) {
        const tiles = hurdle.type === "gate" ? hurdle.ends : hurdle.type === "red" ? [] : hurdle.tiles;
        for (const index of tiles) {
          const x = index % this.model.width;
          const y = (index - x) / this.model.width;
          const [wx, wy] = world(x + 0.5, y + 0.5);
          if (!inView(wx, wy)) continue;
          let sprite = `roadblock-${hurdle.axis}`;
          let alpha = 1;
          if (hurdle.type === "jam") sprite = `car-${colours[(x * 7 + y * 3) % colours.length]}-${hurdle.axis === "y" ? ((x + y) % 2 ? "px" : "nx") : (x + y) % 2 ? "py" : "ny"}`;
          if (hurdle.type === "barrier") alpha = 0.65 + Math.sin(performance.now() / 120) * 0.35;
          list.push({ car: { alpha, kind: "hurdle" }, key: x + y + 1, wx, wy: wy - lift(x + 0.5, y + 0.5), sprite, scale: 1 });
        }
      }
      list.sort((a, b) => a.key - b.key);
      return list;
    }

    // a pulsing red ring on the road under a red light and a red glow round its lamp
    redSignalMark(wx, wy, scale, time) {
      const context = this.context;
      const pulse = (Math.sin(time * 6) + 1) / 2;
      context.save();
      context.beginPath();
      context.ellipse(wx, wy, 24 + pulse * 10, 12 + pulse * 5, 0, 0, Math.PI * 2);
      context.globalAlpha = 0.16 + pulse * 0.14;
      context.fillStyle = "#ff2a2a";
      context.fill();
      context.globalAlpha = 0.55 + pulse * 0.35;
      context.lineWidth = 3;
      context.strokeStyle = "#ff4545";
      context.stroke();
      const lampY = wy - 37 * scale;
      const glow = context.createRadialGradient(wx, lampY, 0, wx, lampY, 20 + pulse * 6);
      glow.addColorStop(0, "rgba(255, 70, 70, 0.85)");
      glow.addColorStop(1, "rgba(255, 70, 70, 0)");
      context.globalAlpha = 1;
      context.fillStyle = glow;
      context.fillRect(wx - 30, lampY - 30, 60, 60);
      context.restore();
    }

    spriteDraw(sprite, wx, wy, scale) {
      const image = this.camera.zoom * this.pixelRatio * scale <= 1 ? sprite.small : sprite.canvas;
      this.context.drawImage(image, wx - sprite.anchorX * scale, wy - sprite.anchorY * scale, sprite.width * scale, sprite.height * scale);
    }

    objectsDraw(view, cars, time) {
      const context = this.context;
      const night = this.options.night;
      let carIndex = 0;
      const carDraw = (entry) => {
        context.globalAlpha = entry.car.alpha;
        this.spriteDraw(this.sprites.get(entry.sprite, night), entry.wx, entry.wy, entry.scale);
        context.globalAlpha = 1;
      };
      for (const object of this.decorator.objects) {
        while (carIndex < cars.length && cars[carIndex].key <= object.key) carDraw(cars[carIndex++]);
        if (object.right < view.left || object.left > view.right || object.bottom < view.top || object.top > view.bottom) continue;
        if (!this.explored(object.tileX, object.tileY)) continue;
        let name = object.sprite;
        let wy = object.wy;
        let scale = object.scale;
        if (object.kind === "signal") {
          const light = this.traffic.signalLight(object.signalId);
          name = `traffic-light-${light}`;
          // a red light is the Saboteur's hurdle: drawn bigger, with a pulsing ring, so the Courier sees why it stopped
          if (light === "red") {
            scale *= RED_SIGNAL_SCALE;
            this.redSignalMark(object.wx, wy, scale, time);
          }
        }
        if (object.kind === "marker") wy -= 2 + Math.sin(time * 2.4) * 3;
        this.spriteDraw(this.sprites.get(name, night), object.wx, wy, scale);
      }
      while (carIndex < cars.length) carDraw(cars[carIndex++]);
    }

    nightLightsDraw(view, cars, time, fixedLights) {
      const context = this.context;
      context.globalCompositeOperation = "lighter";
      for (const lamp of fixedLights ? this.decorator.lamps : []) {
        const [wx, wy] = world(lamp.x, lamp.y);
        if (wx < view.left - 40 || wx > view.right + 40 || wy < view.top - 60 || wy > view.bottom + 40) continue;
        if (!this.explored(lamp.x, lamp.y)) continue;
        this.glowDraw(wx - 4, wy - 27, 22, 22, 0.8);
      }
      for (const entry of cars) {
        if (entry.car.kind !== "car" && entry.car.kind !== "courier") continue;
        const heading = entry.car.kind === "courier" ? this.courier.vehicle : entry.car;
        const [ax, ay] = [heading.hx * 0.55, heading.hy * 0.55];
        const offsetX = (ax - ay) * HALF_WIDTH;
        const offsetY = (ax + ay) * HALF_HEIGHT;
        this.glowDraw(entry.wx + offsetX, entry.wy + offsetY, 30, 16, 0.45 * entry.car.alpha);
      }
      for (const signal of fixedLights ? this.decorator.signals : []) {
        if (!this.explored(signal.tileX, signal.tileY)) continue;
        const state = this.traffic.signalLight(signal.signalId);
        if (signal.right < view.left || signal.left > view.right || signal.bottom < view.top || signal.top > view.bottom) continue;
        this.glowDraw(signal.wx, signal.wy - 37, 14, 14, state === "green" ? 0.35 : 0.5);
      }
      context.globalAlpha = 1;
      context.globalCompositeOperation = "source-over";
    }

    // ---------- minimap ----------

    minimapBuild() {
      const model = this.model;
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil((model.width + model.height) * MINIMAP_SCALE);
      canvas.height = Math.ceil(((model.width + model.height) / 2) * MINIMAP_SCALE);
      const context = canvas.getContext("2d");
      for (let y = 0; y < model.height; y += 1) {
        for (let x = 0; x < model.width; x += 1) {
          context.fillStyle = CityMap.GroundPainter.minimapColour(model, this.decorator, x, y);
          const mx = (x - y + model.height - 1) * MINIMAP_SCALE;
          const my = ((x + y) / 2) * MINIMAP_SCALE;
          context.fillRect(mx, my, 2 * MINIMAP_SCALE, MINIMAP_SCALE);
        }
      }
      this.minimapImage = canvas;
    }

    minimapDraw(target) {
      const context = target.getContext("2d");
      if (target.width !== this.minimapImage.width) {
        target.width = this.minimapImage.width;
        target.height = this.minimapImage.height;
      }
      const model = this.model;
      const toMinimap = (wx, wy) => [(wx / HALF_WIDTH + model.height) * MINIMAP_SCALE, (wy / (HALF_HEIGHT * 2)) * MINIMAP_SCALE];
      const at = (x, y) => toMinimap(...world(x, y));
      const time = performance.now() / 1000;
      context.clearRect(0, 0, target.width, target.height);
      context.drawImage(this.minimapImage, 0, 0);
      if (this.fogOn()) {
        // unexplored blocks stay dark; explored ones were cut out as the courier rode past
        if (!this.minimapFog) {
          this.minimapFog = document.createElement("canvas");
          this.minimapFog.width = target.width;
          this.minimapFog.height = target.height;
          const fog = this.minimapFog.getContext("2d");
          fog.fillStyle = this.options.night ? "rgba(8, 12, 28, 0.92)" : "rgba(40, 48, 62, 0.88)";
          fog.beginPath();
          for (const [index, [x, y]] of [[0, 0], [model.width, 0], [model.width, model.height], [0, model.height]].entries()) {
            const [mx, my] = at(x, y);
            if (index === 0) fog.moveTo(mx, my);
            else fog.lineTo(mx, my);
          }
          fog.fill();
          this.fogDone = 0;
          this.fogMaskClear();
          this.fogUpdate();
        }
        context.drawImage(this.minimapFog, 0, 0);
      }
      if (this.session) {
        const trail = this.session.trail;
        if (trail.length > 1) {
          context.beginPath();
          trail.forEach(([x, y], index) => {
            const [mx, my] = at(x, y);
            if (index === 0) context.moveTo(mx, my);
            else context.lineTo(mx, my);
          });
          context.strokeStyle = "rgba(255, 170, 60, 0.95)";
          context.lineWidth = 2;
          context.lineJoin = "round";
          context.stroke();
        }
        for (const hurdle of this.session.hurdles) {
          const index = hurdle.tiles[0];
          const x = index % model.width;
          const y = (index - x) / model.width;
          if (!this.explored(x, y)) continue;
          const [mx, my] = at(x + 0.5, y + 0.5);
          context.fillStyle = { red: "#ff3b30", jam: "#ff9f1a", barrier: "#ffd60a" }[hurdle.type] || "#c0392b";
          context.fillRect(mx - 3, my - 3, 6, 6);
        }
      }
      const view = this.viewRect();
      const [left, top] = toMinimap(view.left, view.top);
      const [right, bottom] = toMinimap(view.right, view.bottom);
      context.strokeStyle = this.options.night ? "#ffd56e" : "#ffffff";
      context.lineWidth = 1.5;
      context.strokeRect(left, top, right - left, bottom - top);
      const [sx, sy] = at(model.start.x + 0.5, model.start.y + 0.5);
      context.fillStyle = "#2ecc71";
      context.beginPath();
      context.arc(sx, sy, 3.5, 0, Math.PI * 2);
      context.fill();
      // the delivery point is always shown, pulsing
      const [dx, dy] = at(model.delivery.x + 0.5, model.delivery.y + 0.5);
      const pulse = (time * 1.2) % 1;
      context.strokeStyle = `rgba(231, 76, 60, ${1 - pulse})`;
      context.lineWidth = 2;
      context.beginPath();
      context.arc(dx, dy, 4 + pulse * 9, 0, Math.PI * 2);
      context.stroke();
      context.fillStyle = "#e74c3c";
      context.strokeStyle = "#ffffff";
      context.beginPath();
      context.arc(dx, dy, 4.5, 0, Math.PI * 2);
      context.fill();
      context.stroke();
      const courierAt = this.courier ? this.courier.placement() : null;
      if (courierAt) {
        const vehicle = this.courier.vehicle;
        const [cx, cy] = at(courierAt.x, courierAt.y);
        const angle = Math.atan2((vehicle.hx + vehicle.hy) / 2, vehicle.hx - vehicle.hy);
        context.save();
        context.translate(cx, cy);
        context.rotate(angle);
        context.fillStyle = "#f07c2a";
        context.strokeStyle = "#ffffff";
        context.lineWidth = 1.2;
        context.beginPath();
        context.moveTo(7, 0);
        context.lineTo(-4, -4.5);
        context.lineTo(-2, 0);
        context.lineTo(-4, 4.5);
        context.closePath();
        context.fill();
        context.stroke();
        context.restore();
      }
    }

    fogMaskClear() {
      const context = this.fogMask.getContext("2d");
      context.fillStyle = "#000";
      context.fillRect(0, 0, this.model.width, this.model.height);
    }

    minimapToWorld(mx, my) {
      return [(mx / MINIMAP_SCALE - this.model.height) * HALF_WIDTH, (my / MINIMAP_SCALE) * HALF_HEIGHT * 2];
    }
  }

  CityMap.SpriteLibrary = SpriteLibrary;
  CityMap.CityRenderer = CityRenderer;
})((window.CityMap = window.CityMap || {}));
