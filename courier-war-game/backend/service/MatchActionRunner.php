<?php
declare(strict_types=1);

require_once __DIR__ . '/../auth/AuthContext.php';
require_once __DIR__ . '/../constants/MatchStateFieldName.php';
require_once __DIR__ . '/../utility/Clock.php';
require_once __DIR__ . '/IdempotencyService.php';
require_once __DIR__ . '/MatchStateService.php';
require_once __DIR__ . '/PollingStateService.php';

//shared steps of every gameplay action: idempotent replay, role check, end the match if its timer ran out,
//apply the rule, bump the version, save a finished match to history, store, and return the player's view
class MatchActionRunner
{
    private IdempotencyService $_idempotencyService;

    private MatchStateService $_matchStateService;

    private PollingStateService $_pollingStateService;

    private MatchHistoryService $_matchHistoryService;

    public function __construct(
        ?IdempotencyService $idempotencyService = null,
        ?MatchStateService $matchStateService = null,
        ?PollingStateService $pollingStateService = null,
        ?MatchHistoryService $matchHistoryService = null
    ) {
        $this->_idempotencyService = $idempotencyService ?? new IdempotencyService();
        $this->_matchStateService = $matchStateService ?? new MatchStateService();
        $this->_matchHistoryService = $matchHistoryService ?? new MatchHistoryService();
        $this->_pollingStateService = $pollingStateService ?? new PollingStateService($this->_matchStateService, null, $this->_matchHistoryService);
    }

    //$requiredRole: the role allowed to act, or null for either player
    //$apply(array $matchState, string $role, int $nowMs): array returns the new state or throws to reject the action
    public function run(AuthContext $authContext, int $matchId, string $operation, array $validatedBody, string $idempotencyKey, ?string $requiredRole, callable $apply): array
    {
        $idempotencyPayload = [
            'operation' => $operation,
            'matchId' => $matchId,
            'body' => $validatedBody,
        ];

        $cachedResponse = $this->_idempotencyService->cachedResponseGet($authContext, $idempotencyKey, $idempotencyPayload);

        if ($cachedResponse !== null) {
            return $cachedResponse;
        }

        $matchState = $this->_matchStateService->matchStateRequire($matchId);
        $role = $this->_matchStateService->participantRoleRequire($authContext, $matchState);

        if ($requiredRole !== null && $role !== $requiredRole) {
            throw new DomainException('only the ' . $requiredRole . ' can do this');
        }

        $nowMs = Clock::unixMilliseconds();
        $matchState = $this->_pollingStateService->endedStateSettle($matchState, $nowMs); // a timed-out match rejects the action below

        $matchState = $apply($matchState, $role, $nowMs);
        $matchState = $this->_matchStateService->stateVersionIncrement($matchState);
        $matchState = $this->_matchHistoryService->recordIfEnded($matchState);
        $this->_matchStateService->matchStateStore($matchState);

        $response = $this->_pollingStateService->viewForRole($matchState, $role, true, $nowMs);
        $this->_idempotencyService->responseStore($authContext, $idempotencyKey, $idempotencyPayload, $response);

        return $response;
    }
}
