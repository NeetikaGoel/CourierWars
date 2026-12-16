<?php

declare(strict_types=1);

// Preview map generator: the game's own generator pipeline with a different city plan per map.
//
// It reuses the backend classes unchanged (zones, district and local roads, parks, lakes, bridges,
// tunnels, shortcuts, intersections, traffic signals, hurdle candidates and the validator) and
// replaces three steps:
//   1. avenues follow one of five plans instead of the fixed 3 x 3 grid, so the middle of the
//      city differs between maps (grid, central park, lake, ring road, river);
//   2. a connectivity pass joins any road piece the plan cut off back to the main network, so
//      every road and bridge can be reached by driving (never through a tunnel or an alley);
//   3. start and delivery sit near opposite ends, with the delivery chosen as the valid road
//      tile with the longest driving distance from the start.
// Every map must pass the backend's CityMapValidator, exactly as the game requires.
//
// The game itself still uses CityMapGenerationBuilder; nothing in courier-war-game changes.

$backend = __DIR__ . '/../../courier-war-game/backend';
require_once $backend . '/map/generation/CityMapGenerationBuilder.php';

final class PreviewCityPlan
{
    public const GRID = 'grid';
    public const CENTRAL_PARK = 'central-park';
    public const LAKE = 'lake';
    public const RING = 'ring';
    public const RIVER = 'river';

    public const LABELS = [
        self::GRID => 'Grid city',
        self::CENTRAL_PARK => 'Central park',
        self::LAKE => 'Lake city',
        self::RING => 'Ring road',
        self::RIVER => 'River city',
    ];

    public static function fromSeed(int $seed): string
    {
        $planList = array_keys(self::LABELS);
        return $planList[abs($seed) % count($planList)];
    }
}

// avenues by plan; district and local roads come from the backend generator
final class PreviewRoadNetworkGenerator extends CityMapRoadNetworkGenerator
{
    private string $_plan;
    private array $_landmark = [];

    public function __construct(string $plan)
    {
        $this->_plan = $plan;
    }

    public function landmarkGet(): array
    {
        return $this->_landmark;
    }

    public function cityMapRoadNetworkGenerate(array &$cityMapGenerated, RandomSeededGenerator $randomSeededGenerator): void
    {
        $this->planAvenuesDraw($cityMapGenerated, $randomSeededGenerator);
        $this->cityMapDistrictRoadsDraw($cityMapGenerated, $randomSeededGenerator);
        $this->cityMapLocalRoadsDraw($cityMapGenerated, $randomSeededGenerator);
    }

    private function avenueVertical(array &$cityMapGenerated, int $tileX, int $fromY, int $toY, string $id): void
    {
        $this->cityMapRoadLineDraw($cityMapGenerated, ['x' => $tileX, 'y' => $fromY], ['x' => $tileX, 'y' => $toY], CityTileValue::ROAD_CLASS_AVENUE_ROAD, MapGenerationConfig::AVENUE_ROAD_WIDTH_TILES, $id);
    }

    private function avenueHorizontal(array &$cityMapGenerated, int $tileY, int $fromX, int $toX, string $id): void
    {
        $this->cityMapRoadLineDraw($cityMapGenerated, ['x' => $fromX, 'y' => $tileY], ['x' => $toX, 'y' => $tileY], CityTileValue::ROAD_CLASS_AVENUE_ROAD, MapGenerationConfig::AVENUE_ROAD_WIDTH_TILES, $id);
    }

