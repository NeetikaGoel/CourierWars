// Draws a small isometric city for a city plan as an SVG string: avenues, water, park,
// buildings that rise toward downtown, moving traffic and a start-to-delivery route.
// The avenue layout follows the backend plans (CityMapPlanRoadNetworkGenerator) on its
// 96-tile board, so each preview shows the real shape of that city. It is an illustration:
// the match map adds district streets and its own start and delivery points.

export type CityPlanId = "grid" | "central-park" | "lake" | "ring" | "river";

export interface CityPlanInfo {
  id: CityPlanId;
  name: string;
  tagline: string;
  traits: string[];
}

export const CITY_PLANS: CityPlanInfo[] = [
  { id: "grid", name: "Grid City", tagline: "Avenues on a shifted grid around the downtown towers.", traits: ["Many crossings", "Tall downtown"] },
  { id: "central-park", name: "Central Park", tagline: "A big park in the middle; the roads run around it.", traits: ["Park blocks the centre", "Four avenues"] },
  { id: "lake", name: "Lake City", tagline: "A lake crossed by two wide bridges.", traits: ["Bridge crossings", "Lakeside towers"] },
  { id: "ring", name: "Ring Road", tagline: "A fast ring road around downtown, spokes to the edge.", traits: ["Ring and spokes", "Long detours"] },
  { id: "river", name: "River City", tagline: "A river splits the city; three bridges cross it.", traits: ["Three bridges", "Choke points"] },
];

export function cityPlanInfoGet(id: string | null | undefined): CityPlanInfo | null {
  return CITY_PLANS.find((plan) => plan.id === id) ?? null;
}

export function cityPlanNameGet(id: string | null | undefined): string {
  return cityPlanInfoGet(id)?.name ?? "Any City";
}

export interface CityPreviewOptions {
  cells?: number; // board resolution: 16 for thumbnails, 24-28 for large views
  night?: boolean;
  traffic?: boolean; // moving cars on the avenues
  animated?: boolean; // false draws a still picture (also forced by reduced motion)
  route?: boolean; // start, delivery and the route between them
  build?: boolean; // tag pieces so CSS can assemble the city (loading screen)
  seed?: number;
}

type Rect = { x: number; y: number; w: number; h: number };
type Segment = { vertical: boolean; at: number; from: number; to: number };

interface PlanLayout {
  avenues: Segment[];
  water: Rect[];
  park: Rect[];
  downtown: [number, number];
  route: [number, number][];
}

const BOARD_TILES = 96;
const EDGE = 2;
const FAR = BOARD_TILES - EDGE;

const v = (at: number, from = EDGE, to = FAR): Segment => ({ vertical: true, at, from, to });
const h = (at: number, from = EDGE, to = FAR): Segment => ({ vertical: false, at, from, to });

// tile coordinates on the 96-tile board, mid values of the backend's random ranges
const PLAN_LAYOUTS: Record<CityPlanId, PlanLayout> = {
  grid: {
    avenues: [v(22), v(48), v(74), h(22), h(48), h(74)],
    water: [],
    park: [],
    downtown: [48, 48],
    route: [[22, 92], [22, 74], [48, 74], [48, 22], [74, 22], [74, 4]],
  },
  "central-park": {
    avenues: [v(28), v(68), h(28), h(68)],
    water: [],
    park: [{ x: 38, y: 40, w: 20, h: 16 }],
    downtown: [48, 48],
    route: [[28, 92], [28, 28], [68, 28], [68, 4]],
  },
  lake: {
    avenues: [v(20), v(76), h(20), h(76), v(48, 20, 76), h(48, 20, 76)],
    water: [{ x: 36, y: 41, w: 24, h: 14 }],
    park: [{ x: 24, y: 60, w: 9, h: 9 }],
    downtown: [48, 30],
    route: [[20, 92], [20, 48], [76, 48], [76, 4]],
  },
  ring: {
    avenues: [h(30, 30, 66), h(66, 30, 66), v(30, 30, 66), v(66, 30, 66), v(40, EDGE, 30), v(56, 66, FAR), h(56, EDGE, 30), h(40, 66, FAR), v(12), h(84)],
    water: [],
    park: [{ x: 40, y: 40, w: 16, h: 16 }],
    downtown: [48, 48],
    route: [[12, 4], [12, 56], [30, 56], [30, 66], [56, 66], [56, 92]],
  },
  river: {
    avenues: [v(18), v(48), v(78), h(30), h(64)],
    water: [{ x: 0, y: 44, w: 96, h: 6 }],
    park: [{ x: 56, y: 70, w: 10, h: 8 }],
    downtown: [48, 32],
    route: [[18, 92], [18, 30], [78, 30], [78, 4]],
  },
};

