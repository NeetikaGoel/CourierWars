<?php

declare(strict_types=1);

require_once __DIR__ . '/../auth/AuthContext.php';
require_once __DIR__ . '/../config/MapGenerationConfig.php';
require_once __DIR__ . '/../config/MatchConfig.php';
require_once __DIR__ . '/../constants/MatchStateFieldName.php';
require_once __DIR__ . '/../constants/MatchStatusValue.php';
require_once __DIR__ . '/../constants/RoleValue.php';
require_once __DIR__ . '/../utility/Clock.php';
require_once __DIR__ . '/MatchBotService.php';
require_once __DIR__ . '/MatchHistoryService.php';
require_once __DIR__ . '/MatchRulesEngine.php';
require_once __DIR__ . '/MatchRulesGridService.php';
require_once __DIR__ . '/MatchStateService.php';

//returns the match state as each player may see it
//the Courier gets route help; the Saboteur gets radar pings instead of the Courier's live position
class PollingStateService
{
    private const WAITING_HEARTBEAT_STORE_MS = 2000; // a waiting poll stores its time at most this often

    private MatchStateService $_matchStateService;

    private ?MatchRulesGridService $_matchRulesGridService;

    private MatchHistoryService $_matchHistoryService;

    private ?MatchBotService $_matchBotService = null;

    public function __construct(
        ?MatchStateService $matchStateService = null,
        ?MatchRulesGridService $matchRulesGridService = null,
        ?MatchHistoryService $matchHistoryService = null
    ) {
        $this->_matchStateService = $matchStateService ?? new MatchStateService();
        $this->_matchRulesGridService = $matchRulesGridService;
        $this->_matchHistoryService = $matchHistoryService ?? new MatchHistoryService();
    }

    public function matchStateGet(AuthContext $authContext, int $matchId, int $knownVersion): array
    {
        $matchState = $this->_matchStateService->matchStateRequire($matchId);
        $assignedRole = $this->_matchStateService->participantRoleRequire($authContext, $matchState);
        $nowMs = Clock::unixMilliseconds();

        $matchState = $this->endedStateSettle($matchState, $nowMs);
        $matchState = $this->waitingHeartbeatStore($matchState, $nowMs);

        $serverVersion = (int)($matchState[MatchStateFieldName::STATE_VERSION] ?? 0);

        return $this->viewForRole($matchState, $assignedRole, $knownVersion !== $serverVersion, $nowMs);
    }

    //plays the bot up to now (bot matches), ends a match whose timer ran out and saves finished matches
    //to history, storing the state when any of them changed it
    public function endedStateSettle(array $matchState, int $nowMs): array
    {
        $changed = false;
        $statusBefore = (int)($matchState[MatchStateFieldName::STATUS] ?? -1);

        if (isset($matchState['bot'])) {
            $this->_matchBotService ??= new MatchBotService($this->_matchRulesGridService);
            $botTickBefore = (int)($matchState['bot']['lastTickMs'] ?? 0);
            [$matchState, $botActed] = $this->_matchBotService->advance($matchState, $nowMs);
            $changed = (int)($matchState['bot']['lastTickMs'] ?? 0) !== $botTickBefore;

            if ($botActed) {
                $matchState = $this->_matchStateService->stateVersionIncrement($matchState); // the player sees the bot's move
            }
        }

        $matchState = MatchRulesEngine::timerExpireIfNeeded($matchState, $nowMs);

        if ((int)$matchState[MatchStateFieldName::STATUS] !== $statusBefore) {
            $matchState = $this->_matchStateService->stateVersionIncrement($matchState); // both players see the end
            $changed = true;
        }

        if (MatchConfig::matchStatusIsEnded((int)$matchState[MatchStateFieldName::STATUS]) && !isset($matchState['historyRecordedAtMs'])) {
            $matchState = $this->_matchHistoryService->recordIfEnded($matchState);
            $changed = $changed || isset($matchState['historyRecordedAtMs']);
        }

        if ($changed) {
            $this->_matchStateService->matchStateStore($matchState);
        }

        return $matchState;
    }

