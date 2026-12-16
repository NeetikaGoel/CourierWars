<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/MapGenerationConfig.php';
require_once __DIR__ . '/RandomSeededGenerator.php';
require_once __DIR__ . '/CityMapEmptyFactory.php';
require_once __DIR__ . '/CityMapZoneBuilder.php';
require_once __DIR__ . '/CityMapRoadNetworkGenerator.php';
require_once __DIR__ . '/CityMapAreaGenerator.php';
require_once __DIR__ . '/CityMapBridgeGenerator.php';
require_once __DIR__ . '/CityMapTunnelGenerator.php';
require_once __DIR__ . '/CityMapShortcutGenerator.php';
require_once __DIR__ . '/CityMapStartDeliveryPlanner.php';
require_once __DIR__ . '/CityMapRoadIntersectionDetector.php';
require_once __DIR__ . '/CityMapTrafficSignalPlanner.php';
require_once __DIR__ . '/CityMapHurdleCandidatePlanner.php';
require_once __DIR__ . '/CityMapValidator.php';
require_once __DIR__ . '/CityMapPlanRoadNetworkGenerator.php';
require_once __DIR__ . '/CityMapPlanStartDeliveryPlanner.php';
require_once __DIR__ . '/CityMapDrivableGraph.php';
require_once __DIR__ . '/../../constants/CityPlanValue.php';

//this class runs the whole backend map generation pipeline
class CityMapGenerationBuilder
{
  private CityMapValidator $_cityMapValidator;

  public function __construct()
  {
    $this->_cityMapValidator = new CityMapValidator();
  }

  //this generates one valid city map from seed
  public function cityMapGenerate(int $seed = MapGenerationConfig::PREVIEW_MAP_SEED_DEFAULT, ?string $plan = null): array
  {
    $plan = $plan !== null && CityPlanValue::isValid($plan) ? $plan : CityPlanValue::fromSeed($seed);

    $cityMapGeneratedLatest = null;

    for ($attemptIndex = 0; $attemptIndex < MapGenerationConfig::GENERATION_RETRY_COUNT_MAX; $attemptIndex++) {
      $seedAttempt = $this->cityMapGenerationRetrySeedCreate($seed, $attemptIndex);

      $cityMapGenerated = $this->cityMapGenerationAttemptCreate($seedAttempt, $attemptIndex + 1, $plan);

      $cityMapGeneratedLatest = $cityMapGenerated;

      $validationResult = $this->_cityMapValidator->cityMapValidate($cityMapGenerated);

      $cityMapGenerated['validation'] = $validationResult;
      $cityMapGenerated['metadata']['validationWarningCount'] = count($validationResult['warningList'] ?? []);

      if (($validationResult['valid'] ?? false) === true) {
        return $cityMapGenerated;
      }
    }

    $failedSeed = is_array($cityMapGeneratedLatest)
      ? (int)($cityMapGeneratedLatest['metadata']['seed'] ?? $seed)
      : $seed;

    throw new RuntimeException('city map generation failed after ' . MapGenerationConfig::GENERATION_RETRY_COUNT_MAX . ' attempts with seed ' . $failedSeed);
  }

  //this creates one map generation attempt
  // start and delivery targets per plan: opposite corners or opposite edges, a different pair each
  private const PLAN_TARGETS = [
    CityPlanValue::GRID => [[6, 89], [89, 6]],
    CityPlanValue::CENTRAL_PARK => [[6, 6], [89, 89]],
    CityPlanValue::LAKE => [[89, 6], [6, 89]],
    CityPlanValue::RING => [[89, 89], [6, 6]],
    CityPlanValue::RIVER => [[6, 18], [89, 80]],
  ];

  // One attempt of the pipeline: zones, avenues by city plan, district and local roads, the plan's
  // landmark (park, lake with bridges, river with bridges), more parks and lakes, bridges, tunnels,
  // shortcuts, a pass that joins every road piece, start and delivery far apart by driving
  // distance, then only drivable tiles stay walkable, and signals and hurdle candidates follow.
  public function cityMapGenerationAttemptCreate(int $seed, int $attemptCount, string $plan = CityPlanValue::GRID): array
  {
    $random = new RandomSeededGenerator($seed);
    $map = (new CityMapEmptyFactory())->cityMapEmptyCreate($seed);
    $map['metadata']['attemptCount'] = $attemptCount;

    $zoneBuilder = new CityMapZoneBuilder();
    $zoneBuilder->cityTileZoneIdAssign($map, $zoneBuilder->cityZoneListBuild());

    $roads = new CityMapPlanRoadNetworkGenerator($plan);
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
    $map['metadata']['connectorCount'] = CityMapDrivableGraph::connect($map, $roads);

    [$startTarget, $deliveryTarget] = self::PLAN_TARGETS[$plan];
    $jitter = static fn (): int => $random->numberIntegerGet(-3, 3);
    (new CityMapPlanStartDeliveryPlanner(
        ['x' => $startTarget[0] + $jitter(), 'y' => $startTarget[1] + $jitter()],
        ['x' => $deliveryTarget[0] + $jitter(), 'y' => $deliveryTarget[1] + $jitter()]
    ))->cityMapStartDeliveryPlace($map);

    $restricted = CityMapDrivableGraph::walkableRestrict($map);

    $intersectionList = (new CityMapRoadIntersectionDetector())->cityMapRoadIntersectionListDetect($map);
    (new CityMapTrafficSignalPlanner())->cityMapTrafficSignalListPlace($map, $intersectionList, $random);
    (new CityMapHurdleCandidatePlanner())->cityMapHurdleCandidateListGenerate($map);

    $distance = CityMapDrivableGraph::drivingDistanceMap($map, $map['startTilePoint']);
    $deliveryKey = $map['deliveryTilePoint']['y'] * $map['widthTiles'] + $map['deliveryTilePoint']['x'];
    $map['metadata']['walkableRestrictedCount'] = $restricted;
    $map['cityPlan'] = [
        'plan' => $plan,
        'label' => CityPlanValue::LABELS[$plan],
        'downtown' => $landmark['downtown'],
        'routeLength' => $distance[$deliveryKey] ?? null,
    ];
    return $map;
  }

  public function cityMapGenerationRetrySeedCreate(int $seedBase, int $attemptIndex): int
  {
    return $seedBase + $attemptIndex * MapGenerationConfig::GENERATION_RETRY_SEED_OFFSET;
  }
}
