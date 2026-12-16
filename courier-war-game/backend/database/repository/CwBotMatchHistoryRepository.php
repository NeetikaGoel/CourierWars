<?php

declare(strict_types=1);

require_once __DIR__ . '/../DbManager.php';

//matches against the bot (cw_bot_match_history); rows are plain arrays, there is no entity
class CwBotMatchHistoryRepository
{
    private DBManager $_dbManager;

    public function __construct()
    {
        $this->_dbManager = new DBManager();
    }

    //$row holds every column except the generated ones; a duplicate match id throws (stored once)
    public function insert(array $row): void
    {
        $this->_dbManager->runQuery(
            'INSERT INTO cw_bot_match_history (match_id, user_id, match_mode, player_role, bot_intensity, difficulty, city_plan,'
            . ' winner_role, end_reason, started_at, ended_at, timer_total_ms, match_time_ms, courier_lives_remaining, lives_lost,'
            . ' delivery_progress_pct, hurdles_placed, abilities_used, obstacle_energy_spent)'
            . ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            'iisssssssssiiiiiiii',
            [
                $row['matchId'], $row['userId'], $row['matchMode'], $row['playerRole'], $row['botIntensity'], $row['difficulty'],
                $row['cityPlan'], $row['winnerRole'], $row['endReason'], $row['startedAt'], $row['endedAt'], $row['timerTotalMs'],
                $row['matchTimeMs'], $row['courierLivesRemaining'], $row['livesLost'], $row['deliveryProgressPct'],
                $row['hurdlesPlaced'], $row['abilitiesUsed'], $row['obstacleEnergySpent'],
            ]
        );
    }

    //totals per mode and role: matches, wins, best (shortest) winning delivery and play time
    public function summaryByUser(int $userId): array
    {
        return $this->_dbManager->getAllRowsPrepared(
            'SELECT match_mode, player_role, COUNT(*) AS matches, SUM(winner_role = player_role) AS wins,'
            . ' MIN(CASE WHEN player_role = \'courier\' AND end_reason = \'delivered\' THEN match_time_ms END) AS fastest_delivery_ms,'
            . ' SUM(match_time_ms) AS play_time_ms, SUM(hurdles_placed) AS hurdles_placed, SUM(lives_lost) AS lives_lost'
            . ' FROM cw_bot_match_history WHERE user_id = ? GROUP BY match_mode, player_role',
            'i',
            [$userId]
        );
    }

    //wins per bot intensity, for "beat the Ace bot" style records
    public function winsByIntensity(int $userId): array
    {
        return $this->_dbManager->getAllRowsPrepared(
            'SELECT bot_intensity, COUNT(*) AS matches, SUM(winner_role = player_role) AS wins'
            . ' FROM cw_bot_match_history WHERE user_id = ? AND match_mode = \'bot\' GROUP BY bot_intensity',
            'i',
            [$userId]
        );
    }

    public function recentByUser(int $userId, int $limit): array
    {
        return $this->_dbManager->getAllRowsPrepared(
            'SELECT match_id, match_mode, player_role, bot_intensity, difficulty, city_plan, winner_role, end_reason, ended_at, match_time_ms'
            . ' FROM cw_bot_match_history WHERE user_id = ? ORDER BY ended_at DESC LIMIT ?',
            'ii',
            [$userId, $limit]
        );
    }
}
