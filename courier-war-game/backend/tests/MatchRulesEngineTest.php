<?php

declare(strict_types=1);

//rules engine tests on a small hand-made map; included by tests/run.php, which defines expectSame/expectTrue/expectThrows

require_once __DIR__ . '/../config/AbilityConfig.php';
require_once __DIR__ . '/../config/CourierMovementConfig.php';
require_once __DIR__ . '/../config/HurdleConfig.php';
require_once __DIR__ . '/../config/MatchConfig.php';
require_once __DIR__ . '/../service/MatchRulesEngine.php';
require_once __DIR__ . '/../service/MatchRulesGrid.php';

//14 x 12 map:
//  avenue (3 lanes) on rows 4-6 from x=1 to x=12, start (1,5), delivery (12,5)
//  local road on column 9 from y=0 to y=11, crossing the avenue; signal at (9,5)
//  a detour: local road on row 9 from x=1 to x=12 joined by local roads on columns 1 and 12
//  a bridge over x=5..6 of the avenue
function rulesTestSnapshotCreate(): array
{
    $width = 14;
    $height = 12;
    $tileRows = [];

    for ($y = 0; $y < $height; $y++) {
        for ($x = 0; $x < $width; $x++) {
            $tileRows[$y][$x] = ['x' => $x, 'y' => $y, 'walkable' => false, 'roadClass' => 'none', 'baseMovementCost' => 1];
        }
    }

    $road = function (int $x, int $y, string $roadClass, float $cost, array $extra = []) use (&$tileRows): void {
        $tileRows[$y][$x] = ['x' => $x, 'y' => $y, 'walkable' => true, 'roadClass' => $roadClass, 'baseMovementCost' => $cost] + $extra;
    };

    for ($x = 1; $x <= 12; $x++) {
        foreach ([4, 5, 6] as $y) {
            $extra = ($x === 5 || $x === 6) ? ['bridgeId' => 'bridge-test'] : [];
            $road($x, $y, 'avenueRoad', 0.7, $extra);
        }

        $road($x, 9, 'localRoad', 1.25);
    }

    for ($y = 0; $y < $height; $y++) {
        if ($y < 4 || $y > 6) {
            $road(9, $y, 'localRoad', 1.25);
        }
    }

    foreach ([7, 8] as $y) {
        $road(1, $y, 'localRoad', 1.25);
        $road(12, $y, 'localRoad', 1.25);
    }

    return [
        'mapSeed' => 990001,
        'widthTiles' => $width,
        'heightTiles' => $height,
        'tileRows' => $tileRows,
        'zoneList' => [['id' => 'zone-0', 'startX' => 0, 'startY' => 0, 'endX' => 13, 'endY' => 11]],
        'trafficSignalList' => [['id' => 'signal-test', 'tilePoint' => ['x' => 9, 'y' => 5], 'intersectionId' => 'i-1']],
        'startTilePoint' => ['x' => 1, 'y' => 5],
        'deliveryTilePoint' => ['x' => 12, 'y' => 5],
    ];
}

