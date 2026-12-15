// this file reads the compact rules grid the backend validates with (sent once inside GET /matches/{id}/map)
// the footprint code mirrors backend/service/MatchRulesEngine.php so the hover preview matches the server;
// the server still decides every placement

import type { CoordinateTilePoint } from "../types/CoordinateType";

export interface MatchRulesGrid {
  gridVersion: number;
  widthTiles: number;
  heightTiles: number;
  startTilePoint: CoordinateTilePoint;
  deliveryTilePoint: CoordinateTilePoint;
  costList: number[];
  costRows: string[];
  roadRows: string[];
  signalTileListById: Record<string, number[]>;
  signalIdByIndex: Record<string, string> | string[];
  featureTileListByKey: Record<string, number[]>;
  featureKeyByIndex: Record<string, string> | string[];
  intersectionIndexSet: Record<string, unknown> | unknown[];
  distanceToDelivery: number[];
}

// the subset of a hurdle's config needed to compute its footprint
export interface HurdleFootprintRule {
  target: string;
  footprintAlongTiles?: number;
}

const TILE_BLOCKED = ".";
const ROAD_CLASS_NONE_CODE = "-";
const WALKABLE_RUN_STEP_MAX = 6;

function lookup<T>(source: Record<string, T> | T[] | undefined, index: number): T | undefined {
  if (!source) {
    return undefined;
  }

  return (source as Record<string, T>)[String(index)];
}

export function rulesGridIsValid(value: unknown): value is MatchRulesGrid {
  if (!value || typeof value !== "object") {
    return false;
  }

  const grid = value as Partial<MatchRulesGrid>;

  return (
    typeof grid.widthTiles === "number" &&
    typeof grid.heightTiles === "number" &&
    Array.isArray(grid.costRows) &&
    Array.isArray(grid.roadRows) &&
    Array.isArray(grid.costList)
  );
}

export function gridIndex(grid: MatchRulesGrid, x: number, y: number): number {
  return y * grid.widthTiles + x;
}

export function gridPointFromIndex(grid: MatchRulesGrid, index: number): CoordinateTilePoint {
  return { x: index % grid.widthTiles, y: Math.floor(index / grid.widthTiles) };
}

export function gridInBounds(grid: MatchRulesGrid, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < grid.widthTiles && y < grid.heightTiles;
}

export function gridIsWalkable(grid: MatchRulesGrid, x: number, y: number): boolean {
  return gridInBounds(grid, x, y) && grid.costRows[y][x] !== TILE_BLOCKED;
}

export function gridTileCost(grid: MatchRulesGrid, x: number, y: number): number | null {
  if (!gridIsWalkable(grid, x, y)) {
    return null;
  }

  return grid.costList[grid.costRows[y].charCodeAt(x) - 65] ?? null;
}

export function gridRoadCode(grid: MatchRulesGrid, x: number, y: number): string {
  if (!gridInBounds(grid, x, y)) {
    return ROAD_CLASS_NONE_CODE;
  }

  return grid.roadRows[y][x] ?? ROAD_CLASS_NONE_CODE;
}

export function gridIsStartOrDelivery(grid: MatchRulesGrid, x: number, y: number): boolean {
  return (
    (grid.startTilePoint.x === x && grid.startTilePoint.y === y) ||
    (grid.deliveryTilePoint.x === x && grid.deliveryTilePoint.y === y)
  );
}

// remaining route cost to the delivery tile (tile costs, not tiles); null when unreachable
export function gridDistanceToDelivery(grid: MatchRulesGrid, point: CoordinateTilePoint): number | null {
  if (!gridInBounds(grid, point.x, point.y)) {
    return null;
  }

  const value = grid.distanceToDelivery[gridIndex(grid, point.x, point.y)];

  return typeof value === "number" && value >= 0 ? value / 100 : null;
}

function walkableRunLength(grid: MatchRulesGrid, x: number, y: number, stepX: number, stepY: number): number {
  let length = 1;

  for (const sign of [1, -1]) {
    for (let step = 1; step <= WALKABLE_RUN_STEP_MAX; step++) {
      if (!gridIsWalkable(grid, x + stepX * step * sign, y + stepY * step * sign)) {
        break;
      }

      length++;
    }
  }

  return length;
}

function withoutStartAndDelivery(grid: MatchRulesGrid, indexList: number[]): number[] {
  return indexList.filter((index) => {
    const point = gridPointFromIndex(grid, index);
    return !gridIsStartOrDelivery(grid, point.x, point.y);
  });
}

export function gridRoadFootprint(grid: MatchRulesGrid, x: number, y: number, alongTiles: number, widthMaxTiles: number): number[] {
  const roadIsHorizontal = walkableRunLength(grid, x, y, 1, 0) >= walkableRunLength(grid, x, y, 0, 1);
  const [alongX, alongY] = roadIsHorizontal ? [1, 0] : [0, 1];
  const [crossX, crossY] = roadIsHorizontal ? [0, 1] : [1, 0];
  const roadCode = gridRoadCode(grid, x, y);
  const crossOffsets = [0];
  let negative = 1;
  let positive = 1;
  let negativeOpen = true;
  let positiveOpen = true;

  while (crossOffsets.length < widthMaxTiles && (negativeOpen || positiveOpen)) {
    if (positiveOpen) {
      const px = x + crossX * positive;
      const py = y + crossY * positive;

      if (gridIsWalkable(grid, px, py) && gridRoadCode(grid, px, py) === roadCode) {
        crossOffsets.push(positive);
        positive++;
      } else {
        positiveOpen = false;
      }
    }

    if (crossOffsets.length >= widthMaxTiles) {
      break;
    }

    if (negativeOpen) {
      const nx = x - crossX * negative;
      const ny = y - crossY * negative;

      if (gridIsWalkable(grid, nx, ny) && gridRoadCode(grid, nx, ny) === roadCode) {
        crossOffsets.push(-negative);
        negative++;
      } else {
        negativeOpen = false;
      }
    }
  }

  const alongStart = -Math.floor((alongTiles - 1) / 2);
  const indexSet = new Set<number>();

  for (let along = alongStart; along < alongStart + alongTiles; along++) {
    for (const cross of crossOffsets) {
      const tileX = x + alongX * along + crossX * cross;
      const tileY = y + alongY * along + crossY * cross;

      if (gridIsWalkable(grid, tileX, tileY)) {
        indexSet.add(gridIndex(grid, tileX, tileY));
      }
    }
  }

  return Array.from(indexSet);
}

// tiles a hurdle would cover if placed at (x, y); empty when it cannot go there
export function gridHurdleFootprint(
  grid: MatchRulesGrid,
  rule: HurdleFootprintRule,
  x: number,
  y: number,
  roadWidthMaxTiles: number
): number[] {
  if (!gridIsWalkable(grid, x, y)) {
    return [];
  }

  const index = gridIndex(grid, x, y);

  if (rule.target === "signal") {
    const signalId = lookup(grid.signalIdByIndex, index);
    return signalId ? (grid.signalTileListById[signalId] ?? []).map(Number) : [];
  }

  if (rule.target === "feature") {
    const featureKey = lookup(grid.featureKeyByIndex, index);
    return featureKey ? withoutStartAndDelivery(grid, (grid.featureTileListByKey[featureKey] ?? []).map(Number)) : [];
  }

  if (rule.target === "intersection" && lookup(grid.intersectionIndexSet, index) === undefined) {
    return [];
  }

  return withoutStartAndDelivery(grid, gridRoadFootprint(grid, x, y, Math.max(1, rule.footprintAlongTiles ?? 1), roadWidthMaxTiles));
}
