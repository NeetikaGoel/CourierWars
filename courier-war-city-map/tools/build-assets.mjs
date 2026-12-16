// Builds every sprite of the city map as an SVG file under assets/, in a day and a night version,
// and writes assets/asset-manifest.js, the list the viewer and the gallery load.
//
// Run from anywhere (Node 18+, no packages):
//   node courier-war-city-map/tools/build-assets.mjs
//
// All sprites share one isometric grid: a floor tile is a 64 x 32 px diamond. A point on a tile is
// (u, v, z): u runs along the map x axis (down-right on screen), v along the map y axis (down-left),
// z is the height in pixels. The anchor of every sprite is the centre of its tile, (0.5, 0.5, 0).

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ASSET_DIR = join(ROOT, "assets");
const TILE_WIDTH = 64;
const TILE_HEIGHT = 32;
const HALF_WIDTH = TILE_WIDTH / 2;
const HALF_HEIGHT = TILE_HEIGHT / 2;
const NIGHT_TINT = "#0c1530";
const LIT_WINDOWS = ["#ffd56e", "#ffe39b", "#fff0c4", "#ffc861"];
const DARK_WINDOW = "#1a2340";

// ---------- colour helpers ----------

function hexToRgb(hex) {
  const value = hex.replace("#", "");
  return [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16));
}

function rgbToHex(rgb) {
  return "#" + rgb.map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, "0")).join("");
}

function mix(colorA, colorB, amount) {
  const a = hexToRgb(colorA);
  const b = hexToRgb(colorB);
  return rgbToHex(a.map((channel, index) => channel + (b[index] - channel) * amount));
}

function shade(color, amount) {
  return amount >= 0 ? mix(color, "#ffffff", amount) : mix(color, "#000000", -amount);
}

function hashString(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function randomCreate(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const number = (value) => (Math.round(value * 100) / 100).toString();

// ---------- the isometric SVG painter ----------

class IsoSprite {
  constructor({ height, pad = 6, mode, seed }) {
    this.pad = pad;
    this.top = Math.ceil(height + pad);
    this.width = TILE_WIDTH + pad * 2;
    this.height = this.top + TILE_HEIGHT + pad;
    this.originX = HALF_WIDTH + pad;
    this.mode = mode;
    this.parts = [];
    this.defs = [];
    this.random = randomCreate(seed);
  }

  get night() {
    return this.mode === "night";
  }

  // material colour: darkened and tinted blue at night
  color(hex) {
    return this.night ? mix(hex, NIGHT_TINT, 0.6) : hex;
  }

  point(u, v, z = 0) {
    return [this.originX + (u - v) * HALF_WIDTH, this.top + (u + v) * HALF_HEIGHT - z];
  }

  attributes({ opacity, stroke, strokeWidth } = {}) {
    let text = "";
    if (opacity !== undefined) text += ` opacity="${opacity}"`;
    if (stroke) text += ` stroke="${stroke}" stroke-width="${strokeWidth ?? 0.6}" stroke-linejoin="round"`;
    return text;
  }

  screenPolygon(points, fill, options) {
    const list = points.map(([x, y]) => `${number(x)},${number(y)}`).join(" ");
    this.parts.push(`<polygon points="${list}" fill="${fill}"${this.attributes(options)}/>`);
  }

  polygon(points, fill, options) {
    this.screenPolygon(points.map(([u, v, z]) => this.point(u, v, z)), fill, options);
  }

  ellipse(cx, cy, rx, ry, fill, options) {
    this.parts.push(`<ellipse cx="${number(cx)}" cy="${number(cy)}" rx="${number(rx)}" ry="${number(ry)}" fill="${fill}"${this.attributes(options)}/>`);
  }

  line(from, to, stroke, width = 1, options = {}) {
    const [x1, y1] = this.point(...from);
    const [x2, y2] = this.point(...to);
    const cap = options.cap ?? "round";
    const opacity = options.opacity !== undefined ? ` opacity="${options.opacity}"` : "";
    this.parts.push(`<line x1="${number(x1)}" y1="${number(y1)}" x2="${number(x2)}" y2="${number(y2)}" stroke="${stroke}" stroke-width="${width}" stroke-linecap="${cap}"${opacity}/>`);
  }

  // footprint shadow on the ground, drawn first
  groundShadow(u0, v0, u1, v1, spread = 0.05) {
    this.polygon(
      [
        [u0, v0, 0],
        [u1 + spread, v0, 0],
        [u1 + spread, v1 + spread, 0],
        [u0, v1 + spread, 0],
      ],
      "#000000",
      { opacity: this.night ? 0.25 : 0.16 },
    );
  }

  // a box: top, left (facing +v) and right (facing +u) faces
  box(u0, v0, u1, v1, z0, z1, base, options = {}) {
    const top = this.color(options.top ?? shade(base, 0.16));
    const left = this.color(options.left ?? base);
    const right = this.color(options.right ?? shade(base, -0.2));
    const edge = this.night ? "#05070f" : shade(base, -0.45);
    this.polygon([[u0, v1, z0], [u1, v1, z0], [u1, v1, z1], [u0, v1, z1]], left, { stroke: edge, strokeWidth: 0.35 });
    this.polygon([[u1, v1, z0], [u1, v0, z0], [u1, v0, z1], [u1, v1, z1]], right, { stroke: edge, strokeWidth: 0.35 });
    if (!options.noTop) {
      this.polygon([[u0, v0, z1], [u1, v0, z1], [u1, v1, z1], [u0, v1, z1]], top, { stroke: edge, strokeWidth: 0.35 });
    }
  }

  windowColor(dayColor, litChance) {
    if (!this.night) return dayColor;
    if (this.random() < litChance) return LIT_WINDOWS[Math.floor(this.random() * LIT_WINDOWS.length)];
    return DARK_WINDOW;
  }

  // a grid of windows on the left face (plane v = constant)
  windowsLeft(u0, u1, v, z0, z1, { columns, rows, gapU = 0.35, gapZ = 0.4, color = "#8fb6d6", lit = 0.55 }) {
    const cellU = (u1 - u0) / columns;
    const cellZ = (z1 - z0) / rows;
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const ua = u0 + column * cellU + (cellU * gapU) / 2;
        const ub = ua + cellU * (1 - gapU);
        const za = z0 + row * cellZ + (cellZ * gapZ) / 2;
        const zb = za + cellZ * (1 - gapZ);
        this.polygon([[ua, v, za], [ub, v, za], [ub, v, zb], [ua, v, zb]], this.windowColor(color, lit));
      }
    }
  }

  // a grid of windows on the right face (plane u = constant)
  windowsRight(u, v0, v1, z0, z1, { columns, rows, gapU = 0.35, gapZ = 0.4, color = "#8fb6d6", lit = 0.55 }) {
    const cellV = (v1 - v0) / columns;
    const cellZ = (z1 - z0) / rows;
    const dayColor = shade(color, -0.15);
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const va = v1 - column * cellV - (cellV * gapU) / 2;
        const vb = va - cellV * (1 - gapU);
        const za = z0 + row * cellZ + (cellZ * gapZ) / 2;
        const zb = za + cellZ * (1 - gapZ);
        this.polygon([[u, va, za], [u, vb, za], [u, vb, zb], [u, va, zb]], this.windowColor(dayColor, lit));
      }
    }
  }

  // windows on both visible faces of a box footprint
  windows(u0, v0, u1, v1, z0, z1, options) {
    this.windowsLeft(u0, u1, v1, z0, z1, options);
    this.windowsRight(u1, v0, v1, z0, z1, options);
  }

  // gable roof over a footprint; ridge runs along u ("u") or along v ("v")
  gableRoof(u0, v0, u1, v1, z, rise, roofColor, wallColor, ridge, overhang = 0.04) {
    const roof = shade(roofColor, 0.05);
    const roofDark = shade(roofColor, -0.22);
    const gable = this.color(shade(wallColor, -0.12));
    const edge = this.night ? "#05070f" : shade(roofColor, -0.5);
    const a0 = u0 - overhang;
    const a1 = u1 + overhang;
    const b0 = v0 - overhang;
    const b1 = v1 + overhang;
    if (ridge === "u") {
      const mid = (v0 + v1) / 2;
      this.polygon([[a0, b0, z], [a1, b0, z], [a1, mid, z + rise], [a0, mid, z + rise]], this.color(roofDark), { stroke: edge, strokeWidth: 0.35 });
      this.polygon([[u1, v1, z], [u1, v0, z], [u1, mid, z + rise]], gable, { stroke: edge, strokeWidth: 0.35 });
      this.polygon([[a0, mid, z + rise], [a1, mid, z + rise], [a1, b1, z], [a0, b1, z]], this.color(roof), { stroke: edge, strokeWidth: 0.35 });
    } else {
      const mid = (u0 + u1) / 2;
      this.polygon([[a0, b0, z], [mid, b0, z + rise], [mid, b1, z + rise], [a0, b1, z]], this.color(roof), { stroke: edge, strokeWidth: 0.35 });
      this.polygon([[u0, v1, z], [u1, v1, z], [mid, v1, z + rise]], gable, { stroke: edge, strokeWidth: 0.35 });
      this.polygon([[mid, b0, z + rise], [a1, b0, z], [a1, b1, z], [mid, b1, z + rise]], this.color(roofDark), { stroke: edge, strokeWidth: 0.35 });
    }
  }

  // an upright cylinder (tank, chimney)
  cylinder(cu, cv, radius, z0, z1, color, options = {}) {
    const [cx, cyBottom] = this.point(cu, cv, z0);
    const cyTop = cyBottom - (z1 - z0);
    const rx = radius * HALF_WIDTH * Math.SQRT2;
    const ry = radius * HALF_HEIGHT * Math.SQRT2;
    const id = `g${this.defs.length}`;
    const light = this.color(shade(color, 0.12));
    const dark = this.color(shade(color, -0.28));
    this.defs.push(`<linearGradient id="${id}" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="${light}"/><stop offset="0.55" stop-color="${this.color(color)}"/><stop offset="1" stop-color="${dark}"/></linearGradient>`);
    this.ellipse(cx, cyBottom, rx, ry, `url(#${id})`);
    this.parts.push(`<rect x="${number(cx - rx)}" y="${number(cyTop)}" width="${number(rx * 2)}" height="${number(cyBottom - cyTop)}" fill="url(#${id})"/>`);
    if (options.bands) {
      for (const [bandZ0, bandZ1, bandColor] of options.bands) {
        const top = cyBottom - (bandZ1 - z0);
        const bottom = cyBottom - (bandZ0 - z0);
        this.parts.push(`<path d="M${number(cx - rx)},${number(bottom)} A${number(rx)},${number(ry)} 0 0 0 ${number(cx + rx)},${number(bottom)} L${number(cx + rx)},${number(top)} A${number(rx)},${number(ry)} 0 0 1 ${number(cx - rx)},${number(top)} Z" fill="${this.color(bandColor)}"/>`);
      }
    }
    this.ellipse(cx, cyTop, rx, ry, this.color(options.top ?? shade(color, 0.22)), { stroke: dark, strokeWidth: 0.4 });
  }

  // a small iso circle lying flat at height z
  disc(cu, cv, z, radius, fill, options) {
    const [cx, cy] = this.point(cu, cv, z);
    this.ellipse(cx, cy, radius * HALF_WIDTH * Math.SQRT2, radius * HALF_HEIGHT * Math.SQRT2, fill, options);
  }

  // screen-space circle at a 3D point (tree crowns, lamps)
  ball(u, v, z, radius, fill, options) {
    const [cx, cy] = this.point(u, v, z);
    this.ellipse(cx, cy, radius, radius, fill, options);
  }

  toSvg() {
    const defs = this.defs.length ? `<defs>${this.defs.join("")}</defs>` : "";
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.width}" height="${this.height}" viewBox="0 0 ${this.width} ${this.height}">${defs}${this.parts.join("")}</svg>\n`;
  }
}