    //the waiting screen polls every second: remember it so matchmaking can skip players who left
    private function waitingHeartbeatStore(array $matchState, int $nowMs): array
    {
        if ((int)($matchState[MatchStateFieldName::STATUS] ?? -1) !== MatchStatusValue::WAITING) {
            return $matchState;
        }

        if ($nowMs - (int)($matchState['waitingSeenAtMs'] ?? 0) < self::WAITING_HEARTBEAT_STORE_MS) {
            return $matchState;
        }

        $matchState['waitingSeenAtMs'] = $nowMs;
        $this->_matchStateService->matchStateStore($matchState);

        return $matchState;
    }

    //the state as one player may see it
    public function viewForRole(array $matchState, string $assignedRole, bool $hasChanges, int $nowMs): array
    {
        $view = MatchRulesEngine::effectsExpire($matchState, $nowMs);
        $courier = $view[MatchStateFieldName::COURIER] ?? [];
        $saboteur = $view[MatchStateFieldName::SABOTEUR] ?? [];
        $energy = (int)floor(MatchRulesEngine::energyAt($matchState, $nowMs));

        $view['assignedRole'] = $assignedRole;
        $view['opponentRole'] = $assignedRole === RoleValue::COURIER ? RoleValue::SABOTEUR : RoleValue::COURIER;
        $view['hasChanges'] = $hasChanges;
        $view['serverNowMs'] = $nowMs; // lets the client line its clock up with server timestamps
        $view[MatchStateFieldName::TIMER_REMAINING_MS] = MatchRulesEngine::timerRemainingMs($matchState, $nowMs);
        $view[MatchStateFieldName::SABOTEUR][MatchStateFieldName::ENERGY_CURRENT] = $energy;

        $view['courierLivesRemaining'] = (int)($courier[MatchStateFieldName::LIVES] ?? 0);
        $view['obstacleEnergyRemaining'] = $energy;
        $view['obstacleEnergySpent'] = (int)($saboteur[MatchStateFieldName::ENERGY_SPENT] ?? 0);
        $view['energyMax'] = (int)($saboteur[MatchStateFieldName::ENERGY_MAX] ?? 0);
        $view['activeHurdleCount'] = count($view[MatchStateFieldName::ACTIVE_HURDLES] ?? []);
        $view['deliveryProgressPct'] = MatchConfig::deliveryProgressClamp((int)($view['deliveryProgressPct'] ?? 0));
        $view['courierName'] = $courier[MatchStateFieldName::NAME] ?? $courier[MatchStateFieldName::USERNAME] ?? 'Courier';
        $view['saboteurName'] = $saboteur[MatchStateFieldName::NAME] ?? $saboteur[MatchStateFieldName::USERNAME] ?? 'Saboteur';
        $view[MatchStateFieldName::DRAW_OFFER] = $this->activeDrawOfferGet($view[MatchStateFieldName::DRAW_OFFER] ?? null, $nowMs);
        $view[MatchStateFieldName::ACTIVE_HURDLES] = $this->activeHurdleListForView($view[MatchStateFieldName::ACTIVE_HURDLES] ?? []);
        $view['events'] = $this->eventListForRole($view['events'] ?? [], $assignedRole);

        $view['mode'] = (string)($matchState['mode'] ?? 'online');
        $view['timerEnabled'] = (bool)($matchState['timerEnabled'] ?? true);
        $view['opponentIsBot'] = isset($matchState['bot']);
        $view['botIntensity'] = isset($matchState['bot']) ? (string)($matchState['bot']['intensity'] ?? '') : null;

        unset($view[MatchStateFieldName::COURIER]['positionLog'], $view['historyRecordedAtMs'], $view['bot']); // the bot's plan would give its route away

        $isEnded = MatchConfig::matchStatusIsEnded((int)($view[MatchStateFieldName::STATUS] ?? -1));
        $radar = MatchRulesEngine::radarGet($matchState, $nowMs);

        if ($assignedRole === RoleValue::SABOTEUR) {
            //the Saboteur sees the Courier only at radar pings until the match ends
            if (!$isEnded) {
                $view[MatchStateFieldName::COURIER][MatchStateFieldName::POSITION] = $radar['position'];
                $view[MatchStateFieldName::COURIER][MatchStateFieldName::DIRECTION] = 'none'; //the live heading would give the route away between pings
                unset(
                    $view[MatchStateFieldName::COURIER][MatchStateFieldName::VISITED_TILE_KEYS],
                    $view[MatchStateFieldName::COURIER]['nextMoveAtMs'],
                    $view[MatchStateFieldName::COURIER]['stepCount'],
                    $view['lastMovement']
                );
                $grid = $this->gridGet($matchState);
                $view['deliveryProgressPct'] = $grid === null ? 0 : MatchRulesEngine::progressPct($grid, $radar['position']);
            }

            $view['radar'] = $radar;
            $view['routeHelp'] = null;

            return $view;
        }

        //the Courier only learns when the next ping happens
        $view['radar'] = [
            'intervalMs' => $radar['intervalMs'],
            'lastPingAtMs' => $radar['lastPingAtMs'],
            'nextPingAtMs' => $radar['nextPingAtMs'],
        ];
        $view['routeHelp'] = $this->routeHelpGet($matchState, $isEnded, $nowMs);

        return $view;
    }

