<?php

declare(strict_types=1);

require_once __DIR__ . '/../config/CourierMovementConfig.php';
require_once __DIR__ . '/../config/DifficultyConfig.php';
require_once __DIR__ . '/../config/HurdleConfig.php';
require_once __DIR__ . '/../constants/AbilityTypeValue.php';
require_once __DIR__ . '/../constants/HurdleEffectValue.php';
require_once __DIR__ . '/../constants/MatchStateFieldName.php';
require_once __DIR__ . '/MatchRouteFinder.php';
require_once __DIR__ . '/MatchRulesEngine.php';
require_once __DIR__ . '/MatchRulesGrid.php';

//the Courier and Saboteur bots: pure functions of the match state, the rules grid and the time
//both are modelled as humans: they react late, misjudge a little and only know what their screen shows
//(the Courier sees a hurdle after its reaction time; the Saboteur sees the Courier only at radar pings)
//the balance simulator and the live bot opponent (MatchBotService) both play through these functions
//
//courier model: reactionMs, routeNoise (0..1 misjudgement of tile costs), clientPollMs, lifePenaltyCost, turnDelayMs, stepDelayMs
//saboteur model: thinkMs, thinkJitterMs, aimErrorTiles
final class MatchBotEngine
{
    //a fixed per-tile misjudgement: the Courier's idea of how good each tile is
    //uses mt_rand, so the caller decides the seed
    public static function noiseCreate(array $grid, float $routeNoise): array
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