function rulesTestStateCreate(int $nowMs, array $position = ['x' => 1, 'y' => 5]): array
{
    return [
        MatchStateFieldName::MATCH_ID => 5501,
        MatchStateFieldName::STATUS => MatchStatusValue::ACTIVE,
        MatchStateFieldName::STATE_VERSION => 3,
        MatchStateFieldName::DIFFICULTY => 'easy',
        MatchStateFieldName::TIMER_TOTAL_MS => 120000,
        MatchStateFieldName::STARTED_AT_MS => $nowMs,
        MatchStateFieldName::TIMER_REMAINING_MS => 120000,
        MatchStateFieldName::COURIER => [
            MatchStateFieldName::USER_ID => 1,
            MatchStateFieldName::POSITION => $position,
            MatchStateFieldName::DIRECTION => 'none',
            MatchStateFieldName::LIVES => 3,
            'nextMoveAtMs' => 0,
            'stepCount' => 0,
            'positionLog' => [[$nowMs, $position['x'], $position['y']]],
            'abilitiesActive' => [],
            'cooldowns' => [],
        ],
        MatchStateFieldName::SABOTEUR => [
            MatchStateFieldName::USER_ID => 2,
            MatchStateFieldName::ENERGY_CURRENT => 100,
            MatchStateFieldName::ENERGY_MAX => 100,
            MatchStateFieldName::ENERGY_SPENT => 0,
            'energyUpdatedAtMs' => $nowMs,
            MatchStateFieldName::ACTIVE_HURDLE_COUNT => 0,
            MatchStateFieldName::COOLDOWNS => [],
        ],
        MatchStateFieldName::TRAFFIC_SIGNALS => ['signal-test' => ['stateName' => 'green', 'redUntilMs' => null, 'activatedBySaboteur' => false]],
        MatchStateFieldName::ACTIVE_HURDLES => [],
        MatchStateFieldName::DRAW_OFFER => null,
        MatchStateFieldName::COUNTERS => ['hurdlesActivated' => 0, 'abilitiesUsed' => 0, 'livesLost' => 0],
        'deliveryProgressPct' => 0,
        MatchStateFieldName::WINNER_ROLE => null,
        MatchStateFieldName::END_REASON => null,
    ];
}

//steps right one tile at the earliest allowed time and returns [state, time]
function rulesTestStepRight(array $state, array $grid, int $nowMs): array
{
    $nowMs = max($nowMs, (int)$state[MatchStateFieldName::COURIER]['nextMoveAtMs']);
    $from = $state[MatchStateFieldName::COURIER][MatchStateFieldName::POSITION];
    $to = ['x' => $from['x'] + 1, 'y' => $from['y']];

    return [MatchRulesEngine::courierMove($state, $grid, $from, $to, 'right', $nowMs), $nowMs];
}

$grid = MatchRulesGrid::fromMapSnapshot(rulesTestSnapshotCreate());
$t0 = 1_700_000_000_000;

// ---------- grid ----------
expectTrue(MatchRulesGrid::isWalkable($grid, 3, 5), 'avenue tile is walkable');
expectTrue(!MatchRulesGrid::isWalkable($grid, 3, 2), 'building tile is not walkable');
expectSame(0.7, MatchRulesGrid::tileCost($grid, 3, 5), 'grid keeps the tile movement cost');
expectSame(0.0, MatchRulesGrid::distanceToDelivery($grid, 12, 5), 'delivery is at distance zero');
expectSame(7.7, MatchRulesGrid::distanceToDelivery($grid, 1, 5), 'start distance is 11 avenue tiles');
expectSame(9, count($grid['signalTileListById']['signal-test']), 'a red light covers the 3x3 junction box');
expectTrue(strlen(json_encode($grid)) < 20000, 'grid for a small map stays small');

// ---------- movement pacing ----------
$state = rulesTestStateCreate($t0);
[$state, $moveAtMs] = rulesTestStepRight($state, $grid, $t0);
$stepMs = (int)round(CourierMovementConfig::BASE_MOVE_DURATION_MS * 0.7);
expectSame(['x' => 2, 'y' => 5], $state[MatchStateFieldName::COURIER][MatchStateFieldName::POSITION], 'a step moves the courier');
expectSame($moveAtMs + $stepMs, $state[MatchStateFieldName::COURIER]['nextMoveAtMs'], 'next step waits for the tile cost');
expectThrows(fn() => MatchRulesEngine::courierMove($state, $grid, ['x' => 2, 'y' => 5], ['x' => 3, 'y' => 5], 'right', $moveAtMs + 10), 'a step before the pace allows is rejected');
expectThrows(fn() => MatchRulesEngine::courierMove($state, $grid, ['x' => 1, 'y' => 5], ['x' => 2, 'y' => 5], 'right', $moveAtMs + 5000), 'a step from a stale position is rejected');
expectThrows(fn() => MatchRulesEngine::courierMove($state, $grid, ['x' => 2, 'y' => 5], ['x' => 2, 'y' => 3], 'up', $moveAtMs + 5000), 'a step into a building is rejected');
expectThrows(fn() => MatchRulesEngine::courierMove($state, $grid, ['x' => 2, 'y' => 5], ['x' => 3, 'y' => 5], 'left', $moveAtMs + 5000), 'a step with the wrong direction is rejected');
$earlyOk = MatchRulesEngine::courierMove($state, $grid, ['x' => 2, 'y' => 5], ['x' => 3, 'y' => 5], 'right', $moveAtMs + $stepMs - CourierMovementConfig::MOVE_EARLY_TOLERANCE_MS);
expectSame(3, $earlyOk[MatchStateFieldName::COURIER][MatchStateFieldName::POSITION]['x'], 'a step inside the jitter allowance is accepted');

