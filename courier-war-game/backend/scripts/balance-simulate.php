<?php
declare(strict_types=1);

//balance simulator: bot Courier against bot Saboteur through the real rules engine (MatchRulesEngine) on real generated maps
//it does not touch the cache or database; time is simulated in 50 ms ticks
//
//  php backend/scripts/balance-simulate.php [matchesPerDifficulty=24] [mapCount=6] [firstSeed=424242] [measure]
//
//"measure" plays without a time limit and prints the timer that would give each side 50% (fairTimerS)
//
//faster with the JIT:  php -d opcache.enable_cli=1 -d opcache.jit=tracing -d opcache.jit_buffer_size=64M backend/scripts/balance-simulate.php
//
//both bots are modelled as humans of equal skill: they react late, misjudge a little and only know what their screen shows
//(the Courier sees hurdles after a reaction delay; the Saboteur sees the Courier only at radar pings)
//the goal is about 50% wins for each side on every difficulty; see docs/gameplay-and-map.md for the last results

require_once __DIR__ . '/../config/DifficultyConfig.php';
require_once __DIR__ . '/../config/HurdleConfig.php';
require_once __DIR__ . '/../config/MatchConfig.php';
require_once __DIR__ . '/../constants/AbilityTypeValue.php';
require_once __DIR__ . '/../constants/DifficultyValue.php';
require_once __DIR__ . '/../constants/HurdleEffectValue.php';
require_once __DIR__ . '/../constants/HurdleTypeValue.php';
require_once __DIR__ . '/../constants/MatchStateFieldName.php';
require_once __DIR__ . '/../constants/MatchStatusValue.php';
require_once __DIR__ . '/../service/MapGenerationService.php';
require_once __DIR__ . '/../service/MatchBotEngine.php';
require_once __DIR__ . '/../service/MatchRouteFinder.php';
require_once __DIR__ . '/../service/MatchRulesEngine.php';
require_once __DIR__ . '/../service/MatchRulesGrid.php';

const SIM_TICK_MS = 50;

//human model per difficulty: how late the Courier notices a new hurdle, and how far its own route choice is from the best
//easy shows the live route (no misjudging), medium shows a route that ignores hurdles, hard shows none
//reaction includes the client's polling delay (a new hurdle reaches the screen up to one poll later)
const SIM_COURIER_MODEL = [
    DifficultyValue::EASY => ['reactionMs' => 650, 'routeNoise' => 0.0],
    DifficultyValue::MEDIUM => ['reactionMs' => 750, 'routeNoise' => 0.12],
    DifficultyValue::HARD => ['reactionMs' => 850, 'routeNoise' => 0.28],
];

const SIM_CLIENT_POLL_MS = 500; // a new hurdle reaches the client within one state poll
const SIM_COURIER_TURN_DELAY_MS = 70; // a human needs a moment to change key
const SIM_COURIER_LIFE_PENALTY_COST = 20.0; // how many tile-cost units a human would pay to keep a life
const SIM_SABOTEUR_THINK_MS = 1100; // time between two Saboteur decisions (look, pick a card, click)
const SIM_SABOTEUR_AIM_ERROR_TILES = 1; // clicks land up to this far off the intended tile along the route
const SIM_SABOTEUR_MODEL = ['thinkMs' => SIM_SABOTEUR_THINK_MS, 'thinkJitterMs' => 250, 'aimErrorTiles' => SIM_SABOTEUR_AIM_ERROR_TILES];

$matchesPerDifficulty = (int)($argv[1] ?? 24);
$mapCount = (int)($argv[2] ?? 6);
$firstSeed = (int)($argv[3] ?? 424242);
$measureMode = ($argv[4] ?? '') === 'measure';
$GLOBALS['simTimerOverrideMs'] = $measureMode ? 3_600_000 : null;

$mapGenerationService = new MapGenerationService();
$gridList = [];

for ($mapIndex = 0; $mapIndex < $mapCount; $mapIndex++) {
    $gridList[] = MatchRulesGrid::fromMapSnapshot($mapGenerationService->previewMapGenerate((string)($firstSeed + $mapIndex * 7919)));
}

fwrite(STDOUT, sprintf("maps %d, matches per difficulty %d\n", $mapCount, $matchesPerDifficulty));
fwrite(STDOUT, sprintf("%-7s %7s %7s %7s %9s %8s %8s %8s %10s %s\n", 'level', 'courier', 'sabot.', 'cleanS', 'avgMatchS', 'lives', 'hurdles', 'timeout', 'fairTimerS', 'end reasons'));

