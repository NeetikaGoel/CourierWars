// Ambient traffic for the preview: cars, taxis, buses and courier vans drive in lanes along every
// straight road, keep their distance and stop at red lights. This is scenery only; the game's
// rules and hurdles do not use it.
(function (CityMap) {
  "use strict";

  const SPEED_BY_CLASS = { A: 2.4, D: 2.0, L: 1.4 };
  const CAR_COLOURS = ["car-red", "car-blue", "car-white", "car-green", "car-taxi"];
  const LENGTH = { car: 0.5, bus: 0.86, van: 0.6 };
  const SIGNAL_CYCLE = 16;

  // lanes across a road band: [offset inside the tile, direction]; direction +1 runs towards
  // larger x (or y). Traffic keeps to the right.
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

  const signalOffsets = new Map();

  function signalOffset(id) {
    if (!signalOffsets.has(id)) {
      let hash = 2166136261;
      for (let index = 0; index < id.length; index += 1) hash = Math.imul(hash ^ id.charCodeAt(index), 16777619);
      signalOffsets.set(id, CityMap.hash3(hash, 17, 7) * SIGNAL_CYCLE);
    }
    return signalOffsets.get(id);
  }

  function signalState(id, axis, time) {
    const offset = signalOffset(id);
    const phase = (time + offset) % SIGNAL_CYCLE;
    if (axis === "x") return phase < 6.5 ? "green" : phase < 8 ? "yellow" : "red";
    return phase < 8 ? "red" : phase < 14.5 ? "green" : "yellow";
  }

  class TrafficSimulation {
    constructor(model) {
      this.model = model;
      this.lanes = [];
      this.cars = [];
      this.random = mulberry(model.seed);
      this.lanesBuild();
      this.carsSpawn();
    }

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
      if (end - start < 5) return;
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
      if (straight < 3) return;
      const [bestKey] = [...votes.entries()].sort((a, b) => b[1] - a[1])[0];
      const [size, position, roadClass] = bestKey.split(":");
      const bandSize = Number(size);
      const bandPosition = Number(position);

      // stretches where another road crosses this one
      const crossings = [];
      let along = start;
      while (along < end) {
        const [x, y] = tileAt(line, along);
        if (model.roadShape(x, y) === axis) {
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
        this.lanes.push({ axis, line, offset, dir, start, end, crossings, roadClass, speed: SPEED_BY_CLASS[roadClass] || 1.6, cars: [] });
      }
    }

    vehiclePick(lane) {
      const roll = this.random();
      if (lane.roadClass !== "L" && roll < 0.08) return "bus";
      if (roll < 0.2) return "van";
      return CAR_COLOURS[Math.floor(this.random() * CAR_COLOURS.length)];
    }

    carCreate(lane, s) {
      const vehicle = this.vehiclePick(lane);
      const type = vehicle === "bus" ? "bus" : vehicle === "van" ? "van" : "car";
      const name = vehicle === "van" ? "van-courier" : vehicle;
      const maxSpeed = lane.speed * (type === "bus" ? 0.8 : 1) * (0.88 + this.random() * 0.24);
      return { lane, s, name, length: LENGTH[type], speed: maxSpeed * 0.6, maxSpeed, age: 1, alpha: 1 };
    }

    carsSpawn() {
      const target = Math.min(480, Math.floor(this.totalLength / 6));
      for (const lane of this.lanes) lane.cars = [];
      this.cars = [];
      for (let attempt = 0; attempt < target * 3 && this.cars.length < target; attempt += 1) {
        const lane = this.laneRandom();
        const s = lane.start + 0.6 + this.random() * (lane.end - lane.start - 1.2);
        if (!this.spaceFree(lane, s, 1.1)) continue;
        const car = this.carCreate(lane, s);
        lane.cars.push(car);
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

    spaceFree(lane, s, gap) {
      return lane.cars.every((car) => Math.abs(car.s - s) > gap);
    }

    carRespawn(car) {
      const old = car.lane;
      old.cars.splice(old.cars.indexOf(car), 1);
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const lane = this.laneRandom();
        const s = lane.dir > 0 ? lane.start + 0.3 : lane.end - 0.3;
        if (!this.spaceFree(lane, s, 1.3)) continue;
        Object.assign(car, this.carCreate(lane, s), { age: 0, alpha: 0 });
        lane.cars.push(car);
        return;
      }
      car.lane = old;
      car.hiddenUntilFree = true;
      old.cars.push(car);
      car.s = old.dir > 0 ? old.start + 0.3 : old.end - 0.3;
      car.alpha = 0;
      car.age = 0;
    }

    update(deltaSeconds, time) {
      const dt = Math.min(deltaSeconds, 0.1);
      for (const lane of this.lanes) {
        const dir = lane.dir;
        lane.cars.sort((a, b) => (b.s - a.s) * dir);
        let leader = null;
        for (const car of lane.cars) {
          const front = car.s + (dir * car.length) / 2;
          let target = car.maxSpeed;
          if (leader) {
            const gap = (leader.s - (dir * leader.length) / 2 - front) * dir;
            if (gap < 0.22) target = 0;
            else if (gap < 1.3) target = Math.min(target, leader.speed + (gap - 0.22) * 1.6);
          }
          const stop = this.stopDistance(lane, front, time);
          if (stop !== null) target = stop < 0.03 ? 0 : Math.min(target, (stop - 0.02) * 2.6);
          const change = Math.max(-7 * dt, Math.min(3 * dt, target - car.speed));
          car.speed = Math.max(0, car.speed + change);
          car.s += dir * car.speed * dt;
          car.age += dt;
          const remaining = dir > 0 ? lane.end - (car.s + car.length / 2) : car.s - car.length / 2 - lane.start;
          car.alpha = Math.max(0, Math.min(1, car.age / 0.6, (remaining + 0.6) / 0.6));
          leader = car;
        }
      }
      for (const car of this.cars) {
        const lane = car.lane;
        const passed = lane.dir > 0 ? car.s - car.length / 2 > lane.end : car.s + car.length / 2 < lane.start;
        if (passed) this.carRespawn(car);
      }
    }

    // distance from the car's nose to the stop line of a red (or late yellow) light ahead, or null
    stopDistance(lane, front, time) {
      let best = null;
      for (const crossing of lane.crossings) {
        if (!crossing.signalId) continue;
        const distance = lane.dir > 0 ? crossing.from - 0.06 - front : front - (crossing.to + 0.06);
        if (distance < -0.02 || distance > 1.6) continue;
        const state = signalState(crossing.signalId, lane.axis, time);
        if (state === "green") continue;
        if (state === "yellow" && distance < 0.3) continue;
        if (best === null || distance < best) best = distance;
      }
      return best;
    }

    // world tile position and sprite of a car
    carPlacement(car) {
      const lane = car.lane;
      const across = lane.line + lane.offset;
      const x = lane.axis === "x" ? car.s : across;
      const y = lane.axis === "x" ? across : car.s;
      const direction = lane.axis === "x" ? (lane.dir > 0 ? "px" : "nx") : lane.dir > 0 ? "py" : "ny";
      return { x, y, sprite: `${car.name}-${direction}` };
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

  TrafficSimulation.signalState = signalState;
  CityMap.TrafficSimulation = TrafficSimulation;
})((window.CityMap = window.CityMap || {}));