// ---------- footprints ----------
$roadBlockTiles = MatchRulesEngine::hurdleFootprint($grid, HurdleTypeValue::ROAD_BLOCK, 7, 4);
expectSame(3, count($roadBlockTiles), 'a road block placed on an edge lane still spans all three lanes');
$jamTiles = MatchRulesEngine::hurdleFootprint($grid, HurdleTypeValue::TRAFFIC_JAM, 7, 5);
expectSame(15, count($jamTiles), 'a traffic jam covers the road width times its length');
expectSame(9, count(MatchRulesEngine::hurdleFootprint($grid, HurdleTypeValue::RED_TRAFFIC_LIGHT, 9, 5)), 'red light footprint is the junction box');
expectSame([], MatchRulesEngine::hurdleFootprint($grid, HurdleTypeValue::RED_TRAFFIC_LIGHT, 3, 5), 'red light needs a signal');
expectSame(6, count(MatchRulesEngine::hurdleFootprint($grid, HurdleTypeValue::CLOSED_GATE, 5, 4)), 'closed gate shuts the whole bridge');
expectSame([], MatchRulesEngine::hurdleFootprint($grid, HurdleTypeValue::CLOSED_GATE, 3, 5), 'closed gate needs a bridge, tunnel or shortcut');

// ---------- hurdle placement ----------
$state = rulesTestStateCreate($t0);
expectThrows(fn() => MatchRulesEngine::hurdlePlace($state, $grid, HurdleTypeValue::ROAD_BLOCK, ['x' => 3, 'y' => 5], null, 'h1', $t0), 'hurdle too close to the courier is rejected');
expectThrows(fn() => MatchRulesEngine::hurdlePlace($state, $grid, HurdleTypeValue::ROAD_BLOCK, ['x' => 12, 'y' => 5], null, 'h1', $t0), 'hurdle on delivery is rejected');
expectThrows(fn() => MatchRulesEngine::hurdlePlace($state, $grid, HurdleTypeValue::WRONG_DIRECTION_SIGN, ['x' => 9, 'y' => 5], null, 'h1', $t0), 'a switched-off hurdle type is rejected');
expectThrows(fn() => MatchRulesEngine::hurdlePlace($state, $grid, HurdleTypeValue::ROAD_BLOCK, ['x' => 3, 'y' => 2], null, 'h1', $t0), 'hurdle on a building is rejected');

$placed = MatchRulesEngine::hurdlePlace($state, $grid, HurdleTypeValue::ROAD_BLOCK, ['x' => 8, 'y' => 5], 99999, 'h1', $t0);
$roadBlockRule = HurdleConfig::ruleFor(HurdleTypeValue::ROAD_BLOCK);
expectSame(1, count($placed[MatchStateFieldName::ACTIVE_HURDLES]), 'road block is placed');
expectSame($t0 + (int)round((int)$roadBlockRule['durationMsMax'] * DifficultyConfig::hurdleDurationMultiplier('easy')), $placed[MatchStateFieldName::ACTIVE_HURDLES]['h1']['expiresAtMs'], 'requested duration is clamped to the difficulty-scaled maximum');
expectSame(100.0 - (int)$roadBlockRule['energyCost'], (float)$placed[MatchStateFieldName::SABOTEUR][MatchStateFieldName::ENERGY_CURRENT], 'placing spends energy');
expectThrows(fn() => MatchRulesEngine::hurdlePlace($placed, $grid, HurdleTypeValue::ROAD_BLOCK, ['x' => 10, 'y' => 9], null, 'h2', $t0 + 1000), 'the same hurdle type is on cooldown');
expectThrows(fn() => MatchRulesEngine::hurdlePlace($placed, $grid, HurdleTypeValue::TRAFFIC_JAM, ['x' => 8, 'y' => 5], null, 'h2', $t0 + 1000), 'hurdles cannot overlap');

