<?php

declare(strict_types=1);

require_once __DIR__ . '/CityMapStartDeliveryPlanner.php';
require_once __DIR__ . '/CityMapDrivableGraph.php';

// start and delivery near opposite ends, as far apart by walking distance as the roads allow
class CityMapPlanStartDeliveryPlanner extends CityMapStartDeliveryPlanner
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
        $this->_drivable = CityMapDrivableGraph::drivableGrid($cityMapGenerated);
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
        $distance = CityMapDrivableGraph::drivingDistanceMap($cityMapGenerated, $from);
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
