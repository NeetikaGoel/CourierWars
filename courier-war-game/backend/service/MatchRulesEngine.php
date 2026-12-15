<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/AbilityConfig.php';
require_once __DIR__ . '/../config/CourierMovementConfig.php';
require_once __DIR__ . '/../config/DifficultyConfig.php';
require_once __DIR__ . '/../config/HurdleConfig.php';
require_once __DIR__ . '/../config/MatchConfig.php';
require_once __DIR__ . '/../constants/AbilityTypeValue.php';
require_once __DIR__ . '/../constants/DirectionValue.php';
require_once __DIR__ . '/../constants/HurdleEffectValue.php';
require_once __DIR__ . '/../constants/HurdleTypeValue.php';
require_once __DIR__ . '/../constants/MatchEndReasonValue.php';
require_once __DIR__ . '/../constants/MatchStateFieldName.php';
require_once __DIR__ . '/../constants/MatchStatusValue.php';
require_once __DIR__ . '/../constants/RoleValue.php';
require_once __DIR__ . '/MatchRouteFinder.php';
require_once __DIR__ . '/MatchRulesGrid.php';

//the game rules, as pure functions of (match state, rules grid, time)
//services load and store state and handle auth and idempotency; the balance simulator calls these same functions
//rule rejections throw LogicException (422), out-of-date requests throw RuntimeException (409)
class MatchRulesEngine
{
    public const EVENT_LIFE_LOST = 'lifeLost';
    public const EVENT_SHIELD_ABSORBED = 'shieldAbsorbed';
    public const EVENT_HURDLE_PLACED = 'hurdlePlaced';
    public const EVENT_ABILITY_USED = 'abilityUsed';
    public const EVENT_DELIVERED = 'delivered';

    //route search treats a tile that costs a life as this many extra cost units (about ten seconds)
    public const ROUTE_LIFE_PENALTY_COST = 35.0;

    // ---------- time based state ----------

    //removes hurdles, red signals and abilities whose time is up
    public static function effectsExpire(array $state, int $nowMs): array
    {
        $activeHurdles = [];

        foreach (($state[MatchStateFieldName::ACTIVE_HURDLES] ?? []) as $hurdleId => $hurdle) {
            if (is_array($hurdle) && (int)($hurdle['expiresAtMs'] ?? 0) > $nowMs) {
                $activeHurdles[$hurdleId] = $hurdle;
            }
        }

        $state[MatchStateFieldName::ACTIVE_HURDLES] = $activeHurdles;
        $state[MatchStateFieldName::SABOTEUR][MatchStateFieldName::ACTIVE_HURDLE_COUNT] = count($activeHurdles);

        foreach (($state[MatchStateFieldName::TRAFFIC_SIGNALS] ?? []) as $signalId => $signal) {
            if (is_array($signal) && ($signal['stateName'] ?? 'green') === 'red' && (int)($signal['redUntilMs'] ?? 0) <= $nowMs) {
                $state[MatchStateFieldName::TRAFFIC_SIGNALS][$signalId] = [
                    'stateName' => 'green',
                    'redUntilMs' => null,
                    'activatedBySaboteur' => false,
                ];
            }
        }

        foreach (($state[MatchStateFieldName::COURIER]['abilitiesActive'] ?? []) as $abilityType => $ability) {
            if (!is_array($ability) || (int)($ability['expiresAtMs'] ?? 0) <= $nowMs) {
                unset($state[MatchStateFieldName::COURIER]['abilitiesActive'][$abilityType]);
            }
        }

        return $state;
    }

    public static function timerRemainingMs(array $state, int $nowMs): int
    {
        $status = (int)($state[MatchStateFieldName::STATUS] ?? -1);

        if (MatchConfig::matchStatusIsEnded($status)) {
            return MatchConfig::timerRemainingClamp((int)($state[MatchStateFieldName::TIMER_REMAINING_MS] ?? 0));
        }

        $timerTotalMs = (int)($state[MatchStateFieldName::TIMER_TOTAL_MS] ?? 0);
        $startedAtMs = $state[MatchStateFieldName::STARTED_AT_MS] ?? null;

        if (!is_int($startedAtMs) || $startedAtMs <= 0) {
            return MatchConfig::timerRemainingClamp($timerTotalMs);
        }

        //during the start countdown the full timer remains
        return MatchConfig::timerRemainingClamp($timerTotalMs - max(0, $nowMs - $startedAtMs));
    }

    //ends an active match whose timer ran out; the caller bumps the version and stores it when the status changed
    public static function timerExpireIfNeeded(array $state, int $nowMs): array
    {
        if ((int)($state[MatchStateFieldName::STATUS] ?? -1) !== MatchStatusValue::ACTIVE) {
            return $state;
        }

        if (self::timerRemainingMs($state, $nowMs) > 0) {
            return $state;
        }

        return self::matchEnd($state, RoleValue::SABOTEUR, MatchEndReasonValue::TIMER_EXPIRED, $nowMs);
    }

