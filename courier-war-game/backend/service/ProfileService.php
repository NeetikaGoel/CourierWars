<?php
declare(strict_types=1);

require_once __DIR__ . '/../auth/AuthContext.php';
require_once __DIR__ . '/../constants/RoleValue.php';
require_once __DIR__ . '/../database/repository/CwBotMatchHistoryRepository.php';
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
            'botStats' => $this->botStatsGet($user->getUserId()),
        ];
    }

    //matches against the bot, per mode (bot = timed, practice = no timer) and per role
    private function botStatsGet(int $userId): array
    {
        $empty = fn(): array => ['matches' => 0, 'wins' => 0, 'winRatePct' => 0, 'courierMatches' => 0, 'courierWins' => 0, 'saboteurMatches' => 0, 'saboteurWins' => 0];
        $byMode = ['bot' => $empty(), 'practice' => $empty()];
        $byIntensity = [];
        $fastestDeliveryMs = null;
        $playTimeMs = 0;
        $hurdlesPlaced = 0;
        $recent = [];

        try {
            $repository = new CwBotMatchHistoryRepository();

            foreach ($repository->summaryByUser($userId) as $row) {
                $mode = $row['match_mode'] === 'practice' ? 'practice' : 'bot';
                $role = $row['player_role'] === RoleValue::SABOTEUR ? 'saboteur' : 'courier';
                $byMode[$mode]['matches'] += (int)$row['matches'];
                $byMode[$mode]['wins'] += (int)$row['wins'];
                $byMode[$mode][$role . 'Matches'] += (int)$row['matches'];
                $byMode[$mode][$role . 'Wins'] += (int)$row['wins'];
                $playTimeMs += (int)$row['play_time_ms'];
                $hurdlesPlaced += (int)$row['hurdles_placed'];

                if ($row['fastest_delivery_ms'] !== null) {
                    $fastestDeliveryMs = min($fastestDeliveryMs ?? PHP_INT_MAX, (int)$row['fastest_delivery_ms']);
                }
            }

            foreach ($repository->winsByIntensity($userId) as $row) {
                $byIntensity[(string)$row['bot_intensity']] = ['matches' => (int)$row['matches'], 'wins' => (int)$row['wins']];
            }

            foreach ($repository->recentByUser($userId, self::RECENT_MATCH_COUNT) as $row) {
                $recent[] = [
                    'matchId' => (int)$row['match_id'],
                    'mode' => (string)$row['match_mode'],
                    'role' => (string)$row['player_role'],
                    'botIntensity' => (string)$row['bot_intensity'],
                    'difficulty' => (string)$row['difficulty'],
                    'cityPlan' => (string)$row['city_plan'],
                    'result' => $row['winner_role'] === null ? 'draw' : ($row['winner_role'] === $row['player_role'] ? 'win' : 'loss'),
                    'endReason' => (string)$row['end_reason'],
                    'endedAt' => (string)$row['ended_at'],
                    'matchTimeMs' => (int)$row['match_time_ms'],
                ];
            }
        } catch (Throwable $exception) {
            error_log('Courier War: bot stats not loaded: ' . $exception->getMessage()); // the rest of the profile still loads
        }

        foreach ($byMode as $mode => $summary) {
            $byMode[$mode]['winRatePct'] = $this->ratePct($summary['wins'], $summary['matches']);
        }

        return [
            'bot' => $byMode['bot'],
            'practice' => $byMode['practice'],
            'winsByIntensity' => $byIntensity,
            'fastestDeliveryMs' => $fastestDeliveryMs,
            'playTimeMs' => $playTimeMs,
            'hurdlesPlaced' => $hurdlesPlaced,
            'recentMatches' => $recent,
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