$overall = [];

foreach (DifficultyValue::all() as $difficulty) {
    $summary = ['deliveryMsList' => [], 'courierWins' => 0, 'saboteurWins' => 0, 'matchMs' => 0, 'livesLost' => 0, 'hurdles' => 0, 'endReasons' => [], 'hurdleCounts' => [], 'cleanMs' => 0];

    for ($matchIndex = 0; $matchIndex < $matchesPerDifficulty; $matchIndex++) {
        $grid = $gridList[$matchIndex % $mapCount];
        mt_srand($firstSeed + $matchIndex * 31 + crc32($difficulty));
        $result = simulateMatch($grid, $difficulty);

        $summary[$result['winnerRole'] === RoleValue::COURIER ? 'courierWins' : 'saboteurWins']++;
        $summary['matchMs'] += $result['matchMs'];
        $summary['livesLost'] += $result['livesLost'];
        $summary['hurdles'] += $result['hurdles'];
        $summary['cleanMs'] += $result['cleanRunMs'];

        if ($result['endReason'] === MatchEndReasonValue::DELIVERED) {
            $summary['deliveryMsList'][] = $result['matchMs'];
        }
        $summary['endReasons'][$result['endReason']] = ($summary['endReasons'][$result['endReason']] ?? 0) + 1;

        foreach ($result['hurdleCounts'] as $type => $count) {
            $summary['hurdleCounts'][$type] = ($summary['hurdleCounts'][$type] ?? 0) + $count;
        }
    }

    $count = max(1, $matchesPerDifficulty);
    sort($summary['deliveryMsList']);
    $halfIndex = (int)ceil($count / 2) - 1;
    $fairTimer = isset($summary['deliveryMsList'][$halfIndex]) ? sprintf('%.1f', $summary['deliveryMsList'][$halfIndex] / 1000) : 'none'; // the courier must win half the matches
    fwrite(STDOUT, sprintf(
        "%-7s %6d%% %6d%% %7.1f %9.1f %8.2f %8.1f %8s %10s %s\n",
        $difficulty,
        (int)round($summary['courierWins'] * 100 / $count),
        (int)round($summary['saboteurWins'] * 100 / $count),
        $summary['cleanMs'] / $count / 1000,
        $summary['matchMs'] / $count / 1000,
        $summary['livesLost'] / $count,
        $summary['hurdles'] / $count,
        (string)($summary['endReasons'][MatchEndReasonValue::TIMER_EXPIRED] ?? 0),
        $fairTimer,
        json_encode($summary['endReasons'])
    ));
    $overall[$difficulty] = $summary;
}

fwrite(STDOUT, "\nhurdles placed per match by type:\n");

foreach ($overall as $difficulty => $summary) {
    $perMatch = array_map(fn($value) => round($value / max(1, $matchesPerDifficulty), 1), $summary['hurdleCounts']);
    arsort($perMatch);
    fwrite(STDOUT, sprintf("  %-7s %s\n", $difficulty, json_encode($perMatch)));
}

// ---------------------------------------------------------------------------

