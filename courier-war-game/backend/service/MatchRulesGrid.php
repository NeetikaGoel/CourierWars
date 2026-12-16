<?php
declare(strict_types=1);

require_once __DIR__ . '/../map/type/CityTileValue.php';

//compact, rules-only copy of one generated map: what moves, hurdles, routes and progress need, about 100 KB instead of 4 MB
//it is a plain array (stored as json in the cache) and these static helpers read it
//tiles are addressed by index = y * widthTiles + x
class MatchRulesGrid
{
    public const GRID_VERSION = 2; // 2: city-plan maps with drivable-only tiles. Bump when the array shape changes so cached grids are rebuilt

    public const TILE_BLOCKED = '.'; // costRows character for a tile the Courier cannot enter

    public const SIGNAL_JUNCTION_RADIUS_TILES = 1; // a red light covers the walkable tiles in a 3 x 3 box around its signal

    private const ROAD_CLASS_CODE = [
        CityTileValue::ROAD_CLASS_LOCAL_ROAD => 'l',
        CityTileValue::ROAD_CLASS_DISTRICT_ROAD => 'd',
        CityTileValue::ROAD_CLASS_AVENUE_ROAD => 'a',
    ];

    private const ROAD_CLASS_NONE_CODE = '-';

    //builds the grid from a full map snapshot (MapGenerationService output)
    public static function fromMapSnapshot(array $mapSnapshot): array
    {
        $widthTiles = (int)($mapSnapshot['widthTiles'] ?? 0);
        $heightTiles = (int)($mapSnapshot['heightTiles'] ?? 0);

        if ($widthTiles <= 0 || $heightTiles <= 0) {
            throw new RuntimeException('map snapshot has no size');
        }

        $costList = [];
        $costRows = [];
        $roadRows = [];
        $featureTileListByKey = [];
        $featureKeyByIndex = [];
        $intersectionIndexSet = [];

        for ($y = 0; $y < $heightTiles; $y++) {
            $costRow = '';
            $roadRow = '';

            for ($x = 0; $x < $widthTiles; $x++) {
                $tile = $mapSnapshot['tileRows'][$y][$x] ?? null;
                $index = $y * $widthTiles + $x;

                if (!is_array($tile) || !((bool)($tile['walkable'] ?? false))) {
                    $costRow .= self::TILE_BLOCKED;
                    $roadRow .= self::ROAD_CLASS_NONE_CODE;
                    continue;
                }

                $cost = round((float)($tile['baseMovementCost'] ?? 1), 3);
                $costIndex = array_search($cost, $costList, true);

                if ($costIndex === false) {
                    $costList[] = $cost;
                    $costIndex = count($costList) - 1;
                }

                $costRow .= chr(65 + (int)$costIndex);
                $roadRow .= self::ROAD_CLASS_CODE[(string)($tile['roadClass'] ?? '')] ?? self::ROAD_CLASS_NONE_CODE;

                $intersectionId = $tile['intersectionId'] ?? null;

                if (is_string($intersectionId) && $intersectionId !== '') {
                    $intersectionIndexSet[$index] = 1;
                }

                if (($tile['shortcutId'] ?? null) !== null) {
                    $intersectionIndexSet[$index] = 1; // a fake sign also works at a shortcut
                }

                $featureKey = self::featureKeyGet($tile);

                if ($featureKey !== null) {
                    $featureTileListByKey[$featureKey][] = $index;
                    $featureKeyByIndex[$index] = $featureKey;
                }
            }

            $costRows[] = $costRow;
            $roadRows[] = $roadRow;
        }

        //a red signal covers every tile of its junction so the Courier cannot slip past it on another lane
        $signalTileListById = [];
        $signalIdByIndex = [];

        foreach (($mapSnapshot['trafficSignalList'] ?? []) as $signal) {
            if (!is_array($signal)) {
                continue;
            }

            $signalId = (string)($signal['id'] ?? '');
            $signalX = (int)($signal['tilePoint']['x'] ?? -1);
            $signalY = (int)($signal['tilePoint']['y'] ?? -1);

            if ($signalId === '') {
                continue;
            }

            //the generator gives every road tile its own intersection id, so the junction is the box around the signal
            $tileList = [];

            for ($boxY = $signalY - self::SIGNAL_JUNCTION_RADIUS_TILES; $boxY <= $signalY + self::SIGNAL_JUNCTION_RADIUS_TILES; $boxY++) {
                for ($boxX = $signalX - self::SIGNAL_JUNCTION_RADIUS_TILES; $boxX <= $signalX + self::SIGNAL_JUNCTION_RADIUS_TILES; $boxX++) {
                    if ($boxX >= 0 && $boxY >= 0 && $boxX < $widthTiles && $boxY < $heightTiles
                        && $costRows[$boxY][$boxX] !== self::TILE_BLOCKED) {
                        $tileList[] = $boxY * $widthTiles + $boxX;
                    }
                }
            }

            $signalTileListById[$signalId] = array_values(array_unique($tileList));

            foreach ($signalTileListById[$signalId] as $index) {
                $signalIdByIndex[$index] = $signalId;
            }
        }

        $zoneList = [];

        foreach (($mapSnapshot['zoneList'] ?? []) as $zone) {
            if (is_array($zone)) {
                $zoneList[] = [
                    'id' => (string)($zone['id'] ?? ''),
                    'startX' => (int)($zone['startX'] ?? 0),
                    'startY' => (int)($zone['startY'] ?? 0),
                    'endX' => (int)($zone['endX'] ?? 0),
                    'endY' => (int)($zone['endY'] ?? 0),
                ];
            }
        }

        $grid = [
            'gridVersion' => self::GRID_VERSION,
            'mapSeed' => (int)($mapSnapshot['mapSeed'] ?? 0),
            'widthTiles' => $widthTiles,
            'heightTiles' => $heightTiles,
            'startTilePoint' => self::pointNormalize($mapSnapshot['startTilePoint'] ?? []),
            'deliveryTilePoint' => self::pointNormalize($mapSnapshot['deliveryTilePoint'] ?? []),
            'costList' => $costList,
            'costRows' => $costRows,
            'roadRows' => $roadRows,
            'zoneList' => $zoneList,
            'signalTileListById' => $signalTileListById,
            'signalIdByIndex' => $signalIdByIndex,
            'featureTileListByKey' => $featureTileListByKey,
            'featureKeyByIndex' => $featureKeyByIndex,
            'intersectionIndexSet' => $intersectionIndexSet,
        ];

        $grid['distanceToDelivery'] = self::distanceFieldCreate($grid);

        return $grid;
    }