    public static function matchEnd(array $state, ?string $winnerRole, string $endReason, int $nowMs): array
    {
        $state[MatchStateFieldName::TIMER_REMAINING_MS] = self::timerRemainingMs($state, $nowMs);
        $state[MatchStateFieldName::STATUS] = $endReason === MatchEndReasonValue::DRAW ? MatchStatusValue::DRAW : MatchStatusValue::COMPLETED;
        $state[MatchStateFieldName::WINNER_ROLE] = $winnerRole;
        $state[MatchStateFieldName::END_REASON] = $endReason;
        $state[MatchStateFieldName::DRAW_OFFER] = null;
        $state['endedAtMs'] = $nowMs;

        return $state;
    }

    // ---------- Saboteur energy ----------

    //energy refills continuously from the match start; stored as a float, shown rounded down
    public static function energyAt(array $state, int $nowMs): float
    {
        $saboteur = $state[MatchStateFieldName::SABOTEUR] ?? [];
        $energy = (float)($saboteur[MatchStateFieldName::ENERGY_CURRENT] ?? 0);
        $energyMax = (float)($saboteur[MatchStateFieldName::ENERGY_MAX] ?? HurdleConfig::SABOTEUR_ENERGY_MAX);

        if ((int)($state[MatchStateFieldName::STATUS] ?? -1) !== MatchStatusValue::ACTIVE) {
            return min($energyMax, $energy);
        }

        $updatedAtMs = $saboteur['energyUpdatedAtMs'] ?? $state[MatchStateFieldName::STARTED_AT_MS] ?? null;

        if (!is_int($updatedAtMs) || $updatedAtMs <= 0 || $nowMs <= $updatedAtMs) {
            return min($energyMax, $energy);
        }

        $recoveryPerSecond = DifficultyConfig::energyRecoveryPerSecond((string)($state[MatchStateFieldName::DIFFICULTY] ?? ''));

        return min($energyMax, $energy + $recoveryPerSecond * ($nowMs - $updatedAtMs) / 1000);
    }

    public static function energySettle(array $state, int $nowMs): array
    {
        $state[MatchStateFieldName::SABOTEUR][MatchStateFieldName::ENERGY_CURRENT] = round(self::energyAt($state, $nowMs), 3);
        $state[MatchStateFieldName::SABOTEUR]['energyUpdatedAtMs'] = $nowMs;

        return $state;
    }

    // ---------- Courier ----------

