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
    $courierModel = SIM_COURIER_MODEL[$difficulty];
    $noise = simulateNoiseCreate($grid, (float)$courierModel['routeNoise']);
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
            $saboteurNextDecisionMs = $nowMs + SIM_SABOTEUR_THINK_MS + mt_rand(-250, 250);
            $hurdleSequence++;
            $state = simulateSaboteurAct($state, $grid, $nowMs, 'sim-' . $hurdleSequence);
        }

        //Courier
        if ($nowMs < (int)$state[MatchStateFieldName::COURIER]['nextMoveAtMs']) {
            continue;
        }

        [$state, $courierPlan, $moved, $direction] = simulateCourierAct($state, $grid, $nowMs, $courierModel, $noise, $courierPlan);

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

//a fixed per-tile misjudgement: the Courier's idea of how good each tile is
function simulateNoiseCreate(array $grid, float $routeNoise): array
{
    if ($routeNoise <= 0) {
        return [];
    }

    $noise = [];
    $tileCount = (int)$grid['widthTiles'] * (int)$grid['heightTiles'];

    for ($index = 0; $index < $tileCount; $index++) {
        $noise[$index] = 1.0 + (mt_rand(-1000, 1000) / 1000) * $routeNoise;
    }

    return $noise;
}

// ---------- Courier bot ----------

function simulateCourierAct(array $state, array $grid, int $nowMs, array $model, array $noise, array $plan): array
{
    $position = $state[MatchStateFieldName::COURIER][MatchStateFieldName::POSITION];

    //only hurdles placed at least one reaction time ago are on the Courier's mind
    $knownState = $state;
    $knownState[MatchStateFieldName::ACTIVE_HURDLES] = array_filter(
        $state[MatchStateFieldName::ACTIVE_HURDLES],
        fn(array $hurdle): bool => (int)$hurdle['startedAtMs'] + (int)$model['reactionMs'] <= $nowMs
    );
    $knownKey = implode(',', array_keys($knownState[MatchStateFieldName::ACTIVE_HURDLES]));

    if ($plan['knownKey'] !== $knownKey || $plan['route'] === [] || $plan['from'] !== $position) {
        $plan = simulateCourierPlan($knownState, $grid, $position, $noise, $nowMs);
        $plan['knownKey'] = $knownKey;
    }

    if ($plan['route'] === []) {
        return [$state, $plan, false, null]; // boxed in: wait for hurdles to expire
    }

    $next = $plan['route'][0];
    $knownEffects = MatchRulesEngine::tileEffectsGet($knownState, $nowMs);
    $nextIndex = MatchRulesGrid::index($grid, $next['x'], $next['y']);
    $positionIndex = MatchRulesGrid::index($grid, $position['x'], $position['y']);

    //a known red light ahead: wait if it turns green soon, otherwise run it (the plan already priced the life)
    $signalId = $knownEffects['redSignal'][$nextIndex] ?? null;

    if ($signalId !== null && ($knownEffects['redSignal'][$positionIndex] ?? null) !== $signalId) {
        $redUntilMs = (int)($state[MatchStateFieldName::TRAFFIC_SIGNALS][$signalId]['redUntilMs'] ?? 0);
        $waitCost = ($redUntilMs - $nowMs) / CourierMovementConfig::BASE_MOVE_DURATION_MS;

        if ($waitCost < simulateLifePenalty($state) && !MatchRulesEngine::shieldIsActive($state, $nowMs)) {
            return [$state, $plan, false, null];
        }
    }

    //the client's auto-stop: a red light or barrier on the next tile that reached the screen (one
    //poll) stops the Courier even before the player has reacted; the player then decides
    $assistState = $state;
    $assistState[MatchStateFieldName::ACTIVE_HURDLES] = array_filter(
        $state[MatchStateFieldName::ACTIVE_HURDLES] ?? [],
        fn(array $hurdle): bool => (int)$hurdle['startedAtMs'] + SIM_CLIENT_POLL_MS <= $nowMs
    );
    $assistEffects = MatchRulesEngine::tileEffectsGet($assistState, $nowMs);
    $assistStop = (isset($assistEffects['hazard'][$nextIndex]) && !isset($knownEffects['hazard'][$nextIndex]))
        || (($assistEffects['redSignal'][$nextIndex] ?? null) !== null && $signalId === null
            && ($assistEffects['redSignal'][$positionIndex] ?? null) === null);

    //on the last life a human never crashes a known barrier: it waits for it to go
    $lastLifeStop = isset($knownEffects['hazard'][$nextIndex]) && simulateLifePenalty($state) > SIM_COURIER_LIFE_PENALTY_COST;

    if (($assistStop || $lastLifeStop) && !MatchRulesEngine::shieldIsActive($state, $nowMs)) {
        return [$state, $plan, false, null];
    }

    //a known road block on the next tile: wait for it to clear (the plan found no way round)
    if (isset($knownEffects['blocked'][$nextIndex]) && !MatchRulesEngine::shieldIsActive($state, $nowMs)) {
        return [simulateCourierAbilities($state, $plan, $knownEffects, $grid, $nowMs), $plan, false, null];
    }

    $state = simulateCourierAbilities($state, $plan, $knownEffects, $grid, $nowMs);
    $direction = simulateDirection($position, $next);

    try {
        $state = MatchRulesEngine::courierMove($state, $grid, $position, $next, $direction, $nowMs);
    } catch (LogicException) {
        //a block the Courier had not noticed yet: it bumps into it and replans next tick
        $plan['route'] = [];
        return [$state, $plan, false, null];
    }

    array_shift($plan['route']);
    $plan['from'] = $next;

    return [$state, $plan, true, $direction];
}