    //one Courier decision when it may step: returns [state, plan, moved, direction]
    //plan is ['route' => tile list, 'from' => tile, 'knownKey' => hurdle ids the route was planned around]
    public static function courierAct(array $state, array $grid, int $nowMs, array $model, array $noise, array $plan): array
    {
        $position = $state[MatchStateFieldName::COURIER][MatchStateFieldName::POSITION];

        //only hurdles placed at least one reaction time ago are on the Courier's mind
        $knownState = $state;
        $knownState[MatchStateFieldName::ACTIVE_HURDLES] = array_filter(
            $state[MatchStateFieldName::ACTIVE_HURDLES] ?? [],
            fn(array $hurdle): bool => (int)$hurdle['startedAtMs'] + (int)$model['reactionMs'] <= $nowMs
        );
        $knownKey = implode(',', array_keys($knownState[MatchStateFieldName::ACTIVE_HURDLES]));

        if (($plan['knownKey'] ?? null) !== $knownKey || ($plan['route'] ?? []) === [] || ($plan['from'] ?? null) !== $position) {
            $plan = self::courierPlan($knownState, $grid, $position, $noise, $nowMs, $model);
            $plan['knownKey'] = $knownKey;
        }

        if ($plan['route'] === []) {
            return [$state, $plan, false, null]; // boxed in: wait for hurdles to expire
        }

        $next = $plan['route'][0];
        $knownEffects = MatchRulesEngine::tileEffectsGet($knownState, $nowMs);
        $nextIndex = MatchRulesGrid::index($grid, $next['x'], $next['y']);
        $positionIndex = MatchRulesGrid::index($grid, $position['x'], $position['y']);
        $shieldActive = MatchRulesEngine::shieldIsActive($state, $nowMs);

        //a known red light ahead: wait if it turns green soon, otherwise run it (the plan already priced the life)
        $signalId = $knownEffects['redSignal'][$nextIndex] ?? null;

        if ($signalId !== null && ($knownEffects['redSignal'][$positionIndex] ?? null) !== $signalId) {
            $redUntilMs = (int)($state[MatchStateFieldName::TRAFFIC_SIGNALS][$signalId]['redUntilMs'] ?? 0);
            $waitCost = ($redUntilMs - $nowMs) / CourierMovementConfig::BASE_MOVE_DURATION_MS;

            if ($waitCost < self::lifePenalty($state, $model) && !$shieldActive) {
                return [$state, $plan, false, null];
            }
        }

        //the client's auto-stop: a red light or barrier on the next tile that reached the screen (one
        //poll) stops the Courier even before the player has reacted; the player then decides
        $assistState = $state;
        $assistState[MatchStateFieldName::ACTIVE_HURDLES] = array_filter(
            $state[MatchStateFieldName::ACTIVE_HURDLES] ?? [],
            fn(array $hurdle): bool => (int)$hurdle['startedAtMs'] + (int)$model['clientPollMs'] <= $nowMs
        );
        $assistEffects = MatchRulesEngine::tileEffectsGet($assistState, $nowMs);
        $assistStop = (isset($assistEffects['hazard'][$nextIndex]) && !isset($knownEffects['hazard'][$nextIndex]))
            || (($assistEffects['redSignal'][$nextIndex] ?? null) !== null && $signalId === null
                && ($assistEffects['redSignal'][$positionIndex] ?? null) === null);

        //on the last life a human never crashes a known barrier: it waits for it to go
        $lastLifeStop = isset($knownEffects['hazard'][$nextIndex]) && self::lifePenalty($state, $model) > (float)$model['lifePenaltyCost'];

        if (($assistStop || $lastLifeStop) && !$shieldActive) {
            return [$state, $plan, false, null];
        }

        //a known road block on the next tile: wait for it to clear (the plan found no way round)
        if (isset($knownEffects['blocked'][$nextIndex]) && !$shieldActive) {
            return [self::courierAbilitiesUse($state, $plan, $knownEffects, $grid, $nowMs), $plan, false, null];
        }

        $state = self::courierAbilitiesUse($state, $plan, $knownEffects, $grid, $nowMs);
        $direction = self::direction($position, $next);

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
    public static function lifePenalty(array $state, array $model): float
    {
        return (int)($state[MatchStateFieldName::COURIER][MatchStateFieldName::LIVES] ?? 3) <= 1 ? 1000.0 : (float)$model['lifePenaltyCost'];
    }

    private static function courierPlan(array $knownState, array $grid, array $position, array $noise, int $nowMs, array $model): array
    {
        $effects = MatchRulesEngine::tileEffectsGet($knownState, $nowMs);
        $extraCost = [];

        foreach (array_keys($effects['hazard']) as $index) {
            $extraCost[$index] = self::lifePenalty($knownState, $model);
        }

        foreach ($effects['redSignal'] as $index => $signalId) {
            $redUntilMs = (int)($knownState[MatchStateFieldName::TRAFFIC_SIGNALS][$signalId]['redUntilMs'] ?? 0);
            $extraCost[$index] = min(self::lifePenalty($knownState, $model), max(0, $redUntilMs - $nowMs) / CourierMovementConfig::BASE_MOVE_DURATION_MS);
        }

        $multiplier = $effects['slow'];

        foreach ($noise as $index => $factor) {
            $multiplier[$index] = ($multiplier[$index] ?? 1.0) * $factor;
        }

        $result = MatchRouteFinder::cheapestRoute($grid, $position, $grid['deliveryTilePoint'], $effects['blocked'], $extraCost, $multiplier);

        return ['route' => $result === null ? [] : $result['route'], 'from' => $position, 'knownKey' => null];
    }

    private static function courierAbilitiesUse(array $state, array $plan, array $knownEffects, array $grid, int $nowMs): array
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

    //one Saboteur decision: aim a hurdle ahead of where the Courier probably is now
    public static function saboteurAct(array $state, array $grid, int $nowMs, string $hurdleId, array $model): array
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
        $aimError = (int)$model['aimErrorTiles'];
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
                $routeIndex = $tilesSincePing + $lead + mt_rand(-$aimError, $aimError);

                if (!isset($route[$routeIndex])) {
                    break;
                }

                $tile = $route[$routeIndex];
                $footprint = MatchRulesEngine::hurdleFootprint($grid, $hurdleType, $tile['x'], $tile['y']);

                if ($footprint === []) {
                    continue;
                }

                $candidateList[] = ['type' => $hurdleType, 'tile' => $tile, 'value' => self::hurdleValue($rule, $footprint, $lead)];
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

    //time until the Saboteur's next decision
    public static function saboteurThinkMs(array $model): int
    {
        $jitter = (int)$model['thinkJitterMs'];

        return (int)$model['thinkMs'] + mt_rand(-$jitter, $jitter);
    }

    //a rough human sense of how good a card is here: rare chances (signals, gates) and hazards rank high
    private static function hurdleValue(array $rule, array $footprint, int $lead): float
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

    public static function direction(array $from, array $to): string
    {
        return match (true) {
            $to['x'] < $from['x'] => 'left',
            $to['x'] > $from['x'] => 'right',
            $to['y'] < $from['y'] => 'up',
            default => 'down',
        };
    }
}
