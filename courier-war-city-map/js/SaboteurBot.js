// A stand-in for the second player. Every few seconds it predicts the courier's route to the
// delivery and turns a junction's light red on it, or closes the road with a road block, a few
// blocks ahead. Durations and cooldowns follow the game's Medium settings; it acts less often
// than a real player so a run stays winnable in about a minute and a half.
(function (CityMap) {
  "use strict";

  const HURDLES = {
    roadblock: { duration: 7, cooldown: 9 },
    red: { duration: 6, cooldown: 7 },
  };
  const ACTIVE_LIMIT = 3;
  const MIN_DISTANCE = 8;

  class SaboteurBot {
    constructor(model, traffic, session) {
      this.model = model;
      this.traffic = traffic;
      this.session = session;
      this.enabled = true;
      this.think = 10;
      this.wait = { roadblock: 0, red: 0 };
      this.random = CityMap.TrafficSimulation.mulberry(model.seed + 99);
    }

    update(dt, courier) {
      if (!this.enabled || !this.session.playing) return;
      this.wait.roadblock -= dt;
      this.wait.red -= dt;
      this.think -= dt;
      if (this.think > 0) return;
      this.think = 7 + this.random() * 3;
      if (this.session.hurdles.length >= ACTIVE_LIMIT) return;
      const model = this.model;
      const field = CityMap.roadDistanceField(model, this.session.blockedTiles(), model.delivery);
      const path = CityMap.roadPathFollow(model, field, { x: Math.floor(courier.x), y: Math.floor(courier.y) });
      const ahead = path.slice(MIN_DISTANCE, 18);
      const preferRed = this.random() < 0.5;
      if ((preferRed || this.wait.roadblock > 0) && this.wait.red <= 0 && this.redPlace(ahead)) return;
      if (this.wait.roadblock <= 0) this.roadBlockPlace(ahead, courier);
    }

    redPlace(ahead) {
      const reds = this.session.redSignals();
      for (const [signalId, tiles] of this.traffic.signalTiles) {
        if (reds.has(signalId) || !ahead.some((index) => tiles.has(index))) continue;
        this.session.hurdleAdd({ type: "red", signalId, tiles: [...tiles], duration: HURDLES.red.duration });
        this.wait.red = HURDLES.red.cooldown;
        return true;
      }
      return false;
    }

    // closes the full width of a straight road on the predicted route
    roadBlockPlace(ahead, courier) {
      const model = this.model;
      const { delivery } = model;
      for (const index of ahead.slice(1)) {
        const x = index % model.width;
        const y = (index - x) / model.width;
        if (model.code(x, y) === "=" || Math.hypot(x - delivery.x, y - delivery.y) < 5 || Math.hypot(x + 0.5 - courier.x, y + 0.5 - courier.y) < MIN_DISTANCE) continue;
        const shape = model.roadShape(x, y);
        if (shape === "cross") continue;
        const size = model.bandSize[index];
        const first = (shape === "x" ? y : x) - model.bandPosition[index];
        const tiles = [];
        for (let step = 0; step < size; step += 1) {
          const [tx, ty] = shape === "x" ? [x, first + step] : [first + step, y];
          if (model.isSurface(tx, ty)) tiles.push(model.index(tx, ty));
        }
        if (!tiles.length) continue;
        // the barrier stands across the road: along y for a road along x
        this.session.hurdleAdd({ type: "roadblock", tiles, axis: shape === "x" ? "y" : "x", duration: HURDLES.roadblock.duration });
        this.wait.roadblock = HURDLES.roadblock.cooldown;
        return true;
      }
      return false;
    }
  }

  CityMap.SaboteurBot = SaboteurBot;
})((window.CityMap = window.CityMap || {}));
