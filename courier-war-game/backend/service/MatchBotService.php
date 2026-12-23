<?php

declare(strict_types=1);

require_once __DIR__ . '/../config/BotConfig.php';
require_once __DIR__ . '/../constants/MatchStateFieldName.php';
require_once __DIR__ . '/../constants/MatchStatusValue.php';
require_once __DIR__ . '/../constants/RoleValue.php';
require_once __DIR__ . '/MatchBotEngine.php';
require_once __DIR__ . '/MatchRulesEngine.php';
require_once __DIR__ . '/MatchRulesGridService.php';

//plays the bot side of a bot match
//there is no game loop on the server: every poll and every player action first replays the bot's
//decisions, in 50 ms steps, from its last step up to now, so the bot acts at the right moments and
//always before the player's own action
//
//state['bot'] = role, intensity, lastTickMs, noiseSeed, plan (courier), lastDirection (courier),
//               nextDecisionAtMs and hurdleSequence (saboteur)
final class MatchBotService
{
    private ?MatchRulesGridService $_matchRulesGridService;

    public function __construct(?MatchRulesGridService $matchRulesGridService = null)
    {
        $this->_matchRulesGridService = $matchRulesGridService;
    }

    public static function botCreate(string $role, string $intensity, int $startedAtMs): array
    {
        return [
            'role' => $role,
            'intensity' => $intensity,
            'lastTickMs' => $startedAtMs,
            'noiseSeed' => random_int(1, 2147483647),
            'plan' => ['route' => [], 'from' => null, 'knownKey' => null],
            'lastDirection' => null,
            'nextDecisionAtMs' => $startedAtMs + BotConfig::saboteurModel($intensity)['thinkMs'],
            'hurdleSequence' => 0,
        ];
    }

    //how far the Courier is ahead, in points: delivery percent minus the share of the timer used
    //(untimed practice compares with half the route); a Courier on its last life loses DRAW_LAST_LIFE_PENALTY_PCT
    public static function courierLeadPct(array $state, int $nowMs): float
    {
        $progressPct = (float)($state['deliveryProgressPct'] ?? 0);
        $timerTotalMs = (int)($state[MatchStateFieldName::TIMER_TOTAL_MS] ?? 0);
        $timed = ($state['timerEnabled'] ?? true) !== false && $timerTotalMs > 0;
        $evenPct = 50.0;

        if ($timed) {
            $usedMs = $timerTotalMs - MatchRulesEngine::timerRemainingMs($state, $nowMs);
            $evenPct = 100.0 * $usedMs / $timerTotalMs;
        }

        $lead = $progressPct - $evenPct;

        if ((int)($state[MatchStateFieldName::COURIER][MatchStateFieldName::LIVES] ?? 2) <= 1) {
            $lead -= BotConfig::DRAW_LAST_LIFE_PENALTY_PCT;
        }

        return $lead;
    }

    //the bot answers a draw offer at once: it accepts unless it is clearly winning
    public static function drawAccepts(array $state, int $nowMs): bool
    {
        $botRole = (string)($state['bot']['role'] ?? '');
        $lead = self::courierLeadPct($state, $nowMs);

        return $botRole === RoleValue::COURIER
            ? $lead < BotConfig::DRAW_DECLINE_LEAD_PCT
            : $lead > -BotConfig::DRAW_DECLINE_LEAD_PCT;
    }

    //returns [state, changed]: changed is true when the bot moved, used an ability or placed a hurdle
    //(the bot's clock moves on either way; the caller stores the state)
    public function advance(array $state, int $nowMs): array
    {
        $bot = $state['bot'] ?? null;

        if (!is_array($bot) || (int)($state[MatchStateFieldName::STATUS] ?? -1) !== MatchStatusValue::ACTIVE) {
            return [$state, false];
        }

        $startedAtMs = (int)($state[MatchStateFieldName::STARTED_AT_MS] ?? $nowMs);
        $fromMs = max((int)($bot['lastTickMs'] ?? 0), $startedAtMs, $nowMs - BotConfig::CATCH_UP_MAX_MS);

        if ($nowMs - $fromMs < BotConfig::TICK_MS) {
            return [$state, false];
        }

        $this->_matchRulesGridService ??= new MatchRulesGridService();
        $grid = $this->_matchRulesGridService->gridForMatchStateOrNull($state);

        if ($grid === null) {
            return [$state, false];
        }

        $intensity = (string)($bot['intensity'] ?? BotConfig::INTENSITY_DEFAULT);
        $changed = false;
        $tickMs = $fromMs;

        if ($bot['role'] === RoleValue::COURIER) {
            [$state, $bot, $changed, $tickMs] = $this->courierAdvance($state, $bot, $grid, $fromMs, $nowMs, BotConfig::courierModel($intensity));
        } else {
            [$state, $bot, $changed, $tickMs] = $this->saboteurAdvance($state, $bot, $grid, $fromMs, $nowMs, BotConfig::saboteurModel($intensity));
        }

        $bot['lastTickMs'] = $tickMs;
        $state['bot'] = $bot;

        return [$state, $changed];
    }