    public static function courierMove(array $state, array $grid, array $from, array $to, string $direction, int $nowMs): array
    {
        self::activeRequire($state, $nowMs);

        $courier = $state[MatchStateFieldName::COURIER];
        $position = $courier[MatchStateFieldName::POSITION];

        if ((int)$from['x'] !== (int)$position['x'] || (int)$from['y'] !== (int)$position['y']) {
            throw new RuntimeException('courier position does not match server state');
        }

        $dx = (int)$to['x'] - (int)$from['x'];
        $dy = (int)$to['y'] - (int)$from['y'];

        if (abs($dx) + abs($dy) !== 1) {
            throw new LogicException('target tile is not adjacent');
        }

        if (self::directionFromDelta($dx, $dy) !== $direction) {
            throw new LogicException('direction does not match target tile');
        }

        if ($nowMs < (int)($courier['nextMoveAtMs'] ?? 0) - CourierMovementConfig::MOVE_EARLY_TOLERANCE_MS) {
            throw new RuntimeException('courier is still moving');
        }

        $toX = (int)$to['x'];
        $toY = (int)$to['y'];
        $tileCost = MatchRulesGrid::tileCost($grid, $toX, $toY);

        if ($tileCost === null) {
            throw new LogicException('target tile is not walkable');
        }

        $toIndex = MatchRulesGrid::index($grid, $toX, $toY);
        $fromIndex = MatchRulesGrid::index($grid, (int)$from['x'], (int)$from['y']);
        $effects = self::tileEffectsGet($state, $nowMs);
        $stunMs = 0;

        if (isset($effects['blocked'][$toIndex])) {
            if (!self::shieldIsActive($state, $nowMs)) {
                throw new LogicException('the road is blocked');
            }

            $state = self::shieldConsume($state, $nowMs, 'blocked');
        }

        //running a red light: only when entering the junction from outside it
        $signalId = $effects['redSignal'][$toIndex] ?? null;

        if ($signalId !== null && ($effects['redSignal'][$fromIndex] ?? null) !== $signalId) {
            [$state, $lifeLost] = self::lifeLose($state, $nowMs, HurdleTypeValue::RED_TRAFFIC_LIGHT, ['x' => $toX, 'y' => $toY]);
            $stunMs += $lifeLost ? CourierMovementConfig::LIFE_LOSS_STUN_MS : 0;
        }

        $hazardHurdleId = $effects['hazard'][$toIndex] ?? null;

        if ($hazardHurdleId !== null) {
            $hazardType = (string)$state[MatchStateFieldName::ACTIVE_HURDLES][$hazardHurdleId]['hurdleType'];
            [$state, $lifeLost] = self::lifeLose($state, $nowMs, $hazardType, ['x' => $toX, 'y' => $toY]);
            $stunMs += $lifeLost ? CourierMovementConfig::LIFE_LOSS_STUN_MS : 0;
            unset($state[MatchStateFieldName::ACTIVE_HURDLES][$hazardHurdleId]); // a hazard is used up once hit
            $state[MatchStateFieldName::SABOTEUR][MatchStateFieldName::ACTIVE_HURDLE_COUNT] = count($state[MatchStateFieldName::ACTIVE_HURDLES]);
        }

        $stepMs = self::stepDurationMs($state, $tileCost, (float)($effects['slow'][$toIndex] ?? 1.0), $nowMs);

        $state[MatchStateFieldName::COURIER][MatchStateFieldName::POSITION] = ['x' => $toX, 'y' => $toY];
        $state[MatchStateFieldName::COURIER][MatchStateFieldName::DIRECTION] = $direction;
        $state[MatchStateFieldName::COURIER]['nextMoveAtMs'] = $nowMs + $stepMs + $stunMs;
        $state[MatchStateFieldName::COURIER]['stepCount'] = (int)($courier['stepCount'] ?? 0) + 1;
        $state['lastMovement'] = [
            'from' => ['x' => (int)$from['x'], 'y' => (int)$from['y']],
            'to' => ['x' => $toX, 'y' => $toY],
            'direction' => $direction,
            'movementDelayMs' => $stepMs,
            'stunMs' => $stunMs,
            'atMs' => $nowMs,
        ];
        $state = self::positionLogAppend($state, $nowMs, $toX, $toY);
        $state['deliveryProgressPct'] = self::progressPct($grid, ['x' => $toX, 'y' => $toY]);

        if ((int)$state[MatchStateFieldName::STATUS] !== MatchStatusValue::ACTIVE) {
            return $state; // the last life was lost on this step
        }

        if (MatchRulesGrid::isDelivery($grid, $toX, $toY)) {
            $state['deliveryProgressPct'] = MatchConfig::DELIVERY_PROGRESS_MAX;
            $state = self::eventAdd($state, $nowMs, self::EVENT_DELIVERED, [], [RoleValue::COURIER, RoleValue::SABOTEUR]);
            $state = self::matchEnd($state, RoleValue::COURIER, MatchEndReasonValue::DELIVERED, $nowMs);
        }

        return $state;
    }

    //how long entering a tile takes
    public static function stepDurationMs(array $state, float $tileCost, float $slowMultiplier, int $nowMs): int
    {
        $boost = $state[MatchStateFieldName::COURIER]['abilitiesActive'][AbilityTypeValue::SPEED_BOOST] ?? null;
        $boostMultiplier = (is_array($boost) && (int)($boost['expiresAtMs'] ?? 0) > $nowMs)
            ? (float)($boost['movementMultiplier'] ?? AbilityConfig::SPEED_BOOST_MOVEMENT_MULTIPLIER)
            : 1.0;

        return (int)round(CourierMovementConfig::BASE_MOVE_DURATION_MS * $tileCost * $slowMultiplier * $boostMultiplier);
    }

    public static function abilityUse(array $state, string $abilityType, int $nowMs): array
    {
        self::activeRequire($state, $nowMs);

        if (!AbilityConfig::abilityExists($abilityType)) {
            throw new LogicException('ability is not available');
        }

        $cooldownUntilMs = (int)($state[MatchStateFieldName::COURIER]['cooldowns'][$abilityType] ?? 0);

        if ($cooldownUntilMs > $nowMs) {
            throw new LogicException('ability is on cooldown');
        }

        $active = [
            'startedAtMs' => $nowMs,
            'expiresAtMs' => $nowMs + AbilityConfig::durationMsFor($abilityType),
        ];

        if ($abilityType === AbilityTypeValue::SPEED_BOOST) {
            $active['movementMultiplier'] = AbilityConfig::SPEED_BOOST_MOVEMENT_MULTIPLIER;
        }

        if ($abilityType === AbilityTypeValue::SHIELD) {
            $active['remainingBlockCount'] = AbilityConfig::SHIELD_BLOCKED_EFFECT_COUNT;
        }

        $state[MatchStateFieldName::COURIER]['abilitiesActive'][$abilityType] = $active;
        $state[MatchStateFieldName::COURIER]['cooldowns'][$abilityType] = $nowMs + AbilityConfig::cooldownMsFor($abilityType);
        $state[MatchStateFieldName::COUNTERS]['abilitiesUsed'] = (int)($state[MatchStateFieldName::COUNTERS]['abilitiesUsed'] ?? 0) + 1;
        $state[MatchStateFieldName::COUNTERS]['abilityCounts'][$abilityType] = (int)($state[MatchStateFieldName::COUNTERS]['abilityCounts'][$abilityType] ?? 0) + 1;

        return self::eventAdd($state, $nowMs, self::EVENT_ABILITY_USED, ['abilityType' => $abilityType], [RoleValue::COURIER, RoleValue::SABOTEUR]);
    }