    private function planAvenuesDraw(array &$cityMapGenerated, RandomSeededGenerator $random): void
    {
        $border = MapGenerationConfig::SAFE_BORDER_TILES;
        $maxX = $cityMapGenerated['widthTiles'] - $border - 1;
        $maxY = $cityMapGenerated['heightTiles'] - $border - 1;
        $centreX = intdiv($cityMapGenerated['widthTiles'], 2);
        $centreY = intdiv($cityMapGenerated['heightTiles'], 2);

        switch ($this->_plan) {
            case PreviewCityPlan::GRID:
                // three avenues each way, shifted far enough that the central crossing moves
                $columns = [24 + $random->numberIntegerGet(-6, 4), 48 + $random->numberIntegerGet(-8, 8), 72 + $random->numberIntegerGet(-4, 6)];
                $rows = [24 + $random->numberIntegerGet(-6, 4), 48 + $random->numberIntegerGet(-8, 8), 72 + $random->numberIntegerGet(-4, 6)];
                foreach ($columns as $index => $tileX) {
                    $this->avenueVertical($cityMapGenerated, $tileX, $border, $maxY, 'avenue-vertical-' . $index);
                }
                foreach ($rows as $index => $tileY) {
                    $this->avenueHorizontal($cityMapGenerated, $tileY, $border, $maxX, 'avenue-horizontal-' . $index);
                }
                $this->_landmark = ['kind' => 'none', 'downtown' => [$columns[1], $rows[1]]];
                break;

            case PreviewCityPlan::CENTRAL_PARK:
                $left = 28 + $random->numberIntegerGet(-3, 3);
                $right = 68 + $random->numberIntegerGet(-3, 3);
                $top = 28 + $random->numberIntegerGet(-3, 3);
                $bottom = 68 + $random->numberIntegerGet(-3, 3);
                $this->avenueVertical($cityMapGenerated, $left, $border, $maxY, 'avenue-west');
                $this->avenueVertical($cityMapGenerated, $right, $border, $maxY, 'avenue-east');
                $this->avenueHorizontal($cityMapGenerated, $top, $border, $maxX, 'avenue-north');
                $this->avenueHorizontal($cityMapGenerated, $bottom, $border, $maxX, 'avenue-south');
                $width = $random->numberIntegerGet(18, 22);
                $height = $random->numberIntegerGet(14, 18);
                $parkX = intdiv($left + $right, 2) - intdiv($width, 2);
                $parkY = intdiv($top + $bottom, 2) - intdiv($height, 2);
                $this->_landmark = [
                    'kind' => 'park',
                    'tileArea' => ['startX' => $parkX, 'startY' => $parkY, 'widthTiles' => $width, 'heightTiles' => $height],
                    'downtown' => [intdiv($left + $right, 2), intdiv($top + $bottom, 2)],
                ];
                break;

            case PreviewCityPlan::LAKE:
                $west = 20 + $random->numberIntegerGet(-3, 3);
                $east = 76 + $random->numberIntegerGet(-3, 3);
                $north = 20 + $random->numberIntegerGet(-3, 3);
                $south = 76 + $random->numberIntegerGet(-3, 3);
                $this->avenueVertical($cityMapGenerated, $west, $border, $maxY, 'avenue-west');
                $this->avenueVertical($cityMapGenerated, $east, $border, $maxY, 'avenue-east');
                $this->avenueHorizontal($cityMapGenerated, $north, $border, $maxX, 'avenue-north');
                $this->avenueHorizontal($cityMapGenerated, $south, $border, $maxX, 'avenue-south');
                $width = $random->numberIntegerGet(20, 26);
                $height = $random->numberIntegerGet(12, 16);
                $lakeX = $centreX - intdiv($width, 2) + $random->numberIntegerGet(-4, 4);
                $lakeY = $centreY - intdiv($height, 2) + $random->numberIntegerGet(-4, 4);
                // the bridges follow these two crossing roads through the lake's middle
                $this->avenueVertical($cityMapGenerated, $lakeX + intdiv($width, 2), $north, $south, 'avenue-lake-north-south');
                $this->avenueHorizontal($cityMapGenerated, $lakeY + intdiv($height, 2), $west, $east, 'avenue-lake-east-west');
                $this->_landmark = [
                    'kind' => 'lake',
                    'tileArea' => ['startX' => $lakeX, 'startY' => $lakeY, 'widthTiles' => $width, 'heightTiles' => $height],
                    'downtown' => [$lakeX + intdiv($width, 2), $lakeY - 10],
                ];
                break;

            case PreviewCityPlan::RING:
                $left = 30 + $random->numberIntegerGet(-3, 3);
                $right = 66 + $random->numberIntegerGet(-3, 3);
                $top = 30 + $random->numberIntegerGet(-3, 3);
                $bottom = 66 + $random->numberIntegerGet(-3, 3);
                $this->avenueHorizontal($cityMapGenerated, $top, $left, $right, 'ring-north');
                $this->avenueHorizontal($cityMapGenerated, $bottom, $left, $right, 'ring-south');
                $this->avenueVertical($cityMapGenerated, $left, $top, $bottom, 'ring-west');
                $this->avenueVertical($cityMapGenerated, $right, $top, $bottom, 'ring-east');
                // spokes from the ring to the edges, offset so none runs through the centre
                $this->avenueVertical($cityMapGenerated, $left + 6 + $random->numberIntegerGet(0, 8), $border, $top, 'spoke-north');
                $this->avenueVertical($cityMapGenerated, $right - 6 - $random->numberIntegerGet(0, 8), $bottom, $maxY, 'spoke-south');
                $this->avenueHorizontal($cityMapGenerated, $bottom - 6 - $random->numberIntegerGet(0, 8), $border, $left, 'spoke-west');
                $this->avenueHorizontal($cityMapGenerated, $top + 6 + $random->numberIntegerGet(0, 8), $right, $maxX, 'spoke-east');
                $this->avenueVertical($cityMapGenerated, 12 + $random->numberIntegerGet(-3, 3), $border, $maxY, 'outer-west');
                $this->avenueHorizontal($cityMapGenerated, 84 + $random->numberIntegerGet(-3, 3), $border, $maxX, 'outer-south');
                $this->_landmark = ['kind' => 'none', 'downtown' => [intdiv($left + $right, 2), intdiv($top + $bottom, 2)]];
                break;

            case PreviewCityPlan::RIVER:
            default:
                $riverTop = 44 + $random->numberIntegerGet(-8, 8);
                $riverHeight = $random->numberIntegerGet(5, 6);
                $columns = [18 + $random->numberIntegerGet(-4, 4), 48 + $random->numberIntegerGet(-6, 6), 78 + $random->numberIntegerGet(-4, 4)];
                foreach ($columns as $index => $tileX) {
                    $this->avenueVertical($cityMapGenerated, $tileX, $border, $maxY, 'avenue-vertical-' . $index);
                }
                $this->avenueHorizontal($cityMapGenerated, $riverTop - 14 + $random->numberIntegerGet(-3, 3), $border, $maxX, 'avenue-north-bank');
                $this->avenueHorizontal($cityMapGenerated, $riverTop + $riverHeight + 14 + $random->numberIntegerGet(-3, 3), $border, $maxX, 'avenue-south-bank');
                $this->_landmark = [
                    'kind' => 'river',
                    'tileArea' => ['startX' => 0, 'startY' => $riverTop, 'widthTiles' => $cityMapGenerated['widthTiles'], 'heightTiles' => $riverHeight],
                    'bridgeColumns' => $columns,
                    'downtown' => [$columns[1], $riverTop - 12],
                ];
                break;
        }
    }
}