$poor = $state;
$poor[MatchStateFieldName::SABOTEUR][MatchStateFieldName::ENERGY_CURRENT] = 5;
expectThrows(fn() => MatchRulesEngine::hurdlePlace($poor, $grid, HurdleTypeValue::ROAD_BLOCK, ['x' => 8, 'y' => 5], null, 'h1', $t0), 'not enough energy is rejected');

// ---------- energy refill ----------
$refill = $poor;
expectSame(5.0 + DifficultyConfig::energyRecoveryPerSecond('easy') * 2, MatchRulesEngine::energyAt($refill, $t0 + 2000), 'energy refills over time');
expectSame(100.0, MatchRulesEngine::energyAt($refill, $t0 + 600000), 'energy refill stops at the maximum');

// ---------- blocked road and shield ----------
$state = rulesTestStateCreate($t0, ['x' => 6, 'y' => 5]);
$state = MatchRulesEngine::hurdlePlace(rulesTestStateCreate($t0), $grid, HurdleTypeValue::ROAD_BLOCK, ['x' => 8, 'y' => 5], null, 'block', $t0);
$state[MatchStateFieldName::COURIER][MatchStateFieldName::POSITION] = ['x' => 7, 'y' => 5];
expectThrows(fn() => MatchRulesEngine::courierMove($state, $grid, ['x' => 7, 'y' => 5], ['x' => 8, 'y' => 5], 'right', $t0 + 100), 'a blocked tile cannot be entered');
$shielded = MatchRulesEngine::abilityUse($state, AbilityTypeValue::SHIELD, $t0 + 100);
$through = MatchRulesEngine::courierMove($shielded, $grid, ['x' => 7, 'y' => 5], ['x' => 8, 'y' => 5], 'right', $t0 + 200);
expectSame(8, $through[MatchStateFieldName::COURIER][MatchStateFieldName::POSITION]['x'], 'a shield lets the courier through one block');
expectTrue(!MatchRulesEngine::shieldIsActive($through, $t0 + 200), 'the shield is used up');
expectThrows(fn() => MatchRulesEngine::abilityUse($through, AbilityTypeValue::SHIELD, $t0 + 300), 'the shield is on cooldown');

// ---------- red light: a life when entering the junction from outside ----------
$state = MatchRulesEngine::hurdlePlace(rulesTestStateCreate($t0), $grid, HurdleTypeValue::RED_TRAFFIC_LIGHT, ['x' => 9, 'y' => 5], null, 'red', $t0);
$state[MatchStateFieldName::COURIER][MatchStateFieldName::POSITION] = ['x' => 7, 'y' => 5];
$ran = MatchRulesEngine::courierMove($state, $grid, ['x' => 7, 'y' => 5], ['x' => 8, 'y' => 5], 'right', $t0 + 100);
expectSame(2, $ran[MatchStateFieldName::COURIER][MatchStateFieldName::LIVES], 'running a red light costs a life');
expectTrue((int)$ran[MatchStateFieldName::COURIER]['nextMoveAtMs'] >= $t0 + 100 + CourierMovementConfig::LIFE_LOSS_STUN_MS, 'losing a life stuns the courier');
[$inside] = rulesTestStepRight($ran, $grid, $t0 + 100);
expectSame(2, $inside[MatchStateFieldName::COURIER][MatchStateFieldName::LIVES], 'moving inside the red junction does not cost another life');
expectSame(MatchRulesEngine::EVENT_LIFE_LOST, $ran['events'][count($ran['events']) - 1]['type'], 'a life loss is recorded as an event');