// ---------- asset catalogue ----------

const assetList = [];

function assetDefine(name, category, label, { height, pad }, draw) {
  assetList.push({ name, category, label, height, pad, draw });
}

const inset = (amount) => [amount, amount, 1 - amount, 1 - amount];

// --- downtown towers ---

assetDefine("tower-glass-blue", "buildings", "Glass tower (blue)", { height: 214 }, (s) => {
  s.groundShadow(...inset(0.08));
  s.box(...inset(0.08), 0, 16, "#6b7480");
  s.windowsLeft(0.12, 0.88, 0.92, 2, 13, { columns: 3, rows: 1, gapU: 0.12, gapZ: 0.1, color: "#bfe0f5", lit: 0.9 });
  s.windowsRight(0.92, 0.12, 0.88, 2, 13, { columns: 3, rows: 1, gapU: 0.12, gapZ: 0.1, color: "#bfe0f5", lit: 0.9 });
  s.box(...inset(0.15), 16, 178, "#4f86c0");
  s.windows(...inset(0.15), 18, 176, { columns: 4, rows: 20, gapU: 0.16, gapZ: 0.22, color: "#b9dbf3", lit: 0.5 });
  s.box(...inset(0.22), 178, 188, "#384b63");
  s.line([0.5, 0.5, 188], [0.5, 0.5, 210], s.color("#555f6c"), 1.4);
  s.ball(0.5, 0.5, 210, 1.6, s.night ? "#ff4d4d" : "#d84040");
});

assetDefine("tower-glass-teal", "buildings", "Glass tower (teal, helipad)", { height: 160 }, (s) => {
  s.groundShadow(...inset(0.07));
  s.box(...inset(0.07), 0, 14, "#7c8a8f");
  s.windows(...inset(0.07), 2, 12, { columns: 3, rows: 1, gapU: 0.1, gapZ: 0.1, color: "#c8e6ee", lit: 0.9 });
  s.box(...inset(0.12), 14, 100, "#3f9a9a");
  s.windows(...inset(0.12), 16, 98, { columns: 4, rows: 11, gapU: 0.14, gapZ: 0.25, color: "#bfe9e6", lit: 0.5 });
  s.box(...inset(0.2), 100, 150, "#2f8585");
  s.windows(...inset(0.2), 102, 148, { columns: 3, rows: 6, gapU: 0.14, gapZ: 0.25, color: "#bfe9e6", lit: 0.5 });
  s.disc(0.5, 0.5, 150, 0.2, s.color("#d4d6d8"));
  s.line([0.44, 0.46, 150], [0.44, 0.58, 150], s.color("#e1a32b"), 1.2);
  s.line([0.56, 0.42, 150], [0.56, 0.54, 150], s.color("#e1a32b"), 1.2);
  s.line([0.44, 0.52, 150], [0.56, 0.48, 150], s.color("#e1a32b"), 1.2);
});

