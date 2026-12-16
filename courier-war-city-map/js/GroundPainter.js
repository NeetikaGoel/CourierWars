// Paints the flat ground of one tile in world coordinates (1 unit = 1 px at zoom 1): asphalt with
// lane markings, crosswalks and sidewalks, lawns, plazas, parking lots, park paths, water with
// shores, bridge decks, alleys and tunnel covers. Objects that stand up (buildings, trees, cars)
// are sprites and are drawn later by the renderer.
(function (CityMap) {
  "use strict";

  const HALF_WIDTH = 32;
  const HALF_HEIGHT = 16;
  const BRIDGE_LIFT = 5;

  const COLOURS = {
    asphalt: { A: "#43474f", D: "#4d5159", L: "#585c65" },
    asphaltPatch: "#3c4048",
    sidewalk: "#d2cfc6",
    curb: "#9f9b91",
    laneWhite: "#f2f2ec",
    laneYellow: "#f1c644",
    crosswalk: "#eeeeea",
    grass: ["#76ad4d", "#7ab251", "#71a84a", "#7cb554"],
    hedge: "#5a8f3c",
    lawn: ["#8bbf62", "#88bb5e", "#8fc466"],
    path: "#e2d3a6",
    pathEdge: "#cdbd8f",
    water: "#3b8cc4",
    waterDeep: "#3584bb",
    waterLight: "#79bce6",
    shore: "#d8c89a",
    shoreDark: "#b5a273",
    plaza: "#cdc9bf",
    plazaLine: "#bdb8ad",
    pavement: "#c3bfb5",
    pavementLine: "#b5b1a6",
    concrete: "#aba79d",
    concreteLine: "#9a968c",
    industrialStripe: "#d9b443",
    parking: "#5a5e66",
    stall: "#e6e6e0",
    pool: "#4ec2ea",
    poolEdge: "#f3f3ef",
    driveway: "#d5d1c7",
    cobble: "#b39c7d",
    cobbleLine: "#9b8567",
    cobbleShadow: "#8c785c",
    tunnelLid: "#8e9399",
    tunnelGrate: "#5f646b",
    deck: "#555961",
    deckSide: "#8a8f96",
    pier: "#6f747b",
  };

  function corner(x, y, u, v, z = 0) {
    return [(x + u - y - v) * HALF_WIDTH, (x + u + y + v) * HALF_HEIGHT - z];
  }

  function quadPath(context, x, y, u0, v0, u1, v1, z = 0) {
    const a = corner(x, y, u0, v0, z);
    const b = corner(x, y, u1, v0, z);
    const c = corner(x, y, u1, v1, z);
    const d = corner(x, y, u0, v1, z);
    context.beginPath();
    context.moveTo(a[0], a[1]);
    context.lineTo(b[0], b[1]);
    context.lineTo(c[0], c[1]);
    context.lineTo(d[0], d[1]);
    context.closePath();
  }

  function quadFill(context, x, y, u0, v0, u1, v1, colour, z = 0) {
    quadPath(context, x, y, u0, v0, u1, v1, z);
    context.fillStyle = colour;
    context.fill();
  }

  // the whole tile, stroked in its own colour so neighbouring tiles leave no hairline seams
  function tileFill(context, x, y, colour) {
    quadPath(context, x, y, 0, 0, 1, 1);
    context.fillStyle = colour;
    context.fill();
    context.strokeStyle = colour;
    context.lineWidth = 0.8;
    context.stroke();
  }

  // a thin line inside the tile, drawn as a quad so its width is stable: along u at v, or along v at u
  function lineAlongU(context, x, y, v, u0, u1, width, colour) {
    quadFill(context, x, y, u0, v - width / 2, u1, v + width / 2, colour);
  }

  function lineAlongV(context, x, y, u, v0, v1, width, colour) {
    quadFill(context, x, y, u - width / 2, v0, u + width / 2, v1, colour);
  }

  class GroundPainter {
    constructor(model, decorator) {
      this.model = model;
      this.decorator = decorator;
    }

    tilePaint(context, x, y) {
      const code = this.model.code(x, y);
      if (this.model.isSurface(x, y) && code !== "=") {
        this.roadPaint(context, x, y);
        return;
      }
      switch (code) {
        case "#":
        case "U":
          this.lotPaint(context, x, y);
          break;
        case "p":
          this.parkPaint(context, x, y);
          break;
        case "~":
          this.waterPaint(context, x, y);
          break;
        case "=":
          this.waterPaint(context, x, y);
          this.bridgePaint(context, x, y);
          break;
        case "S":
          this.alleyPaint(context, x, y);
          break;
        case "T":
          this.tunnelLidPaint(context, x, y);
          break;
        default:
          tileFill(context, x, y, COLOURS.lawn[0]);
      }
    }

    // ---------- roads ----------

    roadPaint(context, x, y) {
      const model = this.model;
      const roadClass = model.surfaceClass(x, y);
      tileFill(context, x, y, COLOURS.asphalt[roadClass]);
      if (model.random(x, y, 3) < 0.18) {
        const u = 0.2 + model.random(x, y, 5) * 0.5;
        const v = 0.2 + model.random(x, y, 7) * 0.5;
        quadFill(context, x, y, u, v, u + 0.18, v + 0.12, COLOURS.asphaltPatch);
      }
      const shape = model.roadShape(x, y);
      if (shape !== "cross") this.roadMarkingsPaint(context, x, y, shape, roadClass);
      this.sidewalksPaint(context, x, y);
    }

    // true when the next tile along the road starts a crossing: an intersection or another road
    crossingAhead(x, y, shape, roadClass, step) {
      const model = this.model;
      const nx = x + (shape === "x" ? step : 0);
      const ny = y + (shape === "y" ? step : 0);
      if (!model.isSurface(nx, ny)) return false;
      return model.roadShape(nx, ny) !== shape || model.surfaceClass(nx, ny) !== roadClass;
    }

    roadMarkingsPaint(context, x, y, shape, roadClass) {
      const model = this.model;
      const index = model.index(x, y);
      const position = model.bandPosition[index];
      const size = model.bandSize[index];
      const crossBefore = roadClass !== "L" && this.crossingAhead(x, y, shape, roadClass, -1);
      const crossAfter = roadClass !== "L" && this.crossingAhead(x, y, shape, roadClass, 1);
      const from = crossBefore ? 0.36 : 0;
      const to = crossAfter ? 0.64 : 1;
      const line = shape === "x" ? lineAlongU : lineAlongV;

      const dashed = (offset, colour, width) => {
        if (to - from < 0.5) return;
        line(context, x, y, offset, Math.max(from, 0.25), Math.min(to, 0.75), width, colour);
      };
      const solid = (offset, colour, width) => line(context, x, y, offset, from, to, width, colour);

      if (size === 1) {
        dashed(0.5, COLOURS.laneWhite, 0.035);
      } else if (size === 2) {
        solid(position === 0 ? 0.955 : 0.045, COLOURS.laneYellow, 0.03);
      } else if (size === 3) {
        if (position === 1) {
          solid(0.46, COLOURS.laneYellow, 0.028);
          solid(0.54, COLOURS.laneYellow, 0.028);
          dashed(0.035, COLOURS.laneWhite, 0.03);
          dashed(0.965, COLOURS.laneWhite, 0.03);
        }
      } else {
        const middle = Math.floor(size / 2);
        if (position === middle - 1) solid(0.955, COLOURS.laneYellow, 0.03);
        else if (position === middle) solid(0.045, COLOURS.laneYellow, 0.03);
        else if (position > 0) dashed(0.035, COLOURS.laneWhite, 0.03);
      }

      if (crossBefore) this.crosswalkPaint(context, x, y, shape, 0.05, 0.31);
      if (crossAfter) this.crosswalkPaint(context, x, y, shape, 0.69, 0.95);
    }

    crosswalkPaint(context, x, y, shape, from, to) {
      for (let stripe = 0.06; stripe < 0.94; stripe += 0.17) {
        if (shape === "x") quadFill(context, x, y, from, stripe, to, stripe + 0.09, COLOURS.crosswalk);
        else quadFill(context, x, y, stripe, from, stripe + 0.09, to, COLOURS.crosswalk);
      }
    }

    sidewalksPaint(context, x, y) {
      const model = this.model;
      const open = (dx, dy) => model.isSurface(x + dx, y + dy) || model.code(x + dx, y + dy) === "=";
      const width = 0.15;
      const curb = 0.025;
      const north = !open(0, -1);
      const south = !open(0, 1);
      const west = !open(-1, 0);
      const east = !open(1, 0);
      if (north) {
        quadFill(context, x, y, 0, 0, 1, width, COLOURS.sidewalk);
        quadFill(context, x, y, 0, width, 1, width + curb, COLOURS.curb);
      }
      if (south) {
        quadFill(context, x, y, 0, 1 - width, 1, 1, COLOURS.sidewalk);
        quadFill(context, x, y, 0, 1 - width - curb, 1, 1 - width, COLOURS.curb);
      }
      if (west) {
        quadFill(context, x, y, 0, 0, width, 1, COLOURS.sidewalk);
        quadFill(context, x, y, width, north ? width : 0, width + curb, south ? 1 - width : 1, COLOURS.curb);
      }
      if (east) {
        quadFill(context, x, y, 1 - width, 0, 1, 1, COLOURS.sidewalk);
        quadFill(context, x, y, 1 - width - curb, north ? width : 0, 1 - width, south ? 1 - width : 1, COLOURS.curb);
      }
      // corner pieces where two roads meet around a block corner
      const corners = [[-1, -1, 0, 0], [1, -1, 1 - width, 0], [-1, 1, 0, 1 - width], [1, 1, 1 - width, 1 - width]];
      for (const [dx, dy, u, v] of corners) {
        if (open(dx, 0) && open(0, dy) && !open(dx, dy)) quadFill(context, x, y, u, v, u + width, v + width, COLOURS.sidewalk);
      }
    }

    // ---------- lots ----------

    lotPaint(context, x, y) {
      const model = this.model;
      const index = model.index(x, y);
      const lot = this.decorator.lotType[index];
      const district = model.district(x, y);
      const variant = Math.floor(model.random(x, y, 17) * 3);

      if (lot === "parking") {
        tileFill(context, x, y, COLOURS.parking);
        for (const u of [0.24, 0.5, 0.76]) {
          lineAlongV(context, x, y, u, 0.08, 0.42, 0.025, COLOURS.stall);
          lineAlongV(context, x, y, u, 0.58, 0.92, 0.025, COLOURS.stall);
        }
        lineAlongU(context, x, y, 0.5, 0.1, 0.9, 0.02, COLOURS.stall);
        return;
      }
      if (lot === "portal") {
        tileFill(context, x, y, COLOURS.concrete);
        return;
      }
      if (district === "residential" || lot === "garden" || lot === "pool") {
        tileFill(context, x, y, COLOURS.lawn[variant]);
        if (lot === "pool") {
          quadFill(context, x, y, 0.2, 0.24, 0.8, 0.76, COLOURS.poolEdge);
          quadFill(context, x, y, 0.25, 0.29, 0.75, 0.71, COLOURS.pool);
          quadFill(context, x, y, 0.3, 0.34, 0.5, 0.4, "#8ad8f3");
        } else if (lot === "building" && model.streetDistance[index] === 1) {
          const side = model.frontSide[index];
          if (side === "N") quadFill(context, x, y, 0.42, 0, 0.56, 0.3, COLOURS.driveway);
          if (side === "S") quadFill(context, x, y, 0.42, 0.7, 0.56, 1, COLOURS.driveway);
          if (side === "W") quadFill(context, x, y, 0, 0.42, 0.3, 0.56, COLOURS.driveway);
          if (side === "E") quadFill(context, x, y, 0.7, 0.42, 1, 0.56, COLOURS.driveway);
        }
        return;
      }
      if (district === "industrial") {
        tileFill(context, x, y, COLOURS.concrete);
        lineAlongU(context, x, y, 0.5, 0, 1, 0.012, COLOURS.concreteLine);
        lineAlongV(context, x, y, 0.5, 0, 1, 0.012, COLOURS.concreteLine);
        if (variant === 0) lineAlongU(context, x, y, 0.96, 0.1, 0.9, 0.025, COLOURS.industrialStripe);
        return;
      }
      if (district === "downtown" || lot === "plaza") {
        tileFill(context, x, y, COLOURS.plaza);
        for (const offset of [0.25, 0.5, 0.75]) {
          lineAlongU(context, x, y, offset, 0, 1, 0.012, COLOURS.plazaLine);
          lineAlongV(context, x, y, offset, 0, 1, 0.012, COLOURS.plazaLine);
        }
        return;
      }
      tileFill(context, x, y, COLOURS.pavement);
      lineAlongU(context, x, y, 0.5, 0, 1, 0.012, COLOURS.pavementLine);
      lineAlongV(context, x, y, 0.5, 0, 1, 0.012, COLOURS.pavementLine);
    }

    // ---------- parks ----------

    parkPaint(context, x, y) {
      const model = this.model;
      tileFill(context, x, y, COLOURS.grass[Math.floor(model.random(x, y, 19) * COLOURS.grass.length)]);
      const path = model.parkPath[model.index(x, y)];
      if (path === "x" || path === "+") {
        quadFill(context, x, y, 0, 0.38, 1, 0.62, COLOURS.pathEdge);
        quadFill(context, x, y, 0, 0.41, 1, 0.59, COLOURS.path);
      }
      if (path === "y" || path === "+") {
        quadFill(context, x, y, 0.38, 0, 0.62, 1, COLOURS.pathEdge);
        quadFill(context, x, y, 0.41, 0, 0.59, 1, COLOURS.path);
      }
      if (path === "+") quadFill(context, x, y, 0.3, 0.3, 0.7, 0.7, COLOURS.path);
      const edge = 0.06;
      const notPark = (dx, dy) => model.code(x + dx, y + dy) !== "p";
      const pathCrossesX = path === "x" || path === "+";
      const pathCrossesY = path === "y" || path === "+";
      if (notPark(0, -1) && !pathCrossesY) quadFill(context, x, y, 0, 0, 1, edge, COLOURS.hedge);
      if (notPark(0, 1) && !pathCrossesY) quadFill(context, x, y, 0, 1 - edge, 1, 1, COLOURS.hedge);
      if (notPark(-1, 0) && !pathCrossesX) quadFill(context, x, y, 0, 0, edge, 1, COLOURS.hedge);
      if (notPark(1, 0) && !pathCrossesX) quadFill(context, x, y, 1 - edge, 0, 1, 1, COLOURS.hedge);
    }

    // ---------- water and bridges ----------

    waterPaint(context, x, y) {
      const model = this.model;
      tileFill(context, x, y, model.random(x, y, 23) < 0.5 ? COLOURS.water : COLOURS.waterDeep);
      for (let wave = 0; wave < 2; wave += 1) {
        const u = 0.15 + model.random(x, y, 29 + wave) * 0.55;
        const v = 0.15 + model.random(x, y, 31 + wave) * 0.7;
        lineAlongU(context, x, y, v, u, u + 0.22, 0.025, COLOURS.waterLight);
      }
      const dry = (dx, dy) => {
        const code = model.code(x + dx, y + dy);
        return code !== "~" && code !== "=" && code !== " ";
      };
      const band = 0.11;
      if (dry(0, -1)) {
        quadFill(context, x, y, 0, 0, 1, band, COLOURS.shore);
        quadFill(context, x, y, 0, band, 1, band + 0.03, COLOURS.shoreDark);
      }
      if (dry(0, 1)) {
        quadFill(context, x, y, 0, 1 - band, 1, 1, COLOURS.shore);
        quadFill(context, x, y, 0, 1 - band - 0.03, 1, 1 - band, COLOURS.shoreDark);
      }
      if (dry(-1, 0)) {
        quadFill(context, x, y, 0, 0, band, 1, COLOURS.shore);
        quadFill(context, x, y, band, 0, band + 0.03, 1, COLOURS.shoreDark);
      }
      if (dry(1, 0)) {
        quadFill(context, x, y, 1 - band, 0, 1, 1, COLOURS.shore);
        quadFill(context, x, y, 1 - band - 0.03, 0, 1 - band, 1, COLOURS.shoreDark);
      }
    }

    bridgePaint(context, x, y) {
      const model = this.model;
      const axis = model.bridgeAxis(x, y);
      const z = BRIDGE_LIFT;
      // a bridge several tiles wide is one deck: no edge (and no side wall) between its tiles
      const backEdge = (axis === "x" ? model.code(x, y - 1) : model.code(x - 1, y)) === "=" ? 0 : 0.1;
      const frontEdge = (axis === "x" ? model.code(x, y + 1) : model.code(x + 1, y)) === "=" ? 1 : 0.9;
      if (axis === "x") {
        quadFill(context, x, y, 0.44, frontEdge - 0.02, 0.56, frontEdge + 0.02, COLOURS.pier);
        if (frontEdge < 1) {
          this.polygonFill(context, [corner(x, y, 0, 0.9, 0), corner(x, y, 1, 0.9, 0), corner(x, y, 1, 0.9, z), corner(x, y, 0, 0.9, z)], COLOURS.deckSide);
        }
        quadFill(context, x, y, 0, backEdge, 1, frontEdge, COLOURS.deck, z);
        if (backEdge > 0 && frontEdge < 1) lineAlongUAt(context, x, y, 0.5, 0.25, 0.75, 0.03, COLOURS.laneYellow, z);
      } else {
        if (frontEdge < 1) {
          this.polygonFill(context, [corner(x, y, 0.9, 0, 0), corner(x, y, 0.9, 1, 0), corner(x, y, 0.9, 1, z), corner(x, y, 0.9, 0, z)], shade(COLOURS.deckSide));
        }
        quadFill(context, x, y, backEdge, 0, frontEdge, 1, COLOURS.deck, z);
        if (backEdge > 0 && frontEdge < 1) lineAlongVAt(context, x, y, 0.5, 0.25, 0.75, 0.03, COLOURS.laneYellow, z);
      }
      // lane markings on a wide bridge, like the road it carries
      if (backEdge === 0 && frontEdge < 1) {
        if (axis === "x") lineAlongUAt(context, x, y, 0.03, 0.25, 0.75, 0.03, COLOURS.laneWhite, z);
        else lineAlongVAt(context, x, y, 0.03, 0.25, 0.75, 0.03, COLOURS.laneWhite, z);
      }
    }

    polygonFill(context, points, colour) {
      context.beginPath();
      context.moveTo(points[0][0], points[0][1]);
      for (let index = 1; index < points.length; index += 1) context.lineTo(points[index][0], points[index][1]);
      context.closePath();
      context.fillStyle = colour;
      context.fill();
    }

    // ---------- alleys and tunnels ----------

    alleyPaint(context, x, y) {
      const model = this.model;
      tileFill(context, x, y, COLOURS.cobble);
      for (const offset of [0.2, 0.4, 0.6, 0.8]) {
        lineAlongU(context, x, y, offset, 0, 1, 0.015, COLOURS.cobbleLine);
        lineAlongV(context, x, y, offset, 0, 1, 0.015, COLOURS.cobbleLine);
      }
      const wall = (dx, dy) => model.isLot(x + dx, y + dy);
      const shadow = 0.09;
      if (wall(0, -1)) quadFill(context, x, y, 0, 0, 1, shadow, COLOURS.cobbleShadow);
      if (wall(-1, 0)) quadFill(context, x, y, 0, 0, shadow, 1, COLOURS.cobbleShadow);
      if (wall(0, 1)) quadFill(context, x, y, 0, 1 - shadow, 1, 1, COLOURS.cobbleShadow);
      if (wall(1, 0)) quadFill(context, x, y, 1 - shadow, 0, 1, 1, COLOURS.cobbleShadow);
    }

    tunnelLidPaint(context, x, y) {
      const model = this.model;
      tileFill(context, x, y, COLOURS.tunnelLid);
      const axis = model.pathAxis(x, y, ["T", "U"]);
      if (axis === "x") {
        quadFill(context, x, y, 0, 0.3, 1, 0.7, COLOURS.lawn[1]);
        for (const u of [0.2, 0.5, 0.8]) quadFill(context, x, y, u - 0.06, 0.12, u + 0.06, 0.24, COLOURS.tunnelGrate);
      } else {
        quadFill(context, x, y, 0.3, 0, 0.7, 1, COLOURS.lawn[1]);
        for (const v of [0.2, 0.5, 0.8]) quadFill(context, x, y, 0.12, v - 0.06, 0.24, v + 0.06, COLOURS.tunnelGrate);
      }
    }
  }

  function lineAlongUAt(context, x, y, v, u0, u1, width, colour, z) {
    quadFill(context, x, y, u0, v - width / 2, u1, v + width / 2, colour, z);
  }

  function lineAlongVAt(context, x, y, u, v0, v1, width, colour, z) {
    quadFill(context, x, y, u - width / 2, v0, u + width / 2, v1, colour, z);
  }

  function shade(colour) {
    const value = parseInt(colour.slice(1), 16);
    const channel = (shift) => Math.round(((value >> shift) & 255) * 0.82);
    return `rgb(${channel(16)},${channel(8)},${channel(0)})`;
  }

  // flat colour per tile for the minimap
  GroundPainter.minimapColour = function minimapColour(model, decorator, x, y) {
    const code = model.code(x, y);
    if (model.isSurface(x, y)) return code === "=" ? "#8a8f96" : COLOURS.asphalt[model.surfaceClass(x, y)];
    if (code === "p") return "#6fa847";
    if (code === "~") return "#3b8cc4";
    if (code === "S") return "#b39c7d";
    if (code === "T") return "#8e9399";
    const district = model.district(x, y);
    const lot = decorator.lotType[model.index(x, y)];
    if (lot === "garden" || lot === "pool") return "#8bbf62";
    if (district === "downtown") return "#7f8da0";
    if (district === "midtown") return "#b79f86";
    if (district === "industrial") return "#9a8f84";
    return "#c9a98c";
  };

  GroundPainter.corner = corner;
  GroundPainter.quadPath = quadPath;
  GroundPainter.BRIDGE_LIFT = BRIDGE_LIFT;
  CityMap.GroundPainter = GroundPainter;
})((window.CityMap = window.CityMap || {}));
