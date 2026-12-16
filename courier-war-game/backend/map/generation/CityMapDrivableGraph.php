<?php

declare(strict_types=1);

require_once __DIR__ . '/../type/CityTileValue.php';
require_once __DIR__ . '/CityMapRoadNetworkGenerator.php';
// The courier rides only where a vehicle can drive: roads and bridges, plus a short tunnel or
// shortcut run that crosses a road. This class finds those tiles, joins road pieces the city plan
// cut off, measures driving distance and switches every other tile to not walkable.
class CityMapDrivableGraph
{
    private const CROSSING_RUN_MAX = 6;
    private const BLOCKED_MOVEMENT_COST = 999999;

    // Tiles a vehicle can drive on: roads and bridges, plus a short tunnel or shortcut run with
    // road at both ends (it crosses that road, and the viewer paints it as road). Tunnels under
    // buildings and alleys through blocks are not drivable. Keyed by y * width + x.
    public static function drivableGrid(array $cityMapGenerated): array
    {
        $width = $cityMapGenerated['widthTiles'];
        $height = $cityMapGenerated['heightTiles'];
        $base = [];
        $crossing = [];
        for ($y = 0; $y < $height; $y++) {
            for ($x = 0; $x < $width; $x++) {
                $tile = $cityMapGenerated['tileRows'][$y][$x];
                $kind = $tile['pathKind'];
                $key = $y * $width + $x;
                $base[$key] = $kind === CityTileValue::PATH_KIND_ROAD || $kind === CityTileValue::PATH_KIND_BRIDGE;
                $crossing[$key] = !$base[$key] && ($kind === CityTileValue::PATH_KIND_SHORTCUT
                    || ($kind === CityTileValue::PATH_KIND_TUNNEL && $tile['terrainType'] !== CityTileValue::TERRAIN_BUILDING));
            }
        }
        $drivable = $base;
        $at = static fn (array $grid, int $x, int $y): bool => $x >= 0 && $y >= 0 && $x < $width && $y < $height && $grid[$y * $width + $x];
        foreach ([[1, 0], [0, 1]] as [$dx, $dy]) {
            for ($y = 0; $y < $height; $y++) {
                for ($x = 0; $x < $width; $x++) {
                    if (!$crossing[$y * $width + $x] || $at($crossing, $x - $dx, $y - $dy)) {
                        continue;
                    }
                    $length = 0;
                    while ($at($crossing, $x + $dx * $length, $y + $dy * $length)) {
                        $length++;
                    }
                    if ($length > self::CROSSING_RUN_MAX || !$at($base, $x - $dx, $y - $dy) || !$at($base, $x + $dx * $length, $y + $dy * $length)) {
                        continue;
                    }
                    for ($step = 0; $step < $length; $step++) {
                        $drivable[($y + $dy * $step) * $width + $x + $dx * $step] = true;
                    }
                }
            }
        }
        return $drivable;
    }

    // driving distance in tiles from one tile to every drivable tile it can reach
    public static function drivingDistanceMap(array $cityMapGenerated, array $from): array
    {
        $width = $cityMapGenerated['widthTiles'];
        $height = $cityMapGenerated['heightTiles'];
        $drivable = self::drivableGrid($cityMapGenerated);
        $distance = [$from['y'] * $width + $from['x'] => 0];
        $queue = new SplQueue();
        $queue->enqueue([$from['x'], $from['y']]);
        while (!$queue->isEmpty()) {
            [$x, $y] = $queue->dequeue();
            $here = $distance[$y * $width + $x];
            foreach ([[1, 0], [-1, 0], [0, 1], [0, -1]] as [$dx, $dy]) {
                $nx = $x + $dx;
                $ny = $y + $dy;
                if ($nx < 0 || $ny < 0 || $nx >= $width || $ny >= $height) {
                    continue;
                }
                $key = $ny * $width + $nx;
                if (isset($distance[$key]) || !$drivable[$key]) {
                    continue;
                }
                $distance[$key] = $here + 1;
                $queue->enqueue([$nx, $ny]);
            }
        }
        return $distance;
    }

