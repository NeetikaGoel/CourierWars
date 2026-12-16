// The courier's scooter, driven in the traffic lanes like every other vehicle (roads and bridges
// only, keeping to the right). Manual (car-style): Up accelerates, Down brakes and, when stopped,
// turns around; Left / Right change into a lane running the same way, or, when there is none on
// that side, set the indicator to turn at the next junction. Autopilot drives itself to the
// delivery point, stops at red lights and finds a way round road blocks.
//
// Rules from the game: it cannot drive through cars and waits behind them; running a red light
// costs a life (the Shield takes it instead); a road block cannot be passed (the Shield breaks
// through one) and makes the courier turn around.
(function (CityMap) {
  "use strict";

  const SPEED_BY_CLASS = { A: 4.2, D: 3.6, L: 3.0 };
  const BOOST = 1 / 0.65;
  const ACCELERATION = 3.4;
  const BRAKE = 9;
  const COAST = 2.4;
  const TURN_SPEED = 2.0;
  const LENGTH = 0.5;
  const DELIVERY_REACH = 1.6;

  // driving distance (in tiles) from every road tile to a goal, avoiding blocked tiles
  function roadDistanceField(model, blocked, goal) {
    const field = new Float32Array(model.width * model.height).fill(Infinity);
    const start = model.index(goal.x, goal.y);
    field[start] = 0;
    const queue = [start];
    for (let head = 0; head < queue.length; head += 1) {
      const index = queue[head];
      const x = index % model.width;
      const y = (index - x) / model.width;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (!model.isSurface(nx, ny)) continue;
        const next = model.index(nx, ny);
        if (field[next] !== Infinity || blocked.has(next)) continue;
        field[next] = field[index] + 1;
        queue.push(next);
      }
    }
    return field;
  }

  // tile path from a tile down a distance field to its goal
  function roadPathFollow(model, field, from) {
    const path = [];
    let index = model.index(from.x, from.y);
    if (field[index] === Infinity) return path;
    for (let guard = 0; guard < 2000 && field[index] > 0; guard += 1) {
      path.push(index);
      const x = index % model.width;
      const y = (index - x) / model.width;
      let best = index;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (!model.inside(x + dx, y + dy)) continue;
        const next = model.index(x + dx, y + dy);
        if (field[next] < field[best]) best = next;
      }
      if (best === index) break;
      index = best;
    }
    path.push(index);
    return path;
  }

  class CourierDriver {
    constructor(model, traffic, session) {
      this.model = model;
      this.traffic = traffic;
      this.session = session;
      this.input = { up: false, down: false };
      this.indicator = null; // "left" or "right": turn at the next junction
      this.auto = false;
      this.downHeld = 0;
      this.blockWait = 0;
      this.overtakeWait = 0;
      this.autoCluster = null;
      this.autoExit = null;
      this.fieldVersion = -1;
      this.field = null;
      this.hint = "";
      const { lane, s } = this.startPlace();
      this.vehicle = traffic.vehicleCreate("courier", "courier", lane, s, SPEED_BY_CLASS.D, LENGTH);
      this.fieldRefresh();
      session.reveal(this.vehicle.x, this.vehicle.y);
    }

    // the lane at the start tile whose route to the delivery is shortest
    startPlace() {
      const { start, delivery } = this.model;
      this.route = this.traffic.routeBuild(delivery);
      const options = [];
      for (const lane of this.traffic.lanes) {
        const along = lane.axis === "x" ? start.x + 0.5 : start.y + 0.5;
        const s = Math.max(lane.start + 0.4, Math.min(lane.end - 0.4, along));
        const distance = this.laneDistance(lane, start);
        if (distance <= 1.6) options.push({ lane, s, cost: this.traffic.routeCost(this.route, lane, s) + distance * 2 });
      }
      if (!options.length) {
        const lane = [...this.traffic.lanes].sort((a, b) => this.laneDistance(a, start) - this.laneDistance(b, start))[0];
        return { lane, s: (lane.start + lane.end) / 2 };
      }
      options.sort((a, b) => a.cost - b.cost);
      return options[0];
    }

    laneDistance(lane, point) {
      const along = lane.axis === "x" ? point.x + 0.5 : point.y + 0.5;
      const across = lane.axis === "x" ? point.y + 0.5 : point.x + 0.5;
      const clamped = Math.max(lane.start, Math.min(lane.end, along));
      return Math.abs(clamped - along) + Math.abs(lane.across - across);
    }

    // the lane route to the delivery, rebuilt when the hurdles change
    fieldRefresh() {
      this.route = this.traffic.routeBuild(this.model.delivery);
      this.fieldVersion = this.session.hurdleVersion;
    }

    // the route left to the delivery, around the hurdles, as points (Reveal Route)
    routePoints() {
      if (this.fieldVersion !== this.session.hurdleVersion) this.fieldRefresh();
      return this.traffic.routePoints(this.route, this.vehicle.lane, this.vehicle.s);
    }

    // ---------- controls ----------

    steer(side) {
      const vehicle = this.vehicle;
      if (this.auto) return;
      if (!vehicle.arc) {
        const lane = vehicle.lane;
        const rightSign = lane.axis === "x" ? lane.dir : -lane.dir;
        const sign = side === "right" ? 1 : -1;
        const neighbours = lane.sides
          .filter((other) => (other.across - lane.across) * rightSign * sign > 0 && this.traffic.covers(other, vehicle.s, 0.4))
          .sort((a, b) => Math.abs(a.across - lane.across) - Math.abs(b.across - lane.across));
        if (neighbours.length) {
          if (!this.traffic.laneChange(vehicle, neighbours[0])) this.session.toast("Lane is busy", "info");
          return;
        }
      }
      this.indicator = this.indicator === side ? null : side;
    }

    autoSet(on) {
      this.auto = on;
      this.indicator = null;
      this.autoCluster = null;
      this.session.toast(on ? "Autopilot on" : "Autopilot off", "info");
    }

    // ---------- driving ----------

    update(dt) {
      const session = this.session;
      const traffic = this.traffic;
      const vehicle = this.vehicle;
      if (this.fieldVersion !== session.hurdleVersion) this.fieldRefresh();
      this.hint = "";
      if (Math.abs(vehicle.shift) > 0) vehicle.shift -= Math.sign(vehicle.shift) * Math.min(Math.abs(vehicle.shift), 2.6 * dt);

      const lane = vehicle.lane;
      const dir = lane.dir;
      let target = SPEED_BY_CLASS[lane.roadClass] * (session.active("boost") ? BOOST : 1);
      const driving = session.playing && session.stunFor <= 0;
      if (!driving || (!this.auto && !this.input.up)) target = 0;

      // the turn chosen for the junction ahead
      let exit = null;
      if (!vehicle.arc) {
        const junction = traffic.clusterAhead(vehicle);
        if (this.auto) exit = this.autoChoose(junction);
        else if (this.indicator && junction) exit = junction.exits.find((candidate) => candidate.turn === this.indicator && (traffic.turnStart(candidate, lane) - vehicle.s) * dir > -0.05) || null;
        if (!exit && !this.auto && junction && junction.jog && !junction.continues) exit = junction.jog; // the road steps sideways
      }
      let turnPoint = null;
      if (exit) {
        turnPoint = (traffic.turnStart(exit, lane) - vehicle.s) * dir;
        target = Math.min(target, TURN_SPEED + Math.max(0, turnPoint) * 2);
      } else if (vehicle.arc) {
        target = Math.min(target, TURN_SPEED);
      }

      // two vehicles waiting for each other at a junction: the courier creeps through after 2 s
      if (vehicle.ghostFor > 0) vehicle.ghostFor -= dt;
      const obstacle = traffic.obstacle(vehicle, { redLights: this.auto, ignoreBlocks: session.active("shield"), probe: vehicle.ghostFor <= 0 });
      vehicle.waitingOn = vehicle.speed < 0.05 ? obstacle.blocker : null;
      if (obstacle.reason === "traffic" && vehicle.speed < 0.05 && driving) {
        vehicle.blockedFor += dt;
        if (vehicle.blockedFor > 2) {
          vehicle.ghostFor = 1;
          vehicle.blockedFor = 0;
        }
      } else {
        vehicle.blockedFor = 0;
      }
      const limit = Math.sqrt(2 * 6 * Math.max(0, obstacle.distance));
      const forced = limit < target;
      target = Math.min(target, limit);
      if (obstacle.distance <= 0.02) target = 0;
      const decel = forced || this.input.down ? BRAKE : COAST;
      vehicle.speed = Math.max(0, vehicle.speed + Math.max(-decel * dt, Math.min(ACCELERATION * dt, target - vehicle.speed)));

      const noseBefore = vehicle.s + (dir * vehicle.length) / 2;
      const laneBefore = vehicle.lane;
      let step = vehicle.speed * dt;
      if (turnPoint !== null && step > turnPoint) step = Math.max(0, turnPoint);
      traffic.advance(vehicle, step);
      traffic.placementUpdate(vehicle);

      if (!vehicle.arc && vehicle.lane === laneBefore) this.rulesCheck(noseBefore, vehicle.s + (dir * vehicle.length) / 2);
      if (exit && !vehicle.arc && (traffic.turnStart(exit, vehicle.lane) - vehicle.s) * dir <= 0.001) {
        if (exit.turn === "jog" ? traffic.laneChange(vehicle, exit.lane) : traffic.turnFree(exit, vehicle)) {
          if (exit.turn !== "jog") traffic.turnBegin(vehicle, exit);
          if (!this.auto && exit.turn !== "jog") this.indicator = null;
          this.autoCluster = null;
        } else {
          vehicle.speed = 0;
        }
      }
      this.stuckHandle(obstacle, dt);
      if (this.auto && driving) this.autoTactics(obstacle, dt);

      session.reveal(vehicle.x, vehicle.y);
      session.trailAdd(vehicle.x, vehicle.y);
      const { delivery } = this.model;
      if (session.playing && Math.hypot(vehicle.x - delivery.x - 0.5, vehicle.y - delivery.y - 0.5) < DELIVERY_REACH) {
        session.end("won", "Package delivered");
        vehicle.speed = 0;
      }
      if (session.active("reveal") && (!session.revealRoute || session.revealRouteVersion !== this.fieldVersion || Math.random() < 0.05)) {
        session.revealRoute = this.routePoints();
        session.revealRouteVersion = this.fieldVersion;
      }
    }

    // red lights and road blocks the nose just crossed
    rulesCheck(noseBefore, noseAfter) {
      const lane = this.vehicle.lane;
      const dir = lane.dir;
      const crossed = (line) => (line - noseBefore) * dir > 0 && (line - noseAfter) * dir <= 0;
      for (const crossing of lane.crossings) {
        if (crossing.signalId && this.traffic.redSignals.has(crossing.signalId) && crossed(dir > 0 ? crossing.from : crossing.to)) {
          this.session.stats.redLightsRun += 1;
          this.session.hit("red light");
        }
      }
      for (const block of lane.blocks) {
        if (crossed(dir > 0 ? block.from : block.to) && this.session.active("shield")) {
          this.session.abilities.shield.active = 0;
          this.session.toast("Shield broke through the road block", "good");
        }
      }
    }

    // stopped at a road block: turn around; stopped at a dead end or holding Down: U-turn
    stuckHandle(obstacle, dt) {
      const vehicle = this.vehicle;
      const traffic = this.traffic;
      if (vehicle.arc) return;
      const stopped = vehicle.speed < 0.08;
      if (obstacle.reason === "block" && stopped && obstacle.distance < 0.3) {
        if (this.blockWait === 0) {
          this.session.stats.roadBlocksHit += 1;
          this.session.toast("Road blocked: turning around", "bad");
        }
        this.blockWait += dt;
        if (this.blockWait > 0.6 && traffic.uTurnBegin(vehicle)) this.blockWait = 0;
        return;
      }
      this.blockWait = 0;
      if (!this.auto && this.input.down && stopped) {
        this.downHeld += dt;
        if (this.downHeld > 0.25) {
          if (!traffic.uTurnBegin(vehicle)) {
            // no lane the other way here: a three-point turn into the most opposite lane nearby
            const near = traffic.lanesNear(vehicle).sort((a, b) => a.lane.hx * vehicle.hx + a.lane.hy * vehicle.hy - (b.lane.hx * vehicle.hx + b.lane.hy * vehicle.hy));
            if (near.length && near[0].lane.hx * vehicle.hx + near[0].lane.hy * vehicle.hy < 0.5) traffic.arcTo(vehicle, near[0].lane, near[0].s);
            else this.hint = "No room to turn around here";
          }
          this.downHeld = 0;
        }
      } else {
        this.downHeld = 0;
      }
      if (obstacle.reason === "end" && stopped && obstacle.distance < 0.3) {
        if (this.auto) traffic.uTurnBegin(vehicle);
        else this.hint = vehicle.lane.clusters.length ? "End of the road: turn ← or →, or ↓ to turn around" : "Dead end: hold ↓ to turn around";
      } else if (obstacle.reason === "red" && stopped) {
        this.hint = "Red light: wait for green";
      }
    }

    // autopilot: at each turn spot take the turn when the lane route says it is shorter
    autoChoose(junction) {
      const vehicle = this.vehicle;
      if (!junction || (junction.first - vehicle.s) * vehicle.lane.dir > 3.5) return null;
      const node = this.traffic.routeNodeAhead(this.route, vehicle.lane, vehicle.s - vehicle.lane.dir * 0.02, "turn");
      if (!node || (node.s - vehicle.s) * vehicle.lane.dir > 3.5) return null;
      const turn = this.traffic.routeTurn(node);
      return turn ? turn.exit : null;
    }

    // autopilot: turn around when the way back is clearly shorter, overtake a car that is stuck
    autoTactics(obstacle, dt) {
      const vehicle = this.vehicle;
      const traffic = this.traffic;
      if (vehicle.arc) return;
      const lane = vehicle.lane;
      const ahead = traffic.routeCost(this.route, lane, vehicle.s);
      const back = lane.opposites.find((other) => traffic.covers(other, vehicle.s, 0.3));
      const behind = back ? traffic.routeCost(this.route, back, vehicle.s) + 2.5 : Infinity;
      // missed the way and cannot turn around here: three-point turn into the best lane nearby
      if (ahead === Infinity && behind === Infinity && vehicle.speed < 0.1) {
        this.lostFor = (this.lostFor || 0) + dt;
        if (this.lostFor > 0.8) {
          const options = traffic.lanesNear(vehicle).map((option) => ({ ...option, cost: traffic.routeCost(this.route, option.lane, option.s) })).filter((option) => option.cost < Infinity);
          options.sort((a, b) => a.cost - b.cost);
          if (options.length) traffic.arcTo(vehicle, options[0].lane, options[0].s);
          this.lostFor = 0;
        }
        return;
      }
      this.lostFor = 0;
      if (behind + 1 < ahead) {
        if (vehicle.speed > 0.6) vehicle.speed = Math.max(0, vehicle.speed - BRAKE * dt);
        else traffic.uTurnBegin(vehicle);
        return;
      }
      if (obstacle.reason === "car" && obstacle.blocker && obstacle.blocker.speed < 0.4 && obstacle.distance < 0.6) {
        this.overtakeWait += dt;
        if (this.overtakeWait > 0.8 && this.overtakeWait < 1) {
          for (const other of lane.sides) if (traffic.laneChange(vehicle, other)) break;
        }
        // held up for long: turn around and let the route find another way
        if (this.overtakeWait > 5) {
          this.overtakeWait = 0;
          if (!traffic.uTurnBegin(vehicle)) {
            const options = traffic.lanesNear(vehicle).filter((option) => option.lane.hx * vehicle.hx + option.lane.hy * vehicle.hy < 0.5);
            if (options.length) traffic.arcTo(vehicle, options[0].lane, options[0].s);
          }
        }
      } else {
        this.overtakeWait = 0;
      }
    }

    placement() {
      const vehicle = this.vehicle;
      return { x: vehicle.x, y: vehicle.y, sprite: `courier-${CityMap.TrafficSimulation.directionName(vehicle.hx, vehicle.hy)}`, speed: vehicle.speed };
    }
  }

  CityMap.roadDistanceField = roadDistanceField;
  CityMap.roadPathFollow = roadPathFollow;
  CityMap.CourierDriver = CourierDriver;
})((window.CityMap = window.CityMap || {}));