    public static function index(array $grid, int $x, int $y): int
    {
        return $y * (int)$grid['widthTiles'] + $x;
    }

    public static function pointFromIndex(array $grid, int $index): array
    {
        $widthTiles = (int)$grid['widthTiles'];

        return ['x' => $index % $widthTiles, 'y' => intdiv($index, $widthTiles)];
    }

    public static function inBounds(array $grid, int $x, int $y): bool
    {
        return $x >= 0 && $y >= 0 && $x < (int)$grid['widthTiles'] && $y < (int)$grid['heightTiles'];
    }

    public static function isWalkable(array $grid, int $x, int $y): bool
    {
        if (!self::inBounds($grid, $x, $y)) {
            return false;
        }

        return $grid['costRows'][$y][$x] !== self::TILE_BLOCKED;
    }

    //movement cost of entering a tile, null when it cannot be entered
    public static function tileCost(array $grid, int $x, int $y): ?float
    {
        if (!self::isWalkable($grid, $x, $y)) {
            return null;
        }

        return (float)$grid['costList'][ord($grid['costRows'][$y][$x]) - 65];
    }

    public static function roadCode(array $grid, int $x, int $y): string
    {
        if (!self::inBounds($grid, $x, $y)) {
            return self::ROAD_CLASS_NONE_CODE;
        }

        return $grid['roadRows'][$y][$x];
    }

    public static function isStart(array $grid, int $x, int $y): bool
    {
        return (int)$grid['startTilePoint']['x'] === $x && (int)$grid['startTilePoint']['y'] === $y;
    }

