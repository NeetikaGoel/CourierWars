<?php
declare(strict_types=1);

require_once __DIR__ . '/../auth/AuthContext.php';
require_once __DIR__ . '/../config/MatchConfig.php';
require_once __DIR__ . '/../constants/MatchEndReasonValue.php';
require_once __DIR__ . '/../constants/MatchStateFieldName.php';
require_once __DIR__ . '/../constants/MatchStatusValue.php';
require_once __DIR__ . '/../constants/RoleValue.php';
require_once __DIR__ . '/MatchActionRunner.php';
require_once __DIR__ . '/MatchmakingService.php';
require_once __DIR__ . '/MatchRulesEngine.php';

//forfeit: the other player wins; forfeiting a match that already ended changes nothing
class MatchLifecycleService
{
    private MatchActionRunner $_matchActionRunner;

    private MatchmakingService $_matchmakingService;

    public function __construct(?MatchActionRunner $matchActionRunner = null, ?MatchmakingService $matchmakingService = null)
    {
        $this->_matchActionRunner = $matchActionRunner ?? new MatchActionRunner();
        $this->_matchmakingService = $matchmakingService ?? new MatchmakingService();
    }

    public function matchForfeit(AuthContext $authContext, int $matchId, array $validatedBody, string $idempotencyKey): array
    {
        return $this->_matchActionRunner->run($authContext, $matchId, 'matchForfeit', $validatedBody, $idempotencyKey, null,
            function (array $matchState, string $role, int $nowMs): array {
                $status = (int)($matchState[MatchStateFieldName::STATUS] ?? -1);

                if (MatchConfig::matchStatusIsEnded($status)) {
                    return $matchState;
                }

                if ($status !== MatchStatusValue::ACTIVE) {
                    throw new LogicException('match is not active');
                }

                $winnerRole = $role === RoleValue::COURIER ? RoleValue::SABOTEUR : RoleValue::COURIER;

                return MatchRulesEngine::matchEnd($matchState, $winnerRole, MatchEndReasonValue::FORFEIT, $nowMs);
            }
        );
    }

    //the waiting player stops matchmaking; once an opponent has joined only forfeit is possible
    public function matchCancel(AuthContext $authContext, int $matchId, array $validatedBody, string $idempotencyKey): array
    {
        $queueRole = null;
        $queueDifficulty = null;

        $response = $this->_matchActionRunner->run($authContext, $matchId, 'matchCancel', $validatedBody, $idempotencyKey, null,
            function (array $matchState, string $role, int $nowMs) use (&$queueRole, &$queueDifficulty): array {
                if ((int)($matchState[MatchStateFieldName::STATUS] ?? -1) !== MatchStatusValue::WAITING) {
                    throw new LogicException('only a waiting match can be cancelled');
                }

                $queueRole = $role;
                $queueDifficulty = (string)($matchState[MatchStateFieldName::DIFFICULTY] ?? '');

                return MatchRulesEngine::matchEnd($matchState, null, MatchEndReasonValue::CANCELLED, $nowMs);
            }
        );

        if ($queueRole !== null && $queueDifficulty !== null) {
            $this->_matchmakingService->waitingMatchRemove($queueRole, $queueDifficulty, $matchId);
        }

        return $response;
    }
}