    // joins every drivable piece to the largest one with a local road across building or open land
    public static function connect(array &$cityMapGenerated, CityMapRoadNetworkGenerator $roads): int
    {
        $width = $cityMapGenerated['widthTiles'];
        $height = $cityMapGenerated['heightTiles'];
        $joined = 0;
        for ($round = 0; $round < 80; $round++) {
            $drivable = self::drivableGrid($cityMapGenerated);
            $component = [];
            $sizes = [];
            $label = 0;
            for ($y = 0; $y < $height; $y++) {
                for ($x = 0; $x < $width; $x++) {
                    $key = $y * $width + $x;
                    if (isset($component[$key]) || !$drivable[$key]) {
                        continue;
                    }
                    $sizes[$label] = 0;
                    $stack = [[$x, $y]];
                    $component[$key] = $label;
                    while ($stack !== []) {
                        [$cx, $cy] = array_pop($stack);
                        $sizes[$label]++;
                        foreach ([[1, 0], [-1, 0], [0, 1], [0, -1]] as [$dx, $dy]) {
                            $nx = $cx + $dx;
                            $ny = $cy + $dy;
                            if ($nx < 0 || $ny < 0 || $nx >= $width || $ny >= $height) {
                                continue;
                            }
                            $next = $ny * $width + $nx;
                            if (!isset($component[$next]) && $drivable[$next]) {
                                $component[$next] = $label;
                                $stack[] = [$nx, $ny];
                            }
                        }
                    }
                    $label++;
                }
            }
            if ($label <= 1) {
                return $joined;
            }
            arsort($sizes);
            $main = array_key_first($sizes);
            $island = array_key_last($sizes);

            // breadth-first from the island across building or land tiles until the main network
            $previous = [];
            $queue = new SplQueue();
            foreach ($component as $key => $owner) {
                if ($owner === $island) {
                    $previous[$key] = -1;
                    $queue->enqueue($key);
                }
            }
            $reached = null;
            while (!$queue->isEmpty() && $reached === null) {
                $key = $queue->dequeue();
                $x = $key % $width;
                $y = intdiv($key, $width);
                foreach ([[1, 0], [-1, 0], [0, 1], [0, -1]] as [$dx, $dy]) {
                    $nx = $x + $dx;
                    $ny = $y + $dy;
                    if ($nx < 1 || $ny < 1 || $nx >= $width - 1 || $ny >= $height - 1) {
                        continue;
                    }
                    $next = $ny * $width + $nx;
                    if (isset($previous[$next])) {
                        continue;
                    }
                    if (($component[$next] ?? null) === $main) {
                        $previous[$next] = $key;
                        $reached = $next;
                        break;
                    }
                    $tile = $cityMapGenerated['tileRows'][$ny][$nx];
                    $terrain = $tile['terrainType'];
                    if ($drivable[$next] || $tile['pathKind'] !== CityTileValue::PATH_KIND_NONE
                        || $terrain === CityTileValue::TERRAIN_WATER || $terrain === CityTileValue::TERRAIN_PARK) {
                        continue;
                    }
                    $previous[$next] = $key;
                    $queue->enqueue($next);
                }
            }
            if ($reached === null) {
                // enclosed by water or parks: turn the island back into buildings
                foreach ($component as $key => $owner) {
                    if ($owner === $island) {
                        $tile = &$cityMapGenerated['tileRows'][intdiv($key, $width)][$key % $width];
                        if ($tile['pathKind'] === CityTileValue::PATH_KIND_ROAD) {
                            $tile['terrainType'] = CityTileValue::TERRAIN_BUILDING;
                            $tile['roadClass'] = CityTileValue::ROAD_CLASS_NONE;
                            $tile['pathKind'] = CityTileValue::PATH_KIND_NONE;
                            $tile['walkable'] = false;
                        }
                        unset($tile);
                    }
                }
                continue;
            }
            for ($key = $previous[$reached]; $key !== -1 && ($component[$key] ?? null) !== $island; $key = $previous[$key]) {
                $roads->cityMapRoadTileSet($cityMapGenerated, ['x' => $key % $width, 'y' => intdiv($key, $width)], CityTileValue::ROAD_CLASS_LOCAL_ROAD, 'connector-' . $joined);
            }
            $joined++;
        }
        return $joined;
    }

    // tunnels under buildings, alleys through blocks and park paths stop being walkable, so the
    // courier never rides through a building; returns how many tiles were switched off
    public static function walkableRestrict(array &$cityMapGenerated): int
    {
        $drivable = self::drivableGrid($cityMapGenerated);
        $width = $cityMapGenerated['widthTiles'];
        $count = 0;
        foreach ($cityMapGenerated['tileRows'] as $y => $tileRow) {
            foreach ($tileRow as $x => $tile) {
                if (($tile['walkable'] ?? false) && !($drivable[$y * $width + $x] ?? false)) {
                    $cityMapGenerated['tileRows'][$y][$x]['walkable'] = false;
                    $cityMapGenerated['tileRows'][$y][$x]['baseMovementCost'] = self::BLOCKED_MOVEMENT_COST;
                    $count++;
                }
            }
        }
        return $count;
    }
}