    // ---------- Saboteur ----------

    public static function hurdlePlace(array $state, array $grid, string $hurdleType, array $target, ?int $durationMsRequested, string $hurdleId, int $nowMs): array
    {
        self::activeRequire($state, $nowMs);

        $rule = HurdleConfig::ruleFor($hurdleType);

        if ($rule === [] || !HurdleConfig::isEnabled($hurdleType)) {
            throw new LogicException('hurdle is not available');
        }

        $x = (int)$target['x'];
        $y = (int)$target['y'];

        if (!MatchRulesGrid::isWalkable($grid, $x, $y)) {
            throw new LogicException('hurdles go on roads');
        }

        if (MatchRulesGrid::isStart($grid, $x, $y) || MatchRulesGrid::isDelivery($grid, $x, $y)) {
            throw new LogicException('hurdle cannot be placed on start or delivery');
        }

        $tileIndexes = self::hurdleFootprint($grid, $hurdleType, $x, $y);

        if ($tileIndexes === []) {
            throw new LogicException(self::targetRequirementMessage((string)$rule['target']));
        }

        $courierPosition = $state[MatchStateFieldName::COURIER][MatchStateFieldName::POSITION];

        foreach ($tileIndexes as $index) {
            $point = MatchRulesGrid::pointFromIndex($grid, $index);
            $distance = abs($point['x'] - (int)$courierPosition['x']) + abs($point['y'] - (int)$courierPosition['y']);

            if ($distance < HurdleConfig::courierDistanceMinTiles($hurdleType)) {
                throw new LogicException('too close to the Courier');
            }
        }

        if (HurdleConfig::COURIER_ZONE_PROTECTED
            && MatchRulesGrid::zoneIdAt($grid, $x, $y) === MatchRulesGrid::zoneIdAt($grid, (int)$courierPosition['x'], (int)$courierPosition['y'])) {
            throw new LogicException('hurdle cannot be placed in the Courier\'s zone');
        }

        $state = self::effectsExpire($state, $nowMs);
        $occupied = self::occupiedIndexSet($state);

        foreach ($tileIndexes as $index) {
            if (isset($occupied[$index])) {
                throw new LogicException('another hurdle is already there');
            }
        }

        $signalId = null;

        if ((string)$rule['effect'] === HurdleEffectValue::SIGNAL) {
            $signalId = (string)$grid['signalIdByIndex'][MatchRulesGrid::index($grid, $x, $y)];
            $signal = $state[MatchStateFieldName::TRAFFIC_SIGNALS][$signalId] ?? [];

            if (($signal['stateName'] ?? 'green') === 'red') {
                throw new LogicException('traffic signal is already red');
            }
        }

        $difficulty = (string)($state[MatchStateFieldName::DIFFICULTY] ?? '');

        if (count($state[MatchStateFieldName::ACTIVE_HURDLES]) >= DifficultyConfig::activeHurdleCountMax($difficulty)) {
            throw new LogicException('active hurdle limit reached');
        }

        if ((int)($state[MatchStateFieldName::SABOTEUR][MatchStateFieldName::COOLDOWNS][$hurdleType] ?? 0) > $nowMs) {
            throw new LogicException('hurdle is on cooldown');
        }

        $state = self::energySettle($state, $nowMs);
        $energyCost = (int)$rule['energyCost'];

        if ((float)$state[MatchStateFieldName::SABOTEUR][MatchStateFieldName::ENERGY_CURRENT] < $energyCost) {
            throw new LogicException('not enough energy');
        }

        $durationMs = HurdleConfig::durationMsResolve($hurdleType, $durationMsRequested, DifficultyConfig::hurdleDurationMultiplier($difficulty));
        $hurdle = [
            'id' => $hurdleId,
            'hurdleType' => $hurdleType,
            'effect' => (string)$rule['effect'],
            'tilePoint' => ['x' => $x, 'y' => $y],
            'tileIndexes' => $tileIndexes,
            'startedAtMs' => $nowMs,
            'expiresAtMs' => $nowMs + $durationMs,
            'energyCost' => $energyCost,
        ];

        if ($signalId !== null) {
            $hurdle['signalId'] = $signalId;
            $state[MatchStateFieldName::TRAFFIC_SIGNALS][$signalId] = [
                'stateName' => 'red',
                'redUntilMs' => $nowMs + $durationMs,
                'activatedBySaboteur' => true,
            ];
        }

        if (isset($rule['movementMultiplier'])) {
            $hurdle['movementMultiplier'] = (float)$rule['movementMultiplier'];
        }

        $state[MatchStateFieldName::ACTIVE_HURDLES][$hurdleId] = $hurdle;
        $state[MatchStateFieldName::SABOTEUR][MatchStateFieldName::ACTIVE_HURDLE_COUNT] = count($state[MatchStateFieldName::ACTIVE_HURDLES]);
        $state[MatchStateFieldName::SABOTEUR][MatchStateFieldName::ENERGY_CURRENT] = round((float)$state[MatchStateFieldName::SABOTEUR][MatchStateFieldName::ENERGY_CURRENT] - $energyCost, 3);
        $state[MatchStateFieldName::SABOTEUR][MatchStateFieldName::ENERGY_SPENT] = (int)($state[MatchStateFieldName::SABOTEUR][MatchStateFieldName::ENERGY_SPENT] ?? 0) + $energyCost;
        $state[MatchStateFieldName::SABOTEUR][MatchStateFieldName::COOLDOWNS][$hurdleType] = $nowMs + (int)$rule['cooldownMs'];
        $state[MatchStateFieldName::COUNTERS]['hurdlesActivated'] = (int)($state[MatchStateFieldName::COUNTERS]['hurdlesActivated'] ?? 0) + 1;
        $state[MatchStateFieldName::COUNTERS]['hurdleCounts'][$hurdleType] = (int)($state[MatchStateFieldName::COUNTERS]['hurdleCounts'][$hurdleType] ?? 0) + 1;

        return self::eventAdd($state, $nowMs, self::EVENT_HURDLE_PLACED, ['hurdleType' => $hurdleType, 'tilePoint' => ['x' => $x, 'y' => $y]], [RoleValue::COURIER, RoleValue::SABOTEUR]);
    }