function simulateMatch(array $grid, string $difficulty): array
{
    $startMs = 1_000_000;
    $state = simulateStateCreate($grid, $difficulty, $startMs);
    $courierModel = SIM_COURIER_MODEL[$difficulty] + ['clientPollMs' => SIM_CLIENT_POLL_MS, 'lifePenaltyCost' => SIM_COURIER_LIFE_PENALTY_COST];
    $noise = MatchBotEngine::noiseCreate($grid, (float)$courierModel['routeNoise']);
    $courierPlan = ['route' => [], 'knownKey' => null];
    $saboteurNextDecisionMs = $startMs + SIM_SABOTEUR_THINK_MS;
    $courierLastDirection = null;
    $cleanRun = MatchRouteFinder::cheapestRoute($grid, $grid['startTilePoint'], $grid['deliveryTilePoint']);
    $hurdleSequence = 0;

    for ($nowMs = $startMs; ; $nowMs += SIM_TICK_MS) {
        $state = MatchRulesEngine::timerExpireIfNeeded($state, $nowMs);

        if ((int)$state[MatchStateFieldName::STATUS] !== MatchStatusValue::ACTIVE) {
            break;
        }

        $state = MatchRulesEngine::effectsExpire($state, $nowMs);

        //Saboteur
        if ($nowMs >= $saboteurNextDecisionMs) {
            $saboteurNextDecisionMs = $nowMs + MatchBotEngine::saboteurThinkMs(SIM_SABOTEUR_MODEL);
            $hurdleSequence++;
            $state = MatchBotEngine::saboteurAct($state, $grid, $nowMs, 'sim-' . $hurdleSequence, SIM_SABOTEUR_MODEL);
        }

        //Courier
        if ($nowMs < (int)$state[MatchStateFieldName::COURIER]['nextMoveAtMs']) {
            continue;
        }

        [$state, $courierPlan, $moved, $direction] = MatchBotEngine::courierAct($state, $grid, $nowMs, $courierModel, $noise, $courierPlan);

        if ($moved && $courierLastDirection !== null && $direction !== $courierLastDirection) {
            $state[MatchStateFieldName::COURIER]['nextMoveAtMs'] += SIM_COURIER_TURN_DELAY_MS;
        }

        if ($moved) {
            $courierLastDirection = $direction;
        }
    }

    return [
        'winnerRole' => $state[MatchStateFieldName::WINNER_ROLE],
        'endReason' => $state[MatchStateFieldName::END_REASON],
        'matchMs' => (int)($state['endedAtMs'] ?? $nowMs) - $startMs,
        'livesLost' => (int)($state[MatchStateFieldName::COUNTERS]['livesLost'] ?? 0),
        'hurdles' => (int)($state[MatchStateFieldName::COUNTERS]['hurdlesActivated'] ?? 0),
        'hurdleCounts' => $state[MatchStateFieldName::COUNTERS]['hurdleCounts'] ?? [],
        'cleanRunMs' => (int)round(($cleanRun['cost'] ?? 0) * CourierMovementConfig::BASE_MOVE_DURATION_MS),
    ];
}

function simulateStateCreate(array $grid, string $difficulty, int $startMs): array
{
    $start = $grid['startTilePoint'];
    $signals = [];

    foreach (array_keys($grid['signalTileListById']) as $signalId) {
        $signals[$signalId] = ['stateName' => 'green', 'redUntilMs' => null, 'activatedBySaboteur' => false];
    }

    return [
        MatchStateFieldName::MATCH_ID => 1,
        MatchStateFieldName::STATUS => MatchStatusValue::ACTIVE,
        MatchStateFieldName::STATE_VERSION => 1,
        MatchStateFieldName::DIFFICULTY => $difficulty,
        MatchStateFieldName::TIMER_TOTAL_MS => $GLOBALS['simTimerOverrideMs'] ?? DifficultyConfig::timerMs($difficulty),
        MatchStateFieldName::STARTED_AT_MS => $startMs,
        MatchStateFieldName::TIMER_REMAINING_MS => DifficultyConfig::timerMs($difficulty),
        MatchStateFieldName::COURIER => [
            MatchStateFieldName::POSITION => $start,
            MatchStateFieldName::LIVES => DifficultyConfig::courierLives($difficulty),
            'nextMoveAtMs' => 0,
            'stepCount' => 0,
            'positionLog' => [[$startMs, $start['x'], $start['y']]],
            'abilitiesActive' => [],
            'cooldowns' => [],
        ],
        MatchStateFieldName::SABOTEUR => [
            MatchStateFieldName::ENERGY_CURRENT => HurdleConfig::SABOTEUR_ENERGY_START,
            MatchStateFieldName::ENERGY_MAX => HurdleConfig::SABOTEUR_ENERGY_MAX,
            MatchStateFieldName::ENERGY_SPENT => 0,
            'energyUpdatedAtMs' => $startMs,
            MatchStateFieldName::COOLDOWNS => [],
        ],
        MatchStateFieldName::TRAFFIC_SIGNALS => $signals,
        MatchStateFieldName::ACTIVE_HURDLES => [],
        MatchStateFieldName::COUNTERS => ['hurdlesActivated' => 0, 'abilitiesUsed' => 0, 'livesLost' => 0],
        MatchStateFieldName::WINNER_ROLE => null,
        MatchStateFieldName::END_REASON => null,
    ];
}

//the bots themselves live in service/MatchBotEngine.php, shared with the live bot opponent
