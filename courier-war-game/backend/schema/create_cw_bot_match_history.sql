-- matches against the bot (mode "bot" with a timer, or "practice" without one)
-- kept apart from cw_match_history so online stats only count games between two players

CREATE DATABASE IF NOT EXISTS courier_war
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE courier_war;

CREATE TABLE IF NOT EXISTS cw_bot_match_history
(
    match_id BIGINT UNSIGNED NOT NULL PRIMARY KEY COMMENT 'Live match id, so each match is stored once',

    user_id BIGINT UNSIGNED NOT NULL COMMENT 'The player from cw_users.user_id; the bot has no user',

    match_mode ENUM('bot', 'practice') CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL COMMENT 'bot = timed match, practice = no timer',

    player_role ENUM('courier', 'saboteur') CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL COMMENT 'Role the player had; the bot had the other',

    bot_intensity ENUM('casual', 'steady', 'intense') CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL DEFAULT 'steady' COMMENT 'How hard the bot played',

    difficulty ENUM('easy', 'medium', 'hard') CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL DEFAULT 'medium' COMMENT 'Difficulty selected for the match',

    city_plan VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '' COMMENT 'City plan of the map, e.g. grid or river',

    winner_role ENUM('courier', 'saboteur') CHARACTER SET ascii COLLATE ascii_general_ci NULL DEFAULT NULL COMMENT 'Winner role, null for a draw',

    end_reason ENUM('delivered', 'timerExpired', 'courierLivesZero', 'forfeit', 'draw') CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL COMMENT 'Reason why the match ended',

    started_at DATETIME(3) NOT NULL COMMENT 'Match start timestamp',

    ended_at DATETIME(3) NOT NULL COMMENT 'Match end timestamp',

    timer_total_ms MEDIUMINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Match timer in milliseconds (practice: the 30 minute cap)',

    match_time_ms MEDIUMINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'How long the match lasted',

    courier_lives_remaining TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Courier lives left at the end',

    lives_lost TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Courier lives lost during the match',

    delivery_progress_pct TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Delivery progress at the end, 0 to 100',

    hurdles_placed SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Hurdles the Saboteur placed',

    abilities_used SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Abilities the Courier used',

    obstacle_energy_spent MEDIUMINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Energy the Saboteur spent',

    KEY idx_cw_bot_match_history_user_ended (user_id, ended_at),

    CONSTRAINT fk_cw_bot_match_history_user_id
        FOREIGN KEY (user_id) REFERENCES cw_users(user_id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT,

    CONSTRAINT check_cw_bot_match_history_time_order_valid
        CHECK (ended_at >= started_at),

    CONSTRAINT check_cw_bot_match_history_delivery_progress_valid
        CHECK (delivery_progress_pct <= 100)
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci
  COMMENT='Matches against the bot, one row per match';