    //tiles a hurdle would cover if placed at (x, y); empty when the type cannot go there
    public static function hurdleFootprint(array $grid, string $hurdleType, int $x, int $y): array
    {
        $rule = HurdleConfig::ruleFor($hurdleType);

        if ($rule === [] || !MatchRulesGrid::isWalkable($grid, $x, $y)) {
            return [];
        }

        $index = MatchRulesGrid::index($grid, $x, $y);
        $target = (string)$rule['target'];

        if ($target === HurdleEffectValue::TARGET_SIGNAL) {
            $signalId = $grid['signalIdByIndex'][$index] ?? null;

            return $signalId === null ? [] : array_values(array_map('intval', $grid['signalTileListById'][$signalId] ?? []));
        }

        if ($target === HurdleEffectValue::TARGET_FEATURE) {
            $featureKey = $grid['featureKeyByIndex'][$index] ?? null;
            $tileList = $featureKey === null ? [] : array_values(array_map('intval', $grid['featureTileListByKey'][$featureKey] ?? []));

            return self::withoutStartAndDelivery($grid, $tileList);
        }

        if ($target === HurdleEffectValue::TARGET_INTERSECTION && !isset($grid['intersectionIndexSet'][$index])) {
            return [];
        }

        return self::withoutStartAndDelivery($grid, self::roadFootprint($grid, $x, $y, max(1, (int)($rule['footprintAlongTiles'] ?? 1))));
    }