assetDefine("tower-office-gray", "buildings", "Office tower (concrete)", { height: 146 }, (s) => {
  s.groundShadow(...inset(0.09));
  s.box(...inset(0.09), 0, 132, "#a3a9b0");
  s.windows(...inset(0.09), 4, 128, { columns: 5, rows: 15, gapU: 0.38, gapZ: 0.4, color: "#5c7b97", lit: 0.55 });
  s.box(0.22, 0.24, 0.4, 0.4, 132, 139, "#cfd3d6");
  s.box(0.55, 0.3, 0.76, 0.46, 132, 137, "#bfc4c8");
  s.cylinder(0.68, 0.72, 0.07, 132, 142, "#8b6f4e", { top: "#6f5940" });
});

assetDefine("tower-dark-spire", "buildings", "Skyscraper with spire", { height: 236 }, (s) => {
  s.groundShadow(...inset(0.1));
  s.box(...inset(0.1), 0, 20, "#2c3a4d");
  s.windows(...inset(0.1), 2, 16, { columns: 3, rows: 1, gapU: 0.1, gapZ: 0.1, color: "#d6e4f0", lit: 0.9 });
  s.box(...inset(0.14), 20, 172, "#34465e");
  s.windows(...inset(0.14), 22, 170, { columns: 1, rows: 21, gapU: 0.06, gapZ: 0.5, color: "#7799c0", lit: 0.6 });
  s.box(...inset(0.22), 172, 184, "#2a3a4f");
  s.polygon([[0.4, 0.6, 184], [0.6, 0.6, 184], [0.5, 0.5, 230]], s.color("#9aa7b8"));
  s.polygon([[0.6, 0.6, 184], [0.6, 0.4, 184], [0.5, 0.5, 230]], s.color("#6f7c8e"));
  s.ball(0.5, 0.5, 231, 1.5, s.night ? "#ff4d4d" : "#d84040");
});

assetDefine("tower-bronze", "buildings", "Office tower (bronze glass)", { height: 130 }, (s) => {
  s.groundShadow(...inset(0.11));
  s.box(...inset(0.11), 0, 120, "#9a7b4f");
  s.windows(...inset(0.11), 3, 118, { columns: 4, rows: 14, gapU: 0.1, gapZ: 0.3, color: "#e0c995", lit: 0.5 });
  s.polygon([[0.2, 0.2, 120], [0.8, 0.2, 120], [0.8, 0.8, 120], [0.2, 0.8, 120]], s.color("#6fa35a"));
  s.ball(0.35, 0.4, 124, 3.2, s.color("#4f8a3f"));
  s.ball(0.62, 0.55, 124, 3.6, s.color("#5c9a48"));
});

assetDefine("tower-white-stepped", "buildings", "Stepped tower (white)", { height: 160 }, (s) => {
  s.groundShadow(...inset(0.09));
  s.box(...inset(0.09), 0, 62, "#e3e6ea");
  s.windows(...inset(0.09), 3, 60, { columns: 5, rows: 7, gapU: 0.3, gapZ: 0.35, color: "#7ea6c8", lit: 0.55 });
  s.box(...inset(0.16), 62, 112, "#d9dde2");
  s.windows(...inset(0.16), 64, 110, { columns: 4, rows: 6, gapU: 0.3, gapZ: 0.35, color: "#7ea6c8", lit: 0.55 });
  s.box(...inset(0.23), 112, 150, "#cfd4da");
  s.windows(...inset(0.23), 114, 148, { columns: 3, rows: 5, gapU: 0.3, gapZ: 0.35, color: "#7ea6c8", lit: 0.55 });
  s.line([0.36, 0.36, 150], [0.36, 0.36, 158], s.color("#7d8590"), 1);
});

// --- midtown ---

assetDefine("office-beige", "buildings", "Office block (stone)", { height: 92 }, (s) => {
  s.groundShadow(...inset(0.08));
  s.box(...inset(0.08), 0, 80, "#d9c8a5");
  s.windows(...inset(0.08), 4, 76, { columns: 4, rows: 9, gapU: 0.42, gapZ: 0.42, color: "#6f8fae", lit: 0.5 });
  s.box(...inset(0.06), 80, 84, "#bfae8c");
  s.box(0.3, 0.3, 0.5, 0.48, 84, 90, "#a89a7c");
});

assetDefine("apartment-brick", "buildings", "Apartment block (brick)", { height: 88 }, (s) => {
  s.groundShadow(...inset(0.1));
  s.box(...inset(0.1), 0, 64, "#b5634b");
  s.windows(...inset(0.1), 4, 62, { columns: 3, rows: 7, gapU: 0.45, gapZ: 0.4, color: "#4f6f8c", lit: 0.6 });
  for (let floor = 1; floor < 7; floor += 1) {
    const z = 4 + floor * (58 / 7);
    s.polygon([[0.14, 0.9, z], [0.86, 0.9, z], [0.86, 0.95, z], [0.14, 0.95, z]], s.color("#e8ded3"));
  }
  s.box(0.1, 0.1, 0.9, 0.9, 64, 66, "#8f4a37");
  s.cylinder(0.4, 0.4, 0.09, 66, 80, "#7c6249", { top: "#5c4a38" });
});

assetDefine("hotel-white", "buildings", "Hotel", { height: 112 }, (s) => {
  s.groundShadow(...inset(0.1));
  s.box(...inset(0.1), 0, 100, "#ebe7df");
  s.windows(...inset(0.1), 10, 98, { columns: 4, rows: 11, gapU: 0.35, gapZ: 0.4, color: "#7fa7c9", lit: 0.65 });
  s.windows(...inset(0.1), 1, 9, { columns: 2, rows: 1, gapU: 0.15, gapZ: 0.05, color: "#d9eef8", lit: 0.95 });
  s.box(...inset(0.1), 100, 107, "#c8463c");
  s.box(0.3, 0.3, 0.6, 0.6, 107, 110, "#b0b4b8");
});

function shopDraw(s, wallColor, awningColor) {
  s.groundShadow(...inset(0.08));
  s.box(...inset(0.08), 0, 34, wallColor);
  s.windowsLeft(0.1, 0.9, 0.92, 1, 12, { columns: 2, rows: 1, gapU: 0.12, gapZ: 0.05, color: "#a9d3ee", lit: 0.95 });
  s.windowsRight(0.92, 0.1, 0.9, 1, 12, { columns: 2, rows: 1, gapU: 0.12, gapZ: 0.05, color: "#a9d3ee", lit: 0.95 });
  s.windows(...inset(0.08), 18, 30, { columns: 3, rows: 1, gapU: 0.45, gapZ: 0.2, color: "#6c8ba8", lit: 0.6 });
  const stripes = 6;
  for (let index = 0; index < stripes; index += 1) {
    const color = s.color(index % 2 === 0 ? awningColor : "#f2ede4");
    const ua = 0.08 + (index * 0.84) / stripes;
    const ub = ua + 0.84 / stripes;
    s.polygon([[ua, 0.92, 15], [ub, 0.92, 15], [ub, 1.0, 11], [ua, 1.0, 11]], color);
    const va = 0.92 - (index * 0.84) / stripes;
    const vb = va - 0.84 / stripes;
    s.polygon([[0.92, va, 15], [0.92, vb, 15], [1.0, vb, 11], [1.0, va, 11]], s.color(shade(index % 2 === 0 ? awningColor : "#f2ede4", -0.12)));
  }
  s.box(0.25, 0.25, 0.45, 0.45, 34, 38, "#c4c8cc");
}

assetDefine("shop-awning-red", "buildings", "Corner shop (red awning)", { height: 44 }, (s) => shopDraw(s, "#e9d8b9", "#c94a3a"));
assetDefine("shop-awning-green", "buildings", "Cafe (green awning)", { height: 44 }, (s) => shopDraw(s, "#d5e2d8", "#2f8a5b"));
assetDefine("shop-awning-blue", "buildings", "Bakery (blue awning)", { height: 44 }, (s) => shopDraw(s, "#f1e3cf", "#2f6fb5"));

