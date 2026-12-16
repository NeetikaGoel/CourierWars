// The saboteur's hurdle deck, with the main game's rules (backend config/HurdleConfig.php and the
// Medium row of DifficultyConfig.php): five hurdle types, energy that refills over time, a cooldown
// per type, a limit on active hurdles and a safe distance around the courier. Footprints follow the
// game too: a road hurdle spans the whole width of the road, a red light takes a junction signal,
// a closed gate shuts a whole bridge. Both the human saboteur (mouse) and the bot use this file.
(function (CityMap) {
  "use strict";

  const RULES = {
    roadblock: { key: "1", label: "Road Block", effect: "block", duration: 7, cooldown: 9, cost: 25, text: "Closes the road. The courier must go around." },
    jam: { key: "2", label: "Traffic Jam", effect: "slow", duration: 8, cooldown: 8, cost: 20, along: 5, slow: 2.5, text: "5 tiles of traffic: the courier crawls through." },
    red: { key: "3", label: "Red Light", effect: "signal", duration: 6, cooldown: 7, cost: 15, text: "Turns a junction red. Running it costs a life." },
    barrier: { key: "4", label: "Moving Barrier", effect: "hazard", duration: 8, cooldown: 12, cost: 25, minDistance: 3, text: "A surprise barrier, even close by. Crashing through costs a life." },
    gate: { key: "5", label: "Closed Gate", effect: "block", duration: 9, cooldown: 14, cost: 25, text: "Shuts a whole bridge." },
  };
  const ENERGY_MAX = 100;
  const ENERGY_START = 80;
  const ENERGY_PER_SECOND = 7;
  const ACTIVE_LIMIT = 5;
  const COURIER_DISTANCE_MIN = 5; // x + y steps from the courier to every tile of a hurdle
  const DELIVERY_DISTANCE_MIN = 4;

  // the tiles across the road at (x, y), and the axis a barrier stands on
  function roadCross(model, x, y) {
    if (!model.isSurface(x, y) || model.code(x, y) === "=") return null;
    const shape = model.roadShape(x, y);
    if (shape !== "x" && shape !== "y") return null;
    const index = model.index(x, y);
    const first = (shape === "x" ? y : x) - model.bandPosition[index];
    const tiles = [];
    for (let step = 0; step < model.bandSize[index]; step += 1) {
      const [tx, ty] = shape === "x" ? [x, first + step] : [first + step, y];
      if (model.isSurface(tx, ty)) tiles.push(model.index(tx, ty));
    }
    return tiles.length ? { tiles, axis: shape === "x" ? "y" : "x", along: shape } : null;
  }

  // where a hurdle of this type would go if dropped on tile (x, y); null if it cannot go there
  function footprint(model, traffic, type, x, y) {
    if (!model.inside(x, y)) return null;
    if (type === "roadblock" || type === "barrier") return roadCross(model, x, y);
    if (type === "jam") {
      const centre = roadCross(model, x, y);
      if (!centre) return null;
      const [dx, dy] = centre.along === "x" ? [1, 0] : [0, 1];
      const tiles = [];
      for (let step = -2; step <= 2; step += 1) {
        const part = roadCross(model, x + dx * step, y + dy * step);
        if (part && part.along === centre.along) tiles.push(...part.tiles);
      }
      return { tiles, axis: centre.axis };
    }
    if (type === "red") {
      let best = null;
      for (const [signalId, set] of traffic.signalTiles) {
        for (const index of set) {
          const tx = index % model.width;
          const distance = Math.abs(tx - x) + Math.abs((index - tx) / model.width - y);
          if (distance <= 2 && (!best || distance < best.distance)) best = { distance, signalId, tiles: [...set] };
        }
      }
      return best ? { tiles: best.tiles, signalId: best.signalId } : null;
    }
    if (type === "gate") {
      if (model.code(x, y) !== "=") return null;
      const tiles = [];
      const seen = new Set([model.index(x, y)]);
      const queue = [[x, y]];
      while (queue.length) {
        const [cx, cy] = queue.pop();
        tiles.push(model.index(cx, cy));
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const next = model.index(cx + dx, cy + dy);
          if (model.code(cx + dx, cy + dy) === "=" && !seen.has(next)) {
            seen.add(next);
            queue.push([cx + dx, cy + dy]);
          }
        }
      }
      // barriers stand on the bridge's end tiles, across the way over it
      const axis = model.bridgeAxis(x, y) === "x" ? "y" : "x";
      const ends = tiles.filter((index) => {
        const tx = index % model.width;
        const ty = (index - tx) / model.width;
        return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => model.isSurface(tx + dx, ty + dy) && model.code(tx + dx, ty + dy) !== "=");
      });
      return { tiles, ends, axis };
    }
    return null;
  }

  class SaboteurDeck {
    constructor(model, traffic, session) {
      this.model = model;
      this.traffic = traffic;
      this.session = session;
      this.energy = ENERGY_START;
      this.wait = {};
      for (const type of Object.keys(RULES)) this.wait[type] = 0;
      this.placed = 0;
    }

    update(dt) {
      if (!this.session.playing) return;
      this.energy = Math.min(ENERGY_MAX, this.energy + ENERGY_PER_SECOND * dt);
      for (const type of Object.keys(this.wait)) this.wait[type] = Math.max(0, this.wait[type] - dt);
    }

    // why a hurdle cannot go at (x, y) right now, or "" when it can; the footprint comes back too
    check(type, x, y, courierTile) {
      const rule = RULES[type];
      const place = footprint(this.model, this.traffic, type, x, y);
      const session = this.session;
      if (!session.playing) return { reason: "Wait for the run to start", place };
      if (!place) return { reason: type === "gate" ? "Gates go on bridges" : type === "red" ? "Pick a junction with lights" : "Pick a straight road", place };
      if (this.wait[type] > 0) return { reason: `${rule.label} ready in ${Math.ceil(this.wait[type])} s`, place };
      if (this.energy < rule.cost) return { reason: `Needs ${rule.cost} energy`, place };
      if (session.hurdles.length >= ACTIVE_LIMIT) return { reason: `At most ${ACTIVE_LIMIT} hurdles at once`, place };
      const width = this.model.width;
      const taken = new Set();
      for (const hurdle of session.hurdles) for (const index of hurdle.tiles) taken.add(index);
      const minimum = rule.minDistance || COURIER_DISTANCE_MIN;
      const { delivery } = this.model;
      for (const index of place.tiles) {
        const tx = index % width;
        const ty = (index - tx) / width;
        if (taken.has(index)) return { reason: "Another hurdle is there", place };
        if (Math.abs(tx - courierTile.x) + Math.abs(ty - courierTile.y) < minimum) return { reason: `Too close to the courier (${minimum} tiles)`, place };
        if (Math.abs(tx - delivery.x) + Math.abs(ty - delivery.y) < DELIVERY_DISTANCE_MIN) return { reason: "Too close to the delivery", place };
      }
      return { reason: "", place };
    }

    place(type, x, y, courierTile) {
      const { reason, place } = this.check(type, x, y, courierTile);
      if (reason) return reason;
      const rule = RULES[type];
      this.energy -= rule.cost;
      this.wait[type] = rule.cooldown;
      this.placed += 1;
      this.session.hurdleAdd({ type, tiles: place.tiles, ends: place.ends, axis: place.axis, signalId: place.signalId, duration: rule.duration });
      this.session.toast(`Saboteur: ${rule.label}`, "bad");
      return "";
    }
  }

  CityMap.HURDLE_RULES = RULES;
  CityMap.HURDLE_ENERGY_MAX = ENERGY_MAX;
  CityMap.hurdleFootprint = footprint;
  CityMap.SaboteurDeck = SaboteurDeck;
})((window.CityMap = window.CityMap || {}));
