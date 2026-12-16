// Chooses what stands on every tile: which building on each lot, trees and benches in parks,
// street trees and lamps on sidewalks, traffic lights, bridge railings, tunnel portals and the
// start / delivery markers. The choice is deterministic for a seed, so a map always looks the same.
(function (CityMap) {
  "use strict";

  // [asset name, weight]
  const BUILDINGS = {
    downtownCore: [["tower-dark-spire", 3], ["tower-glass-blue", 4], ["tower-white-stepped", 3], ["tower-glass-teal", 3], ["tower-office-gray", 2], ["tower-bronze", 2]],
    downtownOuter: [["tower-glass-teal", 3], ["tower-office-gray", 3], ["tower-bronze", 3], ["tower-white-stepped", 2], ["tower-glass-blue", 1], ["hotel-white", 2], ["office-beige", 2]],
    midtownFront: [["shop-awning-red", 2], ["shop-awning-green", 2], ["shop-awning-blue", 2], ["department-store", 1.5], ["office-beige", 2], ["hotel-white", 1], ["apartment-brick", 2], ["apartment-modern", 2]],
    midtownInner: [["office-beige", 2], ["apartment-brick", 3], ["apartment-modern", 3], ["apartment-small", 2], ["townhouse", 1], ["tower-office-gray", 0.6]],
    residentialFront: [["house-red-roof", 2], ["house-blue", 2], ["house-yellow", 2], ["house-white", 2], ["townhouse", 2], ["apartment-small", 1], ["shop-awning-red", 0.5], ["shop-awning-green", 0.5], ["shop-awning-blue", 0.4]],
    residentialInner: [["house-red-roof", 3], ["house-blue", 3], ["house-yellow", 3], ["house-white", 3], ["townhouse", 1]],
    industrialFront: [["warehouse-sawtooth", 3], ["warehouse-blue", 1.6], ["office-beige", 0.6], ["townhouse", 0.5], ["factory-chimney", 0.8], ["storage-tanks", 0.5]],
    industrialInner: [["warehouse-sawtooth", 2.4], ["warehouse-blue", 1.4], ["container-yard", 1.2], ["storage-tanks", 0.7], ["factory-chimney", 0.6]],
  };

  const PARK_TREES = [["tree-round", 4], ["tree-round-dark", 3], ["tree-pine", 2], ["tree-autumn", 1.2], ["tree-blossom", 1]];
  const CAR_COLOURS = ["car-red", "car-blue", "car-white", "car-green", "car-taxi"];

  function weightedPick(list, value) {
    const total = list.reduce((sum, [, weight]) => sum + weight, 0);
    let remaining = value * total;
    for (const [name, weight] of list) {
      remaining -= weight;
      if (remaining <= 0) return name;
    }
    return list[list.length - 1][0];
  }

  class CityDecorator {
    constructor(model) {
      this.model = model;
      const count = model.width * model.height;
      this.lotType = new Array(count).fill("");
      this.buildingName = new Array(count).fill("");
      this.objects = [];
      this.lamps = [];
      this.signals = [];
      this.markers = [];
      this.counts = { buildings: 0, trees: 0, lamps: 0, props: 0 };
      this.craneCount = 0;
      this.factoryCount = 0;
    }

    // (x, y) is the sprite anchor in tile coordinates; key orders drawing (larger = nearer the viewer)
    objectAdd(sprite, x, y, options = {}) {
      const object = { sprite, x, y, key: options.key ?? x + y, scale: options.scale ?? 1, kind: options.kind ?? "prop", tileX: Math.floor(x), tileY: Math.floor(y) };
      Object.assign(object, options.extra || {});
      this.objects.push(object);
      return object;
    }

    build() {
      this.portalsPlan();
      this.lotsBuild();
      this.parksBuild();
      this.streetsBuild();
      this.bridgesBuild();
      this.signalsBuild();
      this.shortcutsBuild();
      this.markersBuild();
      this.objects.sort((a, b) => a.key - b.key || a.y - b.y);
      return this;
    }

    // tunnel portals take the place of a building where a tunnel dives under a block
    portalsPlan() {
      const model = this.model;
      this.portalByIndex = new Map();
      for (const index of model.tunnelEntranceSet) {
        const x = index % model.width;
        const y = (index - x) / model.width;
        let portalX = x;
        let portalY = y;
        let openingFrom = null;
        if (model.isSurface(x, y)) {
          const neighbour = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => {
            const code = model.code(x + dx, y + dy);
            return (code === "T" || code === "U") && !model.isSurface(x + dx, y + dy);
          });
          if (!neighbour) continue;
          portalX = x + neighbour[0];
          portalY = y + neighbour[1];
          openingFrom = [x, y];
        } else {
          const road = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => model.isSurface(x + dx, y + dy));
          openingFrom = road ? [x + road[0], y + road[1]] : null;
        }
        let axis = model.pathAxis(portalX, portalY, ["T", "U"]);
        if (openingFrom) axis = openingFrom[0] !== portalX ? "x" : "y";
        this.portalByIndex.set(model.index(portalX, portalY), axis);
      }
    }

    lotsBuild() {
      const model = this.model;
      for (let y = 0; y < model.height; y += 1) {
        for (let x = 0; x < model.width; x += 1) {
          if (!model.isLot(x, y)) continue;
          const index = model.index(x, y);
          if (this.portalByIndex.has(index)) {
            this.lotType[index] = "portal";
            this.objectAdd(`tunnel-portal-${this.portalByIndex.get(index)}`, x + 0.5, y + 0.5, { kind: "portal" });
            continue;
          }
          const district = model.district(x, y);
          const distance = model.streetDistance[index];
          const front = distance === 1;
          const roll = model.random(x, y, 11);
          let lot = "building";
          if (!front && distance !== -1) {
            if (district === "downtown" && roll < 0.08) lot = "plaza";
            else if (district === "midtown" && roll < 0.12) lot = "parking";
            else if (district === "midtown" && roll < 0.2) lot = "garden";
            else if (district === "residential" && roll < 0.16) lot = "garden";
            else if (district === "residential" && roll < 0.23) lot = "pool";
            else if (district === "industrial" && roll < 0.1) lot = "parking";
            else if (district === "industrial" && roll < 0.15) lot = "garden";
          }
          if (distance === -1 && district === "residential") lot = roll < 0.5 ? "garden" : "building";
          this.lotType[index] = lot;
          if (lot === "building") this.buildingPlace(x, y, district, front);
          else this.lotDecorate(x, y, lot);
        }
      }
    }

    buildingPlace(x, y, district, front) {
      const model = this.model;
      let table;
      if (district === "downtown") table = model.downtownDistance(x, y) < model.downtownRadius * 0.55 ? BUILDINGS.downtownCore : BUILDINGS.downtownOuter;
      else if (district === "midtown") table = front ? BUILDINGS.midtownFront : BUILDINGS.midtownInner;
      else if (district === "industrial") table = front ? BUILDINGS.industrialFront : BUILDINGS.industrialInner;
      else table = front ? BUILDINGS.residentialFront : BUILDINGS.residentialInner;

      let name = weightedPick(table, model.random(x, y, 21));
      const index = model.index(x, y);
      const left = x > 0 ? this.buildingName[index - 1] : "";
      const up = y > 0 ? this.buildingName[index - model.width] : "";
      if (name === left || name === up) name = weightedPick(table, model.random(x, y, 37));
      if (name === "factory-chimney") {
        if (this.factoryCount >= 5) name = "warehouse-sawtooth";
        else this.factoryCount += 1;
      }
      if (district === "midtown" && !front && this.craneCount < 3 && model.random(x, y, 53) < 0.012) {
        name = "construction-crane";
        this.craneCount += 1;
      }
      this.buildingName[index] = name;
      this.counts.buildings += 1;
      this.objectAdd(name, x + 0.5, y + 0.5, { kind: "building" });
      if (district === "residential" && name.startsWith("house") && model.random(x, y, 61) < 0.35) {
        this.treeAdd(x + 0.18, y + 0.2, weightedPick(PARK_TREES, model.random(x, y, 63)), 0.7);
      }
    }

    lotDecorate(x, y, lot) {
      const model = this.model;
      if (lot === "garden") {
        this.treeAdd(x + 0.45, y + 0.45, weightedPick(PARK_TREES, model.random(x, y, 71)), 0.95);
        if (model.random(x, y, 73) < 0.6) this.objectAdd("bush", x + 0.78, y + 0.75, { kind: "plant" });
      } else if (lot === "plaza") {
        this.treeAdd(x + 0.3, y + 0.3, "tree-round", 0.8);
        this.objectAdd("bench", x + 0.62, y + 0.66, { kind: "prop" });
        this.counts.props += 1;
      } else if (lot === "parking") {
        for (let stall = 0; stall < 4; stall += 1) {
          if (model.random(x, y, 80 + stall) < 0.45) continue;
          const colour = CAR_COLOURS[Math.floor(model.random(x, y, 90 + stall) * CAR_COLOURS.length)];
          const u = 0.37 + (stall % 2) * 0.26;
          const v = stall < 2 ? 0.28 : 0.72;
          this.objectAdd(`${colour}-${stall < 2 ? "py" : "ny"}`, x + u, y + v, { kind: "parked", scale: 0.85 });
        }
      } else if (lot === "pool") {
        if (model.random(x, y, 75) < 0.7) this.treeAdd(x + 0.15, y + 0.85, "tree-blossom", 0.6);
      }
    }

    treeAdd(x, y, name, scale) {
      this.counts.trees += 1;
      return this.objectAdd(name, x, y, { kind: "tree", scale });
    }

    parksBuild() {
      const model = this.model;
      const fountains = new Set(model.parkCentres.filter((centre) => centre.size >= 12).map((centre) => model.index(centre.x, centre.y)));
      for (let y = 0; y < model.height; y += 1) {
        for (let x = 0; x < model.width; x += 1) {
          if (model.code(x, y) !== "p") continue;
          const index = model.index(x, y);
          const path = model.parkPath[index];
          if (fountains.has(index)) {
            this.objectAdd("fountain", x + 0.5, y + 0.5, { kind: "prop" });
            this.counts.props += 1;
            continue;
          }
          if (path) {
            const roll = model.random(x, y, 101);
            if (roll < 0.22) {
              const side = model.random(x, y, 103) < 0.5;
              if (path === "x") this.objectAdd("bench", x + 0.5, y + (side ? 0.22 : 0.8), { kind: "prop" });
              else this.objectAdd("bench", x + (side ? 0.22 : 0.8), y + 0.5, { kind: "prop" });
              this.counts.props += 1;
            } else if (roll < 0.42) {
              const lamp = path === "x" ? [x + 0.5, y + 0.26] : [x + 0.26, y + 0.5];
              this.lampAdd(lamp[0], lamp[1]);
            }
            continue;
          }
          const roll = model.random(x, y, 107);
          if (roll < 0.55) {
            const jitterX = (model.random(x, y, 109) - 0.5) * 0.3;
            const jitterY = (model.random(x, y, 113) - 0.5) * 0.3;
            this.treeAdd(x + 0.5 + jitterX, y + 0.5 + jitterY, weightedPick(PARK_TREES, model.random(x, y, 127)), 0.85 + model.random(x, y, 131) * 0.3);
          } else if (roll < 0.72) {
            this.objectAdd("bush", x + 0.5, y + 0.5, { kind: "plant" });
          }
        }
      }
    }

    lampAdd(x, y) {
      this.lamps.push({ x, y });
      this.counts.lamps += 1;
      return this.objectAdd("lamp-post", x, y, { kind: "lamp" });
    }

    // street trees and lamps on the sidewalk strips of straight roads
    streetsBuild() {
      const model = this.model;
      for (let y = 0; y < model.height; y += 1) {
        for (let x = 0; x < model.width; x += 1) {
          if (!model.isSurface(x, y) || model.code(x, y) === "=") continue;
          const shape = model.roadShape(x, y);
          if (shape === "cross") continue;
          const roadClass = model.surfaceClass(x, y);
          const along = shape === "x" ? x : y;
          const sides = shape === "x" ? [[0, -1, 0.5, 0.07], [0, 1, 0.5, 0.93]] : [[-1, 0, 0.07, 0.5], [1, 0, 0.93, 0.5]];
          for (const [dx, dy, u, v] of sides) {
            const neighbour = model.code(x + dx, y + dy);
            if (model.isSurface(x + dx, y + dy) || neighbour === "~" || neighbour === "=" || neighbour === " ") continue;
            const crossNear = [-1, 1].some((step) => {
              const nx = x + (shape === "x" ? step : 0);
              const ny = y + (shape === "y" ? step : 0);
              return model.isSurface(nx, ny) && model.roadShape(nx, ny) !== shape;
            });
            if (crossNear) continue;
            const phase = (along + (dx + dy > 0 ? 2 : 0)) % 4;
            if (roadClass !== "L" && phase === 0 && neighbour !== "p") this.treeAdd(x + u, y + v, "tree-round", 0.72);
            else if (phase === 2 && (roadClass !== "L" || along % 8 === 2)) this.lampAdd(x + u, y + v);
          }
        }
      }
    }

    bridgesBuild() {
      const model = this.model;
      for (let y = 0; y < model.height; y += 1) {
        for (let x = 0; x < model.width; x += 1) {
          if (model.code(x, y) !== "=") continue;
          const axis = model.bridgeAxis(x, y);
          const base = x + y;
          // rails only on the outer sides of a bridge that is several tiles wide
          const backOpen = axis === "x" ? model.code(x, y - 1) !== "=" : model.code(x - 1, y) !== "=";
          const frontOpen = axis === "x" ? model.code(x, y + 1) !== "=" : model.code(x + 1, y) !== "=";
          if (backOpen) this.objectAdd(`bridge-rail-back-${axis}`, x + 0.5, y + 0.5, { kind: "rail", key: base + 0.55 });
          if (frontOpen) this.objectAdd(`bridge-rail-front-${axis}`, x + 0.5, y + 0.5, { kind: "rail", key: base + 1.45 });
        }
      }
    }

    signalsBuild() {
      const model = this.model;
      for (const signal of model.signalList) {
        // put the pole on the corner of the tile that touches the sidewalk, if any
        let offsetX = 0;
        let offsetY = 0;
        for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) {
          if (!model.isSurface(signal.x + dx, signal.y + dy)) {
            offsetX = dx * 0.4;
            offsetY = dy * 0.4;
            break;
          }
        }
        const object = this.objectAdd("traffic-light-green", signal.x + 0.5 + offsetX, signal.y + 0.5 + offsetY, { kind: "signal", extra: { signalId: signal.id } });
        this.signals.push(object);
      }
    }

    shortcutsBuild() {
      const model = this.model;
      for (const index of model.shortcutEntranceSet) {
        const x = index % model.width;
        const y = (index - x) / model.width;
        if (model.isSurface(x, y)) continue;
        this.objectAdd("shortcut-sign", x + 0.2, y + 0.2, { kind: "prop" });
        this.counts.props += 1;
      }
    }

    markersBuild() {
      const model = this.model;
      this.markers.push(this.objectAdd("marker-start", model.start.x + 0.5, model.start.y + 0.5, { kind: "marker", key: model.start.x + model.start.y + 1.6 }));
      this.markers.push(this.objectAdd("marker-delivery", model.delivery.x + 0.5, model.delivery.y + 0.5, { kind: "marker", key: model.delivery.x + model.delivery.y + 1.6 }));
    }
  }

  CityMap.CityDecorator = CityDecorator;
})((window.CityMap = window.CityMap || {}));
