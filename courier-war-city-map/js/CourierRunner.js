// The courier rides the shortest walking route from the start to the delivery point (the same
// tiles the game lets a courier walk on: roads, bridges, tunnels and shortcuts), waits at the
// delivery for a moment, then starts again. Preview only: the game moves the courier itself.
(function (CityMap) {
  "use strict";

  const SPEED_TILES_PER_SECOND = 3.2;
  const PAUSE_AT_DELIVERY_SECONDS = 2.5;

  class CourierRunner {
    constructor(model) {
      this.route = model.courierRoute();
      this.progress = 0;
      this.pause = 0;
    }

    get length() {
      return Math.max(0, this.route.length - 1);
    }

    update(deltaSeconds) {
      if (this.route.length < 2) return;
      const dt = Math.min(deltaSeconds, 0.1);
      if (this.pause > 0) {
        this.pause -= dt;
        if (this.pause <= 0) this.progress = 0;
        return;
      }
      this.progress += SPEED_TILES_PER_SECOND * dt;
      if (this.progress >= this.length) {
        this.progress = this.length;
        this.pause = PAUSE_AT_DELIVERY_SECONDS;
      }
    }

    // position in tile coordinates (tile centre = +0.5) and the sprite facing the way it rides
    placement() {
      if (this.route.length < 2) return null;
      const index = Math.min(Math.floor(this.progress), this.route.length - 2);
      const along = this.progress - index;
      const from = this.route[index];
      const to = this.route[index + 1];
      const direction = to.x > from.x ? "px" : to.x < from.x ? "nx" : to.y > from.y ? "py" : "ny";
      return {
        x: from.x + (to.x - from.x) * along + 0.5,
        y: from.y + (to.y - from.y) * along + 0.5,
        sprite: `courier-${direction}`,
        tilesLeft: Math.round(this.length - this.progress),
      };
    }
  }

  CityMap.CourierRunner = CourierRunner;
})((window.CityMap = window.CityMap || {}));