assetDefine("department-store", "buildings", "Department store", { height: 54 }, (s) => {
  s.groundShadow(...inset(0.06));
  s.box(...inset(0.06), 0, 46, "#c9b8a4");
  s.windows(...inset(0.06), 2, 14, { columns: 1, rows: 1, gapU: 0.04, gapZ: 0.05, color: "#b5dcf0", lit: 0.95 });
  s.windows(...inset(0.06), 17, 27, { columns: 5, rows: 1, gapU: 0.4, gapZ: 0.2, color: "#6f8fae", lit: 0.6 });
  s.polygon([[0.12, 0.94, 30], [0.88, 0.94, 30], [0.88, 0.94, 39], [0.12, 0.94, 39]], s.night ? "#4aa3ff" : "#2f6db5");
  s.polygon([[0.94, 0.88, 30], [0.94, 0.12, 30], [0.94, 0.12, 39], [0.94, 0.88, 39]], s.night ? "#3b8ee6" : "#285d9b");
  s.box(0.2, 0.2, 0.5, 0.45, 46, 51, "#b7bcc1");
});

assetDefine("apartment-modern", "buildings", "Modern apartments", { height: 92 }, (s) => {
  s.groundShadow(...inset(0.1));
  s.box(...inset(0.1), 0, 76, "#efeee9");
  s.windows(...inset(0.1), 3, 74, { columns: 1, rows: 8, gapU: 0.06, gapZ: 0.5, color: "#4a6178", lit: 0.55 });
  s.box(...inset(0.3), 76, 85, "#d6d4cd");
  s.windows(...inset(0.3), 77, 84, { columns: 1, rows: 1, gapU: 0.1, gapZ: 0.3, color: "#4a6178", lit: 0.7 });
});

// --- residential ---

function houseDraw(s, { wall, roof, ridge, chimney }) {
  const [u0, v0, u1, v1] = inset(0.22);
  s.groundShadow(u0, v0, u1, v1, 0.08);
  s.box(u0, v0, u1, v1, 0, 16, wall);
  s.polygon([[0.42, v1, 0], [0.54, v1, 0], [0.54, v1, 10], [0.42, v1, 10]], s.color("#6b4a32"));
  s.windowsLeft(u0, 0.4, v1, 5, 13, { columns: 1, rows: 1, gapU: 0.3, gapZ: 0.1, color: "#8fb6d6", lit: 0.8 });
  s.windowsLeft(0.56, u1, v1, 5, 13, { columns: 1, rows: 1, gapU: 0.3, gapZ: 0.1, color: "#8fb6d6", lit: 0.8 });
  s.windowsRight(u1, v0, v1, 5, 13, { columns: 2, rows: 1, gapU: 0.45, gapZ: 0.1, color: "#8fb6d6", lit: 0.7 });
  if (chimney) s.box(0.32, 0.32, 0.4, 0.4, 16, 32, "#8a5a44");
  s.gableRoof(u0, v0, u1, v1, 16, 13, roof, wall, ridge);
}

assetDefine("house-red-roof", "buildings", "House (red roof)", { height: 36 }, (s) => houseDraw(s, { wall: "#efe6d4", roof: "#b8452f", ridge: "u" }));
assetDefine("house-blue", "buildings", "House (blue walls)", { height: 36 }, (s) => houseDraw(s, { wall: "#a8c2da", roof: "#59626e", ridge: "v" }));
assetDefine("house-yellow", "buildings", "House (yellow, chimney)", { height: 36 }, (s) => houseDraw(s, { wall: "#f0d47e", roof: "#7b5a3c", ridge: "u", chimney: true }));
assetDefine("house-white", "buildings", "House (white, green roof)", { height: 36 }, (s) => houseDraw(s, { wall: "#f4f1ea", roof: "#3f6e4f", ridge: "v", chimney: true }));

assetDefine("townhouse", "buildings", "Townhouse row", { height: 40 }, (s) => {
  s.groundShadow(...inset(0.12));
  s.box(...inset(0.12), 0, 30, "#c4826a");
  s.windows(...inset(0.12), 3, 28, { columns: 3, rows: 2, gapU: 0.45, gapZ: 0.4, color: "#56708a", lit: 0.65 });
  s.box(...inset(0.11), 30, 33, "#a86a55");
  s.polygon([[0.2, 0.2, 33], [0.8, 0.2, 33], [0.8, 0.8, 33], [0.2, 0.8, 33]], s.color("#8b8f96"));
});

assetDefine("apartment-small", "buildings", "Small apartments", { height: 56 }, (s) => {
  s.groundShadow(...inset(0.14));
  s.box(...inset(0.14), 0, 44, "#dccdb6");
  s.windows(...inset(0.14), 3, 42, { columns: 3, rows: 4, gapU: 0.45, gapZ: 0.42, color: "#56708a", lit: 0.6 });
  s.box(0.55, 0.25, 0.75, 0.45, 44, 51, "#c5b69f");
});

// --- industrial ---

assetDefine("warehouse-sawtooth", "buildings", "Warehouse (sawtooth roof)", { height: 40 }, (s) => {
  const [u0, v0, u1, v1] = inset(0.06);
  s.groundShadow(u0, v0, u1, v1);
  s.box(u0, v0, u1, v1, 0, 24, "#b08f6e", { noTop: true });
  s.polygon([[0.2, v1, 0], [0.42, v1, 0], [0.42, v1, 16], [0.2, v1, 16]], s.color("#c9ced3"));
  s.polygon([[0.55, v1, 0], [0.77, v1, 0], [0.77, v1, 16], [0.55, v1, 16]], s.color("#c9ced3"));
  const teeth = 3;
  const step = (u1 - u0) / teeth;
  for (let tooth = 0; tooth < teeth; tooth += 1) {
    const ua = u0 + tooth * step;
    const ub = ua + step;
    s.polygon([[ua, v0, 24], [ub, v0, 32], [ub, v1, 32], [ua, v1, 24]], s.color("#8b8f96"));
    s.polygon([[ua, v1, 24], [ub, v1, 24], [ub, v1, 32]], s.color("#a3835f"));
    s.polygon([[ub, v1, 24], [ub, v0, 24], [ub, v0, 32], [ub, v1, 32]], s.night ? "#7d6a45" : "#9fc0d6");
  }
});

assetDefine("factory-chimney", "buildings", "Factory with chimney", { height: 124 }, (s) => {
  s.groundShadow(...inset(0.08));
  s.box(...inset(0.08), 0, 34, "#b9a58c");
  s.windows(...inset(0.08), 18, 30, { columns: 4, rows: 1, gapU: 0.3, gapZ: 0.2, color: "#9ab6c8", lit: 0.8 });
  s.polygon([[0.3, 0.92, 0], [0.6, 0.92, 0], [0.6, 0.92, 14], [0.3, 0.92, 14]], s.color("#7d8288"));
  s.cylinder(0.72, 0.3, 0.08, 34, 100, "#c8c3bd", { bands: [[60, 68, "#c0392b"], [84, 92, "#c0392b"]] });
  const [cx, cy] = s.point(0.72, 0.3, 100);
  s.ellipse(cx + 2, cy - 6, 6, 5, "#d6d9dc", { opacity: s.night ? 0.25 : 0.7 });
  s.ellipse(cx + 7, cy - 12, 7, 6, "#e3e6e8", { opacity: s.night ? 0.2 : 0.6 });
  s.ellipse(cx + 13, cy - 17, 6, 5, "#eceef0", { opacity: s.night ? 0.15 : 0.45 });
});

