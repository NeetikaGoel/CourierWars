<?php

declare(strict_types=1);

require_once __DIR__ . '/../../auth/AuthRequestAuthenticator.php';
require_once __DIR__ . '/../../constants/AuditActionValue.php';
require_once __DIR__ . '/../../constants/ApiErrorCode.php';
require_once __DIR__ . '/../../constants/RoleValue.php';
require_once __DIR__ . '/../../http/HttpJsonResponse.php';
require_once __DIR__ . '/../../http/HttpRequest.php';
require_once __DIR__ . '/../../http/HttpResponseFactory.php';
require_once __DIR__ . '/../../service/AuditLogService.php';
require_once __DIR__ . '/../../service/GameConfigService.php';
require_once __DIR__ . '/../../service/MatchmakingService.php';

//read-only game information: the tuning config (public) and live matchmaking queue sizes (signed in)
class GameInfoController
{
    private AuthRequestAuthenticator $_authRequestAuthenticator;
    private HttpResponseFactory $_responseFactory;
    private AuditLogService $_auditLogService;
    private GameConfigService $_gameConfigService;
    private ?MatchmakingService $_matchmakingService;

    public function __construct(?HttpResponseFactory $responseFactory = null, ?GameConfigService $gameConfigService = null, ?MatchmakingService $matchmakingService = null)
    {
        $this->_authRequestAuthenticator = new AuthRequestAuthenticator();
        $this->_responseFactory = $responseFactory ?? new HttpResponseFactory();
        $this->_auditLogService = new AuditLogService();
        $this->_gameConfigService = $gameConfigService ?? new GameConfigService();
        $this->_matchmakingService = $matchmakingService;
    }

    //public: the home and how-to-play pages show these values before sign-in
    public function gameConfigGet(HttpRequest $request, array $pathParams): HttpJsonResponse
    {
        try {
            return $this->_responseFactory->success($this->_gameConfigService->gameConfigGet(), $request->getRequestId());
        } catch (Throwable) {
            return $this->_responseFactory->internalError($request->getRequestId());
        }
    }

    public function matchmakingStatsGet(HttpRequest $request, array $pathParams): HttpJsonResponse
    {
        $authContext = $this->_authRequestAuthenticator->authContextFromRequest($request);

        if ($authContext === null) {
            $this->_auditLogService->failure(null, AuditActionValue::MATCHMAKING_STATS_GET, $request->getRequestId(), ApiErrorCode::UNAUTHORIZED);
            return $this->_responseFactory->unauthorized('auth token is invalid', $request->getRequestId());
        }

        try {
            $this->_matchmakingService ??= new MatchmakingService();
            $waitingCounts = $this->_matchmakingService->waitingCountsGet();
            $waitingTotal = 0;

            foreach ($waitingCounts as $countByDifficulty) {
                $waitingTotal += array_sum($countByDifficulty);
            }

            return $this->_responseFactory->success([
                'waitingByRole' => $waitingCounts,
                'waitingTotal' => $waitingTotal,
            ], $request->getRequestId());
        } catch (Throwable) {
            $this->_auditLogService->failure($authContext, AuditActionValue::MATCHMAKING_STATS_GET, $request->getRequestId(), ApiErrorCode::INTERNAL_ERROR);
            return $this->_responseFactory->internalError($request->getRequestId());
        }
    }
}