    private function courierAdvance(array $state, array $bot, array $grid, int $fromMs, int $nowMs, array $model): array
    {
        $noise = [];

        if ((float)$model['routeNoise'] > 0) {
            mt_srand((int)$bot['noiseSeed']); // the same misjudgements for the whole match
            $noise = MatchBotEngine::noiseCreate($grid, (float)$model['routeNoise']);
            mt_srand();
        }

        $plan = is_array($bot['plan'] ?? null) ? $bot['plan'] : ['route' => [], 'from' => null, 'knownKey' => null];
        $changed = false;
        $tickMs = $fromMs;

        for ($tickMs = $fromMs + BotConfig::TICK_MS; $tickMs <= $nowMs; $tickMs += BotConfig::TICK_MS) {
            $state = MatchRulesEngine::timerExpireIfNeeded($state, $tickMs);

            if ((int)$state[MatchStateFieldName::STATUS] !== MatchStatusValue::ACTIVE) {
                break;
            }

            if ($tickMs < (int)($state[MatchStateFieldName::COURIER]['nextMoveAtMs'] ?? 0)) {
                continue;
            }

            $state = MatchRulesEngine::effectsExpire($state, $tickMs);
            $abilitiesBefore = (int)($state[MatchStateFieldName::COUNTERS]['abilitiesUsed'] ?? 0);
            [$state, $plan, $moved, $direction] = MatchBotEngine::courierAct($state, $grid, $tickMs, $model, $noise, $plan);

            if ($moved) {
                $delayMs = (int)$model['stepDelayMs'];

                if ($bot['lastDirection'] !== null && $direction !== $bot['lastDirection']) {
                    $delayMs += (int)$model['turnDelayMs'];
                }

                $state[MatchStateFieldName::COURIER]['nextMoveAtMs'] += $delayMs;
                $bot['lastDirection'] = $direction;
            }

            $changed = $changed || $moved || (int)($state[MatchStateFieldName::COUNTERS]['abilitiesUsed'] ?? 0) !== $abilitiesBefore;
        }

        $bot['plan'] = $plan;

        return [$state, $bot, $changed, $tickMs > $nowMs ? $tickMs - BotConfig::TICK_MS : $tickMs];
    }

    private function saboteurAdvance(array $state, array $bot, array $grid, int $fromMs, int $nowMs, array $model): array
    {
        $changed = false;
        $tickMs = $fromMs;

        for ($tickMs = $fromMs + BotConfig::TICK_MS; $tickMs <= $nowMs; $tickMs += BotConfig::TICK_MS) {
            $state = MatchRulesEngine::timerExpireIfNeeded($state, $tickMs);

            if ((int)$state[MatchStateFieldName::STATUS] !== MatchStatusValue::ACTIVE) {
                break;
            }

            if ($tickMs < (int)($bot['nextDecisionAtMs'] ?? 0)) {
                continue;
            }

            $bot['nextDecisionAtMs'] = $tickMs + MatchBotEngine::saboteurThinkMs($model);
            $bot['hurdleSequence'] = (int)($bot['hurdleSequence'] ?? 0) + 1;
            $hurdlesBefore = (int)($state[MatchStateFieldName::COUNTERS]['hurdlesActivated'] ?? 0);
            $state = MatchRulesEngine::effectsExpire($state, $tickMs);
            $state = MatchBotEngine::saboteurAct($state, $grid, $tickMs, 'bot-hurdle-' . $bot['hurdleSequence'], $model);
            $changed = $changed || (int)($state[MatchStateFieldName::COUNTERS]['hurdlesActivated'] ?? 0) !== $hurdlesBefore;
        }

        return [$state, $bot, $changed, $tickMs > $nowMs ? $tickMs - BotConfig::TICK_MS : $tickMs];
    }
}