    //the full width of the road at (x, y), repeated for a few tiles along the road
    public static function roadFootprint(array $grid, int $x, int $y, int $alongTiles): array
    {
        $horizontalRun = self::walkableRunLength($grid, $x, $y, 1, 0);
        $verticalRun = self::walkableRunLength($grid, $x, $y, 0, 1);
        $roadIsHorizontal = $horizontalRun >= $verticalRun;
        [$alongX, $alongY] = $roadIsHorizontal ? [1, 0] : [0, 1];
        [$crossX, $crossY] = $roadIsHorizontal ? [0, 1] : [1, 0];

        //cross section: grow both ways across the road while the road class matches, up to the widest road
        $roadCode = MatchRulesGrid::roadCode($grid, $x, $y);
        $crossOffsets = [0];
        $negative = 1;
        $positive = 1;
        $negativeOpen = true;
        $positiveOpen = true;

        while (count($crossOffsets) < HurdleConfig::ROAD_FOOTPRINT_WIDTH_MAX_TILES && ($negativeOpen || $positiveOpen)) {
            if ($positiveOpen) {
                $px = $x + $crossX * $positive;
                $py = $y + $crossY * $positive;

                if (MatchRulesGrid::isWalkable($grid, $px, $py) && MatchRulesGrid::roadCode($grid, $px, $py) === $roadCode) {
                    $crossOffsets[] = $positive;
                    $positive++;
                } else {
                    $positiveOpen = false;
                }
            }

            if (count($crossOffsets) >= HurdleConfig::ROAD_FOOTPRINT_WIDTH_MAX_TILES) {
                break;
            }

            if ($negativeOpen) {
                $nx = $x - $crossX * $negative;
                $ny = $y - $crossY * $negative;

                if (MatchRulesGrid::isWalkable($grid, $nx, $ny) && MatchRulesGrid::roadCode($grid, $nx, $ny) === $roadCode) {
                    $crossOffsets[] = -$negative;
                    $negative++;
                } else {
                    $negativeOpen = false;
                }
            }
        }

        $alongStart = -intdiv($alongTiles - 1, 2);
        $tileList = [];

        for ($along = $alongStart; $along < $alongStart + $alongTiles; $along++) {
            foreach ($crossOffsets as $cross) {
                $tileX = $x + $alongX * $along + $crossX * $cross;
                $tileY = $y + $alongY * $along + $crossY * $cross;

                if (MatchRulesGrid::isWalkable($grid, $tileX, $tileY)) {
                    $tileList[] = MatchRulesGrid::index($grid, $tileX, $tileY);
                }
            }
        }

        return array_values(array_unique($tileList));
    }

    // ---------- views ----------

    //what active hurdles and red signals do to each tile right now
    //returns ['blocked' => [index => hurdleId], 'hazard' => [index => hurdleId], 'slow' => [index => multiplier], 'redSignal' => [index => signalId]]
    public static function tileEffectsGet(array $state, int $nowMs): array
    {
        $effects = ['blocked' => [], 'hazard' => [], 'slow' => [], 'redSignal' => []];

        foreach (($state[MatchStateFieldName::ACTIVE_HURDLES] ?? []) as $hurdleId => $hurdle) {
            if (!is_array($hurdle) || (int)($hurdle['expiresAtMs'] ?? 0) <= $nowMs) {
                continue;
            }

            $effect = (string)($hurdle['effect'] ?? '');

            foreach (($hurdle['tileIndexes'] ?? []) as $index) {
                $index = (int)$index;

                if ($effect === HurdleEffectValue::BLOCK) {
                    $effects['blocked'][$index] = $hurdleId;
                } elseif ($effect === HurdleEffectValue::HAZARD) {
                    $effects['hazard'][$index] = $hurdleId;
                } elseif ($effect === HurdleEffectValue::SLOW) {
                    $effects['slow'][$index] = max((float)($effects['slow'][$index] ?? 1.0), (float)($hurdle['movementMultiplier'] ?? 1.0));
                } elseif ($effect === HurdleEffectValue::SIGNAL) {
                    $effects['redSignal'][$index] = (string)($hurdle['signalId'] ?? $hurdleId);
                }
            }
        }

        return $effects;
    }

    //route the Courier is shown: safestRoute avoids active hurdles, shortestRoute ignores them
    public static function routeGet(array $grid, array $state, string $routeMode, int $nowMs): array
    {
        $from = $state[MatchStateFieldName::COURIER][MatchStateFieldName::POSITION];

        if ($routeMode === DifficultyConfig::ROUTE_HELP_SHORTEST) {
            return MatchRouteFinder::shortestRouteOnEmptyMap($grid, $from);
        }

        if ($routeMode !== DifficultyConfig::ROUTE_HELP_SAFEST) {
            return [];
        }

        $effects = self::tileEffectsGet($state, $nowMs);
        $extraCost = [];

        foreach (array_keys($effects['hazard']) as $index) {
            $extraCost[$index] = self::ROUTE_LIFE_PENALTY_COST;
        }

        foreach (array_keys($effects['redSignal']) as $index) {
            $extraCost[$index] = self::ROUTE_LIFE_PENALTY_COST;
        }

        $result = MatchRouteFinder::cheapestRoute($grid, $from, $grid['deliveryTilePoint'], $effects['blocked'], $extraCost, $effects['slow']);

        return $result === null ? [] : $result['route'];
    }

    //route help mode right now: the difficulty's mode, or safestRoute while Reveal Route is active
    public static function routeModeGet(array $state, int $nowMs): string
    {
        $reveal = $state[MatchStateFieldName::COURIER]['abilitiesActive'][AbilityTypeValue::REVEAL_ROUTE] ?? null;

        if (is_array($reveal) && (int)($reveal['expiresAtMs'] ?? 0) > $nowMs) {
            return DifficultyConfig::ROUTE_HELP_SAFEST;
        }

        return DifficultyConfig::routeHelp((string)($state[MatchStateFieldName::DIFFICULTY] ?? ''));
    }

