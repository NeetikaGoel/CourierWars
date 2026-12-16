// City traffic. Cars, taxis, buses and vans drive in lanes and keep to the right: on every road
// one side runs one way and the other side the other way. At junctions they go straight or turn
// left or right into the proper lane, at dead ends and the map edge they make a U-turn (nobody
// vanishes), they keep their distance, give way to crossing traffic, and stop at red lights and
// road blocks. Cars brake for the courier when it rides ahead of them in their lane (courierAt),
// and the courier waits behind cars going its way.
//
// Lights follow the game: a junction's signal stays green until the saboteur turns it red.
(function (CityMap) {
  "use strict";

  const SPEED_BY_CLASS = { A: 2.6, D: 2.1, L: 1.6 };
  const CAR_COLOURS = ["car-red", "car-blue", "car-white", "car-green", "car-taxi"];
  const LENGTH = { car: 0.5, bus: 0.86, van: 0.6 };
  const CLUSTER_GAP = 1.2; // exits closer than this along a lane belong to the same junction
  const TURN_RADIUS = { right: 0.42, left: 0.62 };
  const TURN_SPEED = 1.3;
  const PLAN_DISTANCE = 2.6; // how far before a junction a car picks straight, left or right
  const MIN_GAP = 0.2;
  const CAR_BRAKE = 3.2;
  const TILES_PER_CAR = 9;
  const CAR_LIMIT = 330;

  // lanes across a road band: [offset inside the tile, direction]; direction +1 runs towards
  // larger x (or y)
  function laneOffsets(size, position) {
    if (size === 1) return [[0.28, -1], [0.72, 1]];
    if (size === 2) return [[0.5, position === 0 ? -1 : 1]];
    if (size === 3) {
      if (position === 0) return [[0.5, -1]];
      if (position === 1) return [[0.27, -1], [0.73, 1]];
      return [[0.5, 1]];
    }
    return [[0.5, position < size / 2 ? -1 : 1]];
  }

  function directionName(hx, hy) {
    if (Math.abs(hx) >= Math.abs(hy)) return hx >= 0 ? "px" : "nx";
    return hy >= 0 ? "py" : "ny";
  }

  function bezier(arc, t) {
    const u = 1 - t;
    const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    const x = a * arc.p0[0] + b * arc.c1[0] + c * arc.c2[0] + d * arc.p2[0];
    const y = a * arc.p0[1] + b * arc.c1[1] + c * arc.c2[1] + d * arc.p2[1];
    const [da, db, dc] = [3 * u * u, 6 * u * t, 3 * t * t];
    const dx = da * (arc.c1[0] - arc.p0[0]) + db * (arc.c2[0] - arc.c1[0]) + dc * (arc.p2[0] - arc.c2[0]);
    const dy = da * (arc.c1[1] - arc.p0[1]) + db * (arc.c2[1] - arc.c1[1]) + dc * (arc.p2[1] - arc.c2[1]);
    const length = Math.hypot(dx, dy) || 1;
    return { x, y, hx: dx / length, hy: dy / length };
  }

  function arcLength(arc) {
    const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const chord = distance(arc.p0, arc.p2);
    const polygon = distance(arc.p0, arc.c1) + distance(arc.c1, arc.c2) + distance(arc.c2, arc.p2);
    return Math.max(0.2, (chord + polygon) / 2);
  }

  class TrafficSimulation {
    constructor(model) {
      this.model = model;
      this.lanes = [];
      this.cars = [];
      this.vehicles = [];
      this.time = 0;
      this.frameNumber = 0;
      this.random = mulberry(model.seed);
      this.redSignals = new Set();
      this.blockedTiles = new Set();
      this.spatial = new Map();
      this.lanesBuild();
      this.exitsBuild();
      this.signalTiles = new Map();
      for (const lane of this.lanes) {
        for (const crossing of lane.crossings) {
          if (!crossing.signalId) continue;
          if (!this.signalTiles.has(crossing.signalId)) this.signalTiles.set(crossing.signalId, new Set());
          const tiles = this.signalTiles.get(crossing.signalId);
          for (let along = crossing.from; along < crossing.to; along += 1) {
            tiles.add(lane.axis === "x" ? model.index(along, lane.line) : model.index(lane.line, along));
          }
        }
      }
      this.carsSpawn();
    }

    // ---------- lanes ----------

    lanesBuild() {
      const model = this.model;
      for (const axis of ["x", "y"]) {
        const lineCount = axis === "x" ? model.height : model.width;
        const alongCount = axis === "x" ? model.width : model.height;
        const tileAt = (line, along) => (axis === "x" ? [along, line] : [line, along]);
        for (let line = 0; line < lineCount; line += 1) {
          let along = 0;
          while (along < alongCount) {
            if (!model.isSurface(...tileAt(line, along))) {
              along += 1;
              continue;
            }
            const start = along;
            while (along < alongCount && model.isSurface(...tileAt(line, along))) along += 1;
            this.runAdd(axis, line, start, along, tileAt);
          }
        }
      }
      this.totalLength = this.lanes.reduce((sum, lane) => sum + (lane.end - lane.start), 0);
    }

    runAdd(axis, line, start, end, tileAt) {
      const model = this.model;
      if (end - start < 3) return;
      const votes = new Map();
      let straight = 0;
      for (let along = start; along < end; along += 1) {
        const [x, y] = tileAt(line, along);
        if (model.roadShape(x, y) !== axis) continue;
        straight += 1;
        const index = model.index(x, y);
        const key = `${model.bandSize[index]}:${model.bandPosition[index]}:${model.surfaceClass(x, y)}`;
        votes.set(key, (votes.get(key) || 0) + 1);
      }
      if (straight < 2) return;
      const [bestKey] = [...votes.entries()].sort((a, b) => b[1] - a[1])[0];
      const [size, position, roadClass] = bestKey.split(":");
      // a one-tile road whose corners touch a parallel piece (a staircase) is still one road with
      // a lane each way, not half of a wider band
      const overlap = (offset) => {
        let count = 0;
        for (let along = start; along < end; along += 1) {
          const [x, y] = tileAt(line + offset, along);
          if (model.isSurface(x, y) && model.roadShape(x, y) === axis) count += 1;
        }
        return count;
      };
      const narrow = Math.max(overlap(-1), overlap(1)) < Math.min(3, end - start - 1);
      const bandSize = narrow ? 1 : Number(size);
      const bandPosition = narrow ? 0 : Number(position);

      // stretches where another road crosses this one, with the junction's traffic signal
      const crossings = [];
      let along = start;
      while (along < end) {
        if (model.roadShape(...tileAt(line, along)) === axis) {
          along += 1;
          continue;
        }
        const from = along;
        while (along < end && model.roadShape(...tileAt(line, along)) !== axis) along += 1;
        const bandFrom = line - bandPosition - 1;
        const bandTo = line - bandPosition + bandSize;
        const signal = model.signalList.find((candidate) => {
          const candidateAlong = axis === "x" ? candidate.x : candidate.y;
          const candidateLine = axis === "x" ? candidate.y : candidate.x;
          return candidateAlong >= from - 1 && candidateAlong <= along && candidateLine >= bandFrom && candidateLine <= bandTo;
        });
        crossings.push({ from, to: along, signalId: signal ? signal.id : null });
      }

      for (const [offset, direction] of laneOffsets(bandSize, bandPosition)) {
        // keep to the right: along y the band's low side runs the other way
        const dir = axis === "x" ? direction : -direction;
        const hx = axis === "x" ? dir : 0;
        const hy = axis === "y" ? dir : 0;
        this.lanes.push({
          id: this.lanes.length,
          axis,
          line,
          offset,
          across: line + offset,
          dir,
          hx,
          hy,
          rx: -hy, // the driver's right-hand side
          ry: hx,
          start,
          end,
          crossings,
          blocks: [],
          roadClass,
          speed: SPEED_BY_CLASS[roadClass] || 1.8,
          cars: [],
          clusters: [],
          opposites: [],
          sides: [],
        });
      }
    }

    // turns between lanes: where a lane crosses a perpendicular one, a car may turn into it. At
    // each junction only the first lane of each direction counts, so right turns end in the near
    // lane and left turns cross the junction first, as in real traffic.
    exitsBuild() {
      for (const lane of this.lanes) {
        const found = [];
        // the tiles across this lane's road, to skip lanes that end on its far side
        const road = this.lanes.filter((other) => other.axis === lane.axis && Math.abs(other.across - lane.across) < 2.6 && other.start < lane.end && other.end > lane.start);
        const roadFrom = Math.min(...road.map((other) => other.line));
        const roadTo = Math.max(...road.map((other) => other.line)) + 1;
        for (const other of this.lanes) {
          if (other.axis === lane.axis) continue;
          const s = other.across;
          const toS = lane.across;
          if (s <= lane.start + 0.05 || s >= lane.end - 0.05 || toS <= other.start + 0.05 || toS >= other.end - 0.05) continue;
          if (other.dir > 0 ? other.end < roadTo + 0.9 : other.start > roadFrom - 0.9) continue; // the lane ends right after the junction
          const turn = other.hx === lane.rx && other.hy === lane.ry ? "right" : "left";
          found.push({ s, lane: other, toS, turn, radius: TURN_RADIUS[turn] });
        }
        found.sort((a, b) => (a.s - b.s) * lane.dir);
        let cluster = null;
        for (const exit of found) {
          if (!cluster || (exit.s - cluster.last) * lane.dir > CLUSTER_GAP) {
            cluster = { first: exit.s, last: exit.s, exits: [] };
            lane.clusters.push(cluster);
          }
          cluster.last = exit.s;
          if (!cluster.exits.some((known) => known.turn === exit.turn)) cluster.exits.push(exit);
        }
        for (const junction of lane.clusters) junction.continues = (lane.dir > 0 ? lane.end - junction.last : junction.last - lane.start) > 1.0;
        lane.sides = this.lanes.filter((other) => other !== lane && other.axis === lane.axis && other.dir === lane.dir && Math.abs(other.across - lane.across) <= 1.05);
        // a road that steps sideways (a staircase): where this lane ends, slide into the parallel
        // lane that carries on; drivers treat it as going straight
        const endS = lane.dir > 0 ? lane.end - 0.6 : lane.start + 0.6;
        const onward = lane.sides.find((other) => this.covers(other, endS, 0.3) && ((lane.dir > 0 ? other.end - lane.end : lane.start - other.start) >= 1));
        if (onward) {
          const jog = { s: endS, lane: onward, toS: endS, turn: "jog", radius: 0 };
          let junction = lane.clusters.find((candidate) => Math.abs(candidate.last - endS) <= CLUSTER_GAP || Math.abs(candidate.first - endS) <= CLUSTER_GAP);
          if (!junction) {
            junction = { first: endS, last: endS, exits: [], continues: false };
            lane.clusters.push(junction);
          }
          if (!junction.continues) junction.jog = jog;
        }
        lane.opposites = this.lanes
          .filter((other) => other.axis === lane.axis && other.dir === -lane.dir && Math.abs(other.across - lane.across) < 2.6)
          .sort((a, b) => Math.abs(a.across - lane.across) - Math.abs(b.across - lane.across));
      }
    }

    lanePoint(lane, s) {
      return lane.axis === "x" ? [s, lane.across] : [lane.across, s];
    }

    covers(lane, s, margin = 0.3) {
      return s >= lane.start + margin && s <= lane.end - margin;
    }

    // the lane running through a tile in a direction (or any direction), for placing the courier
    lanesAt(x, y) {
      return this.lanes.filter((lane) => (lane.axis === "x" ? lane.line === y && x >= lane.start && x < lane.end : lane.line === x && y >= lane.start && y < lane.end));
    }

    // ---------- hurdles from the game session ----------

    hurdlesSet(blockedTiles, redSignals) {
      this.blockedTiles = blockedTiles;
      this.redSignals = redSignals;
      const model = this.model;
      for (const lane of this.lanes) {
        lane.blocks = [];
        if (!blockedTiles.size) continue;
        let along = lane.start;
        while (along < lane.end) {
          const index = lane.axis === "x" ? model.index(along, lane.line) : model.index(lane.line, along);
          if (!blockedTiles.has(index)) {
            along += 1;
            continue;
          }
          const from = along;
          while (along < lane.end && blockedTiles.has(lane.axis === "x" ? model.index(along, lane.line) : model.index(lane.line, along))) along += 1;
          lane.blocks.push({ from, to: along });
        }
      }
    }

    signalLight(signalId) {
      return this.redSignals.has(signalId) ? "red" : "green";
    }

    // ---------- vehicles ----------

    vehicleCreate(kind, name, lane, s, maxSpeed, length) {
      const vehicle = { kind, name, lane: null, s, speed: 0, maxSpeed, length, alpha: 1, age: 1, plan: null, planCluster: null, arc: null, blockedFor: 0, ghostFor: 0, waitAtBlock: 0, shift: 0, x: 0, y: 0, hx: lane.hx, hy: lane.hy, stepped: -1 };
      this.laneInsert(vehicle, lane, s);
      this.vehicles.push(vehicle);
      this.placementUpdate(vehicle);
      return vehicle;
    }

    laneInsert(vehicle, lane, s) {
      vehicle.lane = lane;
      vehicle.s = s;
      lane.cars.push(vehicle);
    }

    laneRemove(vehicle) {
      const list = vehicle.lane.cars;
      const index = list.indexOf(vehicle);
      if (index >= 0) list.splice(index, 1);
    }

    vehiclePick(lane) {
      const roll = this.random();
      if (lane.roadClass !== "L" && roll < 0.08) return "bus";
      if (roll < 0.2) return "van";
      return CAR_COLOURS[Math.floor(this.random() * CAR_COLOURS.length)];
    }

    carsSpawn() {
      const target = Math.min(CAR_LIMIT, Math.floor(this.totalLength / TILES_PER_CAR));
      for (let attempt = 0; attempt < target * 4 && this.cars.length < target; attempt += 1) {
        const lane = this.laneRandom();
        const s = lane.start + 0.8 + this.random() * (lane.end - lane.start - 1.6);
        if (!this.spaceFree(lane, s, 1.2)) continue;
        if (lane.blocks.some((block) => s > block.from - 1 && s < block.to + 1)) continue;
        const vehicle = this.vehiclePick(lane);
        const type = vehicle === "bus" ? "bus" : vehicle === "van" ? "van" : "car";
        const maxSpeed = lane.speed * (type === "bus" ? 0.8 : 1) * (0.88 + this.random() * 0.24);
        const car = this.vehicleCreate("car", vehicle === "van" ? "van-courier" : vehicle, lane, s, maxSpeed, LENGTH[type]);
        car.speed = maxSpeed * 0.5;
        this.cars.push(car);
      }
    }

    laneRandom() {
      let pick = this.random() * this.totalLength;
      for (const lane of this.lanes) {
        pick -= lane.end - lane.start;
        if (pick <= 0) return lane;
      }
      return this.lanes[this.lanes.length - 1];
    }

    spaceFree(lane, s, gap, except) {
      return lane.cars.every((car) => car === except || Math.abs(car.s - s) > gap);
    }

    // room to turn into a lane: nobody just ahead of the turn point; a car behind it gives way
    turnFree(exit, except) {
      const dir = exit.lane.dir;
      return exit.lane.cars.every((car) => car === except || (car.s - exit.toS) * dir < -0.3 || (car.s - exit.toS) * dir > 1.0);
    }

    // nearest vehicle ahead in the same lane
    leaderFind(vehicle) {
      const dir = vehicle.lane.dir;
      let best = null;
      let bestGap = Infinity;
      for (const other of vehicle.lane.cars) {
        if (other === vehicle) continue;
        const gap = (other.s - vehicle.s) * dir;
        if (gap > 0 && gap < bestGap) {
          bestGap = gap;
          best = other;
        }
      }
      return best;
    }

    placementUpdate(vehicle) {
      if (vehicle.arc) {
        const point = bezier(vehicle.arc, Math.min(1, vehicle.arc.t));
        vehicle.x = point.x;
        vehicle.y = point.y;
        vehicle.hx = point.hx;
        vehicle.hy = point.hy;
        return;
      }
      const lane = vehicle.lane;
      const [x, y] = this.lanePoint(lane, vehicle.s);
      vehicle.x = lane.axis === "y" ? x + vehicle.shift : x;
      vehicle.y = lane.axis === "x" ? y + vehicle.shift : y;
      vehicle.hx = lane.hx;
      vehicle.hy = lane.hy;
    }

    // the next junction ahead on the vehicle's lane where it can still turn
    clusterAhead(vehicle) {
      const lane = vehicle.lane;
      for (const junction of lane.clusters) {
        if ((junction.last - vehicle.s) * lane.dir > 0.3) return junction;
      }
      return null;
    }

    turnStart(exit, lane) {
      return exit.s - lane.dir * exit.radius;
    }

    // how far the nose can still go before something ahead: the car in front, a red light,
    // a road block, the end of the lane or crossing traffic
    obstacle(vehicle, options = {}) {
      const lane = vehicle.lane;
      const dir = lane.dir;
      const nose = vehicle.s + (dir * vehicle.length) / 2;
      let distance = Infinity;
      let reason = null;
      let blocker = null;
      const consider = (value, why, who = null) => {
        if (value < distance) {
          distance = value;
          reason = why;
          blocker = who;
        }
      };
      const leader = options.leader !== undefined ? options.leader : this.leaderFind(vehicle);
      if (leader) consider((leader.s - (dir * leader.length) / 2 - nose) * dir - MIN_GAP, "car", leader);
      if (!vehicle.arc) {
        if (options.redLights) {
          for (const crossing of lane.crossings) {
            if (!crossing.signalId || !this.redSignals.has(crossing.signalId)) continue;
            const value = dir > 0 ? crossing.from - 0.08 - nose : nose - (crossing.to + 0.08);
            if (value >= -0.05) consider(Math.max(0, value), "red");
          }
        }
        if (!options.ignoreBlocks) {
          for (const block of lane.blocks) {
            const value = dir > 0 ? block.from - 0.12 - nose : nose - (block.to + 0.12);
            if (value >= -0.02) consider(Math.max(0, value), "block");
          }
        }
        consider(dir > 0 ? lane.end - 0.05 - nose : nose - (lane.start + 0.05), "end");
      }
      if (options.probe !== false) {
        const other = this.probe(vehicle);
        if (other) consider(0, "traffic", other);
        // the tile-moving courier (version 3), when it is ahead in this lane or crossing it
        const courier = this.courierAt;
        if (courier && vehicle.kind !== "courier") {
          const dx = courier.x - vehicle.x;
          const dy = courier.y - vehicle.y;
          const along = dx * vehicle.hx + dy * vehicle.hy;
          if (along > 0 && along < 1.6 && Math.abs(dx * vehicle.hy - dy * vehicle.hx) < 0.32 && courier.hx * vehicle.hx + courier.hy * vehicle.hy > -0.5) consider(Math.max(0, along - vehicle.length / 2 - 0.3), "courier");
        }
      }
      return { distance, reason, blocker };
    }

    // a vehicle just ahead of the nose that is not in this lane (crossing or turning traffic)
    probe(vehicle) {
      const reach = vehicle.length / 2 + 0.38;
      const px = vehicle.x + vehicle.hx * reach;
      const py = vehicle.y + vehicle.hy * reach;
      const width = this.model.width;
      const tileX = Math.floor(px);
      const tileY = Math.floor(py);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const list = this.spatial.get((tileY + dy) * width + tileX + dx);
          if (!list) continue;
          for (const other of list) {
            if (other === vehicle || other.alpha < 0.5) continue;
            if (other.lane === vehicle.lane && !other.arc && !vehicle.arc) continue;
            const ox = other.x - px;
            const oy = other.y - py;
            const along = ox * vehicle.hx + oy * vehicle.hy;
            const lateral = Math.abs(-ox * vehicle.hy + oy * vehicle.hx);
            const lengthAlong = Math.abs(other.hx * vehicle.hx + other.hy * vehicle.hy);
            const extentAlong = lengthAlong * (other.length / 2) + (1 - lengthAlong) * 0.15;
            const extentLateral = (1 - lengthAlong) * (other.length / 2) + lengthAlong * 0.15;
            if (Math.abs(along) < 0.2 + extentAlong && lateral < 0.16 + extentLateral) return other;
          }
        }
      }
      return null;
    }

    advance(vehicle, distance) {
      if (vehicle.arc) {
        const arc = vehicle.arc;
        arc.t += distance / arc.length;
        if (arc.t >= 1) {
          vehicle.arc = null;
          vehicle.s = arc.sTo;
        } else {
          vehicle.s = arc.sFrom + (arc.sTo - arc.sFrom) * arc.t;
        }
        return;
      }
      const lane = vehicle.lane;
      vehicle.s = Math.max(lane.start + 0.01, Math.min(lane.end - 0.01, vehicle.s + lane.dir * distance));
    }

    turnBegin(vehicle, exit) {
      if (exit.turn === "jog") {
        if (!this.laneChange(vehicle, exit.lane)) vehicle.speed = 0;
        return;
      }
      const from = this.lanePoint(vehicle.lane, vehicle.s);
      const target = exit.lane;
      const to = this.lanePoint(target, exit.toS + target.dir * exit.radius);
      const k = exit.radius * 0.5523;
      const arc = {
        p0: from,
        c1: [from[0] + vehicle.lane.hx * k, from[1] + vehicle.lane.hy * k],
        c2: [to[0] - target.hx * k, to[1] - target.hy * k],
        p2: to,
        t: 0,
        sFrom: exit.toS,
        sTo: exit.toS + target.dir * exit.radius,
        turn: exit.turn,
      };
      arc.length = arcLength(arc);
      this.laneRemove(vehicle);
      this.laneInsert(vehicle, target, arc.sFrom);
      vehicle.arc = arc;
      vehicle.shift = 0;
      vehicle.plan = null;
      vehicle.planCluster = null;
    }

    // turn around into the nearest lane running the other way on the same road
    uTurnBegin(vehicle) {
      const lane = vehicle.lane;
      const s = vehicle.s;
      const target = lane.opposites.find((other) => this.covers(other, s, 0.3) && this.spaceFree(other, s, 0.75, vehicle));
      if (!target) return false;
      const from = this.lanePoint(lane, s);
      const to = this.lanePoint(target, s);
      const reach = Math.max(0.35, Math.abs(target.across - lane.across) * 0.75);
      const arc = {
        p0: from,
        c1: [from[0] + lane.hx * reach, from[1] + lane.hy * reach],
        c2: [to[0] + lane.hx * reach, to[1] + lane.hy * reach],
        p2: to,
        t: 0,
        sFrom: s,
        sTo: s,
        turn: "uturn",
      };
      arc.length = arcLength(arc);
      this.laneRemove(vehicle);
      this.laneInsert(vehicle, target, s);
      vehicle.arc = arc;
      vehicle.shift = 0;
      vehicle.plan = null;
      vehicle.planCluster = null;
      return true;
    }

    // lanes within reach of the vehicle (for a three-point turn when no U-turn lane exists)
    lanesNear(vehicle, reach = 1.6) {
      const list = [];
      for (const lane of this.lanes) {
        if (lane === vehicle.lane) continue;
        const along = lane.axis === "x" ? vehicle.x : vehicle.y;
        const across = lane.axis === "x" ? vehicle.y : vehicle.x;
        const s = Math.max(lane.start + 0.5, Math.min(lane.end - 0.5, along + lane.dir * 0.4));
        const distance = Math.hypot(s - along, lane.across - across);
        if (distance <= reach && this.spaceFree(lane, s, 0.7, vehicle)) list.push({ lane, s, distance });
      }
      return list.sort((a, b) => a.distance - b.distance);
    }

    // drive a short curve into another lane (a three-point turn)
    arcTo(vehicle, lane, s) {
      const from = [vehicle.x, vehicle.y];
      const to = this.lanePoint(lane, s);
      const reach = 0.5;
      const arc = { p0: from, c1: [from[0] + vehicle.hx * reach, from[1] + vehicle.hy * reach], c2: [to[0] - lane.hx * reach, to[1] - lane.hy * reach], p2: to, t: 0, sFrom: s, sTo: s, turn: "around" };
      arc.length = arcLength(arc);
      this.laneRemove(vehicle);
      this.laneInsert(vehicle, lane, s);
      vehicle.arc = arc;
      vehicle.shift = 0;
    }

    // move sideways into a lane running the same way (overtaking); false if it is taken
    laneChange(vehicle, target) {
      if (vehicle.arc || !this.covers(target, vehicle.s, 0.4) || !this.spaceFree(target, vehicle.s, 0.85, vehicle)) return false;
      const oldAcross = vehicle.lane.across + vehicle.shift;
      this.laneRemove(vehicle);
      this.laneInsert(vehicle, target, vehicle.s);
      vehicle.shift = oldAcross - target.across;
      vehicle.plan = null;
      vehicle.planCluster = null;
      return true;
    }

    // ---------- routes on the lane network (autopilot, Reveal Route) ----------

    blockedBetween(lane, a, b) {
      const low = Math.min(a, b);
      const high = Math.max(a, b);
      return lane.blocks.some((block) => block.from < high && block.to > low);
    }

    // driving cost from points on every lane to the goal, around road blocks (red lights only
    // make you wait). Points are the turn spots, lane entries, lane ends and the goal itself.
    routeBuild(goal, reach = 1.4) {
      const nodes = [];
      const byLane = new Map();
      const nodeAdd = (lane, s, kind) => {
        const node = { lane, s, kind, turns: [], next: null, back: [], cost: Infinity, continueCost: Infinity };
        nodes.push(node);
        if (!byLane.has(lane.id)) byLane.set(lane.id, []);
        byLane.get(lane.id).push(node);
        return node;
      };
      const goals = [];
      for (const lane of this.lanes) {
        for (const junction of lane.clusters) {
          for (const exit of junction.jog ? [...junction.exits, junction.jog] : junction.exits) {
            const from = nodeAdd(lane, this.turnStart(exit, lane), "turn");
            const jog = exit.turn === "jog";
            const to = nodeAdd(exit.lane, jog ? exit.toS : exit.toS + exit.lane.dir * exit.radius, "entry");
            from.turns.push({ exit, to, cost: jog ? 0.6 : exit.radius * 1.6 + 0.3 });
          }
        }
        const endS = lane.dir > 0 ? lane.end - 0.35 : lane.start + 0.35;
        const end = nodeAdd(lane, endS, "end");
        const opposite = lane.opposites.find((other) => this.covers(other, endS, 0.3));
        if (opposite) end.turns.push({ exit: null, uturn: true, to: nodeAdd(opposite, endS, "entry"), cost: 2.5 });
        const along = lane.axis === "x" ? goal.x + 0.5 : goal.y + 0.5;
        const across = lane.axis === "x" ? goal.y + 0.5 : goal.x + 0.5;
        if (Math.abs(lane.across - across) < reach && along > lane.start && along < lane.end) goals.push(nodeAdd(lane, along, "goal"));
      }
      for (const [id, list] of byLane) {
        const lane = this.lanes[id];
        list.sort((a, b) => (a.s - b.s) * lane.dir);
        for (let index = 0; index + 1 < list.length; index += 1) {
          if (!this.blockedBetween(lane, list[index].s, list[index + 1].s)) list[index].next = list[index + 1];
        }
      }
      for (const node of nodes) {
        if (node.next) node.next.back.push([node, (node.next.s - node.s) * node.lane.dir]);
        for (const turn of node.turns) turn.to.back.push([node, turn.cost]);
      }
      // Dijkstra backwards from the goal points
      const heap = [];
      const push = (node, cost) => {
        if (cost >= node.cost) return;
        node.cost = cost;
        heap.push([cost, node]);
        for (let index = heap.length - 1; index > 0; ) {
          const parent = (index - 1) >> 1;
          if (heap[parent][0] <= heap[index][0]) break;
          [heap[parent], heap[index]] = [heap[index], heap[parent]];
          index = parent;
        }
      };
      const pop = () => {
        const top = heap[0];
        const last = heap.pop();
        if (heap.length) {
          heap[0] = last;
          for (let index = 0; ; ) {
            const left = index * 2 + 1;
            const right = left + 1;
            let smallest = index;
            if (left < heap.length && heap[left][0] < heap[smallest][0]) smallest = left;
            if (right < heap.length && heap[right][0] < heap[smallest][0]) smallest = right;
            if (smallest === index) break;
            [heap[smallest], heap[index]] = [heap[index], heap[smallest]];
            index = smallest;
          }
        }
        return top;
      };
      for (const node of goals) push(node, 0);
      while (heap.length) {
        const [cost, node] = pop();
        if (cost > node.cost) continue;
        for (const [previous, step] of node.back) push(previous, cost + step);
      }
      for (const node of nodes) node.continueCost = node.next ? node.next.cost + (node.next.s - node.s) * node.lane.dir : node.kind === "goal" ? 0 : Infinity;
      return { byLane };
    }

    // first route point ahead of a position on a lane
    routeNodeAhead(route, lane, s, kind) {
      for (const node of route.byLane.get(lane.id) || []) {
        if ((node.s - s) * lane.dir < -0.02 || (kind && node.kind !== kind)) continue;
        return this.blockedBetween(lane, s, node.s) ? null : node;
      }
      return null;
    }

    routeCost(route, lane, s) {
      const node = this.routeNodeAhead(route, lane, s);
      return node ? (node.s - s) * lane.dir + node.cost : Infinity;
    }

    // the turn worth taking at a route point, or null to carry on
    routeTurn(node) {
      let best = null;
      let bestCost = node.continueCost - 0.01;
      for (const turn of node.turns) {
        if (turn.cost + turn.to.cost < bestCost) {
          best = turn;
          bestCost = turn.cost + turn.to.cost;
        }
      }
      return best;
    }

    // the route as points in tile coordinates, from a position to the goal
    routePoints(route, lane, s) {
      const points = [this.lanePoint(lane, s)];
      let node = this.routeNodeAhead(route, lane, s);
      for (let guard = 0; node && guard < 600; guard += 1) {
        points.push(this.lanePoint(node.lane, node.s));
        if (node.kind === "goal" && node.cost === 0) break;
        const turn = this.routeTurn(node);
        node = turn ? turn.to : node.next;
      }
      return points;
    }

    // ---------- car behaviour ----------

    carPlan(car) {
      const lane = car.lane;
      const junction = this.clusterAhead(car);
      if (!junction || car.planCluster === junction || (junction.first - car.s) * lane.dir > PLAN_DISTANCE) return;
      const options = [];
      if (junction.continues) options.push([null, 2.2]);
      else if (junction.jog) options.push([junction.jog, 2.2]);
      for (const exit of junction.exits) {
        if ((this.turnStart(exit, lane) - car.s) * lane.dir > 0.05) options.push([exit, exit.turn === "right" ? 1 : 0.75]);
      }
      car.planCluster = junction;
      car.plan = null;
      if (!options.length) return;
      let pick = this.random() * options.reduce((sum, [, weight]) => sum + weight, 0);
      for (const [exit, weight] of options) {
        pick -= weight;
        if (pick <= 0) {
          car.plan = exit;
          break;
        }
      }
    }

    carStep(car, leader, dt) {
      car.age += dt;
      car.alpha = Math.min(1, car.age / 0.6);
      if (car.ghostFor > 0) car.ghostFor -= dt;
      if (Math.abs(car.shift) > 0) car.shift -= Math.sign(car.shift) * Math.min(Math.abs(car.shift), 2.2 * dt);
      let target = car.maxSpeed;
      if (car.arc) target = Math.min(target, TURN_SPEED);
      else this.carPlan(car);
      const obstacle = this.obstacle(car, { leader: car.arc ? undefined : leader, redLights: true, probe: car.ghostFor <= 0 });
      let turnPoint = null;
      if (!car.arc && car.plan) {
        turnPoint = (this.turnStart(car.plan, car.lane) - car.s) * car.lane.dir;
        if (turnPoint < -0.3) {
          car.plan = null;
          turnPoint = null;
        } else {
          target = Math.min(target, TURN_SPEED + Math.max(0, turnPoint) * 1.6);
        }
      }
      target = Math.min(target, Math.sqrt(2 * CAR_BRAKE * Math.max(0, obstacle.distance)));
      if (obstacle.distance <= 0.02) target = 0;
      car.speed = Math.max(0, car.speed + Math.max(-8 * dt, Math.min(2.4 * dt, target - car.speed)));

      if (obstacle.reason === "traffic" && car.speed < 0.05) {
        car.blockedFor += dt;
        const blocker = obstacle.blocker;
        if (blocker && (car.blockedFor > 2.5 && blocker.kind !== "courier" || car.blockedFor > 1.5 && blocker.waitingOn === car)) {
          car.ghostFor = 1.2; // two cars waiting for each other: one creeps through
          car.blockedFor = 0;
        }
      } else {
        car.blockedFor = 0;
      }

      let step = car.speed * dt;
      if (turnPoint !== null && step > turnPoint) step = Math.max(0, turnPoint);
      this.advance(car, step);
      if (car.arc) return;

      if (car.plan && (this.turnStart(car.plan, car.lane) - car.s) * car.lane.dir <= 0.001) {
        car.waitTurn = (car.waitTurn || 0) + dt;
        if (this.turnFree(car.plan, car) || car.waitTurn > 4) {
          car.waitTurn = 0;
          this.turnBegin(car, car.plan);
        } else {
          car.speed = 0;
          if (car.waitTurn > 2.5 && car.planCluster && car.planCluster.continues) car.plan = null; // give up the turn, go straight
        }
        return;
      }
      if (obstacle.reason === "end" && obstacle.distance < 0.08 && car.speed < 0.3) {
        if (!this.uTurnBegin(car)) this.respawn(car);
        return;
      }
      if (obstacle.reason === "block" && car.speed < 0.05) {
        car.waitAtBlock += dt;
        if (car.waitAtBlock > 1.2 && this.uTurnBegin(car)) car.waitAtBlock = 0;
      } else {
        car.waitAtBlock = 0;
      }
    }

    // a car stuck with nowhere to turn reappears elsewhere, fading in
    respawn(car) {
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const lane = this.laneRandom();
        const s = lane.start + 0.8 + this.random() * (lane.end - lane.start - 1.6);
        if (!this.spaceFree(lane, s, 1.3)) continue;
        this.laneRemove(car);
        this.laneInsert(car, lane, s);
        Object.assign(car, { arc: null, plan: null, planCluster: null, speed: 0, age: 0, alpha: 0, shift: 0 });
        return;
      }
    }

    update(deltaSeconds, time) {
      const dt = Math.min(deltaSeconds, 0.1);
      this.time = time;
      this.frameNumber += 1;
      const width = this.model.width;
      this.spatial.clear();
      for (const vehicle of this.vehicles) {
        this.placementUpdate(vehicle);
        const key = Math.floor(vehicle.y) * width + Math.floor(vehicle.x);
        const list = this.spatial.get(key);
        if (list) list.push(vehicle);
        else this.spatial.set(key, [vehicle]);
      }
      for (const lane of this.lanes) {
        if (lane.cars.length < 2) continue;
        lane.cars.sort((a, b) => (b.s - a.s) * lane.dir);
      }
      for (const lane of this.lanes) {
        if (!lane.cars.length) continue;
        let leader = null;
        for (const vehicle of lane.cars.slice()) {
          if (vehicle.kind === "car" && vehicle.stepped !== this.frameNumber) {
            vehicle.stepped = this.frameNumber;
            this.carStep(vehicle, leader, dt);
          }
          leader = vehicle;
        }
      }
      for (const vehicle of this.vehicles) this.placementUpdate(vehicle);
    }

    // world tile position and sprite of a vehicle
    carPlacement(vehicle) {
      return { x: vehicle.x, y: vehicle.y, sprite: `${vehicle.name}-${directionName(vehicle.hx, vehicle.hy)}` };
    }
  }

  function mulberry(seed) {
    let state = (seed ^ 0x9e3779b9) >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let value = state;
      value = Math.imul(value ^ (value >>> 15), value | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }

  TrafficSimulation.directionName = directionName;
  TrafficSimulation.mulberry = mulberry;
  CityMap.TrafficSimulation = TrafficSimulation;
})((window.CityMap = window.CityMap || {}));
