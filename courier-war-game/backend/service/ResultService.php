<?php

declare(strict_types=1);

require_once __DIR__ . '/../auth/AuthContext.php';
require_once __DIR__ . '/../config/DifficultyConfig.php';
require_once __DIR__ . '/../config/MatchConfig.php';
require_once __DIR__ . '/../constants/MatchEndReasonValue.php';
require_once __DIR__ . '/../constants/MatchStateFieldName.php';
require_once __DIR__ . '/../utility/Clock.php';
require_once __DIR__ . '/MatchHistoryService.php';
require_once __DIR__ . '/MatchRulesEngine.php';
require_once __DIR__ . '/MatchStateService.php';
require_once __DIR__ . '/PollingStateService.php';

//result of an ended match; ends a timed-out match and retries the history save if an earlier save failed
class ResultService
{
    private MatchStateService $_matchStateService;

    private PollingStateService $_pollingStateService;

    public function __construct(?MatchStateService $matchStateService = null, ?MatchHistoryService $matchHistoryService = null)
    {
        $this->_matchStateService = $matchStateService ?? new MatchStateService();
        $this->_pollingStateService = new PollingStateService($this->_matchStateService, null, $matchHistoryService);
    }

    public function resultGet(AuthContext $authContext, int $matchId): array
    {
        $matchState = $this->_matchStateService->matchStateRequire($matchId);
        $assignedRole = $this->_matchStateService->participantRoleRequire($authContext, $matchState);
        $nowMs = Clock::unixMilliseconds();

        $matchState = $this->_pollingStateService->endedStateSettle($matchState, $nowMs);

        if (!MatchConfig::matchStatusIsEnded((int)($matchState[MatchStateFieldName::STATUS] ?? -1))) {
            throw new RuntimeException('match result is not ready');
        }

        return $this->resultPayloadCreate($matchState, $assignedRole, $nowMs);
    }

    private function resultPayloadCreate(array $matchState, string $assignedRole, int $nowMs): array
    {
        $courier = $matchState[MatchStateFieldName::COURIER] ?? [];
        $saboteur = $matchState[MatchStateFieldName::SABOTEUR] ?? [];
        $counters = $matchState[MatchStateFieldName::COUNTERS] ?? [];
        $timerTotalMs = (int)$matchState[MatchStateFieldName::TIMER_TOTAL_MS];
        $timerRemainingMs = MatchRulesEngine::timerRemainingMs($matchState, $nowMs);
        $startedAtMs = $matchState[MatchStateFieldName::STARTED_AT_MS] ?? null;
        $endedAtMs = $matchState['endedAtMs'] ?? null;
        $matchTimeMs = (is_int($startedAtMs) && is_int($endedAtMs)) ? max(0, $endedAtMs - $startedAtMs) : max(0, $timerTotalMs - $timerRemainingMs);

        return [
            'matchId' => (int)$matchState[MatchStateFieldName::MATCH_ID],
            'assignedRole' => $assignedRole,
            'winnerRole' => $matchState[MatchStateFieldName::WINNER_ROLE] ?? 'draw',
            'endReason' => $matchState[MatchStateFieldName::END_REASON] ?? MatchEndReasonValue::DRAW,
            'difficulty' => (string)($matchState[MatchStateFieldName::DIFFICULTY] ?? 'medium'),
            'mapVersion' => (string)($matchState[MatchStateFieldName::MAP_VERSION] ?? 'v1'),
            'mapGenerationVersion' => (string)($matchState[MatchStateFieldName::MAP_GENERATION_VERSION] ?? 'city_map_generation_v7'),
            'mapSeed' => (int)($matchState[MatchStateFieldName::MAP_SEED] ?? 0),
            'matchTimeMs' => $matchTimeMs,
            'timerTotalMs' => $timerTotalMs,
            'timeRemainingMs' => $timerRemainingMs,
            'courierLivesRemaining' => (int)($courier[MatchStateFieldName::LIVES] ?? 0),
            'courierLivesStart' => DifficultyConfig::courierLives((string)($matchState[MatchStateFieldName::DIFFICULTY] ?? '')),
            'courierStepCount' => (int)($courier['stepCount'] ?? 0),
            'livesLost' => (int)($counters['livesLost'] ?? 0),
            'deliveryProgressPct' => MatchConfig::deliveryProgressClamp((int)($matchState['deliveryProgressPct'] ?? 0)),
            'obstacleEnergySpent' => (int)($saboteur[MatchStateFieldName::ENERGY_SPENT] ?? 0),
            'obstacleEnergyRemaining' => (int)floor((float)($saboteur[MatchStateFieldName::ENERGY_CURRENT] ?? 0)),
            'obstacleEnergyMax' => (int)($saboteur[MatchStateFieldName::ENERGY_MAX] ?? 0),
            'hurdlesActivated' => (int)($counters['hurdlesActivated'] ?? 0),
            'abilitiesUsed' => (int)($counters['abilitiesUsed'] ?? 0),
            'hurdleCounts' => $counters['hurdleCounts'] ?? [],
            'abilityCounts' => $counters['abilityCounts'] ?? [],
            'courierName' => $courier[MatchStateFieldName::NAME] ?? $courier[MatchStateFieldName::USERNAME] ?? 'Courier',
            'saboteurName' => $saboteur[MatchStateFieldName::NAME] ?? $saboteur[MatchStateFieldName::USERNAME] ?? 'Saboteur',
            'historySaved' => isset($matchState['historyRecordedAtMs']),
            'mode' => (string)($matchState['mode'] ?? 'online'),
            'timerEnabled' => (bool)($matchState['timerEnabled'] ?? true),
            'opponentIsBot' => isset($matchState['bot']),
            'botIntensity' => isset($matchState['bot']) ? (string)($matchState['bot']['intensity'] ?? '') : null,
            'cityPlan' => isset($matchState['cityPlan']) ? (string)$matchState['cityPlan'] : null,
        ];
    }
}
