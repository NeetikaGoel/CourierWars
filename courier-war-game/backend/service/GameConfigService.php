<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/AbilityConfig.php';
require_once __DIR__ . '/../config/CourierMovementConfig.php';
require_once __DIR__ . '/../config/DifficultyConfig.php';
require_once __DIR__ . '/../config/HurdleConfig.php';
require_once __DIR__ . '/../config/MatchConfig.php';
require_once __DIR__ . '/../config/PollingConfig.php';
require_once __DIR__ . '/../constants/DifficultyValue.php';
require_once __DIR__ . '/../constants/HurdleTypeValue.php';
require_once __DIR__ . '/MatchRulesGrid.php';

//the tuning values the frontend shows and predicts with, read straight from backend config
//per-difficulty values (timer, route help, radar, lives, energy refill, active hurdle limit, hurdle duration scale) are in difficulties[]
//the server still decides every action; the client uses these for labels, timers, hover previews and step timing
class GameConfigService
{
    public const ABILITY_HOTKEY_LIST = ['Q', 'W', 'E'];

    public function gameConfigGet(): array
    {
        $difficultyList = [];

        foreach (DifficultyValue::all() as $difficulty) {
            $difficultyList[] = ['id' => $difficulty] + DifficultyConfig::profile($difficulty);
        }

        $abilityList = [];

        foreach (AbilityConfig::ABILITY_ORDER as $position => $abilityType) {
            $abilityList[] = ['type' => $abilityType, 'hotkey' => self::ABILITY_HOTKEY_LIST[$position] ?? null] + AbilityConfig::ruleFor($abilityType);
        }

        $hurdleList = [];

        foreach (HurdleConfig::ENABLED_HURDLE_TYPES as $position => $hurdleType) {
            $hurdleList[] = ['type' => $hurdleType, 'hotkey' => (string)($position + 1), 'courierDistanceMinTiles' => HurdleConfig::courierDistanceMinTiles($hurdleType)] + HurdleConfig::ruleFor($hurdleType);
        }

        return [
            'difficulties' => $difficultyList,
            'courier' => [
                'baseMoveDurationMs' => CourierMovementConfig::BASE_MOVE_DURATION_MS,
                'moveEarlyToleranceMs' => CourierMovementConfig::MOVE_EARLY_TOLERANCE_MS,
                'lifeLossStunMs' => CourierMovementConfig::LIFE_LOSS_STUN_MS,
                'abilities' => $abilityList,
            ],
            'saboteur' => [
                'energyMax' => HurdleConfig::SABOTEUR_ENERGY_MAX,
                'energyStart' => HurdleConfig::SABOTEUR_ENERGY_START,
                'courierDistanceMinTiles' => HurdleConfig::COURIER_DISTANCE_MIN_TILES,
                'courierZoneProtected' => HurdleConfig::COURIER_ZONE_PROTECTED,
                'roadFootprintWidthMaxTiles' => HurdleConfig::ROAD_FOOTPRINT_WIDTH_MAX_TILES,
                'signalJunctionRadiusTiles' => MatchRulesGrid::SIGNAL_JUNCTION_RADIUS_TILES,
                'hurdles' => $hurdleList,
                'disabledHurdleTypes' => array_values(array_diff(HurdleTypeValue::all(), HurdleConfig::ENABLED_HURDLE_TYPES)),
            ],
            'radar' => [
                'trailPingCount' => MatchConfig::RADAR_TRAIL_PING_COUNT,
            ],
            'match' => [
                'drawOfferTtlMs' => MatchConfig::DRAW_OFFER_TTL_MS,
                'startCountdownMs' => MatchConfig::MATCH_START_COUNTDOWN_MS,
            ],
            'polling' => [
                'intervalMsByStatus' => PollingConfig::POLL_INTERVAL_MS_LIST,
                'inactiveTabIntervalMs' => PollingConfig::INACTIVE_TAB_POLL_INTERVAL_MS,
            ],
        ];
    }
}