type Palette = {
  ground: string;
  groundSide: [string, string];
  road: string;
  roadLine: string;
  water: string;
  waterLine: string;
  park: string;
  tree: string;
  buildings: [string, string, string][]; // top, left, right
  towers: [string, string, string][];
  window: string;
  window2: string;
  car: string[];
};

const DAY: Palette = {
  ground: "#b9cf9c",
  groundSide: ["#6f8457", "#5a6d46"],
  road: "#56606b",
  roadLine: "#f3f6f8",
  water: "#4aa8e6",
  waterLine: "#a9dcff",
  park: "#7cc36a",
  tree: "#3f8f4a",
  buildings: [
    ["#efe7d7", "#c8bda8", "#ddd3c0"],
    ["#e07f5f", "#a8513a", "#c4664b"],
    ["#f3dfaa", "#c4aa70", "#dcc58c"],
    ["#cfd6dd", "#9aa6b2", "#b6c0ca"],
  ],
  towers: [
    ["#bfe4f7", "#6e9fbe", "#8fbdd9"],
    ["#e3e9ef", "#a5b1bd", "#c4ced8"],
    ["#9fd0e9", "#5a8aa8", "#79a9c6"],
  ],
  window: "#ffffff",
  window2: "#ffffff",
  car: ["#ff5a52", "#ffd24a", "#ffffff", "#2fa8ff"],
};

const NIGHT: Palette = {
  ground: "#16303f",
  groundSide: ["#0c1c27", "#08141d"],
  road: "#223747",
  roadLine: "#18ddff",
  water: "#0b4266",
  waterLine: "#3fc0ff",
  park: "#15513a",
  tree: "#2a8a57",
  buildings: [
    ["#30475a", "#1a2a37", "#233747"],
    ["#3a4f62", "#1d2e3c", "#283e50"],
  ],
  towers: [
    ["#38546b", "#1a2c3b", "#24394b"],
    ["#41607a", "#1d3244", "#2a4359"],
  ],
  window: "#ffd57a",
  window2: "#7fe9ff",
  car: ["#ff6b62", "#ffe07a", "#9cf2ff"],
};

let previewCounter = 0;

