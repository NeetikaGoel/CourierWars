// Turns the backend map payload into the compact city data the renderer reads: one character per
// tile (A avenue, D district road, L local road, = bridge, T tunnel, U tunnel under a building,
// S shortcut, ~ water, p park, # building, . land), plus zones, signals and entrances.
// Mirrors courier-war-city-map/tools/export-maps.php.
import type { BackendCityMapPayload, BackendCityTilePayload } from "../v7/types/BackendCityMapPayloadType";
import type { CityMapData } from "./CityRuntimeType";

const PLAN_LABEL_BY_ID: Record<string, string> = {
  grid: "Grid city",
  "central-park": "Central park",
  lake: "Lake city",
  ring: "Ring road",
  river: "River city",
};

export function cityTileCodeGet(tile: BackendCityTilePayload): string {
  switch (tile.pathKind) {
    case "bridge":
      return "=";
    case "tunnel":
      return tile.terrainType === "building" ? "U" : "T";
    case "shortcut":
      return "S";
    case "road":
      return tile.roadClass === "avenueRoad" ? "A" : tile.roadClass === "districtRoad" ? "D" : "L";
  }

  switch (tile.terrainType) {
    case "water":
      return "~";
    case "park":
      return "p";
    case "building":
      return "#";
    default:
      return ".";
  }
}

export function cityMapDataCreate(payload: BackendCityMapPayload): CityMapData {
  const rows: string[] = [];
  const tunnelEntrances: [number, number][] = [];
  const bridgeEntrances: [number, number][] = [];
  const shortcutEntrances: [number, number][] = [];

  payload.tileRows.forEach((tileRow, y) => {
    let row = "";

    tileRow.forEach((tile, x) => {
      row += cityTileCodeGet(tile);

      if (tile.tunnelEntrance) tunnelEntrances.push([x, y]);
      if (tile.bridgeEntrance) bridgeEntrances.push([x, y]);
      if (tile.shortcutEntrance) shortcutEntrances.push([x, y]);
    });

    rows.push(row);
  });

  const plan = payload.cityPlan?.plan ?? "grid";
  const downtown = payload.cityPlan?.downtown ?? { x: Math.floor(payload.widthTiles / 2), y: Math.floor(payload.heightTiles / 2) };

  return {
    seed: payload.mapSeed,
    width: payload.widthTiles,
    height: payload.heightTiles,
    plan,
    label: payload.cityPlan?.label ?? PLAN_LABEL_BY_ID[plan] ?? "City",
    downtown: [downtown.x, downtown.y],
    routeLength: payload.cityPlan?.routeLength ?? 0,
    rows,
    zones: payload.zoneList.map((zone) => ({
      id: zone.id ?? zone.zoneId ?? `${zone.rowIndex}-${zone.columnIndex}`,
      row: zone.rowIndex,
      column: zone.columnIndex,
      startX: zone.startX,
      startY: zone.startY,
      endX: zone.endX,
      endY: zone.endY,
    })),
    start: [payload.startTilePoint.x, payload.startTilePoint.y],
    delivery: [payload.deliveryTilePoint.x, payload.deliveryTilePoint.y],
    // the server keys red lights by signal id, so the renderer's signals use the same ids
    signals: payload.trafficSignalList.map((signal) => [signal.tilePoint.x, signal.tilePoint.y, String(signal.id)]),
    tunnelEntrances,
    bridgeEntrances,
    shortcutEntrances,
  };
}