assetDefine("storage-tanks", "buildings", "Storage tanks", { height: 52 }, (s) => {
  s.polygon([[0.06, 0.06, 0], [0.94, 0.06, 0], [0.94, 0.94, 0], [0.06, 0.94, 0]], s.color("#8e8a82"));
  s.cylinder(0.3, 0.36, 0.17, 0, 30, "#e8e8e2");
  s.cylinder(0.68, 0.62, 0.2, 0, 38, "#dcdcd4");
  s.line([0.3, 0.52, 6], [0.5, 0.6, 6], s.color("#7d8288"), 1.6);
});

assetDefine("warehouse-blue", "buildings", "Warehouse (blue)", { height: 34 }, (s) => {
  const [u0, v0, u1, v1] = inset(0.06);
  s.groundShadow(u0, v0, u1, v1);
  s.box(u0, v0, u1, v1, 0, 26, "#5f7fa3");
  for (let index = 1; index < 12; index += 1) {
    const u = u0 + (index * (u1 - u0)) / 12;
    s.line([u, v1, 0], [u, v1, 26], s.color("#4f6d8f"), 0.6);
    const v = v0 + (index * (v1 - v0)) / 12;
    s.line([u1, v, 0], [u1, v, 26], s.color("#465f7c"), 0.6);
  }
  s.polygon([[0.25, v1, 0], [0.5, v1, 0], [0.5, v1, 15], [0.25, v1, 15]], s.color("#c9ced3"));
  s.polygon([[u1, 0.7, 0], [u1, 0.45, 0], [u1, 0.45, 15], [u1, 0.7, 15]], s.color("#b4b9be"));
  s.box(0.6, 0.2, 0.75, 0.35, 26, 30, "#a9b0b8");
});

assetDefine("container-yard", "buildings", "Container yard", { height: 30 }, (s) => {
  s.polygon([[0.04, 0.04, 0], [0.96, 0.04, 0], [0.96, 0.96, 0], [0.04, 0.96, 0]], s.color("#9a968e"));
  const containers = [
    [0.1, 0.12, 0.5, 0.32, 0, 9, "#c0392b"],
    [0.1, 0.12, 0.5, 0.32, 9, 18, "#2e86c1"],
    [0.56, 0.12, 0.92, 0.32, 0, 9, "#27ae60"],
    [0.1, 0.42, 0.5, 0.62, 0, 9, "#f39c12"],
    [0.56, 0.42, 0.92, 0.62, 0, 9, "#8e44ad"],
    [0.56, 0.42, 0.92, 0.62, 9, 18, "#d35400"],
    [0.1, 0.7, 0.5, 0.9, 0, 9, "#16a085"],
  ];
  for (const container of containers) s.box(...container);
});

assetDefine("construction-crane", "buildings", "Construction site with crane", { height: 134, pad: 22 }, (s) => {
  s.polygon([[0.05, 0.05, 0], [0.95, 0.05, 0], [0.95, 0.95, 0], [0.05, 0.95, 0]], s.color("#b59f7a"));
  s.box(0.15, 0.15, 0.85, 0.85, 0, 4, "#9da2a8");
  for (const [u, v] of [[0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8], [0.5, 0.8], [0.8, 0.5]]) {
    s.line([u, v, 4], [u, v, 40], s.color("#8b9096"), 2);
  }
  s.polygon([[0.2, 0.2, 22], [0.8, 0.2, 22], [0.8, 0.8, 22], [0.2, 0.8, 22]], s.color("#a7acb2"), { opacity: 0.9 });
  s.polygon([[0.2, 0.2, 40], [0.8, 0.2, 40], [0.8, 0.8, 40], [0.2, 0.8, 40]], s.color("#b4b9be"), { opacity: 0.9 });
  const yellow = s.color("#f2b632");
  s.line([0.3, 0.3, 4], [0.3, 0.3, 124], yellow, 2.6, { cap: "butt" });
  for (let z = 10; z < 124; z += 10) s.line([0.3, 0.3, z], [0.3, 0.3, z + 6], s.color("#c98d17"), 2.8, { cap: "butt" });
  s.line([0.0, 0.3, 124], [1.15, 0.3, 124], yellow, 2);
  s.box(-0.05, 0.25, 0.08, 0.35, 118, 124, "#6f7378");
  s.line([1.05, 0.3, 124], [1.05, 0.3, 70], s.color("#444"), 0.6);
  s.box(1.0, 0.25, 1.1, 0.35, 64, 70, "#8b6f4e");
});

// --- nature ---

function treeDraw(s, { crown, crownDark, trunk = "#6b4a32", size = 1 }) {
  s.disc(0.55, 0.55, 0, 0.16 * size, "#000000", { opacity: s.night ? 0.25 : 0.18 });
  s.line([0.5, 0.5, 0], [0.5, 0.5, 12 * size], s.color(trunk), 2.4 * size);
  s.ball(0.5, 0.5, 18 * size, 8.5 * size, s.color(crownDark));
  s.ball(0.46, 0.48, 21 * size, 7 * size, s.color(crown));
  s.ball(0.56, 0.5, 16 * size, 6 * size, s.color(crown));
  s.ball(0.44, 0.47, 24 * size, 3.5 * size, s.color(shade(crown, 0.18)));
}

assetDefine("tree-round", "nature", "Tree (round)", { height: 36 }, (s) => treeDraw(s, { crown: "#5fa64a", crownDark: "#3f7f35" }));
assetDefine("tree-round-dark", "nature", "Tree (oak)", { height: 40 }, (s) => treeDraw(s, { crown: "#4b8f3c", crownDark: "#2f6a2c", size: 1.12 }));
assetDefine("tree-autumn", "nature", "Tree (autumn)", { height: 36 }, (s) => treeDraw(s, { crown: "#e09a3a", crownDark: "#b96a26" }));
assetDefine("tree-blossom", "nature", "Tree (blossom)", { height: 36 }, (s) => treeDraw(s, { crown: "#f2a7c3", crownDark: "#cf7ea0", size: 0.95 }));

assetDefine("tree-pine", "nature", "Tree (pine)", { height: 44 }, (s) => {
  s.disc(0.55, 0.55, 0, 0.14, "#000000", { opacity: s.night ? 0.25 : 0.18 });
  s.line([0.5, 0.5, 0], [0.5, 0.5, 8], s.color("#5b3d27"), 2.4);
  const [cx, cy] = s.point(0.5, 0.5, 0);
  const layers = [[6, 22, 9], [16, 30, 7.5], [25, 38, 5.5]];
  layers.forEach(([zBottom, zTop, half], index) => {
    s.screenPolygon([[cx - half, cy - zBottom], [cx + half, cy - zBottom], [cx, cy - zTop]], s.color(index % 2 === 0 ? "#2f6e3e" : "#3a7f49"));
    s.screenPolygon([[cx, cy - zBottom], [cx + half, cy - zBottom], [cx, cy - zTop]], s.color("#285e35"));
  });
});

assetDefine("bush", "nature", "Bush", { height: 14 }, (s) => {
  s.disc(0.52, 0.54, 0, 0.12, "#000000", { opacity: 0.15 });
  s.ball(0.46, 0.5, 4, 4.5, s.color("#3f7f35"));
  s.ball(0.56, 0.52, 4, 4, s.color("#4b8f3c"));
  s.ball(0.5, 0.48, 7, 3.6, s.color("#5fa64a"));
  s.ball(0.47, 0.5, 6, 1, s.color("#f2d14b"));
  s.ball(0.56, 0.48, 8, 1, s.color("#f07aa0"));
});