    private function routeHelpGet(array $matchState, bool $isEnded, int $nowMs): array
    {
        $mode = MatchRulesEngine::routeModeGet($matchState, $nowMs);
        $grid = ($isEnded || $mode === DifficultyConfig::ROUTE_HELP_NONE) ? null : $this->gridGet($matchState);

        return [
            'mode' => $mode,
            'difficultyMode' => DifficultyConfig::routeHelp((string)($matchState[MatchStateFieldName::DIFFICULTY] ?? '')),
            'tilePoints' => $grid === null ? [] : MatchRulesEngine::routeGet($grid, MatchRulesEngine::effectsExpire($matchState, $nowMs), $mode, $nowMs),
        ];
    }

    //only matches created with a map seed have a grid; older test fixtures and broken caches simply get no route
    private function gridGet(array $matchState): ?array
    {
        if (!isset($matchState[MatchStateFieldName::MAP_SEED])) {
            return null;
        }

        $this->_matchRulesGridService ??= new MatchRulesGridService();

        return $this->_matchRulesGridService->gridForMatchStateOrNull($matchState);
    }

    //hurdles as a list, each with the tiles it covers
    private function activeHurdleListForView(array $activeHurdles): array
    {
        $list = [];

        foreach ($activeHurdles as $hurdle) {
            if (!is_array($hurdle)) {
                continue;
            }

            $tilePoints = [];

            foreach (($hurdle['tileIndexes'] ?? []) as $index) {
                $tilePoints[] = ['x' => (int)$index % MapGenerationConfig::MAP_WIDTH_TILES, 'y' => intdiv((int)$index, MapGenerationConfig::MAP_WIDTH_TILES)];
            }

            unset($hurdle['tileIndexes']);
            $hurdle['tilePoints'] = $tilePoints === [] ? [$hurdle['tilePoint']] : $tilePoints;
            $list[] = $hurdle;
        }

        return $list;
    }

    private function eventListForRole(array $eventList, string $role): array
    {
        $visible = [];

        foreach ($eventList as $event) {
            if (is_array($event) && in_array($role, $event['visibleTo'] ?? [], true)) {
                unset($event['visibleTo']);
                $visible[] = $event;
            }
        }

        return $visible;
    }

    private function activeDrawOfferGet(mixed $drawOffer, int $nowMs): ?array
    {
        if (!is_array($drawOffer) || (int)($drawOffer['expiresAtMs'] ?? 0) <= $nowMs) {
            return null;
        }

        return $drawOffer;
    }
}
