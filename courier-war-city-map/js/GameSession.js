// One courier run, with the main game's rules: a countdown, a timer, lives, the Q / W / E
// abilities, hurdles placed by the saboteur and the trail the courier has ridden. Values mirror the game's Medium settings.
(function (CityMap) {
  "use strict";

  const LIVES = 3;
  const COUNTDOWN_SECONDS = 3;
  const STUN_SECONDS = 1.5;
  const REVEAL_RADIUS = 7.5;
  const ABILITIES = {
    boost: { key: "Q", name: "Speed Boost", duration: 5, cooldown: 20 },
    shield: { key: "W", name: "Shield", duration: 6, cooldown: 25 },
    reveal: { key: "E", name: "Reveal Route", duration: 6, cooldown: 20 },
  };

  class GameSession {
    constructor(model, timeLimit) {
      this.model = model;
      this.timeLimit = timeLimit;
      this.timeLeft = timeLimit;
      this.elapsed = 0;
      this.lives = LIVES;
      this.maxLives = LIVES;
      this.state = "countdown"; // countdown, playing, won, lost
      this.countdown = COUNTDOWN_SECONDS;
      this.reason = "";
      this.stunFor = 0;
      this.explored = new Uint8Array(model.width * model.height);
      this.revealLog = [];
      this.trail = [];
      this.hurdles = [];
      this.hurdleVersion = 0;
      this.nextHurdleId = 1;
      this.abilities = {};
      for (const [id, spec] of Object.entries(ABILITIES)) this.abilities[id] = { id, ...spec, active: 0, wait: 0 };
      this.revealRoute = null;
      this.stats = { redLightsRun: 0, livesLost: 0, roadBlocksHit: 0, abilitiesUsed: 0, distance: 0 };
      this.toasts = [];
    }

    get playing() {
      return this.state === "playing";
    }

    active(id) {
      return this.abilities[id].active > 0;
    }

    update(dt) {
      if (this.state === "countdown") {
        this.countdown -= dt;
        if (this.countdown <= 0) {
          this.state = "playing";
          this.toast("GO!", "good");
        }
      } else if (this.state === "playing") {
        this.elapsed += dt;
        this.timeLeft = Math.max(0, this.timeLimit - this.elapsed);
        if (this.timeLeft <= 0) this.end("lost", "Time is up");
      }
      this.stunFor = Math.max(0, this.stunFor - dt);
      for (const ability of Object.values(this.abilities)) {
        ability.active = Math.max(0, ability.active - dt);
        ability.wait = Math.max(0, ability.wait - dt);
      }
      if (!this.active("reveal")) this.revealRoute = null;
      const before = this.hurdles.length;
      this.hurdles = this.hurdles.filter((hurdle) => hurdle.until > this.elapsed);
      if (this.hurdles.length !== before) this.hurdleVersion += 1;
      this.toasts = this.toasts.filter((toast) => toast.until > performance.now());
    }

    toast(text, tone = "info") {
      this.toasts.push({ text, tone, until: performance.now() + 2200 });
      if (this.toasts.length > 3) this.toasts.shift();
    }

    abilityUse(id) {
      const ability = this.abilities[id];
      if (!this.playing || ability.wait > 0) return false;
      ability.active = ability.duration;
      ability.wait = ability.cooldown;
      this.stats.abilitiesUsed += 1;
      this.toast(`${ability.name}!`, "good");
      return true;
    }

    // a life is lost unless the shield takes the hit
    hit(what) {
      if (this.active("shield")) {
        this.abilities.shield.active = 0;
        this.toast(`Shield took the ${what}`, "good");
        return;
      }
      this.lives -= 1;
      this.stats.livesLost += 1;
      this.stunFor = STUN_SECONDS;
      this.toast(`${what[0].toUpperCase()}${what.slice(1)}! −1 life`, "bad");
      if (this.lives <= 0) this.end("lost", "Out of lives");
    }

    end(state, reason) {
      if (this.state === "won" || this.state === "lost") return;
      this.state = state;
      this.reason = reason;
    }

    reveal(x, y) {
      const radius = REVEAL_RADIUS;
      const { width, height } = this.model;
      for (let ty = Math.floor(y - radius); ty <= Math.ceil(y + radius); ty += 1) {
        for (let tx = Math.floor(x - radius); tx <= Math.ceil(x + radius); tx += 1) {
          if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
          const index = ty * width + tx;
          if (this.explored[index] || Math.hypot(tx + 0.5 - x, ty + 0.5 - y) > radius) continue;
          this.explored[index] = 1;
          this.revealLog.push(index);
        }
      }
    }

    trailAdd(x, y) {
      const last = this.trail[this.trail.length - 1];
      if (last && Math.hypot(last[0] - x, last[1] - y) < 0.5) return;
      if (last) this.stats.distance += Math.hypot(last[0] - x, last[1] - y);
      this.trail.push([x, y]);
    }

    hurdleAdd(hurdle) {
      hurdle.id = this.nextHurdleId++;
      hurdle.until = this.elapsed + hurdle.duration;
      this.hurdles.push(hurdle);
      this.hurdleVersion += 1;
    }

    // tiles the courier cannot ride into: road blocks and closed gates (cached per hurdle change)
    blockedTiles() {
      if (this.blockedVersion !== this.hurdleVersion) {
        this.blockedVersion = this.hurdleVersion;
        this.blockedCache = new Set();
        this.effectCache = new Map();
        for (const hurdle of this.hurdles) {
          for (const index of hurdle.tiles) {
            if (hurdle.type === "roadblock" || hurdle.type === "gate") this.blockedCache.add(index);
            else this.effectCache.set(index, hurdle);
          }
        }
      }
      return this.blockedCache;
    }

    // tile index to the red light, traffic jam or moving barrier on it
    tileHurdles() {
      this.blockedTiles();
      return this.effectCache;
    }

    redSignals() {
      return new Set(this.hurdles.filter((hurdle) => hurdle.type === "red").map((hurdle) => hurdle.signalId));
    }
  }

  GameSession.ABILITIES = ABILITIES;
  CityMap.GameSession = GameSession;
})((window.CityMap = window.CityMap || {}));