// start and delivery near opposite ends, as far apart by walking distance as the roads allow
final class PreviewStartDeliveryPlanner extends CityMapStartDeliveryPlanner
{
    private const SEARCH_RADIUS = 16;
    private array $_startTarget;
    private array $_deliveryTarget;
    private array $_drivable = [];

    public function __construct(array $startTarget, array $deliveryTarget)
    {
        $this->_startTarget = $startTarget;
        $this->_deliveryTarget = $deliveryTarget;
    }

    public function cityMapStartDeliveryPlace(array &$cityMapGenerated): void
    {
        $this->_drivable = PreviewMapGraph::drivableGrid($cityMapGenerated);
        $startList = $this->candidateListGet($cityMapGenerated, $this->_startTarget);
        $deliveryList = $this->candidateListGet($cityMapGenerated, $this->_deliveryTarget);
        if ($startList === [] || $deliveryList === []) {
            throw new RuntimeException('no valid start or delivery tile near the plan targets');
        }

        $start = $startList[0];
        $delivery = $this->farthestGet($cityMapGenerated, $start, $deliveryList);
        if ($delivery === null) {
            throw new RuntimeException('delivery area is not reachable from the start area');
        }
        $start = $this->farthestGet($cityMapGenerated, $delivery, $startList) ?? $start;

        $this->cityMapStartTileSet($cityMapGenerated, $start);
        $this->cityMapDeliveryTileSet($cityMapGenerated, $delivery);
        $cityMapGenerated['startTilePoint'] = $start;
        $cityMapGenerated['deliveryTilePoint'] = $delivery;
    }