// ---------- hazard: three hits end the match ----------
$state = rulesTestStateCreate($t0, ['x' => 1, 'y' => 5]);
$state[MatchStateFieldName::COURIER][MatchStateFieldName::LIVES] = 1;
$state = MatchRulesEngine::hurdlePlace($state, $grid, HurdleTypeValue::MOVING_BARRIER, ['x' => 7, 'y' => 5], null, 'barrier', $t0);
$state[MatchStateFieldName::COURIER][MatchStateFieldName::POSITION] = ['x' => 6, 'y' => 5];
$hit = MatchRulesEngine::courierMove($state, $grid, ['x' => 6, 'y' => 5], ['x' => 7, 'y' => 5], 'right', $t0 + 100);
expectSame(0, $hit[MatchStateFieldName::COURIER][MatchStateFieldName::LIVES], 'a moving barrier costs a life');
expectSame(MatchStatusValue::COMPLETED, $hit[MatchStateFieldName::STATUS], 'the last life ends the match');
expectSame(RoleValue::SABOTEUR, $hit[MatchStateFieldName::WINNER_ROLE], 'the saboteur wins when the courier has no lives left');
expectSame(MatchEndReasonValue::COURIER_LIVES_ZERO, $hit[MatchStateFieldName::END_REASON], 'lives end reason is stored');
expectSame([], $hit[MatchStateFieldName::ACTIVE_HURDLES], 'a hazard is used up when hit');

// ---------- slow tiles and speed boost ----------
$state = MatchRulesEngine::hurdlePlace(rulesTestStateCreate($t0), $grid, HurdleTypeValue::TRAFFIC_JAM, ['x' => 9, 'y' => 9], null, 'jam', $t0);
$jamMultiplier = (float)HurdleConfig::ruleFor(HurdleTypeValue::TRAFFIC_JAM)['movementMultiplier'];
$state[MatchStateFieldName::COURIER][MatchStateFieldName::POSITION] = ['x' => 6, 'y' => 9];
$slowed = MatchRulesEngine::courierMove($state, $grid, ['x' => 6, 'y' => 9], ['x' => 7, 'y' => 9], 'right', $t0 + 100);
expectSame((int)round(CourierMovementConfig::BASE_MOVE_DURATION_MS * 1.25 * $jamMultiplier), $slowed['lastMovement']['movementDelayMs'], 'a traffic jam slows each step');
$boosted = MatchRulesEngine::abilityUse(rulesTestStateCreate($t0), AbilityTypeValue::SPEED_BOOST, $t0);
[$boostedStep] = rulesTestStepRight($boosted, $grid, $t0 + 10);
expectSame((int)round(CourierMovementConfig::BASE_MOVE_DURATION_MS * 0.7 * AbilityConfig::SPEED_BOOST_MOVEMENT_MULTIPLIER), $boostedStep['lastMovement']['movementDelayMs'], 'speed boost shortens each step');

// ---------- delivery, progress and route ----------
$state = rulesTestStateCreate($t0);
$time = $t0;

for ($step = 0; $step < 11; $step++) {
    [$state, $time] = rulesTestStepRight($state, $grid, $time);
}

expectSame(MatchStatusValue::COMPLETED, $state[MatchStateFieldName::STATUS], 'reaching delivery ends the match');
expectSame(RoleValue::COURIER, $state[MatchStateFieldName::WINNER_ROLE], 'the courier wins by delivery');
expectSame(100, $state['deliveryProgressPct'], 'delivery is full progress');
expectSame(45, MatchRulesEngine::progressPct($grid, ['x' => 6, 'y' => 5]), 'progress follows the route cost');
expectSame(11, count(MatchRouteFinder::shortestRouteOnEmptyMap($grid, ['x' => 1, 'y' => 5])), 'shortest route follows the avenue');