// --- street props ---

assetDefine("lamp-post", "props", "Street lamp", { height: 34 }, (s) => {
  s.line([0.5, 0.5, 0], [0.5, 0.5, 26], s.color("#3d434b"), 1.4);
  s.line([0.5, 0.5, 26], [0.36, 0.5, 27], s.color("#3d434b"), 1.2);
  s.ball(0.34, 0.5, 26, 2.2, s.night ? "#fff3c4" : "#e6e9ec", { stroke: s.color("#3d434b"), strokeWidth: 0.5 });
});

assetDefine("bench", "props", "Park bench", { height: 12 }, (s) => {
  s.box(0.3, 0.46, 0.7, 0.56, 3, 4.5, "#9b6a3e");
  s.box(0.3, 0.44, 0.7, 0.47, 4.5, 9, "#8a5c34");
  s.line([0.33, 0.54, 0], [0.33, 0.54, 3], s.color("#3d434b"), 1);
  s.line([0.67, 0.54, 0], [0.67, 0.54, 3], s.color("#3d434b"), 1);
});

assetDefine("fountain", "props", "Fountain", { height: 30 }, (s) => {
  s.disc(0.5, 0.5, 0, 0.36, s.color("#b8b2a6"));
  s.disc(0.5, 0.5, 3, 0.36, s.color("#cfc9bd"));
  s.disc(0.5, 0.5, 3.2, 0.3, s.night ? "#2d5f86" : "#5fb5e3");
  s.line([0.5, 0.5, 3], [0.5, 0.5, 14], s.color("#cfc9bd"), 3);
  s.disc(0.5, 0.5, 14, 0.1, s.color("#cfc9bd"));
  const [cx, cy] = s.point(0.5, 0.5, 14);
  s.parts.push(`<path d="M${cx},${cy} q-7,-10 -11,6 M${cx},${cy} q7,-10 11,6 M${cx},${cy} q0,-12 0,-12" stroke="${s.night ? "#6fa9d6" : "#bfe6fa"}" stroke-width="1.4" fill="none" opacity="0.9"/>`);
});

function trafficLightDraw(s, state) {
  s.line([0.5, 0.5, 0], [0.5, 0.5, 30], s.color("#2f343a"), 1.6);
  const [cx, cy] = s.point(0.5, 0.5, 30);
  s.parts.push(`<rect x="${cx - 3}" y="${cy - 14}" width="6" height="15" rx="1.5" fill="${s.color("#23272d")}"/>`);
  const lamps = [["red", "#ff3b30", -10], ["yellow", "#ffcc00", -6], ["green", "#34c759", -2]];
  for (const [name, color, offset] of lamps) {
    const on = name === state;
    s.ellipse(cx, cy + offset, 1.8, 1.8, on ? color : "#3a3f46");
    if (on) s.ellipse(cx, cy + offset, 3.2, 3.2, color, { opacity: 0.35 });
  }
}

assetDefine("traffic-light-red", "props", "Traffic light (red)", { height: 46 }, (s) => trafficLightDraw(s, "red"));
assetDefine("traffic-light-yellow", "props", "Traffic light (yellow)", { height: 46 }, (s) => trafficLightDraw(s, "yellow"));
assetDefine("traffic-light-green", "props", "Traffic light (green)", { height: 46 }, (s) => trafficLightDraw(s, "green"));

assetDefine("bollards", "props", "Alley bollards", { height: 10 }, (s) => {
  for (const [u, v] of [[0.3, 0.5], [0.5, 0.5], [0.7, 0.5]]) {
    s.line([u, v, 0], [u, v, 6], s.color("#3d434b"), 2);
    s.ball(u, v, 6, 1.1, s.color("#f2b632"));
  }
});

assetDefine("shortcut-sign", "props", "Shortcut sign", { height: 30 }, (s) => {
  s.line([0.5, 0.5, 0], [0.5, 0.5, 20], s.color("#4d545c"), 1.2);
  const [cx, cy] = s.point(0.5, 0.5, 20);
  s.parts.push(`<rect x="${cx - 6}" y="${cy - 9}" width="12" height="9" rx="1.5" fill="${s.night ? "#2f7fd0" : "#1f6fbf"}" stroke="#ffffff" stroke-width="0.8"/>`);
  s.parts.push(`<path d="M${cx - 3},${cy - 4.5} h5 m-2,-2 l2,2 l-2,2" stroke="#ffffff" stroke-width="1" fill="none"/>`);
});

function tunnelPortalDraw(s, face) {
  const [u0, v0, u1, v1] = face === "x" ? [0.05, 0.12, 0.6, 0.88] : [0.12, 0.05, 0.88, 0.6];
  s.box(u0, v0, u1, v1, 0, 16, "#9ea3a8", { top: "#6fa35a" });
  if (face === "x") {
    s.polygon([[u1, 0.78, 0], [u1, 0.22, 0], [u1, 0.22, 9], [u1, 0.5, 12.5], [u1, 0.78, 9]], s.night ? "#05070d" : "#1e2228");
    s.line([u1, 0.8, 13], [u1, 0.2, 13], s.color("#f2b632"), 1.2);
  } else {
    s.polygon([[0.22, v1, 0], [0.78, v1, 0], [0.78, v1, 9], [0.5, v1, 12.5], [0.22, v1, 9]], s.night ? "#05070d" : "#1e2228");
    s.line([0.2, v1, 13], [0.8, v1, 13], s.color("#f2b632"), 1.2);
  }
}

assetDefine("tunnel-portal-x", "props", "Tunnel entrance (along x)", { height: 20 }, (s) => tunnelPortalDraw(s, "x"));
assetDefine("tunnel-portal-y", "props", "Tunnel entrance (along y)", { height: 20 }, (s) => tunnelPortalDraw(s, "y"));

function bridgeRailDraw(s, axis, side) {
  const rail = s.color("#d9dde1");
  const post = s.color("#8f969e");
  const fixed = side === "back" ? 0.1 : 0.9;
  for (const along of [0.0, 0.5]) {
    const point = axis === "x" ? [along + 0.02, fixed] : [fixed, along + 0.02];
    s.line([...point, 6], [...point, 12], post, 1.6);
  }
  const from = axis === "x" ? [0, fixed] : [fixed, 0];
  const to = axis === "x" ? [1, fixed] : [fixed, 1];
  s.line([...from, 12], [...to, 12], rail, 1.6, { cap: "butt" });
  s.line([...from, 9], [...to, 9], rail, 0.9, { cap: "butt" });
}

assetDefine("bridge-rail-back-x", "props", "Bridge railing (back, x)", { height: 16 }, (s) => bridgeRailDraw(s, "x", "back"));
assetDefine("bridge-rail-front-x", "props", "Bridge railing (front, x)", { height: 16 }, (s) => bridgeRailDraw(s, "x", "front"));
assetDefine("bridge-rail-back-y", "props", "Bridge railing (back, y)", { height: 16 }, (s) => bridgeRailDraw(s, "y", "back"));
assetDefine("bridge-rail-front-y", "props", "Bridge railing (front, y)", { height: 16 }, (s) => bridgeRailDraw(s, "y", "front"));

// --- vehicles: four directions each (px = +x, nx = -x, py = +y, ny = -y) ---

const DIRECTIONS = { px: ["x", 1], nx: ["x", -1], py: ["y", 1], ny: ["y", -1] };