    //delivery progress along the cheapest route, 0 at the start and 100 at delivery
    public static function progressPct(array $grid, array $point): int
    {
        $start = $grid['startTilePoint'];
        $total = MatchRulesGrid::distanceToDelivery($grid, (int)$start['x'], (int)$start['y']);
        $remaining = MatchRulesGrid::distanceToDelivery($grid, (int)$point['x'], (int)$point['y']);

        if ($total === null || $total <= 0 || $remaining === null) {
            return 0;
        }

        return MatchConfig::deliveryProgressClamp((int)floor((1 - $remaining / $total) * 100));
    }

    //what the Saboteur's radar shows: the Courier's tile at the last ping and a few earlier pings
    public static function radarGet(array $state, int $nowMs): array
    {
        $startedAtMs = $state[MatchStateFieldName::STARTED_AT_MS] ?? null;
        $intervalMs = DifficultyConfig::radarPingIntervalMs((string)($state[MatchStateFieldName::DIFFICULTY] ?? ''));
        $log = $state[MatchStateFieldName::COURIER]['positionLog'] ?? [];

        if (!is_int($startedAtMs) || $startedAtMs <= 0 || $log === []) {
            $position = $state[MatchStateFieldName::COURIER][MatchStateFieldName::POSITION] ?? ['x' => 0, 'y' => 0];

            return ['intervalMs' => $intervalMs, 'lastPingAtMs' => null, 'nextPingAtMs' => null, 'position' => $position, 'trail' => []];
        }

        $status = (int)($state[MatchStateFieldName::STATUS] ?? -1);
        $endedAtMs = $state['endedAtMs'] ?? null;
        $viewMs = (MatchConfig::matchStatusIsEnded($status) && is_int($endedAtMs)) ? $endedAtMs : $nowMs;
        $pingIndex = intdiv(max(0, $viewMs - $startedAtMs), $intervalMs);
        $lastPingAtMs = $startedAtMs + $pingIndex * $intervalMs;
        $trail = [];

        for ($back = 1; $back <= MatchConfig::RADAR_TRAIL_PING_COUNT && $pingIndex - $back >= 0; $back++) {
            $pingAtMs = $startedAtMs + ($pingIndex - $back) * $intervalMs;
            $trail[] = self::positionAt($log, $pingAtMs) + ['atMs' => $pingAtMs];
        }

        return [
            'intervalMs' => $intervalMs,
            'lastPingAtMs' => $lastPingAtMs,
            'nextPingAtMs' => $lastPingAtMs + $intervalMs,
            'position' => self::positionAt($log, $lastPingAtMs),
            'trail' => $trail,
        ];
    }

    public static function shieldIsActive(array $state, int $nowMs): bool
    {
        $shield = $state[MatchStateFieldName::COURIER]['abilitiesActive'][AbilityTypeValue::SHIELD] ?? null;

        return is_array($shield) && (int)($shield['expiresAtMs'] ?? 0) > $nowMs && (int)($shield['remainingBlockCount'] ?? 0) > 0;
    }

    public static function eventAdd(array $state, int $nowMs, string $type, array $data, array $visibleToRoleList): array
    {
        $sequence = (int)($state['eventSequence'] ?? 0) + 1;
        $state['eventSequence'] = $sequence;
        $state['events'][] = ['id' => $sequence, 'type' => $type, 'atMs' => $nowMs, 'visibleTo' => $visibleToRoleList] + $data;
        $state['events'] = array_slice($state['events'], -MatchConfig::MATCH_EVENT_LIST_MAX);

        return $state;
    }

    // ---------- helpers ----------

    private static function activeRequire(array $state, ?int $nowMs = null): void
    {
        if ((int)($state[MatchStateFieldName::STATUS] ?? -1) !== MatchStatusValue::ACTIVE) {
            throw new LogicException('match is not active');
        }

        $startedAtMs = $state[MatchStateFieldName::STARTED_AT_MS] ?? null;

        if ($nowMs !== null && is_int($startedAtMs) && $nowMs < $startedAtMs) {
            throw new LogicException('match has not started yet');
        }
    }