//tile-cost units a human pays to keep a life; on the last life nothing is worth it
function simulateLifePenalty(array $state): float
{
    return (int)($state[MatchStateFieldName::COURIER][MatchStateFieldName::LIVES] ?? 3) <= 1 ? 1000.0 : SIM_COURIER_LIFE_PENALTY_COST;
}

function simulateCourierPlan(array $knownState, array $grid, array $position, array $noise, int $nowMs): array
{
    $effects = MatchRulesEngine::tileEffectsGet($knownState, $nowMs);
    $extraCost = [];

    foreach (array_keys($effects['hazard']) as $index) {
        $extraCost[$index] = simulateLifePenalty($knownState);
    }

    foreach ($effects['redSignal'] as $index => $signalId) {
        $redUntilMs = (int)($knownState[MatchStateFieldName::TRAFFIC_SIGNALS][$signalId]['redUntilMs'] ?? 0);
        $extraCost[$index] = min(simulateLifePenalty($knownState), max(0, $redUntilMs - $nowMs) / CourierMovementConfig::BASE_MOVE_DURATION_MS);
    }

    $multiplier = $effects['slow'];

    foreach ($noise as $index => $factor) {
        $multiplier[$index] = ($multiplier[$index] ?? 1.0) * $factor;
    }

    $result = MatchRouteFinder::cheapestRoute($grid, $position, $grid['deliveryTilePoint'], $effects['blocked'], $extraCost, $multiplier);

    return ['route' => $result === null ? [] : $result['route'], 'from' => $position, 'knownKey' => null];
}

function simulateCourierAbilities(array $state, array $plan, array $knownEffects, array $grid, int $nowMs): array
{
    $cooldowns = $state[MatchStateFieldName::COURIER]['cooldowns'] ?? [];
    $ready = fn(string $ability): bool => (int)($cooldowns[$ability] ?? 0) <= $nowMs;

    //shield when a known hazard, red light or block is within the next few tiles of the plan
    if ($ready(AbilityTypeValue::SHIELD)) {
        foreach (array_slice($plan['route'], 0, 4) as $tile) {
            $index = MatchRulesGrid::index($grid, $tile['x'], $tile['y']);

            if (isset($knownEffects['hazard'][$index]) || isset($knownEffects['redSignal'][$index]) || isset($knownEffects['blocked'][$index])) {
                return MatchRulesEngine::abilityUse($state, AbilityTypeValue::SHIELD, $nowMs);
            }
        }
    }

    if ($ready(AbilityTypeValue::SPEED_BOOST) && count($plan['route']) > 12) {
        return MatchRulesEngine::abilityUse($state, AbilityTypeValue::SPEED_BOOST, $nowMs);
    }

    return $state;
}

// ---------- Saboteur bot ----------

