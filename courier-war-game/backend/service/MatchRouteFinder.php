<?php
declare(strict_types=1);

require_once __DIR__ . '/MatchRulesGrid.php';

//route search on a MatchRulesGrid, used for Courier route help and by the balance simulator
class MatchRouteFinder
{
    //shortest route on the empty map: follows the precomputed distance field, so it ignores hurdles
    //returns tile points after the start tile, ending on delivery; empty when unreachable
    public static function shortestRouteOnEmptyMap(array $grid, array $from, int $tileCountMax = 400): array
    {
        $x = (int)$from['x'];
        $y = (int)$from['y'];
        $route = [];

        if (MatchRulesGrid::distanceToDelivery($grid, $x, $y) === null) {
            return [];
        }

        for ($step = 0; $step < $tileCountMax; $step++) {
            if (MatchRulesGrid::isDelivery($grid, $x, $y)) {
                return $route;
            }

            $best = null;
            $bestValue = INF;

            foreach (MatchRulesGrid::neighbourList($x, $y) as $neighbour) {
                $distance = MatchRulesGrid::distanceToDelivery($grid, $neighbour['x'], $neighbour['y']);
                $cost = MatchRulesGrid::tileCost($grid, $neighbour['x'], $neighbour['y']);

                if ($distance === null || $cost === null) {
                    continue;
                }

                $value = $distance + $cost;

                if ($value < $bestValue - 0.0001) {
                    $bestValue = $value;
                    $best = $neighbour;
                }
            }

            if ($best === null) {
                return [];
            }

            $x = $best['x'];
            $y = $best['y'];
            $route[] = ['x' => $x, 'y' => $y];
        }

        return $route;
    }

    //cheapest route with live costs
    //$blockedIndexSet: tiles that cannot be entered; $extraCostByIndex: added cost (for example a life-loss penalty);
    //$multiplierByIndex: cost multiplier (slow hurdles)
    //returns ['route' => tile points after the start, 'cost' => total cost] or null when unreachable
    public static function cheapestRoute(
        array $grid,
        array $from,
        array $to,
        array $blockedIndexSet = [],
        array $extraCostByIndex = [],
        array $multiplierByIndex = []
    ): ?array {
        $fromIndex = MatchRulesGrid::index($grid, (int)$from['x'], (int)$from['y']);
        $toIndex = MatchRulesGrid::index($grid, (int)$to['x'], (int)$to['y']);

        if (!MatchRulesGrid::isWalkable($grid, (int)$to['x'], (int)$to['y'])) {
            return null;
        }

        $distance = [$fromIndex => 0.0];
        $previous = [];
        $queue = new SplPriorityQueue();
        $queue->setExtractFlags(SplPriorityQueue::EXTR_BOTH);
        $queue->insert($fromIndex, 0.0);
        $toX = (int)$to['x'];
        $toY = (int)$to['y'];
        $cheapestTileCost = self::cheapestTileCost($grid);

        while (!$queue->isEmpty()) {
            $item = $queue->extract();
            $index = (int)$item['data'];
            $known = $distance[$index];
            $point = MatchRulesGrid::pointFromIndex($grid, $index);
            $heuristicHere = (abs($point['x'] - $toX) + abs($point['y'] - $toY)) * $cheapestTileCost;

            //a queue entry from before a cheaper path was found
            if (-(float)$item['priority'] > $known + $heuristicHere + 0.0001) {
                continue;
            }

            if ($index === $toIndex) {
                break;
            }

            foreach (MatchRulesGrid::neighbourList($point['x'], $point['y']) as $neighbour) {
                $cost = MatchRulesGrid::tileCost($grid, $neighbour['x'], $neighbour['y']);

                if ($cost === null) {
                    continue;
                }

                $neighbourIndex = MatchRulesGrid::index($grid, $neighbour['x'], $neighbour['y']);

                if (isset($blockedIndexSet[$neighbourIndex])) {
                    continue;
                }

                $stepCost = $cost * (float)($multiplierByIndex[$neighbourIndex] ?? 1.0) + (float)($extraCostByIndex[$neighbourIndex] ?? 0.0);
                $candidate = $known + $stepCost;

                if (!isset($distance[$neighbourIndex]) || $candidate < $distance[$neighbourIndex] - 0.0001) {
                    $distance[$neighbourIndex] = $candidate;
                    $previous[$neighbourIndex] = $index;
                    //A*: manhattan distance x cheapest tile cost never overestimates, so the route stays optimal
                    $heuristic = (abs($neighbour['x'] - $toX) + abs($neighbour['y'] - $toY)) * $cheapestTileCost;
                    $queue->insert($neighbourIndex, -($candidate + $heuristic));
                }
            }
        }

        if (!isset($distance[$toIndex])) {
            return null;
        }

        $route = [];
        $index = $toIndex;

        while ($index !== $fromIndex) {
            $route[] = MatchRulesGrid::pointFromIndex($grid, $index);
            $index = $previous[$index];
        }

        return ['route' => array_reverse($route), 'cost' => $distance[$toIndex]];
    }

    private static function cheapestTileCost(array $grid): float
    {
        static $cache = [];
        $key = (int)$grid['mapSeed'];

        if (!isset($cache[$key])) {
            $cache[$key] = (float)min($grid['costList'] ?: [1.0]);
        }

        return $cache[$key];
    }
}
