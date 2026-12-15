// Reads one exported map (maps/city-maps.js) and answers the questions the painters ask:
// what is on a tile, which district it belongs to, which way a road runs, how far a lot is from
// the street, where park paths go. It never changes the layout the game generated.
(function (CityMap) {
  "use strict";

  // one character per tile, written by tools/export-maps.php
  const TILE_KINDS = {
    "#": "building",
    "~": "water",
    p: "park",
    ".": "land",
    A: "avenue",
    D: "districtRoad",
    L: "localRoad",
    "=": "bridge",
    S: "shortcut",
    T: "tunnel",
    U: "tunnelUnderBuilding",
  };

  const ROAD_CLASS_BY_CODE = { A: "A", D: "D", L: "L", "=": "D" };
  const ROAD_CLASS_NAMES = { A: "avenue", D: "district road", L: "local road" };
  const DISTRICT_NAMES = {
    downtown: "Downtown",
    midtown: "Midtown",
    residential: "Residential",
    industrial: "Industrial",
  };

  function hash3(x, y, salt) {
    let value = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(salt | 0, 2246822519);
    value = Math.imul(value ^ (value >>> 13), 1274126177);
    value ^= value >>> 16;
    return (value >>> 0) / 4294967296;
  }

  class CityMapModel {
    constructor(data) {
      this.seed = data.seed;
      this.width = data.width;
      this.height = data.height;
      this.rows = data.rows;
      this.zones = data.zones;
      this.start = { x: data.start[0], y: data.start[1] };
      this.delivery = { x: data.delivery[0], y: data.delivery[1] };
      this.signalList = data.signals.map(([x, y, id]) => ({ x, y, id: String(id) }));
      this.tunnelEntranceSet = new Set(data.tunnelEntrances.map(([x, y]) => this.index(x, y)));
      this.bridgeEntranceSet = new Set(data.bridgeEntrances.map(([x, y]) => this.index(x, y)));
      this.shortcutEntranceSet = new Set(data.shortcutEntrances.map(([x, y]) => this.index(x, y)));
      this.signalByIndex = new Map(this.signalList.map((signal) => [this.index(signal.x, signal.y), signal]));

      const count = this.width * this.height;
      this.roadClass = new Array(count).fill("");
      this.roadAlongX = new Uint8Array(count);
      this.roadAlongY = new Uint8Array(count);
      this.bandPosition = new Int16Array(count);
      this.bandSize = new Int16Array(count);
      this.streetDistance = new Int16Array(count).fill(-1);
      this.frontSide = new Array(count).fill("");
      this.parkPath = new Array(count).fill("");
      this.parkCentres = [];

      this.industrialCorner = [[0, 0], [0, 2], [2, 0], [2, 2]][Math.abs(this.seed) % 4];
      this.roadSurfaceCompute();
      this.roadShapeCompute();
      this.streetDistanceCompute();
      this.parkPathsCompute();
    }

    index(x, y) {
      return y * this.width + x;
    }

    inside(x, y) {
      return x >= 0 && y >= 0 && x < this.width && y < this.height;
    }

    code(x, y) {
      return this.inside(x, y) ? this.rows[y][x] : " ";
    }

    kind(x, y) {
      return TILE_KINDS[this.code(x, y)] || "outside";
    }

    random(x, y, salt) {
      return hash3(x + this.seed * 7, y - this.seed * 3, salt);
    }

    // a tile cars drive on: roads, bridges and tunnel tiles that sit inside a road
    isSurface(x, y) {
      return this.inside(x, y) && this.roadClass[this.index(x, y)] !== "";
    }

    surfaceClass(x, y) {
      return this.inside(x, y) ? this.roadClass[this.index(x, y)] : "";
    }

    isLot(x, y) {
      const code = this.code(x, y);
      return code === "#" || code === "U";
    }

    roadSurfaceCompute() {
      for (let y = 0; y < this.height; y += 1) {
        for (let x = 0; x < this.width; x += 1) {
          const roadClass = ROAD_CLASS_BY_CODE[this.code(x, y)];
          if (roadClass) this.roadClass[this.index(x, y)] = roadClass;
        }
      }
      // A short run of tunnel or shortcut tiles with road on both ends sits inside a road: the
      // tunnel runs below it, or the shortcut crosses it. Paint it as that road.
      const rank = { A: 3, D: 2, L: 1 };
      const crossing = (x, y) => {
        const code = this.code(x, y);
        return (code === "T" || code === "S") && this.roadClass[this.index(x, y)] === "";
      };
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        for (let y = 0; y < this.height; y += 1) {
          for (let x = 0; x < this.width; x += 1) {
            if (!crossing(x, y) || crossing(x - dx, y - dy)) continue;
            let length = 0;
            while (crossing(x + dx * length, y + dy * length)) length += 1;
            const before = ROAD_CLASS_BY_CODE[this.code(x - dx, y - dy)];
            const after = ROAD_CLASS_BY_CODE[this.code(x + dx * length, y + dy * length)];
            if (!before || !after || length > 6) continue;
            const roadClass = rank[before] >= rank[after] ? before : after;
            for (let step = 0; step < length; step += 1) this.roadClass[this.index(x + dx * step, y + dy * step)] = roadClass;
          }
        }
      }
    }

    runLength(x, y, dx, dy) {
      const roadClass = this.surfaceClass(x, y);
      let length = 1;
      for (let step = 1; this.surfaceClass(x + dx * step, y + dy * step) === roadClass; step += 1) length += 1;
      for (let step = 1; this.surfaceClass(x - dx * step, y - dy * step) === roadClass; step += 1) length += 1;
      return length;
    }

    roadShapeCompute() {
      for (let y = 0; y < this.height; y += 1) {
        for (let x = 0; x < this.width; x += 1) {
          if (!this.isSurface(x, y)) continue;
          const index = this.index(x, y);
          const runX = this.runLength(x, y, 1, 0);
          const runY = this.runLength(x, y, 0, 1);
          let alongX = runX >= 4;
          let alongY = runY >= 4;
          if (!alongX && !alongY) {
            alongX = runX >= runY;
            alongY = !alongX;
          }
          this.roadAlongX[index] = alongX ? 1 : 0;
          this.roadAlongY[index] = alongY ? 1 : 0;
        }
      }
      // band = the tiles side by side across a straight road; position 0 is the lowest y (or x)
      for (let y = 0; y < this.height; y += 1) {
        for (let x = 0; x < this.width; x += 1) {
          if (!this.isSurface(x, y)) continue;
          const index = this.index(x, y);
          const roadClass = this.roadClass[index];
          const alongX = this.roadAlongX[index] === 1;
          const alongY = this.roadAlongY[index] === 1;
          if (alongX === alongY) continue;
          const [dx, dy, flags] = alongX ? [0, 1, this.roadAlongX] : [1, 0, this.roadAlongY];
          const member = (step) => {
            const px = x + dx * step;
            const py = y + dy * step;
            return this.surfaceClass(px, py) === roadClass && flags[this.index(px, py)] === 1;
          };
          let before = 0;
          while (member(-(before + 1))) before += 1;
          let after = 0;
          while (member(after + 1)) after += 1;
          this.bandPosition[index] = before;
          this.bandSize[index] = before + after + 1;
        }
      }
    }

    // shape of a road tile: "x", "y" (straight) or "cross" (both directions)
    roadShape(x, y) {
      const index = this.index(x, y);
      const alongX = this.roadAlongX[index] === 1;
      const alongY = this.roadAlongY[index] === 1;
      if (alongX && alongY) return "cross";
      return alongX ? "x" : "y";
    }

    streetDistanceCompute() {
      const queue = [];
      for (let y = 0; y < this.height; y += 1) {
        for (let x = 0; x < this.width; x += 1) {
          if (!this.isLot(x, y)) continue;
          for (const [dx, dy, side] of [[0, -1, "N"], [0, 1, "S"], [-1, 0, "W"], [1, 0, "E"]]) {
            const neighbour = this.code(x + dx, y + dy);
            if (neighbour !== "#" && neighbour !== "U" && neighbour !== " " && neighbour !== "~") {
              const index = this.index(x, y);
              if (this.streetDistance[index] === -1) {
                this.streetDistance[index] = 1;
                queue.push(index);
              }
              if (!this.frontSide[index] || this.isSurface(x + dx, y + dy)) this.frontSide[index] = side;
            }
          }
        }
      }
      for (let head = 0; head < queue.length; head += 1) {
        const index = queue[head];
        const x = index % this.width;
        const y = (index - x) / this.width;
        for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
          const nx = x + dx;
          const ny = y + dy;
          if (!this.isLot(nx, ny)) continue;
          const next = this.index(nx, ny);
          if (this.streetDistance[next] !== -1) continue;
          this.streetDistance[next] = this.streetDistance[index] + 1;
          queue.push(next);
        }
      }
    }

    parkPathsCompute() {
      const seen = new Uint8Array(this.width * this.height);
      for (let y = 0; y < this.height; y += 1) {
        for (let x = 0; x < this.width; x += 1) {
          if (this.code(x, y) !== "p" || seen[this.index(x, y)]) continue;
          const tiles = [];
          const stack = [[x, y]];
          seen[this.index(x, y)] = 1;
          let minX = x;
          let maxX = x;
          let minY = y;
          let maxY = y;
          while (stack.length) {
            const [cx, cy] = stack.pop();
            tiles.push([cx, cy]);
            minX = Math.min(minX, cx);
            maxX = Math.max(maxX, cx);
            minY = Math.min(minY, cy);
            maxY = Math.max(maxY, cy);
            for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
              const nx = cx + dx;
              const ny = cy + dy;
              if (this.code(nx, ny) === "p" && !seen[this.index(nx, ny)]) {
                seen[this.index(nx, ny)] = 1;
                stack.push([nx, ny]);
              }
            }
          }
          const midX = Math.floor((minX + maxX) / 2);
          const midY = Math.floor((minY + maxY) / 2);
          const wide = maxX - minX >= 4;
          const deep = maxY - minY >= 4;
          for (const [tx, ty] of tiles) {
            const onRow = wide && ty === midY;
            const onColumn = deep && tx === midX;
            this.parkPath[this.index(tx, ty)] = onRow && onColumn ? "+" : onRow ? "x" : onColumn ? "y" : "";
          }
          this.parkCentres.push({ x: midX, y: midY, size: tiles.length });
        }
      }
    }

    zoneAt(x, y) {
      return this.zones.find((zone) => x >= zone.startX && x <= zone.endX && y >= zone.startY && y <= zone.endY) || this.zones[0];
    }

    district(x, y) {
      const zone = this.zoneAt(x, y);
      if (zone.row === 1 && zone.column === 1) return "downtown";
      if (zone.row === 1 || zone.column === 1) return "midtown";
      if (zone.row === this.industrialCorner[0] && zone.column === this.industrialCorner[1]) return "industrial";
      return "residential";
    }

    districtName(x, y) {
      return DISTRICT_NAMES[this.district(x, y)];
    }

    // 1 at the centre of the map, 0 at the corners
    centrality(x, y) {
      const dx = x + 0.5 - this.width / 2;
      const dy = y + 0.5 - this.height / 2;
      return Math.max(0, 1 - Math.hypot(dx, dy) / (this.width * 0.5));
    }

    // direction of a bridge or tunnel through a tile
    pathAxis(x, y, codes) {
      const matches = (code) => codes.includes(code);
      if (matches(this.code(x - 1, y)) || matches(this.code(x + 1, y))) return "x";
      if (matches(this.code(x, y - 1)) || matches(this.code(x, y + 1))) return "y";
      return this.isSurface(x - 1, y) || this.isSurface(x + 1, y) ? "x" : "y";
    }

    describe(x, y) {
      if (!this.inside(x, y)) return null;
      const index = this.index(x, y);
      const kind = this.kind(x, y);
      const lines = [];
      const names = {
        building: "Building lot (blocked)",
        water: "Water (blocked)",
        park: "Park (blocked)",
        land: "Open land",
        avenue: "Avenue",
        districtRoad: "District road",
        localRoad: "Local road",
        bridge: "Bridge",
        shortcut: "Shortcut alley",
        tunnel: this.isSurface(x, y) ? "Road over a tunnel" : "Tunnel (covered)",
        tunnelUnderBuilding: "Tunnel under a building",
      };
      lines.push(names[kind] || kind);
      if (this.isSurface(x, y) && kind !== "avenue" && kind !== "districtRoad" && kind !== "localRoad") {
        lines.push(`Road class: ${ROAD_CLASS_NAMES[this.roadClass[index]]}`);
      }
      if (this.signalByIndex.has(index)) lines.push(`Traffic signal (${this.signalByIndex.get(index).id})`);
      if (this.tunnelEntranceSet.has(index)) lines.push("Tunnel entrance");
      if (this.bridgeEntranceSet.has(index)) lines.push("Bridge entrance");
      if (this.shortcutEntranceSet.has(index)) lines.push("Shortcut entrance");
      if (this.start.x === x && this.start.y === y) lines.push("Courier start");
      if (this.delivery.x === x && this.delivery.y === y) lines.push("Delivery point");
      return { title: lines[0], details: lines.slice(1), district: this.districtName(x, y), zone: this.zoneAt(x, y).id };
    }
  }

  CityMap.hash3 = hash3;
  CityMap.CityMapModel = CityMapModel;
})((window.CityMap = window.CityMap || {}));
