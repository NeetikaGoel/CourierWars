<?php
declare(strict_types=1);

require_once __DIR__ . '/../auth/AuthContext.php';
require_once __DIR__ . '/../config/MatchConfig.php';
require_once __DIR__ . '/../constants/MatchEndReasonValue.php';
require_once __DIR__ . '/../constants/MatchRequestFieldName.php';
require_once __DIR__ . '/../constants/MatchStateFieldName.php';
require_once __DIR__ . '/../constants/MatchStatusValue.php';
require_once __DIR__ . '/MatchActionRunner.php';
require_once __DIR__ . '/MatchBotService.php';
require_once __DIR__ . '/MatchRulesEngine.php';

//draw offers: either player offers, the other accepts or declines before the offer expires;
//against a bot the bot answers at once (MatchBotService::drawAccepts)
class DrawService
{
    private MatchActionRunner $_matchActionRunner;

    public function __construct(?MatchActionRunner $matchActionRunner = null)
    {
        $this->_matchActionRunner = $matchActionRunner ?? new MatchActionRunner();
    }

    public function drawOffer(AuthContext $authContext, int $matchId, array $validatedBody, string $idempotencyKey): array
    {
        return $this->_matchActionRunner->run($authContext, $matchId, 'drawOffer', $validatedBody, $idempotencyKey, null,
            function (array $matchState, string $role, int $nowMs): array {
                $this->activeRequire($matchState);

                if (isset($matchState['bot'])) {
                    //the bot answers at once: a draw, or a declined notice for the player
                    if (MatchBotService::drawAccepts($matchState, $nowMs)) {
                        return MatchRulesEngine::matchEnd($matchState, null, MatchEndReasonValue::DRAW, $nowMs);
                    }

                    $matchState[MatchStateFieldName::DRAW_OFFER] = null;

                    return MatchRulesEngine::eventAdd($matchState, $nowMs, 'drawDeclined', ['byRole' => (string)$matchState['bot']['role']], [$role]);
                }

                $activeOffer = $this->activeDrawOfferGet($matchState, $nowMs);

                if ($activeOffer !== null && (string)$activeOffer['offeredByRole'] !== $role) {
                    throw new LogicException('opponent already offered a draw');
                }

                $participant = $matchState[$role] ?? [];
                $matchState[MatchStateFieldName::DRAW_OFFER] = [
                    'offeredByRole' => $role,
                    'offeredByUserId' => $participant[MatchStateFieldName::USER_ID] ?? null,
                    'offeredByName' => (string)($participant[MatchStateFieldName::NAME] ?? $participant[MatchStateFieldName::USERNAME] ?? $role),
                    'offeredAtMs' => $nowMs,
                    'expiresAtMs' => $nowMs + MatchConfig::DRAW_OFFER_TTL_MS,
                ];

                return $matchState;
            }
        );
    }

    public function drawRespond(AuthContext $authContext, int $matchId, array $validatedBody, string $idempotencyKey): array
    {
        $accepted = (bool)($validatedBody[MatchRequestFieldName::ACCEPTED] ?? false);

        return $this->_matchActionRunner->run($authContext, $matchId, 'drawRespond', $validatedBody, $idempotencyKey, null,
            function (array $matchState, string $role, int $nowMs) use ($accepted): array {
                $this->activeRequire($matchState);
                $activeOffer = $this->activeDrawOfferGet($matchState, $nowMs);

                if ($activeOffer === null) {
                    throw new LogicException('draw offer is not active');
                }

                if ((string)$activeOffer['offeredByRole'] === $role) {
                    throw new LogicException('draw offer must be answered by opponent');
                }

                if ($accepted) {
                    return MatchRulesEngine::matchEnd($matchState, null, MatchEndReasonValue::DRAW, $nowMs);
                }

                $matchState[MatchStateFieldName::DRAW_OFFER] = null;

                return $matchState;
            }
        );
    }

    private function activeRequire(array $matchState): void
    {
        if ((int)($matchState[MatchStateFieldName::STATUS] ?? -1) !== MatchStatusValue::ACTIVE) {
            throw new LogicException('match is not active');
        }
    }

    private function activeDrawOfferGet(array $matchState, int $nowMs): ?array
    {
        $drawOffer = $matchState[MatchStateFieldName::DRAW_OFFER] ?? null;

        if (!is_array($drawOffer) || (int)($drawOffer['expiresAtMs'] ?? 0) <= $nowMs) {
            return null;
        }

        return $drawOffer;
    }
}