function randomSeeded(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function reducedMotion(): boolean {
  if (typeof document === "undefined") {
    return true;
  }

  return document.body?.classList.contains("cw-reduced-motion") === true
    || (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

const fmt = (value: number): string => (Math.round(value * 10) / 10).toString();

export function cityPreviewSvg(plan: string, options: CityPreviewOptions = {}): string {
  const planId: CityPlanId = (cityPlanInfoGet(plan)?.id ?? "grid");
  const layout = PLAN_LAYOUTS[planId];
  const cells = options.cells ?? 16;
  const night = options.night === true;
  const animated = options.animated !== false && !reducedMotion();
  const palette = night ? NIGHT : DAY;
  const random = randomSeeded(options.seed ?? planId.length * 7919 + cells);
  const id = `cp${(previewCounter += 1)}`;
  const tile = 24; // pixel width of one cell's diamond
  const scale = cells / BOARD_TILES;
  const cellOf = (tileValue: number): number => Math.min(cells - 1, Math.max(0, Math.floor(tileValue * scale)));

  // isometric projection of board coordinates (in cells) to screen pixels
  const px = (x: number, y: number, z = 0): string => `${fmt(((x - y) * tile) / 2)},${fmt(((x + y) * tile) / 4 - z)}`;
  const quad = (x0: number, y0: number, x1: number, y1: number, z = 0): string =>
    `${px(x0, y0, z)} ${px(x1, y0, z)} ${px(x1, y1, z)} ${px(x0, y1, z)}`;

  // ---------- occupancy: 0 block, 1 avenue, 2 street, 3 water, 4 park ----------
  const grid: number[][] = Array.from({ length: cells }, () => new Array<number>(cells).fill(0));
  const mark = (rect: Rect, value: number): void => {
    for (let y = cellOf(rect.y); y <= cellOf(rect.y + rect.h - 1); y += 1) {
      for (let x = cellOf(rect.x); x <= cellOf(rect.x + rect.w - 1); x += 1) grid[y][x] = value;
    }
  };

  layout.water.forEach((rect) => mark(rect, 3));
  layout.park.forEach((rect) => mark(rect, 4));

  // local streets between the avenues, kept off water and the park
  const streetStep = Math.max(3, Math.round(cells / 6));
  for (let line = 1; line < cells - 1; line += streetStep) {
    for (let index = 0; index < cells; index += 1) {
      if (grid[line][index] === 0) grid[line][index] = 2;
      if (grid[index][line] === 0) grid[index][line] = 2;
    }
  }

  layout.avenues.forEach((segment) => {
    const at = cellOf(segment.at);
    for (let index = cellOf(segment.from); index <= cellOf(segment.to); index += 1) {
      if (segment.vertical) grid[index][at] = 1;
      else grid[at][index] = 1;
    }
  });

  const parts: string[] = [];
  const slab = 10;

  // ---------- defs: window light patterns for the night city ----------
  parts.push(`<defs>
    <pattern id="${id}-w1" width="5" height="6" patternUnits="userSpaceOnUse"><rect x="1" y="1.5" width="2" height="2.4" fill="${palette.window}"/></pattern>
    <pattern id="${id}-w2" width="7" height="6" patternUnits="userSpaceOnUse"><rect x="1" y="1.5" width="3" height="2" fill="${palette.window2}"/></pattern>
    <radialGradient id="${id}-glow"><stop offset="0" stop-color="${night ? "#18ddff" : "#ffffff"}" stop-opacity="${night ? 0.22 : 0.18}"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
  </defs>`);

  // ---------- ground slab ----------
  parts.push(`<g class="cp-ground">
    <polygon points="${px(0, cells)} ${px(cells, cells)} ${px(cells, cells, -slab)} ${px(0, cells, -slab)}" fill="${palette.groundSide[0]}"/>
    <polygon points="${px(cells, 0)} ${px(cells, cells)} ${px(cells, cells, -slab)} ${px(cells, 0, -slab)}" fill="${palette.groundSide[1]}"/>
    <polygon points="${quad(0, 0, cells, cells)}" fill="${palette.ground}"/>
  </g>`);

  // ---------- water and park ----------
  const zones: string[] = [];
  layout.water.forEach((rect) => {
    const x0 = cellOf(rect.x);
    const y0 = cellOf(rect.y);
    const x1 = cellOf(rect.x + rect.w - 1) + 1;
    const y1 = cellOf(rect.y + rect.h - 1) + 1;
    zones.push(`<polygon points="${quad(x0, y0, x1, y1)}" fill="${palette.water}"/>`);
    for (let ripple = 0; ripple < 3; ripple += 1) {
      const ry = y0 + ((ripple + 0.5) * (y1 - y0)) / 3;
      const rx = x0 + (x1 - x0) * (0.2 + random() * 0.4);
      zones.push(`<polyline class="cp-ripple" points="${px(rx, ry)} ${px(rx + Math.min(2.5, (x1 - x0) * 0.3), ry)}" stroke="${palette.waterLine}" stroke-width="1.2" stroke-linecap="round" fill="none" opacity="0.7"/>`);
    }
  });
  layout.park.forEach((rect) => {
    const x0 = cellOf(rect.x);
    const y0 = cellOf(rect.y);
    const x1 = cellOf(rect.x + rect.w - 1) + 1;
    const y1 = cellOf(rect.y + rect.h - 1) + 1;
    zones.push(`<polygon points="${quad(x0, y0, x1, y1)}" fill="${palette.park}"/>`);
  });
  parts.push(`<g class="cp-zones">${zones.join("")}</g>`);

  // ---------- roads: runs of road cells per row become one polygon ----------
  const roads: string[] = [];
  for (let y = 0; y < cells; y += 1) {
    let runStart = -1;
    for (let x = 0; x <= cells; x += 1) {
      const isRoad = x < cells && (grid[y][x] === 1 || grid[y][x] === 2);
      if (isRoad && runStart < 0) runStart = x;
      if (!isRoad && runStart >= 0) {
        roads.push(`<polygon points="${quad(runStart, y, x, y + 1)}"/>`);
        runStart = -1;
      }
    }
  }

  const laneLines = layout.avenues
    .map((segment) => {
      const at = cellOf(segment.at) + 0.5;
      const from = cellOf(segment.from);
      const to = cellOf(segment.to) + 1;
      return segment.vertical
        ? `<polyline points="${px(at, from)} ${px(at, to)}"/>`
        : `<polyline points="${px(from, at)} ${px(to, at)}"/>`;
    })
    .join("");

  parts.push(`<g class="cp-roads">
    <g fill="${palette.road}">${roads.join("")}</g>
    <g stroke="${palette.roadLine}" stroke-width="${night ? 1.1 : 0.9}" stroke-dasharray="3 4" fill="none" opacity="${night ? 0.75 : 0.85}">${laneLines}</g>
  </g>`);

  // ---------- trees in the park and on spare lots ----------
  const trees: string[] = [];
  const treeAt = (x: number, y: number): void => {
    const [sx, sy] = px(x, y).split(",").map(Number);
    trees.push(`<ellipse cx="${fmt(sx)}" cy="${fmt(sy + 1.5)}" rx="4" ry="2" fill="#000" opacity="0.18"/><circle cx="${fmt(sx)}" cy="${fmt(sy - 3)}" r="${fmt(3 + random() * 1.6)}" fill="${palette.tree}"/>`);
  };

  // ---------- buildings, back to front ----------
  const [downX, downY] = [cellOf(layout.downtown[0]), cellOf(layout.downtown[1])];
  const reach = cells * 0.42;
  const buildings: string[] = [];

  for (let sum = 0; sum <= (cells - 1) * 2; sum += 1) {
    for (let x = Math.max(0, sum - cells + 1); x <= Math.min(cells - 1, sum); x += 1) {
      const y = sum - x;
      const cell = grid[y][x];

      if (cell === 4) {
        if (random() < 0.7) treeAt(x + 0.3 + random() * 0.4, y + 0.3 + random() * 0.4);
        continue;
      }

      if (cell !== 0) continue;

      if (random() < 0.08) {
        treeAt(x + 0.5, y + 0.5);
        continue;
      }

      const distance = Math.hypot(x - downX, y - downY);
      const closeness = Math.max(0, 1 - distance / reach);
      const isTower = closeness > 0.35 && random() < 0.75;
      const height = isTower
        ? tile * (0.9 + closeness * 2.6 * (0.55 + random() * 0.6))
        : tile * (0.25 + random() * 0.45 + closeness * 0.5);
      const colours = isTower
        ? palette.towers[Math.floor(random() * palette.towers.length)]
        : palette.buildings[Math.floor(random() * palette.buildings.length)];
      const inset = isTower ? 0.14 : 0.1 + random() * 0.08;
      const x0 = x + inset;
      const y0 = y + inset;
      const x1 = x + 1 - inset;
      const y1 = y + 1 - inset;
      const delay = Math.round(distance * 90 + random() * 200);
      const lit = night && random() < (isTower ? 0.85 : 0.55);
      const pattern = random() < 0.5 ? "w1" : "w2";

      buildings.push(`<g class="cp-b" style="--d:${delay}ms">
        <polygon points="${px(x0, y1)} ${px(x1, y1)} ${px(x1, y1, height)} ${px(x0, y1, height)}" fill="${colours[1]}"/>
        <polygon points="${px(x1, y0)} ${px(x1, y1)} ${px(x1, y1, height)} ${px(x1, y0, height)}" fill="${colours[2]}"/>
        ${lit ? `<polygon points="${px(x0, y1, 2)} ${px(x1, y1, 2)} ${px(x1, y1, height - 3)} ${px(x0, y1, height - 3)}" fill="url(#${id}-${pattern})" opacity="0.8"/>
        <polygon points="${px(x1, y0, 2)} ${px(x1, y1, 2)} ${px(x1, y1, height - 3)} ${px(x1, y0, height - 3)}" fill="url(#${id}-${pattern})" opacity="0.55"/>` : ""}
        <polygon points="${quad(x0, y0, x1, y1, height)}" fill="${colours[0]}"/>
        ${isTower && closeness > 0.75 && night ? `<circle cx="${px(x0 + (x1 - x0) / 2, y0 + (y1 - y0) / 2, height).split(",")[0]}" cy="${fmt(Number(px(x0 + (x1 - x0) / 2, y0 + (y1 - y0) / 2, height).split(",")[1]) - 2)}" r="1.6" fill="#ff4545" class="cp-beacon"/>` : ""}
      </g>`);
    }
  }

  parts.push(`<g class="cp-trees">${trees.join("")}</g>`);

  // ---------- traffic ----------
  if (options.traffic !== false) {
    const cars: string[] = [];
    layout.avenues.forEach((segment, index) => {
      const at = cellOf(segment.at);
      const from = cellOf(segment.from);
      const to = cellOf(segment.to) + 1;
      const length = to - from;
      if (length < 4) return;
      const count = length > cells * 0.6 ? 2 : 1;
      for (let car = 0; car < count; car += 1) {
        const forward = (index + car) % 2 === 0;
        const lane = at + (forward ? 0.3 : 0.7);
        const [a, b] = forward ? [from, to] : [to, from];
        const path = segment.vertical ? `M${px(lane, a)} L${px(lane, b)}` : `M${px(a, lane)} L${px(b, lane)}`;
        const colour = palette.car[(index * 2 + car) % palette.car.length];
        const duration = (length * 0.55 + random() * 2).toFixed(1);
        const begin = (-random() * Number(duration)).toFixed(1);
        const [sx, sy] = (segment.vertical ? px(lane, a) : px(a, lane)).split(",");
        cars.push(animated
          ? `<circle r="2.2" fill="${colour}"${night ? ` style="filter:drop-shadow(0 0 3px ${colour})"` : ""}><animateMotion dur="${duration}s" begin="${begin}s" repeatCount="indefinite" path="${path}"/></circle>`
          : `<circle r="2.2" fill="${colour}" cx="${sx}" cy="${sy}"/>`);
      }
    });
    parts.push(`<g class="cp-cars">${cars.join("")}</g>`);
  }

  parts.push(`<g class="cp-buildings">${buildings.join("")}</g>`);

  // ---------- route, start and delivery ----------
  if (options.route !== false) {
    const points = layout.route.map(([tx, ty]) => {
      const cx = cellOf(tx) + 0.5;
      const cy = cellOf(ty) + 0.5;
      return px(cx, cy, 2);
    });
    const routePath = `M${points.join(" L")}`;
    const [startX, startY] = points[0].split(",");
    const [endX, endY] = points[points.length - 1].split(",");

    parts.push(`<g class="cp-route">
      <path d="${routePath}" fill="none" stroke="#000" stroke-opacity="0.35" stroke-width="5" stroke-linejoin="round"/>
      <path class="cp-route-line" d="${routePath}" fill="none" stroke="#ffb72b" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="6 5"/>
      <circle cx="${startX}" cy="${startY}" r="9" fill="url(#${id}-glow)"/>
      <circle cx="${startX}" cy="${startY}" r="4.2" fill="#18ddff" stroke="#fff" stroke-width="1.4"/>
      <g transform="translate(${endX} ${endY})">
        <ellipse rx="7" ry="3.4" fill="#ff4545" opacity="0.35" class="cp-pulse"/>
        <path d="M0 0 V-15" stroke="#fff" stroke-width="1.6"/>
        <path d="M0 -15 L10 -11.5 L0 -8 Z" fill="#ff4545"/>
      </g>
      ${animated ? `<circle r="3.4" fill="#fff" stroke="#18ddff" stroke-width="2"><animateMotion dur="7s" repeatCount="indefinite" path="${routePath}"/></circle>` : ""}
    </g>`);
  }

  const halfWidth = (cells * tile) / 2;
  const top = -tile * 3.6;
  const height = (cells * tile) / 2 + slab - top + 4;
  const classes = ["cp", night ? "cp-night" : "cp-day", options.build ? "cp-build" : "", animated ? "cp-animated" : ""].filter(Boolean).join(" ");

  return `<svg class="${classes}" viewBox="${fmt(-halfWidth - 4)} ${fmt(top)} ${fmt(halfWidth * 2 + 8)} ${fmt(height)}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${cityPlanNameGet(planId)} map preview">${parts.join("")}</svg>`;
}