function vehicleDraw(s, direction, spec) {
  const [axis, sign] = DIRECTIONS[direction];
  const a0 = 0.5 - spec.length / 2;
  const a1 = 0.5 + spec.length / 2;
  const b0 = 0.5 - spec.width / 2;
  const b1 = 0.5 + spec.width / 2;
  const toBox = (aFrom, aTo, bFrom, bTo) => (axis === "x" ? [aFrom, bFrom, aTo, bTo] : [bFrom, aFrom, bTo, aTo]);
  s.groundShadow(...toBox(a0 - 0.02, a1 + 0.02, b0, b1), 0.04);
  s.box(...toBox(a0, a1, b0, b1), 1.5, spec.bodyHeight, spec.color);
  if (spec.stripe) {
    const z = spec.bodyHeight * 0.55;
    if (axis === "x") s.polygon([[a0, b1, z], [a1, b1, z], [a1, b1, z + 1.6], [a0, b1, z + 1.6]], s.color(spec.stripe));
    else s.polygon([[b1, a1, z], [b1, a0, z], [b1, a0, z + 1.6], [b1, a1, z + 1.6]], s.color(spec.stripe));
  }
  if (spec.cabin) {
    const [front, back] = spec.cabin;
    const cabinFrom = sign > 0 ? a0 + back : a0 + front;
    const cabinTo = sign > 0 ? a1 - front : a1 - back;
    const glass = s.night ? "#1c2b44" : "#2f4a66";
    s.box(...toBox(cabinFrom, cabinTo, b0 + 0.02, b1 - 0.02), spec.bodyHeight, spec.bodyHeight + spec.cabinHeight, spec.color, { left: glass, right: shade(glass, -0.15), top: spec.roof ?? spec.color });
  }
  if (spec.windowBand) {
    const [z0, z1] = spec.windowBand;
    const glass = s.night ? "#ffe3a0" : "#2f4a66";
    if (axis === "x") s.polygon([[a0 + 0.05, b1, z0], [a1 - 0.05, b1, z0], [a1 - 0.05, b1, z1], [a0 + 0.05, b1, z1]], glass);
    else s.polygon([[b1, a1 - 0.05, z0], [b1, a0 + 0.05, z0], [b1, a0 + 0.05, z1], [b1, a1 - 0.05, z1]], glass);
    if (axis === "x") s.polygon([[a1, b1 - 0.03, z0], [a1, b0 + 0.03, z0], [a1, b0 + 0.03, z1], [a1, b1 - 0.03, z1]], shade(glass, -0.1));
    else s.polygon([[b1 - 0.03, a1, z0], [b0 + 0.03, a1, z0], [b0 + 0.03, a1, z1], [b1 - 0.03, a1, z1]], shade(glass, -0.1));
  }
  if (spec.sign) {
    const mid = 0.5;
    s.box(...toBox(mid - 0.04, mid + 0.04, 0.46, 0.54), spec.bodyHeight + spec.cabinHeight, spec.bodyHeight + spec.cabinHeight + 2.5, spec.sign);
  }
  // lights on the visible end face: headlights when the front faces the viewer, tail lights otherwise
  const lightColor = sign > 0 ? (s.night ? "#fffbe0" : "#fff6c8") : "#e03131";
  const z0 = 3;
  const z1 = 5;
  if (axis === "x") {
    s.polygon([[a1, b1 - 0.02, z0], [a1, b1 - 0.07, z0], [a1, b1 - 0.07, z1], [a1, b1 - 0.02, z1]], lightColor);
    s.polygon([[a1, b0 + 0.07, z0], [a1, b0 + 0.02, z0], [a1, b0 + 0.02, z1], [a1, b0 + 0.07, z1]], lightColor);
  } else {
    s.polygon([[b0 + 0.02, a1, z0], [b0 + 0.07, a1, z0], [b0 + 0.07, a1, z1], [b0 + 0.02, a1, z1]], lightColor);
    s.polygon([[b1 - 0.07, a1, z0], [b1 - 0.02, a1, z0], [b1 - 0.02, a1, z1], [b1 - 0.07, a1, z1]], lightColor);
  }
}

const VEHICLES = {
  "car-red": { length: 0.5, width: 0.26, bodyHeight: 6, cabinHeight: 4.5, cabin: [0.16, 0.1], color: "#d64541" },
  "car-blue": { length: 0.5, width: 0.26, bodyHeight: 6, cabinHeight: 4.5, cabin: [0.16, 0.1], color: "#2e6fd0" },
  "car-white": { length: 0.5, width: 0.26, bodyHeight: 6, cabinHeight: 4.5, cabin: [0.16, 0.1], color: "#eceff1" },
  "car-green": { length: 0.5, width: 0.26, bodyHeight: 6, cabinHeight: 4.5, cabin: [0.16, 0.1], color: "#2f9e6a" },
  "car-taxi": { length: 0.5, width: 0.26, bodyHeight: 6, cabinHeight: 4.5, cabin: [0.16, 0.1], color: "#f5c518", sign: "#222222" },
  bus: { length: 0.86, width: 0.3, bodyHeight: 15, color: "#2d7dd2", stripe: "#f5f5f5", windowBand: [8, 12.5] },
  "van-courier": { length: 0.6, width: 0.3, bodyHeight: 12, cabinHeight: 0, color: "#f07c2a", stripe: "#ffffff", windowBand: [7, 10] },
};

for (const [vehicleName, spec] of Object.entries(VEHICLES)) {
  for (const direction of Object.keys(DIRECTIONS)) {
    const label = `${vehicleName.replace("-", " ")} (${direction})`;
    assetDefine(`${vehicleName}-${direction}`, "vehicles", label, { height: 24, pad: 8 }, (s) => vehicleDraw(s, direction, spec));
  }
}

// --- the courier: a rider on a delivery scooter, four directions ---

function courierDraw(s, direction) {
  const [axis, sign] = DIRECTIONS[direction];
  const toBox = (aFrom, aTo, bFrom, bTo) => (axis === "x" ? [aFrom, bFrom, aTo, bTo] : [bFrom, aFrom, bTo, aTo]);
  const at = (a, b) => (axis === "x" ? [a, b] : [b, a]);
  const front = sign > 0 ? 0.74 : 0.26;
  const rear = sign > 0 ? 0.26 : 0.74;
  const parts = [
    // [position along the scooter, draw function]; drawn far to near (ascending position)
    [front, () => {
      s.box(...toBox(Math.min(front, 0.5), Math.max(front, 0.5), 0.45, 0.55), 1.5, 5, "#2b2f36");
      s.line([...at(front - sign * 0.04, 0.5), 5], [...at(front - sign * 0.02, 0.5), 14], s.color("#3d434b"), 1.4);
      s.line([...at(front - sign * 0.02, 0.4), 14], [...at(front - sign * 0.02, 0.6), 14], s.color("#3d434b"), 1.4);
      s.ball(...at(front, 0.5), 6, 1.6, sign > 0 ? "#fff6c8" : "#e03131");
    }],
    [0.5, () => {
      s.box(...toBox(0.43, 0.57, 0.42, 0.58), 4, 8, "#24364f");
      s.box(...toBox(0.42, 0.58, 0.43, 0.57), 8, 18, "#f5c518", { top: "#ffd84d" });
      s.ball(...at(0.5, 0.5), 21.5, 4.2, s.color("#f1c7a0"));
      s.ball(...at(0.5, 0.5), 23, 4.4, s.color("#d63031"));
      s.ball(...at(0.5 - sign * 0.03, 0.5), 24.5, 1.7, s.color("#ff8a8a"));
    }],
    [rear, () => {
      s.box(...toBox(Math.min(rear, 0.42), Math.max(rear, 0.42), 0.38, 0.62), 5, 12, "#f07c2a", { top: "#ff9a4d" });
      const z = 8;
      if (axis === "x") s.polygon([[Math.min(rear, 0.42), 0.62, z], [Math.max(rear, 0.42), 0.62, z], [Math.max(rear, 0.42), 0.62, z + 1.6], [Math.min(rear, 0.42), 0.62, z + 1.6]], s.color("#ffffff"));
      else s.polygon([[0.62, Math.max(rear, 0.42), z], [0.62, Math.min(rear, 0.42), z], [0.62, Math.min(rear, 0.42), z + 1.6], [0.62, Math.max(rear, 0.42), z + 1.6]], s.color("#ffffff"));
    }],
  ];
  s.groundShadow(...toBox(0.22, 0.78, 0.4, 0.62), 0.04);
  s.disc(...at(0.3, 0.5), 0, 0.09, s.color("#1b1d21"));
  s.disc(...at(0.7, 0.5), 0, 0.09, s.color("#1b1d21"));
  for (const [, draw] of parts.sort((a, b) => a[0] - b[0])) draw();
}

