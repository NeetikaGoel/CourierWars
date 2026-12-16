// Draws the city on a canvas: cached ground chunks, then every standing sprite (buildings, trees,
// props, cars) in back-to-front order, with night lighting, game-feature overlays and a minimap.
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
      this.options = { night: false, traffic: true, features: true, grid: false, route: true, follow: false };
      this.chunks = new Map();
      this.chunkPixels = 0;
      this.hover = null;
      this.glow = this.glowCreate();
      this.resize();
    }

    mapSet(model, decorator, traffic, courier) {
      this.model = model;
      this.decorator = decorator;
      this.traffic = traffic;
      this.courier = courier;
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
      return [this.fitZoom() * 0.7, 3];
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
      if (this.options.follow && courierAt) {
        [this.camera.x, this.camera.y] = world(courierAt.x, courierAt.y);
      }

      context.setTransform(zoom * ratio, 0, 0, zoom * ratio, (this.viewWidth / 2 - this.camera.x * zoom) * ratio, (this.viewHeight / 2 - this.camera.y * zoom) * ratio);
      context.imageSmoothingEnabled = true;
      const view = this.viewRect();

      const cars = this.carsCollect(view, courierAt);

      if (zoom * ratio <= OVERVIEW_ZOOM) {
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
        // the courier again, see-through, so it shows when buildings or a tunnel hide it
        const courierEntry = cars.find((entry) => entry.car.lane === null);
        if (courierEntry) {
          context.globalAlpha = 0.5;
          this.spriteDraw(this.sprites.get(courierEntry.sprite, night), courierEntry.wx, courierEntry.wy, courierEntry.scale);
          context.globalAlpha = 1;
        }
      }

      if (this.hover) {
        this.tileDiamond(this.hover.x, this.hover.y);
        context.strokeStyle = night ? "#ffe39b" : "#ffffff";
        context.lineWidth = 2 / zoom;
        context.stroke();
      }

      this.labelsDraw(courierAt, time);
    }

    // the courier's route (dashed) and a pulsing ring under the courier, drawn on the ground
    courierGroundDraw(courierAt, time) {
      if (!this.courier || !courierAt) return;
      const context = this.context;
      const zoom = this.camera.zoom;
      if (this.options.route && this.courier.route.length > 1) {
        context.beginPath();
        this.courier.route.forEach((tile, index) => {
          const [wx, wy] = world(tile.x + 0.5, tile.y + 0.5);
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
        context.strokeStyle = "#f07c2a";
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
      context.beginPath();
      context.ellipse(wx, wy, 13, 6.5, 0, 0, Math.PI * 2);
      context.fillStyle = "rgba(245, 197, 24, 0.55)";
      context.fill();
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
      tag("DELIVERY", toScreen(this.model.delivery.x + 0.5, this.model.delivery.y + 0.5, 64 * zoom), "#d63031");
      if (courierAt) tag("COURIER", toScreen(courierAt.x, courierAt.y, 30 * COURIER_SCALE * zoom), "#f07c2a", Math.abs(Math.sin(time * 3)) * 4);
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
      if (courierAt) {
        const [wx, wy] = world(courierAt.x, courierAt.y);
        const onBridge = this.model.code(Math.floor(courierAt.x), Math.floor(courierAt.y)) === "=";
        list.push({ car: { alpha: 1, lane: null }, key: courierAt.x + courierAt.y + 0.01, wx, wy: wy - (onBridge ? CityMap.GroundPainter.BRIDGE_LIFT : 0), sprite: courierAt.sprite, scale: COURIER_SCALE });
      }
      for (const car of this.options.traffic && this.traffic ? this.traffic.cars : []) {
        if (car.alpha <= 0.01) continue;
        const placement = this.traffic.carPlacement(car);
        const [wx, wy] = world(placement.x, placement.y);
        if (wx < view.left - 40 || wx > view.right + 40 || wy < view.top - 40 || wy > view.bottom + 40) continue;
        const onBridge = this.model.code(Math.floor(placement.x), Math.floor(placement.y)) === "=";
        list.push({ car, key: placement.x + placement.y, wx, wy: wy - (onBridge ? CityMap.GroundPainter.BRIDGE_LIFT : 0), sprite: placement.sprite, scale: 1 });
      }
      list.sort((a, b) => a.key - b.key);
      return list;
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
        let name = object.sprite;
        let wy = object.wy;
        if (object.kind === "signal") name = `traffic-light-${CityMap.TrafficSimulation.signalState(object.signalId, "x", time)}`;
        if (object.kind === "marker") wy -= 2 + Math.sin(time * 2.4) * 3;
        this.spriteDraw(this.sprites.get(name, night), object.wx, wy, object.scale);
      }
      while (carIndex < cars.length) carDraw(cars[carIndex++]);
    }

    nightLightsDraw(view, cars, time, fixedLights) {
      const context = this.context;
      context.globalCompositeOperation = "lighter";
      for (const lamp of fixedLights ? this.decorator.lamps : []) {
        const [wx, wy] = world(lamp.x, lamp.y);
        if (wx < view.left - 40 || wx > view.right + 40 || wy < view.top - 60 || wy > view.bottom + 40) continue;
        this.glowDraw(wx - 4, wy - 27, 22, 22, 0.8);
      }
      for (const entry of cars) {
        const lane = entry.car.lane;
        if (!lane) continue;
        const step = 0.55 * lane.dir;
        const [ax, ay] = lane.axis === "x" ? [step, 0] : [0, step];
        const offsetX = (ax - ay) * HALF_WIDTH;
        const offsetY = (ax + ay) * HALF_HEIGHT;
        this.glowDraw(entry.wx + offsetX, entry.wy + offsetY, 30, 16, 0.45 * entry.car.alpha);
      }
      for (const signal of fixedLights ? this.decorator.signals : []) {
        const state = CityMap.TrafficSimulation.signalState(signal.signalId, "x", time);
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
      context.clearRect(0, 0, target.width, target.height);
      context.drawImage(this.minimapImage, 0, 0);
      const view = this.viewRect();
      const toMinimap = (wx, wy) => [(wx / HALF_WIDTH + this.model.height) * MINIMAP_SCALE, (wy / (HALF_HEIGHT * 2)) * MINIMAP_SCALE];
      const [left, top] = toMinimap(view.left, view.top);
      const [right, bottom] = toMinimap(view.right, view.bottom);
      context.strokeStyle = this.options.night ? "#ffd56e" : "#d64541";
      context.lineWidth = 1.5;
      context.strokeRect(left, top, right - left, bottom - top);
      const courierAt = this.courier ? this.courier.placement() : null;
      const dots = [[this.model.start, "#2ecc71"], [this.model.delivery, "#e74c3c"]];
      if (courierAt) dots.push([{ x: courierAt.x - 0.5, y: courierAt.y - 0.5 }, "#f07c2a"]);
      for (const [point, colour] of dots) {
        const [mx, my] = toMinimap(...world(point.x + 0.5, point.y + 0.5));
        context.fillStyle = colour;
        context.beginPath();
        context.arc(mx, my, 3, 0, Math.PI * 2);
        context.fill();
      }
    }

    minimapToWorld(mx, my) {
      return [(mx / MINIMAP_SCALE - this.model.height) * HALF_WIDTH, (my / MINIMAP_SCALE) * HALF_HEIGHT * 2];
    }
  }

  CityMap.SpriteLibrary = SpriteLibrary;
  CityMap.CityRenderer = CityRenderer;
})((window.CityMap = window.CityMap || {}));