    //returns [state, true when a life was actually lost (false when the shield absorbed it)]
    private static function lifeLose(array $state, int $nowMs, string $cause, array $tilePoint): array
    {
        if (self::shieldIsActive($state, $nowMs)) {
            return [self::shieldConsume($state, $nowMs, $cause), false];
        }

        $lives = max(0, (int)$state[MatchStateFieldName::COURIER][MatchStateFieldName::LIVES] - 1);
        $state[MatchStateFieldName::COURIER][MatchStateFieldName::LIVES] = $lives;
        $state[MatchStateFieldName::COUNTERS]['livesLost'] = (int)($state[MatchStateFieldName::COUNTERS]['livesLost'] ?? 0) + 1;
        $state = self::eventAdd($state, $nowMs, self::EVENT_LIFE_LOST, ['cause' => $cause, 'livesRemaining' => $lives, 'tilePoint' => $tilePoint], [RoleValue::COURIER, RoleValue::SABOTEUR]);

        if ($lives <= 0) {
            $state = self::matchEnd($state, RoleValue::SABOTEUR, MatchEndReasonValue::COURIER_LIVES_ZERO, $nowMs);
        }

        return [$state, true];
    }

    private static function shieldConsume(array $state, int $nowMs, string $cause): array
    {
        $remaining = (int)($state[MatchStateFieldName::COURIER]['abilitiesActive'][AbilityTypeValue::SHIELD]['remainingBlockCount'] ?? 0) - 1;

        if ($remaining <= 0) {
            unset($state[MatchStateFieldName::COURIER]['abilitiesActive'][AbilityTypeValue::SHIELD]);
        } else {
            $state[MatchStateFieldName::COURIER]['abilitiesActive'][AbilityTypeValue::SHIELD]['remainingBlockCount'] = $remaining;
        }

        return self::eventAdd($state, $nowMs, self::EVENT_SHIELD_ABSORBED, ['cause' => $cause], [RoleValue::COURIER, RoleValue::SABOTEUR]);
    }

    //keeps only the moves the radar can still show
    private static function positionLogAppend(array $state, int $nowMs, int $x, int $y): array
    {
        $log = $state[MatchStateFieldName::COURIER]['positionLog'] ?? [];
        $log[] = [$nowMs, $x, $y];
        $keepFromMs = $nowMs - DifficultyConfig::radarPingIntervalMsMax() * (MatchConfig::RADAR_TRAIL_PING_COUNT + 2);
        $firstKept = 0;

        //the entry just before the cut is still the position at the oldest ping, so keep it
        foreach ($log as $logIndex => $entry) {
            if ((int)$entry[0] <= $keepFromMs) {
                $firstKept = $logIndex;
            }
        }

        $state[MatchStateFieldName::COURIER]['positionLog'] = array_values(array_slice($log, $firstKept));

        return $state;
    }

    private static function positionAt(array $log, int $atMs): array
    {
        $position = ['x' => (int)$log[0][1], 'y' => (int)$log[0][2]];

        foreach ($log as $entry) {
            if ((int)$entry[0] > $atMs) {
                break;
            }

            $position = ['x' => (int)$entry[1], 'y' => (int)$entry[2]];
        }

        return $position;
    }

    private static function occupiedIndexSet(array $state): array
    {
        $occupied = [];

        foreach (($state[MatchStateFieldName::ACTIVE_HURDLES] ?? []) as $hurdle) {
            foreach (($hurdle['tileIndexes'] ?? []) as $index) {
                $occupied[(int)$index] = true;
            }
        }

        return $occupied;
    }

    private static function walkableRunLength(array $grid, int $x, int $y, int $stepX, int $stepY): int
    {
        $length = 1;

        foreach ([1, -1] as $sign) {
            for ($step = 1; $step <= 6; $step++) {
                if (!MatchRulesGrid::isWalkable($grid, $x + $stepX * $step * $sign, $y + $stepY * $step * $sign)) {
                    break;
                }

                $length++;
            }
        }

        return $length;
    }

    private static function withoutStartAndDelivery(array $grid, array $tileList): array
    {
        $result = [];

        foreach ($tileList as $index) {
            $point = MatchRulesGrid::pointFromIndex($grid, (int)$index);

            if (!MatchRulesGrid::isStart($grid, $point['x'], $point['y']) && !MatchRulesGrid::isDelivery($grid, $point['x'], $point['y'])) {
                $result[] = (int)$index;
            }
        }

        return $result;
    }

    private static function targetRequirementMessage(string $target): string
    {
        return match ($target) {
            HurdleEffectValue::TARGET_SIGNAL => 'red light needs a junction with a traffic signal',
            HurdleEffectValue::TARGET_FEATURE => 'closed gate needs a bridge, tunnel or shortcut',
            HurdleEffectValue::TARGET_INTERSECTION => 'this hurdle needs a junction',
            default => 'hurdles go on roads',
        };
    }

    private static function directionFromDelta(int $dx, int $dy): string
    {
        return match (true) {
            $dx === -1 => DirectionValue::LEFT,
            $dx === 1 => DirectionValue::RIGHT,
            $dy === -1 => DirectionValue::UP,
            default => DirectionValue::DOWN,
        };
    }
}