for (const direction of Object.keys(DIRECTIONS)) {
  assetDefine(`courier-${direction}`, "courier", `Courier on a scooter (${direction})`, { height: 32, pad: 8 }, (s) => courierDraw(s, direction));
}

// --- hurdles the saboteur places ---

// a striped barrier standing across the road, with warning lamps and traffic cones;
// axis = the direction the barrier runs (it blocks traffic moving along the other axis)
function roadBlockDraw(s, axis) {
  const at = (a, b) => (axis === "x" ? [a, b] : [b, a]);
  const plane = (a0, a1, z0, z1, fill) => s.polygon([[...at(a0, 0.5), z0], [...at(a1, 0.5), z0], [...at(a1, 0.5), z1], [...at(a0, 0.5), z1]], fill, { stroke: s.color("#7a1d14"), strokeWidth: 0.3 });
  s.groundShadow(...(axis === "x" ? [0.04, 0.42, 0.96, 0.58] : [0.42, 0.04, 0.58, 0.96]), 0.04);
  for (const a of [0.1, 0.9]) {
    s.line([...at(a, 0.4), 0], [...at(a, 0.5), 11], s.color("#5b6168"), 1.3);
    s.line([...at(a, 0.6), 0], [...at(a, 0.5), 11], s.color("#5b6168"), 1.3);
  }
  const stripes = 7;
  for (let index = 0; index < stripes; index += 1) {
    const a0 = 0.04 + (index * 0.92) / stripes;
    const a1 = 0.04 + ((index + 1) * 0.92) / stripes;
    plane(a0, a1, 7, 12, s.color(index % 2 === 0 ? "#e8392c" : "#f7f7f7"));
  }
  plane(0.04, 0.96, 2.5, 4.5, s.color("#e8392c"));
  for (const a of [0.12, 0.88]) {
    s.ball(...at(a, 0.5), 14.5, 2, s.night ? "#ffd23f" : "#ffb300", { stroke: "#7a5200", strokeWidth: 0.5 });
    if (s.night) s.ball(...at(a, 0.5), 14.5, 4.5, "#ffd23f", { opacity: 0.35 });
  }
  for (const [a, b] of [[0.3, 0.2], [0.7, 0.82]]) {
    const [x, y] = s.point(...at(a, b), 0);
    s.ellipse(x, y, 4, 2, s.color("#2b2f36"));
    s.screenPolygon([[x - 3, y], [x + 3, y], [x, y - 9]], s.color("#ff7a1a"), { stroke: s.color("#a8480a"), strokeWidth: 0.4 });
    s.screenPolygon([[x - 1.9, y - 3.5], [x + 1.9, y - 3.5], [x + 1.3, y - 5.4], [x - 1.3, y - 5.4]], s.color("#ffffff"));
  }
}

assetDefine("roadblock-x", "hurdles", "Road block (barrier along x)", { height: 22 }, (s) => roadBlockDraw(s, "x"));
assetDefine("roadblock-y", "hurdles", "Road block (barrier along y)", { height: 22 }, (s) => roadBlockDraw(s, "y"));

// --- game markers ---

assetDefine("marker-start", "markers", "Courier start (depot flag)", { height: 60 }, (s) => {
  s.disc(0.5, 0.5, 0, 0.42, "#2ecc71", { opacity: 0.35 });
  s.disc(0.5, 0.5, 0, 0.3, "#2ecc71", { opacity: 0.45, stroke: "#ffffff", strokeWidth: 1.2 });
  s.box(0.36, 0.4, 0.56, 0.6, 0, 8, "#c98d4a", { top: "#e0a96a" });
  s.line([0.56, 0.56, 0], [0.56, 0.56, 50], "#f5f5f5", 1.6);
  const [x, y] = s.point(0.56, 0.56, 50);
  s.screenPolygon([[x, y], [x + 18, y + 5], [x, y + 11]], "#2ecc71", { stroke: "#1e8e4e", strokeWidth: 0.8 });
});

assetDefine("marker-delivery", "markers", "Delivery point (pin)", { height: 62 }, (s) => {
  s.disc(0.5, 0.5, 0, 0.42, "#e74c3c", { opacity: 0.3 });
  s.disc(0.5, 0.5, 0, 0.28, "#e74c3c", { opacity: 0.45, stroke: "#ffffff", strokeWidth: 1.2 });
  const [x, y] = s.point(0.5, 0.5, 0);
  s.parts.push(`<path d="M${x},${y - 4} C${x - 4},${y - 18} ${x - 12},${y - 26} ${x - 12},${y - 38} A12,12 0 1 1 ${x + 12},${y - 38} C${x + 12},${y - 26} ${x + 4},${y - 18} ${x},${y - 4} Z" fill="#e74c3c" stroke="#a5281b" stroke-width="1"/>`);
  s.ellipse(x, y - 38, 7.5, 7.5, "#ffffff");
  s.parts.push(`<path d="M${x - 4},${y - 40} l4,-2 l4,2 l0,5 l-4,2 l-4,-2 z" fill="#c98d4a" stroke="#8a5a2b" stroke-width="0.6"/><path d="M${x - 4},${y - 40} l4,2 l4,-2 M${x},${y - 38} l0,5" stroke="#8a5a2b" stroke-width="0.6" fill="none"/>`);
});

// ---------- write files ----------

rmSync(ASSET_DIR, { recursive: true, force: true });
const manifest = [];
for (const asset of assetList) {
  const entry = { name: asset.name, category: asset.category, label: asset.label };
  for (const mode of ["day", "night"]) {
    const sprite = new IsoSprite({ height: asset.height, pad: asset.pad, mode, seed: hashString(asset.name) });
    asset.draw(sprite);
    const relativePath = `${asset.category}/${asset.name}${mode === "night" ? "-night" : ""}.svg`;
    const filePath = join(ASSET_DIR, relativePath);
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, sprite.toSvg());
    entry[mode === "day" ? "file" : "nightFile"] = relativePath;
    entry.width = sprite.width;
    entry.height = sprite.height;
    entry.anchorX = sprite.originX;
    entry.anchorY = sprite.top + HALF_HEIGHT;
  }
  manifest.push(entry);
}

const manifestText =
  "// Generated by tools/build-assets.mjs. Do not edit by hand: change the script and run it again.\n" +
  `window.CityAssetManifest = ${JSON.stringify({ tileWidth: TILE_WIDTH, tileHeight: TILE_HEIGHT, assets: manifest }, null, 2)};\n`;
writeFileSync(join(ASSET_DIR, "asset-manifest.js"), manifestText);
console.log(`wrote ${manifest.length} assets (${manifest.length * 2} SVG files) to ${ASSET_DIR}`);