$blocked = MatchRulesEngine::hurdlePlace(rulesTestStateCreate($t0, ['x' => 12, 'y' => 9]), $grid, HurdleTypeValue::CLOSED_GATE, ['x' => 5, 'y' => 5], null, 'gate', $t0);
$blocked[MatchStateFieldName::COURIER][MatchStateFieldName::POSITION] = ['x' => 1, 'y' => 5];
$safeRoute = MatchRulesEngine::routeGet($grid, $blocked, 'safestRoute', $t0 + 10);
$safeRouteRows = array_unique(array_column($safeRoute, 'y'));
expectTrue(in_array(9, $safeRouteRows, true), 'safest route detours around the closed bridge');
expectSame(11, count(MatchRulesEngine::routeGet($grid, $blocked, 'shortestRoute', $t0 + 10)), 'shortest route ignores hurdles');
expectSame([], MatchRulesEngine::routeGet($grid, $blocked, 'none', $t0 + 10), 'no route help on hard');
expectSame('safestRoute', MatchRulesEngine::routeModeGet(MatchRulesEngine::abilityUse(rulesTestStateCreate($t0), AbilityTypeValue::REVEAL_ROUTE, $t0), $t0 + 10), 'reveal route switches to the safest route');

// ---------- radar ----------
$state = rulesTestStateCreate($t0);
$time = $t0;

for ($step = 0; $step < 8; $step++) {
    [$state, $time] = rulesTestStepRight($state, $grid, $time + 400); // a slow walker: one tile every ~610 ms
}

$radarAt = $t0 + DifficultyConfig::radarPingIntervalMs('easy') + 100;
$radar = MatchRulesEngine::radarGet($state, $radarAt);
expectSame($t0 + DifficultyConfig::radarPingIntervalMs('easy'), $radar['lastPingAtMs'], 'radar pings on a fixed interval');
expectTrue($radar['position']['x'] < $state[MatchStateFieldName::COURIER][MatchStateFieldName::POSITION]['x'], 'radar shows where the courier was at the last ping, not now');
expectSame(['x' => 1, 'y' => 5, 'atMs' => $t0], $radar['trail'][0], 'the radar trail starts with the previous ping');

// ---------- timer ----------
$expired = MatchRulesEngine::timerExpireIfNeeded(rulesTestStateCreate($t0), $t0 + 120000);
expectSame(RoleValue::SABOTEUR, $expired[MatchStateFieldName::WINNER_ROLE], 'the saboteur wins when time runs out');
expectThrows(fn() => MatchRulesEngine::courierMove($expired, $grid, ['x' => 1, 'y' => 5], ['x' => 2, 'y' => 5], 'right', $t0 + 120001), 'no moves after the match ends');

// ---------- start countdown ----------
$countdown = rulesTestStateCreate($t0 + 5000);
expectSame(120000, MatchRulesEngine::timerRemainingMs($countdown, $t0 + 1000), 'the timer stays full during the start countdown');
expectSame(119000, MatchRulesEngine::timerRemainingMs($countdown, $t0 + 6000), 'the timer runs once the countdown ends');
expectThrows(fn() => MatchRulesEngine::abilityUse($countdown, AbilityTypeValue::SPEED_BOOST, $t0 + 1000), 'no abilities before the match starts');
expectThrows(fn() => MatchRulesEngine::courierMove($countdown, $grid, ['x' => 1, 'y' => 5], ['x' => 2, 'y' => 5], 'right', $t0 + 1000), 'no moves before the match starts');
expectThrows(fn() => MatchRulesEngine::hurdlePlace(rulesTestStateCreate($t0 + 5000, ['x' => 12, 'y' => 9]), $grid, HurdleTypeValue::ROAD_BLOCK, ['x' => 4, 'y' => 5], null, 'early', $t0 + 1000), 'no hurdles before the match starts');
expectSame(100.0, MatchRulesEngine::energyAt($countdown, $t0 + 1000), 'energy does not change during the countdown');