function simulateSaboteurAct(array $state, array $grid, int $nowMs, string $hurdleId): array
{
    $radar = MatchRulesEngine::radarGet($state, $nowMs);
    //the Saboteur expects the Courier to go around the hurdles already on the map
    $predictState = $state;
    $predictState[MatchStateFieldName::COURIER][MatchStateFieldName::POSITION] = $radar['position'];
    $route = MatchRulesEngine::routeGet($grid, $predictState, DifficultyConfig::ROUTE_HELP_SAFEST, $nowMs);

    if ($route === []) {
        return $state;
    }

    //where the Courier probably is now: tiles walked since the ping at an average pace
    $tilesSincePing = (int)floor(($nowMs - (int)$radar['lastPingAtMs']) / (CourierMovementConfig::BASE_MOVE_DURATION_MS * 0.8));
    $energy = MatchRulesEngine::energyAt($state, $nowMs);
    $cooldowns = $state[MatchStateFieldName::SABOTEUR][MatchStateFieldName::COOLDOWNS] ?? [];
    $candidateList = [];

    foreach (HurdleConfig::ENABLED_HURDLE_TYPES as $hurdleType) {
        $rule = HurdleConfig::ruleFor($hurdleType);

        if ((int)($cooldowns[$hurdleType] ?? 0) > $nowMs || $energy < (int)$rule['energyCost']) {
            continue;
        }

        //hazards are aimed close so the Courier cannot react; blocks and slows further ahead so they are still up on arrival
        [$leadMin, $leadMax] = match ((string)$rule['effect']) {
            HurdleEffectValue::HAZARD => [HurdleConfig::courierDistanceMinTiles($hurdleType) + 1, HurdleConfig::courierDistanceMinTiles($hurdleType) + 5],
            HurdleEffectValue::SIGNAL => [HurdleConfig::COURIER_DISTANCE_MIN_TILES + 1, HurdleConfig::COURIER_DISTANCE_MIN_TILES + 14],
            default => [HurdleConfig::COURIER_DISTANCE_MIN_TILES + 3, HurdleConfig::COURIER_DISTANCE_MIN_TILES + 18],
        };

        for ($lead = $leadMin; $lead <= $leadMax; $lead++) {
            $routeIndex = $tilesSincePing + $lead + mt_rand(-SIM_SABOTEUR_AIM_ERROR_TILES, SIM_SABOTEUR_AIM_ERROR_TILES);

            if (!isset($route[$routeIndex])) {
                break;
            }

            $tile = $route[$routeIndex];
            $footprint = MatchRulesEngine::hurdleFootprint($grid, $hurdleType, $tile['x'], $tile['y']);

            if ($footprint === []) {
                continue;
            }

            $candidateList[] = ['type' => $hurdleType, 'tile' => $tile, 'value' => simulateHurdleValue($rule, $footprint, $lead)];
        }
    }

    if ($candidateList === []) {
        return $state;
    }

    usort($candidateList, fn(array $left, array $right): int => $right['value'] <=> $left['value']);

    foreach (array_slice($candidateList, 0, 4) as $candidate) {
        try {
            return MatchRulesEngine::hurdlePlace($state, $grid, $candidate['type'], $candidate['tile'], null, $hurdleId, $nowMs);
        } catch (LogicException) {
            continue; // too close, overlapping, or the guess was off: try the next idea
        }
    }

    return $state;
}

//a rough human sense of how good a card is here: rare chances (signals, gates) and hazards rank high
function simulateHurdleValue(array $rule, array $footprint, int $lead): float
{
    $value = match ((string)$rule['effect']) {
        HurdleEffectValue::HAZARD => 9.0,
        HurdleEffectValue::SIGNAL => 8.0,
        HurdleEffectValue::BLOCK => $rule['target'] === HurdleEffectValue::TARGET_FEATURE ? 8.5 : 6.0,
        HurdleEffectValue::SLOW => 4.0 + count($footprint) / 10,
        default => 0.0,
    };

    return $value - $lead * 0.05 + mt_rand(0, 100) / 100; // people do not always pick the best card
}

function simulateDirection(array $from, array $to): string
{
    return match (true) {
        $to['x'] < $from['x'] => 'left',
        $to['x'] > $from['x'] => 'right',
        $to['y'] < $from['y'] => 'up',
        default => 'down',
    };
}