    // valid road tiles near a target, nearest first
    private function candidateListGet(array $cityMapGenerated, array $target): array
    {
        $list = [];
        for ($y = $target['y'] - self::SEARCH_RADIUS; $y <= $target['y'] + self::SEARCH_RADIUS; $y++) {
            for ($x = $target['x'] - self::SEARCH_RADIUS; $x <= $target['x'] + self::SEARCH_RADIUS; $x++) {
                if ($x < 0 || $y < 0 || $x >= $cityMapGenerated['widthTiles'] || $y >= $cityMapGenerated['heightTiles']) {
                    continue;
                }
                $tile = $cityMapGenerated['tileRows'][$y][$x];
                if (!$tile['walkable'] || $tile['pathKind'] !== CityTileValue::PATH_KIND_ROAD || $tile['trafficSignalId'] !== null
                    || $tile['tunnelEntrance'] || $tile['shortcutEntrance'] || $tile['bridgeEntrance']
                    || !$this->straightRunHas($cityMapGenerated, $x, $y)) {
                    continue;
                }
                $list[] = ['x' => $x, 'y' => $y, 'distance' => abs($x - $target['x']) + abs($y - $target['y'])];
            }
        }
        usort($list, static fn (array $a, array $b): int => $a['distance'] <=> $b['distance']);
        return array_map(static fn (array $point): array => ['x' => $point['x'], 'y' => $point['y']], $list);
    }

    // on a straight stretch of road (5 drivable tiles in a row through it), not a stub or a corner
    private function straightRunHas(array $cityMapGenerated, int $x, int $y): bool
    {
        $width = $cityMapGenerated['widthTiles'];
        foreach ([[1, 0], [0, 1]] as [$dx, $dy]) {
            $run = 1;
            foreach ([1, -1] as $sign) {
                for ($step = 1; $step < 5; $step++) {
                    $nx = $x + $dx * $step * $sign;
                    $ny = $y + $dy * $step * $sign;
                    if ($nx < 0 || $ny < 0 || $nx >= $width || $ny >= $cityMapGenerated['heightTiles'] || !$this->_drivable[$ny * $width + $nx]) {
                        break;
                    }
                    $run++;
                }
            }
            if ($run >= 5) {
                return true;
            }
        }
        return false;
    }

    private function farthestGet(array $cityMapGenerated, array $from, array $candidateList): ?array
    {
        $distance = PreviewMapGraph::drivingDistanceMap($cityMapGenerated, $from);
        $best = null;
        $bestDistance = -1;
        foreach ($candidateList as $point) {
            $key = $point['y'] * $cityMapGenerated['widthTiles'] + $point['x'];
            if (isset($distance[$key]) && $distance[$key] > $bestDistance) {
                $best = $point;
                $bestDistance = $distance[$key];
            }
        }
        return $best;
    }
}

final class PreviewMapGraph
{
    private const CROSSING_RUN_MAX = 6;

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
}

final class PreviewCityMapBuilder
{
    // start and delivery targets per plan: opposite corners or opposite edges, a different pair each
    private const TARGETS = [
        PreviewCityPlan::GRID => [[6, 89], [89, 6]],
        PreviewCityPlan::CENTRAL_PARK => [[6, 6], [89, 89]],
        PreviewCityPlan::LAKE => [[89, 6], [6, 89]],
        PreviewCityPlan::RING => [[89, 89], [6, 6]],
        PreviewCityPlan::RIVER => [[6, 18], [89, 80]],
    ];

    public function cityMapGenerate(int $seed, string $plan): array
    {
        $validator = new CityMapValidator();
        $latest = null;
        for ($attempt = 0; $attempt < MapGenerationConfig::GENERATION_RETRY_COUNT_MAX; $attempt++) {
            $attemptSeed = $seed + $attempt * MapGenerationConfig::GENERATION_RETRY_SEED_OFFSET;
            try {
                $map = $this->attemptCreate($attemptSeed, $plan, $attempt + 1);
            } catch (RuntimeException $exception) {
                $latest = $exception->getMessage();
                continue;
            }
            $validation = $validator->cityMapValidate($map);
            $map['validation'] = $validation;
            if ($validation['valid'] === true) {
                return $map;
            }
            $latest = json_encode($validation['errorList']);
        }
        throw new RuntimeException("preview map $seed ($plan) failed validation: $latest");
    }