    public static function isDelivery(array $grid, int $x, int $y): bool
    {
        return (int)$grid['deliveryTilePoint']['x'] === $x && (int)$grid['deliveryTilePoint']['y'] === $y;
    }

    //cheapest total tile cost from a tile to the delivery tile, null when unreachable
    public static function distanceToDelivery(array $grid, int $x, int $y): ?float
    {
        if (!self::inBounds($grid, $x, $y)) {
            return null;
        }

        $value = (int)($grid['distanceToDelivery'][self::index($grid, $x, $y)] ?? -1);

        return $value < 0 ? null : $value / 100;
    }

    public static function zoneIdAt(array $grid, int $x, int $y): ?string
    {
        foreach ($grid['zoneList'] as $zone) {
            if ($x >= $zone['startX'] && $x <= $zone['endX'] && $y >= $zone['startY'] && $y <= $zone['endY']) {
                return $zone['id'];
            }
        }

        return null;
    }

    //the four neighbours in left, right, up, down order
    public static function neighbourList(int $x, int $y): array
    {
        return [
            ['x' => $x - 1, 'y' => $y, 'direction' => 'left'],
            ['x' => $x + 1, 'y' => $y, 'direction' => 'right'],
            ['x' => $x, 'y' => $y - 1, 'direction' => 'up'],
            ['x' => $x, 'y' => $y + 1, 'direction' => 'down'],
        ];
    }

    //tile costs scaled to hundredths so the field stays integer json
    private static function distanceFieldCreate(array $grid): array
    {
        $tileCount = (int)$grid['widthTiles'] * (int)$grid['heightTiles'];
        $distance = array_fill(0, $tileCount, -1);
        $deliveryX = (int)$grid['deliveryTilePoint']['x'];
        $deliveryY = (int)$grid['deliveryTilePoint']['y'];

        if (!self::isWalkable($grid, $deliveryX, $deliveryY)) {
            return $distance;
        }

        $queue = new SplPriorityQueue();
        $queue->setExtractFlags(SplPriorityQueue::EXTR_BOTH);
        $deliveryIndex = self::index($grid, $deliveryX, $deliveryY);
        $distance[$deliveryIndex] = 0;
        $queue->insert($deliveryIndex, 0);

        //walking from u into v costs cost(v), so the distance from u is cost(v) + distance(v)
        while (!$queue->isEmpty()) {
            $item = $queue->extract();
            $index = (int)$item['data'];
            $known = -(int)$item['priority'];

            if ($known !== $distance[$index]) {
                continue;
            }

            $point = self::pointFromIndex($grid, $index);
            $enterCost = (int)round((self::tileCost($grid, $point['x'], $point['y']) ?? 0) * 100);

            foreach (self::neighbourList($point['x'], $point['y']) as $neighbour) {
                if (!self::isWalkable($grid, $neighbour['x'], $neighbour['y'])) {
                    continue;
                }

                $neighbourIndex = self::index($grid, $neighbour['x'], $neighbour['y']);
                $candidate = $known + $enterCost;

                if ($distance[$neighbourIndex] < 0 || $candidate < $distance[$neighbourIndex]) {
                    $distance[$neighbourIndex] = $candidate;
                    $queue->insert($neighbourIndex, -$candidate);
                }
            }
        }

        return $distance;
    }

    //bridge, tunnel and shortcut tiles share one key per structure so a Closed Gate shuts the whole structure
    private static function featureKeyGet(array $tile): ?string
    {
        foreach (['bridgeId' => 'bridge', 'tunnelId' => 'tunnel', 'shortcutId' => 'shortcut'] as $field => $prefix) {
            $value = $tile[$field] ?? null;

            if (is_string($value) && $value !== '') {
                return $prefix . ':' . $value;
            }
        }

        return null;
    }

    private static function pointNormalize(mixed $point): array
    {
        return [
            'x' => (int)(is_array($point) ? ($point['x'] ?? 0) : 0),
            'y' => (int)(is_array($point) ? ($point['y'] ?? 0) : 0),
        ];
    }
}
