<?php
declare(strict_types=1);

require_once __DIR__ . '/../constants/DifficultyValue.php';

//everything a difficulty changes, for both players
//harder levels give both sides less information and make hurdles last longer; each level's timer is then set so
//equal players win about half their matches (measured with backend/scripts/balance-simulate.php, see docs/gameplay-and-map.md)
class DifficultyConfig
{
    public const ROUTE_HELP_SAFEST = 'safestRoute'; // live route around active hurdles
    public const ROUTE_HELP_SHORTEST = 'shortestRoute'; // shortest route on the empty map, ignores hurdles
    public const ROUTE_HELP_NONE = 'none'; // only the destination marker, Reveal Route shows the safest route for a while

    //timerMs: match length; routeHelp: what route the Courier sees; radarPingIntervalMs: how often the Saboteur sees the Courier;
    //hurdleDurationMultiplier: scales every hurdle's duration range; energyRecoveryPerSecond and activeHurdleCountMax: Saboteur pace;
    //courierLives: lives at the start
    private const PROFILE_BY_DIFFICULTY = [
        DifficultyValue::EASY => [
            'label' => 'Easy',
            'description' => 'Live route for the Courier, frequent radar for the Saboteur, short-lived hurdles.',
            'timerMs' => 70000,
            'routeHelp' => self::ROUTE_HELP_SAFEST,
            'radarPingIntervalMs' => 2000,
            'hurdleDurationMultiplier' => 0.8,
            'energyRecoveryPerSecond' => 6,
            'activeHurdleCountMax' => 4,
            'courierLives' => 3,
        ],
        DifficultyValue::MEDIUM => [
            'label' => 'Medium',
            'description' => 'Shortest route that ignores hurdles, radar every 2.5 seconds, standard hurdles.',
            'timerMs' => 85000,
            'routeHelp' => self::ROUTE_HELP_SHORTEST,
            'radarPingIntervalMs' => 2500,
            'hurdleDurationMultiplier' => 1.0,
            'energyRecoveryPerSecond' => 7,
            'activeHurdleCountMax' => 5,
            'courierLives' => 3,
        ],
        DifficultyValue::HARD => [
            'label' => 'Hard',
            'description' => 'No route, slower radar pings, long-lasting hurdles and only two lives.',
            'timerMs' => 115000,
            'routeHelp' => self::ROUTE_HELP_NONE,
            'radarPingIntervalMs' => 3000,
            'hurdleDurationMultiplier' => 1.3,
            'energyRecoveryPerSecond' => 8,
            'activeHurdleCountMax' => 6,
            'courierLives' => 2,
        ],
    ];

    //full profile, medium when unknown
    public static function profile(string $difficulty): array
    {
        return self::PROFILE_BY_DIFFICULTY[$difficulty] ?? self::PROFILE_BY_DIFFICULTY[DifficultyValue::MEDIUM];
    }

    public static function timerMs(string $difficulty): int
    {
        return (int)self::profile($difficulty)['timerMs'];
    }

    public static function routeHelp(string $difficulty): string
    {
        return (string)self::profile($difficulty)['routeHelp'];
    }

    public static function radarPingIntervalMs(string $difficulty): int
    {
        return (int)self::profile($difficulty)['radarPingIntervalMs'];
    }

    public static function radarPingIntervalMsMax(): int
    {
        return (int)max(array_column(self::PROFILE_BY_DIFFICULTY, 'radarPingIntervalMs'));
    }

    public static function hurdleDurationMultiplier(string $difficulty): float
    {
        return (float)self::profile($difficulty)['hurdleDurationMultiplier'];
    }

    public static function energyRecoveryPerSecond(string $difficulty): float
    {
        return (float)self::profile($difficulty)['energyRecoveryPerSecond'];
    }

    public static function activeHurdleCountMax(string $difficulty): int
    {
        return (int)self::profile($difficulty)['activeHurdleCountMax'];
    }

    public static function courierLives(string $difficulty): int
    {
        return (int)self::profile($difficulty)['courierLives'];
    }

    public static function timerMsByDifficulty(): array
    {
        return array_map(fn(array $profile): int => (int)$profile['timerMs'], self::PROFILE_BY_DIFFICULTY);
    }

    public static function routeHelpByDifficulty(): array
    {
        return array_map(fn(array $profile): string => (string)$profile['routeHelp'], self::PROFILE_BY_DIFFICULTY);
    }
}
