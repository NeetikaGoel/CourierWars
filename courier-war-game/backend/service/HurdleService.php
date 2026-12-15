<?php

declare(strict_types=1);

require_once __DIR__ . '/../auth/AuthContext.php';
require_once __DIR__ . '/../constants/MatchRequestFieldName.php';
require_once __DIR__ . '/../constants/RoleValue.php';
require_once __DIR__ . '/MatchActionRunner.php';
require_once __DIR__ . '/MatchRulesEngine.php';
require_once __DIR__ . '/MatchRulesGridService.php';

//Saboteur hurdles: the rules live in MatchRulesEngine::hurdlePlace
//placement is checked against the live server state, so the Courier moving in between never makes it stale
class HurdleService
{
    private MatchActionRunner $_matchActionRunner;

    private MatchRulesGridService $_matchRulesGridService;

    public function __construct(?MatchActionRunner $matchActionRunner = null, ?MatchRulesGridService $matchRulesGridService = null)
    {
        $this->_matchActionRunner = $matchActionRunner ?? new MatchActionRunner();
        $this->_matchRulesGridService = $matchRulesGridService ?? new MatchRulesGridService();
    }

    public function saboteurHurdleActivate(AuthContext $authContext, int $matchId, array $validatedBody, string $idempotencyKey): array
    {
        return $this->_matchActionRunner->run(
            $authContext,
            $matchId,
            'saboteurHurdle',
            $validatedBody,
            $idempotencyKey,
            RoleValue::SABOTEUR,
            function (array $matchState, string $role, int $nowMs) use ($validatedBody): array {
                $grid = $this->_matchRulesGridService->gridForMatchState($matchState);

                //requestedDurationMs is still accepted for older clients but ignored: every hurdle costs the same energy,
                //so a free choice would always be the longest one and break the tuned balance
                return MatchRulesEngine::hurdlePlace(
                    $matchState,
                    $grid,
                    (string)$validatedBody[MatchRequestFieldName::HURDLE_TYPE],
                    $validatedBody[MatchRequestFieldName::TARGET],
                    null,
                    'active-hurdle-' . (string)$validatedBody[MatchRequestFieldName::CLIENT_ACTION_ID],
                    $nowMs
                );
            }
        );
    }
}
