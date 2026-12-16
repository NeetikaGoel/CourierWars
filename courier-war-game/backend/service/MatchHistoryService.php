<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/MatchConfig.php';
require_once __DIR__ . '/../constants/AbilityTypeValue.php';
require_once __DIR__ . '/../constants/HurdleTypeValue.php';
require_once __DIR__ . '/../constants/MatchEndReasonValue.php';
require_once __DIR__ . '/../constants/MatchStateFieldName.php';
require_once __DIR__ . '/../constants/RoleValue.php';
require_once __DIR__ . '/../utility/Clock.php';
require_once __DIR__ . '/MatchRulesEngine.php';

//saves a finished match to cw_match_history and both players' cw_user_stats, once per match
//the history row's primary key is the live match id, so a second save fails on the key and changes nothing
//the database files are loaded only when a match is saved: polling and moves never open a database connection
class MatchHistoryService
{
    private const MYSQL_DUPLICATE_KEY = 1062;

    //saves the match if it has ended and is not saved yet; returns the state with historyRecordedAtMs set once saved
    //a database failure is logged and leaves the flag unset so a later request (for example the result page) retries
    public function recordIfEnded(array $matchState): array
    {
        if (!MatchConfig::matchStatusIsEnded((int)($matchState[MatchStateFieldName::STATUS] ?? -1))) {
            return $matchState;
        }

        if (isset($matchState['historyRecordedAtMs'])) {
            return $matchState;
        }

        if (isset($matchState['bot'])) {
            return $this->botMatchRecord($matchState); // bot matches keep their own table and leave online stats alone
        }

        $courierUserId = $matchState[MatchStateFieldName::COURIER][MatchStateFieldName::USER_ID] ?? null;
        $saboteurUserId = $matchState[MatchStateFieldName::SABOTEUR][MatchStateFieldName::USER_ID] ?? null;
        $startedAtMs = $matchState[MatchStateFieldName::STARTED_AT_MS] ?? null;

        //a waiting match that was cancelled never had two players
        if (!is_int($courierUserId) || !is_int($saboteurUserId) || !is_int($startedAtMs)) {
            $matchState['historyRecordedAtMs'] = Clock::unixMilliseconds();
            return $matchState;
        }

        try {
            $this->matchSave($matchState, $courierUserId, $saboteurUserId, $startedAtMs);
        } catch (mysqli_sql_exception $exception) {
            if ($exception->getCode() !== self::MYSQL_DUPLICATE_KEY) {
                error_log('Courier War: match ' . (int)$matchState[MatchStateFieldName::MATCH_ID] . ' history not saved: ' . $exception->getMessage());
                return $matchState;
            }
        } catch (Throwable $exception) {
            error_log('Courier War: match ' . (int)$matchState[MatchStateFieldName::MATCH_ID] . ' history not saved: ' . $exception->getMessage());
            return $matchState;
        }

        $matchState['historyRecordedAtMs'] = Clock::unixMilliseconds();

        return $matchState;
    }

