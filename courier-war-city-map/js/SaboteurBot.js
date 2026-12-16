// A stand-in for the second player. Every few seconds it predicts the courier's way to the
// delivery and plays a hurdle from the same deck a human saboteur uses (same energy, cooldowns and
// placement rules): a red light or road block a few blocks ahead, a traffic jam on the way, a
// closed gate on a bridge it is heading for, now and then a surprise barrier close by. It plays
// a little slower than a sharp human so a good run stays winnable.
(function (CityMap) {
  "use strict";

  const THINK_FIRST = 8;
  const THINK_MIN = 6;
  const THINK_SPREAD = 4;
  const ACTIVE_LIMIT = 3;
  const PICKS = [["red", 0.3], ["roadblock", 0.3], ["jam", 0.2], ["gate", 0.1], ["barrier", 0.1]];

  class SaboteurBot {
    constructor(model, deck) {
      this.model = model;
      this.deck = deck;
      this.enabled = true;
      this.think = THINK_FIRST;
      this.random = CityMap.TrafficSimulation.mulberry(model.seed + 99);
    }

    update(dt, courier) {
      const session = this.deck.session;
      if (!this.enabled || !session.playing) return;
      this.think -= dt;
      if (this.think > 0 || session.hurdles.length >= ACTIVE_LIMIT) return;
      this.think = THINK_MIN + this.random() * THINK_SPREAD;
      const tile = courier.tile;
      const path = CityMap.fieldPath(this.model, courier.field, tile.x, tile.y, 40);
      // the first pick that fits, then the others in order
      let roll = this.random();
      const first = Math.max(0, PICKS.findIndex(([, weight]) => (roll -= weight) < 0));
      const order = [...PICKS.slice(first), ...PICKS.slice(0, first)].map(([type]) => type);
      for (const type of order) {
        const range = type === "barrier" ? path.slice(3, 6) : type === "gate" ? path.slice(5, 30) : path.slice(6, 18);
        for (const [x, y] of range) {
          if (!this.deck.check(type, x, y, tile).reason) {
            this.deck.place(type, x, y, tile);
            return;
          }
        }
      }
    }
  }

  CityMap.SaboteurBot = SaboteurBot;
})((window.CityMap = window.CityMap || {}));
