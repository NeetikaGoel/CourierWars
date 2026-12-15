<?php

declare(strict_types=1);

require_once __DIR__ . '/../auth/AuthContext.php';
require_once __DIR__ . '/../constants/MatchRequestFieldName.php';
require_once __DIR__ . '/../constants/RoleValue.php';
require_once __DIR__ . '/MatchActionRunner.php';
require_once __DIR__ . '/MatchRulesEngine.php';

//Courier abilities: the rules live in MatchRulesEngine::abilityUse
class AbilityService
{
    private MatchActionRunner $_matchActionRunner;

    public function __construct(?MatchActionRunner $matchActionRunner = null)
    {
        $this->_matchActionRunner = $matchActionRunner ?? new MatchActionRunner();
    }

    public function courierAbilityUse(AuthContext $authContext, int $matchId, array $validatedBody, string $idempotencyKey): array
    {
        return $this->_matchActionRunner->run(
            $authContext,
            $matchId,
            'courierAbility',
            $validatedBody,
            $idempotencyKey,
            RoleValue::COURIER,
            function (array $matchState, string $role, int $nowMs) use ($validatedBody): array {
                $matchState = MatchRulesEngine::effectsExpire($matchState, $nowMs);

                return MatchRulesEngine::abilityUse($matchState, (string)$validatedBody[MatchRequestFieldName::ABILITY_TYPE], $nowMs);
            }
        );
    }
}
