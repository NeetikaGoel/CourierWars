<?php

declare(strict_types=1);

require_once __DIR__ . '/../../constants/CityPlanValue.php';
require_once __DIR__ . '/CityMapRoadNetworkGenerator.php';

// avenues by plan; district and local roads come from the backend generator
class CityMapPlanRoadNetworkGenerator extends CityMapRoadNetworkGenerator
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
            case CityPlanValue::GRID:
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

            case CityPlanValue::CENTRAL_PARK:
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

            case CityPlanValue::LAKE:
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

            case CityPlanValue::RING:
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

            case CityPlanValue::RIVER:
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

