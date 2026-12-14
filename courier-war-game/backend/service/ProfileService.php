<?php
declare(strict_types=1);

require_once __DIR__ . '/../auth/AuthContext.php';
require_once __DIR__ . '/../constants/RoleValue.php';
require_once __DIR__ . '/../database/repository/CwMatchHistoryRepository.php';
require_once __DIR__ . '/../database/repository/CwUserRepository.php';
require_once __DIR__ . '/../database/repository/CwUserStatsRepository.php';
require_once __DIR__ . '/../entity/CwMatchHistory.php';
require_once __DIR__ . '/../entity/CwUser.php';
require_once __DIR__ . '/../entity/CwUserStats.php';

//profile, lifetime stats and recent matches for the signed-in user
class ProfileService
{
    private const RECENT_MATCH_COUNT = 10;

    private CwUserRepository $_cwUserRepository;
    private CwUserStatsRepository $_cwUserStatsRepository;
    private CwMatchHistoryRepository $_cwMatchHistoryRepository;

    public function __construct(
        ?CwUserRepository $cwUserRepository = null,
        ?CwUserStatsRepository $cwUserStatsRepository = null,
        ?CwMatchHistoryRepository $cwMatchHistoryRepository = null
    ) {
        $this->_cwUserRepository = $cwUserRepository ?? new CwUserRepository();
        $this->_cwUserStatsRepository = $cwUserStatsRepository ?? new CwUserStatsRepository();
        $this->_cwMatchHistoryRepository = $cwMatchHistoryRepository ?? new CwMatchHistoryRepository();
    }

    public function profileGet(AuthContext $authContext): array
    {
        $user = $this->_cwUserRepository->findByUserId($authContext->getUserId());
        $stats = $this->_cwUserStatsRepository->findByUserId($authContext->getUserId());

        if ($user === null) {
            throw new RuntimeException('User was not found!!');
        }

        return [
            'user' => [
                'userId' => $user->getUserId(),
                'username' => $user->getUsername(),
                'name' => $user->getName(),
                'email' => $user->getEmail(),
                'isGuest' => $user->isGuest(),
                'isRegistered' => $user->isRegistered(),
                'createdAt' => $user->getCreatedAt(),
                'updatedAt' => $user->getUpdatedAt(),
            ],
            'stats' => $stats === null ? null : $this->statsPayloadCreate($stats),
            'recentMatches' => $this->recentMatchListGet($user->getUserId()),
        ];
    }

    //the table stores base counters; losses, Saboteur and hard-difficulty values are derived here (see create_cw_user_stats.sql)
    private function statsPayloadCreate(CwUserStats $stats): array
    {
        $totalMatches = $stats->getTotalMatches();
        $totalWins = $stats->getTotalWins();
        $courierMatches = $stats->getCourierMatches();
        $courierWins = $stats->getCourierWins();
        $saboteurMatches = max(0, $totalMatches - $courierMatches);
        $saboteurWins = max(0, $totalWins - $courierWins);

        return [
            'preferredRole' => $stats->getPreferredRole(),
            'lastPlayedRole' => $stats->getLastPlayedRole(),
            'totalMatches' => $totalMatches,
            'totalWins' => $totalWins,
            'totalLosses' => max(0, $totalMatches - $totalWins),
            'winRatePct' => $this->ratePct($totalWins, $totalMatches),
            'courierMatches' => $courierMatches,
            'courierWins' => $courierWins,
            'courierWinRatePct' => $this->ratePct($courierWins, $courierMatches),
            'saboteurMatches' => $saboteurMatches,
            'saboteurWins' => $saboteurWins,
            'saboteurWinRatePct' => $this->ratePct($saboteurWins, $saboteurMatches),
            'courierWinsByDifficulty' => [
                'easy' => $stats->getCourierEasyWins(),
                'medium' => $stats->getCourierMediumWins(),
                'hard' => max(0, $courierWins - $stats->getCourierEasyWins() - $stats->getCourierMediumWins()),
            ],
            'saboteurWinsByDifficulty' => [
                'easy' => $stats->getSaboteurEasyWins(),
                'medium' => $stats->getSaboteurMediumWins(),
                'hard' => max(0, $saboteurWins - $stats->getSaboteurEasyWins() - $stats->getSaboteurMediumWins()),
            ],
            'fastestDeliveryMs' => $stats->getFastestDeliveryMs(),
            'bestSaboteurDelayMs' => $stats->getBestSaboteurDelayMs(),
            'totalObstacleEnergySpent' => $stats->getTotalObstacleEnergySpent(),
            'abilityCounts' => [
                'speedBoost' => $stats->getAbilitySpeedBoostCount(),
                'shield' => $stats->getAbilityShieldCount(),
                'revealRoute' => $stats->getAbilityRevealRouteCount(),
            ],
            'hurdleCounts' => [
                'redTrafficLight' => $stats->getHurdleRedTrafficLightCount(),
                'roadBlock' => $stats->getHurdleRoadBlockCount(),
                'constructionWork' => $stats->getHurdleConstructionWorkCount(),
                'trafficJam' => $stats->getHurdleTrafficJamCount(),
                'closedGate' => $stats->getHurdleClosedGateCount(),
                'wrongDirectionSign' => $stats->getHurdleWrongDirectionSignCount(),
                'brokenRoad' => $stats->getHurdleBrokenRoadCount(),
                'movingBarrier' => $stats->getHurdleMovingBarrierCount(),
                'securityCheckpoint' => $stats->getHurdleSecurityCheckpointCount(),
            ],
        ];
    }

    private function recentMatchListGet(int $userId): array
    {
        $opponentNameById = [];
        $list = [];

        foreach ($this->_cwMatchHistoryRepository->findRecentByUserId($userId, self::RECENT_MATCH_COUNT) as $match) {
            $role = $match->getCourierUserId() === $userId ? RoleValue::COURIER : RoleValue::SABOTEUR;
            $opponentId = $role === RoleValue::COURIER ? $match->getSaboteurUserId() : $match->getCourierUserId();

            if (!array_key_exists($opponentId, $opponentNameById)) {
                $opponent = $this->_cwUserRepository->findByUserId($opponentId);
                $opponentNameById[$opponentId] = $opponent === null ? null : ($opponent->getName() ?? $opponent->getUsername());
            }

            $winnerRole = $match->getWinnerRole();

            $list[] = [
                'matchId' => $match->getMatchId(),
                'role' => $role,
                'outcome' => $winnerRole === null ? 'draw' : ($winnerRole === $role ? 'win' : 'loss'),
                'endReason' => $match->getEndReason(),
                'difficulty' => $match->getDifficulty(),
                'opponentName' => $opponentNameById[$opponentId],
                'matchTimeMs' => max(0, $match->getTimerTotalMs() - $match->getTimeRemainingMs()),
                'deliveryProgressPct' => $match->getDeliveryProgressPct(),
                'endedAt' => $match->getEndedAt(),
            ];
        }

        return $list;
    }

    private function ratePct(int $wins, int $matches): int
    {
        return $matches === 0 ? 0 : (int)round(($wins / $matches) * 100);
    }
}
