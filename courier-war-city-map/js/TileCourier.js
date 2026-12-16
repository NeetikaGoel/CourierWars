// The courier, moving tile by tile on the road grid the way the main game's backend moves it.
// Each arrow key is one of the four road directions on screen:
//   ↑ up-right   → down-right   ↓ down-left   ← up-left
// The courier keeps riding in its direction. A key pressed early is kept and used at the next
// junction where that road exists (so turns are easy to time); the opposite key turns around at
// once. It stops by itself at dead ends, closed roads (road block, closed gate), red lights and
// moving barriers; pressing on runs the light or crashes the barrier and costs a life unless the
// Shield is up. Space brakes.
// It waits behind cars going its way and can pass them by moving across a wide road.
(function (CityMap) {
  "use strict";

  const SPEED_BY_CLASS = { A: 4.4, D: 3.8, L: 3.2 }; // tiles per second on avenues, roads and lanes
  const SPEED_DEFAULT = 3.6;
  const BOOST = 1 / 0.65; // the game's Speed Boost multiplies step time by 0.65
  const ACCELERATION = 7;
  const DELIVERY_REACH = 1.5;
  const LANE_OFFSET = 0.2; // rides on the right-hand side of the tile
  const DIRECTIONS = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] };
  const KEY_GLYPH = { up: "↑", right: "→", down: "↓", left: "←" };

  // cheapest cost from every road tile to the goal: hurdles are avoided, traffic jams cost more
  function roadCostField(model, session, goal) {
    const size = model.width * model.height;
    const field = new Float32Array(size).fill(Infinity);
    const blocked = session.blockedTiles();
    const effects = session.tileHurdles();
    const heap = [];
    const push = (cost, index) => {
      heap.push([cost, index]);
      for (let i = heap.length - 1; i > 0; ) {
        const parent = (i - 1) >> 1;
        if (heap[parent][0] <= heap[i][0]) break;
        [heap[parent], heap[i]] = [heap[i], heap[parent]];
        i = parent;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ; ) {
          const left = i * 2 + 1;
          const right = left + 1;
          let smallest = i;
          if (left < heap.length && heap[left][0] < heap[smallest][0]) smallest = left;
          if (right < heap.length && heap[right][0] < heap[smallest][0]) smallest = right;
          if (smallest === i) break;
          [heap[smallest], heap[i]] = [heap[i], heap[smallest]];
          i = smallest;
        }
      }
      return top;
    };
    const start = model.index(goal.x, goal.y);
    field[start] = 0;
    push(0, start);
    while (heap.length) {
      const [cost, index] = pop();
      if (cost > field[index]) continue;
      const x = index % model.width;
      const y = (index - x) / model.width;
      for (const [dx, dy] of Object.values(DIRECTIONS)) {
        if (!model.isSurface(x + dx, y + dy)) continue;
        const next = model.index(x + dx, y + dy);
        if (blocked.has(next)) continue;
        const hurdle = effects.get(next);
        const step = hurdle && hurdle.type === "jam" ? 3 : hurdle && hurdle.type === "barrier" ? 8 : 1;
        if (cost + step < field[next]) {
          field[next] = cost + step;
          push(cost + step, next);
        }
      }
    }
    return field;
  }

  // tile path down a cost field
  function fieldPath(model, field, x, y, limit = 400) {
    const path = [[x, y]];
    for (let guard = 0; guard < limit && field[model.index(x, y)] > 0; guard += 1) {
      let best = null;
      for (const [dx, dy] of Object.values(DIRECTIONS)) {
        if (!model.isSurface(x + dx, y + dy)) continue;
        const value = field[model.index(x + dx, y + dy)];
        if (value < field[model.index(x, y)] && (!best || value < best[2])) best = [x + dx, y + dy, value];
      }
      if (!best) break;
      [x, y] = best;
      path.push([x, y]);
    }
    return path;
  }

  class TileCourier {
    constructor(model, traffic, session) {
      this.model = model;
      this.traffic = traffic;
      this.session = session;
      this.auto = false;
      this.hint = "Press an arrow key to ride";
      this.queued = null;
      this.brake = false;
      this.speed = 0;
      this.stopReason = "start";
      this.runRed = false;
      this.blockedFor = 0;
      this.fieldVersion = -1;
      this.hazardsHit = new Set();
      this.tx = model.start.x;
      this.ty = model.start.y;
      this.progress = 0;
      // face the way to the delivery so the first press of that key just goes
      this.fieldRefresh();
      const step = fieldPath(model, this.field, this.tx, this.ty, 1)[1];
      this.dir = step ? [step[0] - this.tx, step[1] - this.ty] : [1, 0];
      this.next = null;
      this.traffic.courierAt = null;
    }

    get tile() {
      return this.progress < 0.5 || !this.next ? { x: this.tx, y: this.ty } : { x: this.next[0], y: this.next[1] };
    }

    // position, heading and speed, in the shape the renderer and bot expect
    get vehicle() {
      const [hx, hy] = this.dir;
      let x = this.tx + 0.5;
      let y = this.ty + 0.5;
      if (this.next) {
        x += (this.next[0] - this.tx) * this.progress;
        y += (this.next[1] - this.ty) * this.progress;
      }
      return { x: x - hy * LANE_OFFSET, y: y + hx * LANE_OFFSET, hx, hy, speed: this.speed };
    }

    placement() {
      const vehicle = this.vehicle;
      return { x: vehicle.x, y: vehicle.y, sprite: `courier-${CityMap.TrafficSimulation.directionName(vehicle.hx, vehicle.hy)}`, speed: this.speed };
    }

    autoSet(on) {
      this.auto = on;
      this.queued = null;
      this.session.toast(on ? "Autopilot on" : "Autopilot off — you drive", "info");
    }

    fieldRefresh() {
      if (this.fieldVersion === this.session.hurdleVersion) return;
      this.fieldVersion = this.session.hurdleVersion;
      this.field = roadCostField(this.model, this.session, this.model.delivery);
    }

    routePoints() {
      const tile = this.tile;
      return fieldPath(this.model, this.field, tile.x, tile.y).map(([x, y]) => [x + 0.5, y + 0.5]);
    }

    // the road directions open from the tile the courier is on or heading to
    exits() {
      const tile = this.next && this.progress > 0 ? { x: this.next[0], y: this.next[1] } : { x: this.tx, y: this.ty };
      return Object.entries(DIRECTIONS)
        .filter(([, [dx, dy]]) => this.model.isSurface(tile.x + dx, tile.y + dy))
        .map(([name, [dx, dy]]) => ({ name, glyph: KEY_GLYPH[name], x: tile.x + 0.5, y: tile.y + 0.5, dx, dy }));
    }

    // an arrow key: the opposite one turns around now, any other is kept for the next junction
    press(name) {
      if (this.auto) this.autoSet(false);
      const [dx, dy] = DIRECTIONS[name];
      if (this.next && dx === -this.dir[0] && dy === -this.dir[1]) {
        [this.tx, this.ty, this.next] = [this.next[0], this.next[1], [this.tx, this.ty]];
        this.progress = 1 - this.progress;
        this.dir = [dx, dy];
        this.queued = null;
        return;
      }
      if ((this.stopReason === "red" || this.stopReason === "barrier") && dx === this.dir[0] && dy === this.dir[1]) this.runRed = true;
      this.queued = [dx, dy];
      this.stopReason = null;
    }

    // what is on the tile the courier wants to ride into: null if it may go
    stopFor(nx, ny) {
      const model = this.model;
      const session = this.session;
      if (!model.isSurface(nx, ny)) return "edge";
      const index = model.index(nx, ny);
      if (session.blockedTiles().has(index)) return session.active("shield") ? null : "closed";
      const hurdle = session.tileHurdles().get(index);
      const here = session.tileHurdles().get(model.index(this.tx, this.ty));
      if (hurdle && hurdle.type === "red" && !(here && here.id === hurdle.id)) return this.runRed && !this.auto ? null : "red";
      if (hurdle && hurdle.type === "barrier" && !this.hazardsHit.has(hurdle.id)) return this.runRed && !this.auto ? null : "barrier";
      return null;
    }

    // at a tile centre: pick the next tile, or stop and say why
    decide() {
      const model = this.model;
      if (this.stopReason === "start" && !this.auto) return false;
      let options = [];
      if (this.auto) {
        const values = Object.values(DIRECTIONS)
          .filter(([dx, dy]) => model.isSurface(this.tx + dx, this.ty + dy))
          .map((dir) => [dir, this.field[model.index(this.tx + dir[0], this.ty + dir[1])]])
          .sort((a, b) => a[1] - b[1]);
        options = values.filter(([, value]) => value < Infinity).map(([dir]) => dir);
      } else {
        if (this.queued) options.push(this.queued);
        options.push(this.dir);
      }
      let reason = "edge";
      for (const dir of options) {
        const nx = this.tx + dir[0];
        const ny = this.ty + dir[1];
        if (!model.isSurface(nx, ny)) continue;
        reason = this.stopFor(nx, ny);
        if (this.auto && (reason === "closed" || reason === "barrier")) continue;
        this.dir = dir;
        if (reason) break;
        if (dir === this.queued) this.queued = null;
        // running a red light: the tile ahead is red and the courier is not already in it
        const ahead = this.session.tileHurdles().get(model.index(nx, ny));
        const here = this.session.tileHurdles().get(model.index(this.tx, this.ty));
        if (ahead && ahead.type === "red" && !(here && here.id === ahead.id)) {
          this.session.stats.redLightsRun += 1;
          this.session.hit("red light");
        }
        this.runRed = false;
        if (this.session.blockedTiles().has(model.index(nx, ny))) {
          // the Shield breaks through one closed road
          this.session.abilities.shield.active = 0;
          this.session.toast("Shield smashed the barrier", "good");
        }
        this.next = [nx, ny];
        this.stopReason = null;
        return true;
      }
      if (reason === "closed" && this.stopReason !== "closed") this.session.stats.roadBlocksHit += 1;
      this.stopReason = reason;
      this.next = null;
      return false;
    }

    // a car just ahead in the courier's lane, going its way or across it
    carAhead() {
      const vehicle = this.vehicle;
      for (const car of this.traffic.cars) {
        if (car.alpha < 0.5) continue;
        const dx = car.x - vehicle.x;
        const dy = car.y - vehicle.y;
        if (Math.abs(dx) > 1.2 || Math.abs(dy) > 1.2) continue;
        const along = dx * vehicle.hx + dy * vehicle.hy;
        const side = Math.abs(dx * vehicle.hy - dy * vehicle.hx);
        if (along > 0.1 && along < 0.8 && side < 0.3 && car.hx * vehicle.hx + car.hy * vehicle.hy > -0.5) return car;
      }
      return null;
    }

    update(dt) {
      const session = this.session;
      this.fieldRefresh();
      const vehicle = this.vehicle;
      this.traffic.courierAt = vehicle;
      if (!session.playing || session.stunFor > 0) {
        this.speed = 0;
        this.hintSet();
        return;
      }
      if (!this.next && !this.decide()) {
        this.speed = 0;
        this.hintSet();
        return;
      }
      const model = this.model;
      const effects = session.tileHurdles();
      const jam = [model.index(this.tx, this.ty), model.index(this.next[0], this.next[1])].some((index) => (effects.get(index) || {}).type === "jam");
      let target = (SPEED_BY_CLASS[model.surfaceClass(this.tx, this.ty)] || SPEED_DEFAULT) * (session.active("boost") ? BOOST : 1);
      if (jam) target /= CityMap.HURDLE_RULES.jam.slow;
      const car = this.carAhead();
      this.blockedFor = car ? this.blockedFor + dt : 0;
      if ((car && this.blockedFor < 2.5) || (this.brake && !this.auto)) target = 0;
      if (car && target === 0) this.stopReason = "car";
      else if (this.stopReason === "car") this.stopReason = null;
      this.speed += Math.max(-ACCELERATION * 2 * dt, Math.min(ACCELERATION * dt, target - this.speed));
      this.progress += this.speed * dt;
      if (this.progress >= 1) {
        [this.tx, this.ty] = this.next;
        this.progress = 0;
        this.next = null;
        this.enter();
        if (session.playing) this.decide();
      }
      session.trailAdd(this.vehicle.x, this.vehicle.y);
      if (session.active("reveal")) session.revealRoute = this.routePoints();
      this.hintSet();
    }

    // effects of the tile just ridden into
    enter() {
      const session = this.session;
      const model = this.model;
      const hurdle = session.tileHurdles().get(model.index(this.tx, this.ty));
      if (hurdle && hurdle.type === "barrier" && !this.hazardsHit.has(hurdle.id)) {
        this.hazardsHit.add(hurdle.id);
        session.hit("moving barrier");
      }
      if (Math.hypot(this.tx - model.delivery.x, this.ty - model.delivery.y) <= DELIVERY_REACH) session.end("won", "Package delivered");
    }

    hintSet() {
      const reasons = {
        start: "Press an arrow key to ride (↑ ↗ · → ↘ · ↓ ↙ · ← ↖)",
        edge: "End of the road: pick another way",
        closed: this.auto ? "Road closed: finding another way" : "Road closed! Turn around or pick another way (W Shield smashes through)",
        red: this.auto ? "Waiting at the red light" : "Red light! Wait, turn, or press on to run it (−1 life)",
        barrier: this.auto ? "Barrier ahead: finding another way" : "Barrier! Turn, wait, or press on to crash through (−1 life)",
        car: "Stuck behind traffic: move across the road to pass",
      };
      this.hint = this.session.stunFor > 0 ? "Stunned!" : reasons[this.stopReason] || (this.queued ? `Turning ${Object.keys(DIRECTIONS).find((name) => DIRECTIONS[name][0] === this.queued[0] && DIRECTIONS[name][1] === this.queued[1])} at the next junction` : "");
    }
  }

  TileCourier.DIRECTIONS = DIRECTIONS;
  CityMap.roadCostField = roadCostField;
  CityMap.fieldPath = fieldPath;
  CityMap.TileCourier = TileCourier;
})((window.CityMap = window.CityMap || {}));