    private function matchSave(array $matchState, int $courierUserId, int $saboteurUserId, int $startedAtMs): void
    {
        require_once __DIR__ . '/../database/OrmManager.php';
        require_once __DIR__ . '/../database/repository/CwMatchHistoryRepository.php';
        require_once __DIR__ . '/../database/repository/CwUserStatsRepository.php';
        require_once __DIR__ . '/../entity/CwMatchHistory.php';

        $historyRepository = new CwMatchHistoryRepository();
        $statsRepository = new CwUserStatsRepository();
        $ormManager = new OrmManager();

        $counters = $matchState[MatchStateFieldName::COUNTERS] ?? [];
        $hurdleCounts = is_array($counters['hurdleCounts'] ?? null) ? $counters['hurdleCounts'] : [];
        $abilityCounts = is_array($counters['abilityCounts'] ?? null) ? $counters['abilityCounts'] : [];
        $timerTotalMs = (int)$matchState[MatchStateFieldName::TIMER_TOTAL_MS];
        $timeRemainingMs = min($timerTotalMs, max(0, (int)($matchState[MatchStateFieldName::TIMER_REMAINING_MS] ?? 0)));
        $endedAtMs = (int)($matchState['endedAtMs'] ?? ($startedAtMs + $timerTotalMs - $timeRemainingMs));
        $matchTimeMs = max(1, $endedAtMs - $startedAtMs);
        $winnerRole = $matchState[MatchStateFieldName::WINNER_ROLE] ?? null;
        $endReason = (string)($matchState[MatchStateFieldName::END_REASON] ?? MatchEndReasonValue::DRAW);
        $difficulty = (string)($matchState[MatchStateFieldName::DIFFICULTY] ?? 'medium');
        $saboteur = $matchState[MatchStateFieldName::SABOTEUR] ?? [];

        $history = new CwMatchHistory(
            (int)$matchState[MatchStateFieldName::MATCH_ID],
            $difficulty,
            (string)($matchState[MatchStateFieldName::MAP_VERSION] ?? 'v1'),
            (string)($matchState[MatchStateFieldName::MAP_GENERATION_VERSION] ?? 'city_map_generation_v7'),
            $courierUserId,
            $saboteurUserId,
            $this->sqlTime($startedAtMs),
            $this->sqlTime(max($startedAtMs, $endedAtMs)),
            is_string($winnerRole) ? $winnerRole : null,
            $this->historyEndReason($endReason),
            $timerTotalMs,
            $timeRemainingMs,
            max(0, min(MatchConfig::COURIER_LIVES_START, (int)($matchState[MatchStateFieldName::COURIER][MatchStateFieldName::LIVES] ?? 0))),
            MatchConfig::deliveryProgressClamp((int)($matchState['deliveryProgressPct'] ?? 0)),
            (int)($saboteur[MatchStateFieldName::ENERGY_SPENT] ?? 0),
            (int)floor((float)($saboteur[MatchStateFieldName::ENERGY_CURRENT] ?? 0)),
            $this->countGet($hurdleCounts, HurdleTypeValue::RED_TRAFFIC_LIGHT),
            $this->countGet($hurdleCounts, HurdleTypeValue::ROAD_BLOCK),
            $this->countGet($hurdleCounts, HurdleTypeValue::CONSTRUCTION_WORK),
            $this->countGet($hurdleCounts, HurdleTypeValue::TRAFFIC_JAM),
            $this->countGet($hurdleCounts, HurdleTypeValue::CLOSED_GATE),
            $this->countGet($hurdleCounts, HurdleTypeValue::WRONG_DIRECTION_SIGN),
            $this->countGet($hurdleCounts, HurdleTypeValue::BROKEN_ROAD),
            $this->countGet($hurdleCounts, HurdleTypeValue::MOVING_BARRIER),
            $this->countGet($hurdleCounts, HurdleTypeValue::SECURITY_CHECKPOINT),
            $this->countGet($abilityCounts, AbilityTypeValue::SPEED_BOOST),
            $this->countGet($abilityCounts, AbilityTypeValue::SHIELD),
            $this->countGet($abilityCounts, AbilityTypeValue::REVEAL_ROUTE),
            ''
        );

        $ormManager->transactionRun(function () use (
            $historyRepository, $statsRepository, $history, $courierUserId, $saboteurUserId,
            $winnerRole, $endReason, $difficulty, $matchTimeMs, $saboteur, $hurdleCounts, $abilityCounts
        ): void {
            $historyRepository->insertMatchHistory($history); // a duplicate key stops here, before any stats change

            $statsRepository->addCourierMatch($courierUserId);
            $statsRepository->updateLastPlayedRole($courierUserId, RoleValue::COURIER);
            $statsRepository->addAbilityCounts(
                $courierUserId,
                $this->countGet($abilityCounts, AbilityTypeValue::SPEED_BOOST),
                $this->countGet($abilityCounts, AbilityTypeValue::SHIELD),
                $this->countGet($abilityCounts, AbilityTypeValue::REVEAL_ROUTE)
            );

            $statsRepository->addSaboteurMatch($saboteurUserId);
            $statsRepository->updateLastPlayedRole($saboteurUserId, RoleValue::SABOTEUR);
            $statsRepository->addObstacleEnergySpent($saboteurUserId, (int)($saboteur[MatchStateFieldName::ENERGY_SPENT] ?? 0));
            $statsRepository->addHurdleCounts($saboteurUserId, $hurdleCounts);

            if ($winnerRole === RoleValue::COURIER) {
                $statsRepository->addCourierWin($courierUserId);
                $statsRepository->addCourierDifficultyWin($courierUserId, $difficulty);

                if ($endReason === MatchEndReasonValue::DELIVERED) {
                    $statsRepository->updateFastestDeliveryIfBetter($courierUserId, $matchTimeMs);
                }
            }

            if ($winnerRole === RoleValue::SABOTEUR) {
                $statsRepository->addSaboteurWin($saboteurUserId);
                $statsRepository->addSaboteurDifficultyWin($saboteurUserId, $difficulty);
                $statsRepository->updateBestSaboteurDelayIfBetter($saboteurUserId, $matchTimeMs); // how long the package was held up
            }
        });
    }