    private function attemptCreate(int $seed, string $plan, int $attemptCount): array
    {
        $random = new RandomSeededGenerator($seed);
        $map = (new CityMapEmptyFactory())->cityMapEmptyCreate($seed);
        $map['metadata']['attemptCount'] = $attemptCount;

        $zoneBuilder = new CityMapZoneBuilder();
        $zoneBuilder->cityTileZoneIdAssign($map, $zoneBuilder->cityZoneListBuild());

        $roads = new PreviewRoadNetworkGenerator($plan);
        $roads->cityMapRoadNetworkGenerate($map, $random);
        $landmark = $roads->landmarkGet();

        $areas = new CityMapAreaGenerator();
        $bridges = new CityMapBridgeGenerator();
        $landmarkLakes = [];
        if (($landmark['kind'] ?? '') === 'park') {
            $area = ['id' => 'park-central', 'kind' => CityMapAreaGenerator::AREA_KIND_PARK, 'tileArea' => $landmark['tileArea']];
            $areas->cityMapParkAreaPlace($map, $area);
            $areas->cityMapAreaRingRoadAdd($map, $area);
        } elseif (($landmark['kind'] ?? '') === 'lake') {
            $area = ['id' => 'lake-central', 'kind' => CityMapAreaGenerator::AREA_KIND_LAKE, 'tileArea' => $landmark['tileArea']];
            $areas->cityMapLakeAreaPlace($map, $area);
            $areas->cityMapAreaRingRoadAdd($map, $area);
            $lake = $landmark['tileArea'];
            foreach ([-1, 0, 1] as $offset) {
                $row = ['startX' => $lake['startX'], 'startY' => $lake['startY'] + intdiv($lake['heightTiles'], 2) + $offset, 'widthTiles' => $lake['widthTiles'], 'heightTiles' => 1];
                $column = ['startX' => $lake['startX'] + intdiv($lake['widthTiles'], 2) + $offset, 'startY' => $lake['startY'], 'widthTiles' => 1, 'heightTiles' => $lake['heightTiles']];
                $bridges->cityMapBridgeAcrossLakePlace($map, ['id' => 'lake-central', 'tileArea' => $row], 'horizontal', 'bridge-central-east-west-' . ($offset + 1));
                $bridges->cityMapBridgeAcrossLakePlace($map, ['id' => 'lake-central', 'tileArea' => $column], 'vertical', 'bridge-central-north-south-' . ($offset + 1));
            }
            $landmarkLakes[] = $area;
        } elseif (($landmark['kind'] ?? '') === 'river') {
            $river = $landmark['tileArea'];
            $areas->cityMapLakeAreaPlace($map, ['id' => 'river', 'kind' => CityMapAreaGenerator::AREA_KIND_LAKE, 'tileArea' => $river]);
            // a full-width bridge where each avenue crosses: one bridge per lane column
            foreach ($landmark['bridgeColumns'] as $index => $centreX) {
                foreach ([-1, 0, 1] as $offset) {
                    $slice = ['startX' => $centreX + $offset, 'startY' => $river['startY'], 'widthTiles' => 1, 'heightTiles' => $river['heightTiles']];
                    $bridges->cityMapBridgeAcrossLakePlace($map, ['id' => 'river', 'tileArea' => $slice], 'vertical', "bridge-river-$index-" . ($offset + 1));
                }
            }
        }

        $areas->cityMapParkAreaListGenerate($map, $random);
        $lakeAreaList = $areas->cityMapLakeAreaListGenerate($map, $random);
        $bridges->cityMapBridgeListGenerate($map, $lakeAreaList, $random);
        (new CityMapTunnelGenerator())->cityMapTunnelListGenerate($map, $random);
        (new CityMapShortcutGenerator())->cityMapShortcutListGenerate($map, $random);
        $map['metadata']['connectorCount'] = PreviewMapGraph::connect($map, $roads);

        [$startTarget, $deliveryTarget] = self::TARGETS[$plan];
        $jitter = static fn (): int => $random->numberIntegerGet(-3, 3);
        (new PreviewStartDeliveryPlanner(
            ['x' => $startTarget[0] + $jitter(), 'y' => $startTarget[1] + $jitter()],
            ['x' => $deliveryTarget[0] + $jitter(), 'y' => $deliveryTarget[1] + $jitter()]
        ))->cityMapStartDeliveryPlace($map);

        $intersectionList = (new CityMapRoadIntersectionDetector())->cityMapRoadIntersectionListDetect($map);
        (new CityMapTrafficSignalPlanner())->cityMapTrafficSignalListPlace($map, $intersectionList, $random);
        (new CityMapHurdleCandidatePlanner())->cityMapHurdleCandidateListGenerate($map);

        $distance = PreviewMapGraph::drivingDistanceMap($map, $map['startTilePoint']);
        $deliveryKey = $map['deliveryTilePoint']['y'] * $map['widthTiles'] + $map['deliveryTilePoint']['x'];
        $map['preview'] = [
            'plan' => $plan,
            'label' => PreviewCityPlan::LABELS[$plan],
            'downtown' => $landmark['downtown'],
            'routeLength' => $distance[$deliveryKey] ?? null,
        ];
        return $map;
    }
}
