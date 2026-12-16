// Types for the isometric city renderer, which runs as plain browser scripts from public/city
// (copied from courier-war-city-map by npm run city-sync). Only what the match screen uses.

export interface CityMapData {
  seed: number;
  width: number;
  height: number;
  plan: string;
  label: string;
  downtown: [number, number];
  routeLength: number;
  rows: string[];
  zones: { id: string; row: number; column: number; startX: number; startY: number; endX: number; endY: number }[];
  start: [number, number];
  delivery: [number, number];
  signals: [number, number, string][];
  tunnelEntrances: [number, number][];
  bridgeEntrances: [number, number][];
  shortcutEntrances: [number, number][];
}

export interface CityModel {
  width: number;
  height: number;
  start: { x: number; y: number };
  delivery: { x: number; y: number };
  index(x: number, y: number): number;
  inside(x: number, y: number): boolean;
  isSurface(x: number, y: number): boolean;
  roadShape(x: number, y: number): string;
}

export interface CityVehicle {
  x: number;
  y: number;
  hx: number;
  hy: number;
  speed: number;
}

// a hurdle in the renderer's shape: type, its tiles (y * width + x) and how a barrier stands
export interface CityHurdle {
  id: string;
  type: "roadblock" | "jam" | "red" | "barrier" | "gate";
  tiles: number[];
  ends?: number[];
  axis: "x" | "y";
}

// what the renderer reads from "the courier"
export interface CityCourierView {
  auto: boolean;
  dir: [number, number];
  queued: [number, number] | null;
  next: [number, number] | null;
  vehicle: CityVehicle;
  placement(): { x: number; y: number; sprite: string; speed: number } | null;
  exits(): { name: string; glyph: string; x: number; y: number; dx: number; dy: number }[];
}

// what the renderer reads from "the session"
export interface CitySessionView {
  hurdles: CityHurdle[];
  trail: [number, number][];
  revealRoute: [number, number][] | null;
  stunFor: number;
  explored: Uint8Array;
  revealLog: number[];
  active(abilityId: string): boolean;
}

export interface CityTraffic {
  courierAt: CityVehicle | null;
  hurdlesSet(blockedTiles: Set<number>, redSignals: Set<string>): void;
  update(dt: number, time: number): void;
}

export interface CityRendererOptions {
  night: boolean;
  traffic: boolean;
  features: boolean;
  grid: boolean;
  follow: boolean;
  play: boolean;
  followCamera: boolean;
  courierTag: string;
}

export interface CityRenderer {
  options: CityRendererOptions;
  camera: { x: number; y: number; zoom: number };
  cameraSnap: boolean;
  placementPreview: { tiles: number[]; ok: boolean } | null;
  hover: { x: number; y: number } | null;
  mapSet(model: CityModel, decorator: unknown, traffic: CityTraffic, courier: CityCourierView, session: CitySessionView): void;
  frame(time: number): void;
  minimapDraw(target: HTMLCanvasElement): void;
  minimapToWorld(mx: number, my: number): [number, number];
  resize(): void;
  fit(): void;
  zoomAt(factor: number, screenX: number, screenY: number): void;
  panBy(dx: number, dy: number): void;
  centreOnTile(x: number, y: number, zoom?: number): void;
  tileAt(screenX: number, screenY: number): { x: number; y: number } | null;
}

export interface CitySpriteLibrary {
  load(onProgress: (done: number, total: number) => void): Promise<void>;
}

export interface CityRuntime {
  CityMapModel: new (data: CityMapData) => CityModel;
  CityDecorator: new (model: CityModel) => { build(): unknown };
  TrafficSimulation: (new (model: CityModel) => CityTraffic) & { directionName(hx: number, hy: number): string };
  SpriteLibrary: new (manifest: unknown, baseUrl: string) => CitySpriteLibrary;
  CityRenderer: new (canvas: HTMLCanvasElement, sprites: CitySpriteLibrary) => CityRenderer;
}