    //the history table predates drawAgreement and cancelled: both are stored as draw
    private function botMatchRecord(array $matchState): array
    {
        $botRole = (string)($matchState['bot']['role'] ?? '');
        $playerRole = $botRole === RoleValue::COURIER ? RoleValue::SABOTEUR : RoleValue::COURIER;
        $userId = $matchState[$playerRole][MatchStateFieldName::USER_ID] ?? null;
        $startedAtMs = $matchState[MatchStateFieldName::STARTED_AT_MS] ?? null;

        if (!is_int($userId) || !is_int($startedAtMs)) {
            $matchState['historyRecordedAtMs'] = Clock::unixMilliseconds();
            return $matchState;
        }

        $counters = $matchState[MatchStateFieldName::COUNTERS] ?? [];
        $endedAtMs = max($startedAtMs, (int)($matchState['endedAtMs'] ?? Clock::unixMilliseconds()));
        $winnerRole = $matchState[MatchStateFieldName::WINNER_ROLE] ?? null;

        try {
            require_once __DIR__ . '/../database/repository/CwBotMatchHistoryRepository.php';
            (new CwBotMatchHistoryRepository())->insert([
                'matchId' => (int)$matchState[MatchStateFieldName::MATCH_ID],
                'userId' => $userId,
                'matchMode' => (string)($matchState['mode'] ?? 'bot') === 'practice' ? 'practice' : 'bot',
                'playerRole' => $playerRole,
                'botIntensity' => (string)($matchState['bot']['intensity'] ?? 'steady'),
                'difficulty' => (string)($matchState[MatchStateFieldName::DIFFICULTY] ?? 'medium'),
                'cityPlan' => substr((string)($matchState['cityPlan'] ?? ''), 0, 16),
                'winnerRole' => is_string($winnerRole) ? $winnerRole : null,
                'endReason' => $this->historyEndReason((string)($matchState[MatchStateFieldName::END_REASON] ?? MatchEndReasonValue::DRAW)),
                'startedAt' => $this->sqlTime($startedAtMs),
                'endedAt' => $this->sqlTime($endedAtMs),
                'timerTotalMs' => min(16777215, (int)$matchState[MatchStateFieldName::TIMER_TOTAL_MS]),
                'matchTimeMs' => min(16777215, $endedAtMs - $startedAtMs),
                'courierLivesRemaining' => max(0, min(255, (int)($matchState[MatchStateFieldName::COURIER][MatchStateFieldName::LIVES] ?? 0))),
                'livesLost' => max(0, min(255, (int)($counters['livesLost'] ?? 0))),
                'deliveryProgressPct' => MatchConfig::deliveryProgressClamp((int)($matchState['deliveryProgressPct'] ?? 0)),
                'hurdlesPlaced' => max(0, min(65535, (int)($counters['hurdlesActivated'] ?? 0))),
                'abilitiesUsed' => max(0, min(65535, (int)($counters['abilitiesUsed'] ?? 0))),
                'obstacleEnergySpent' => max(0, min(16777215, (int)($matchState[MatchStateFieldName::SABOTEUR][MatchStateFieldName::ENERGY_SPENT] ?? 0))),
            ]);
        } catch (mysqli_sql_exception $exception) {
            if ($exception->getCode() !== self::MYSQL_DUPLICATE_KEY) {
                error_log('Courier War: bot match ' . (int)$matchState[MatchStateFieldName::MATCH_ID] . ' history not saved: ' . $exception->getMessage());
                return $matchState;
            }
        } catch (Throwable $exception) {
            error_log('Courier War: bot match ' . (int)$matchState[MatchStateFieldName::MATCH_ID] . ' history not saved: ' . $exception->getMessage());
            return $matchState;
        }

        $matchState['historyRecordedAtMs'] = Clock::unixMilliseconds();
        return $matchState;
    }

    private function historyEndReason(string $endReason): string
    {
        $stored = [
            MatchEndReasonValue::DELIVERED,
            MatchEndReasonValue::TIMER_EXPIRED,
            MatchEndReasonValue::COURIER_LIVES_ZERO,
            MatchEndReasonValue::FORFEIT,
            MatchEndReasonValue::DRAW,
        ];

        return in_array($endReason, $stored, true) ? $endReason : MatchEndReasonValue::DRAW;
    }

    private function countGet(array $counts, string $key): int
    {
        return max(0, min(255, (int)($counts[$key] ?? 0))); // history columns are TINYINT UNSIGNED
    }

    private function sqlTime(int $unixMs): string
    {
        $time = DateTimeImmutable::createFromFormat('U.u', sprintf('%.3F', $unixMs / 1000));

        return ($time ?: new DateTimeImmutable('@' . intdiv($unixMs, 1000)))
            ->setTimezone(new DateTimeZone('UTC'))
            ->format('Y-m-d H:i:s.v');
    }
}
