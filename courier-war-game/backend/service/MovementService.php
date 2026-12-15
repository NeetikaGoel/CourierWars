<?php

declare(strict_types=1);

require_once __DIR__ . '/../auth/AuthContext.php';
require_once __DIR__ . '/../constants/MatchRequestFieldName.php';
require_once __DIR__ . '/../constants/RoleValue.php';
require_once __DIR__ . '/MatchActionRunner.php';
require_once __DIR__ . '/MatchRulesEngine.php';
require_once __DIR__ . '/MatchRulesGridService.php';

//one Courier step: the rules live in MatchRulesEngine::courierMove
//moves are paced by the server (nextMoveAtMs) and checked against the server position, not the client's state version,
//so the Saboteur's actions between two steps never make a step stale
class MovementService
{
    private MatchActionRunner $_matchActionRunner;

    private MatchRulesGridService $_matchRulesGridService;

    public function __construct(?MatchActionRunner $matchActionRunner = null, ?MatchRulesGridService $matchRulesGridService = null)
    {
        $this->_matchActionRunner = $matchActionRunner ?? new MatchActionRunner();
        $this->_matchRulesGridService = $matchRulesGridService ?? new MatchRulesGridService();
    }

    public function courierMove(AuthContext $authContext, int $matchId, array $validatedBody, string $idempotencyKey): array
    {
        return $this->_matchActionRunner->run(
            $authContext,
            $matchId,
            'courierMove',
            $validatedBody,
            $idempotencyKey,
            RoleValue::COURIER,
            function (array $matchState, string $role, int $nowMs) use ($validatedBody): array {
                $grid = $this->_matchRulesGridService->gridForMatchState($matchState);
                $matchState = MatchRulesEngine::effectsExpire($matchState, $nowMs);

                return MatchRulesEngine::courierMove(
                    $matchState,
                    $grid,
                    $validatedBody[MatchRequestFieldName::FROM],
                    $validatedBody[MatchRequestFieldName::TO],
                    (string)$validatedBody[MatchRequestFieldName::DIRECTION],
                    $nowMs
                );
            }
        );
    }
}
