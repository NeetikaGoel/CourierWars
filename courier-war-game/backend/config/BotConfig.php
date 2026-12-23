<?php

declare(strict_types=1);

require_once __DIR__ . '/../constants/BotIntensityValue.php';
require_once __DIR__ . '/../constants/RoleValue.php';

//tunables for the bot opponent (MatchBotService, MatchBotEngine)
//"steady" is the simulator's balanced human (scripts/balance-simulate.php, medium); the others are slower or sharper
final class BotConfig
{
    public const TICK_MS = 50; // the bot thinks in steps of this size, as the simulator does
    public const CATCH_UP_MAX_MS = 60000; // after a long gap (hidden tab), the bot only replays the last minute

    public const TIMER_SECONDS_MIN = 45;
    public const TIMER_SECONDS_MAX = 600;
    public const PRACTICE_TIMER_MS = 1800000; // practice has no visible timer; this cap frees the server after 30 minutes

    public const INTENSITY_DEFAULT = BotIntensityValue::STEADY;

    //draw offers: the bot accepts unless it leads by this many points (delivery percent minus time used percent;
    //practice has no timer, so half the route is even); a Courier on its last life counts as this far behind
    public const DRAW_DECLINE_LEAD_PCT = 10;
    public const DRAW_LAST_LIFE_PENALTY_PCT = 20;

    //reactionMs: how late a new hurdle is noticed; routeNoise: misjudged tile costs; stepDelayMs / turnDelayMs: slower hands
    private const COURIER_MODELS = [
        BotIntensityValue::CASUAL => ['reactionMs' => 1100, 'routeNoise' => 0.3, 'stepDelayMs' => 110, 'turnDelayMs' => 150],
        BotIntensityValue::STEADY => ['reactionMs' => 750, 'routeNoise' => 0.12, 'stepDelayMs' => 25, 'turnDelayMs' => 70],
        BotIntensityValue::INTENSE => ['reactionMs' => 420, 'routeNoise' => 0.0, 'stepDelayMs' => 0, 'turnDelayMs' => 30],
    ];

    //thinkMs: time between decisions; aimErrorTiles: how far off the intended tile a hurdle may land
    private const SABOTEUR_MODELS = [
        BotIntensityValue::CASUAL => ['thinkMs' => 2400, 'thinkJitterMs' => 500, 'aimErrorTiles' => 2],
        BotIntensityValue::STEADY => ['thinkMs' => 1300, 'thinkJitterMs' => 300, 'aimErrorTiles' => 1],
        BotIntensityValue::INTENSE => ['thinkMs' => 750, 'thinkJitterMs' => 150, 'aimErrorTiles' => 0],
    ];

    private const NAMES = [
        RoleValue::COURIER => [BotIntensityValue::CASUAL => 'Rookie Rider', BotIntensityValue::STEADY => 'Steady Rider', BotIntensityValue::INTENSE => 'Ace Rider'],
        RoleValue::SABOTEUR => [BotIntensityValue::CASUAL => 'Rookie Wrecker', BotIntensityValue::STEADY => 'Steady Wrecker', BotIntensityValue::INTENSE => 'Ace Wrecker'],
    ];

    public static function courierModel(string $intensity): array
    {
        return (self::COURIER_MODELS[$intensity] ?? self::COURIER_MODELS[self::INTENSITY_DEFAULT]) + [
            'clientPollMs' => 500, // the bot's "screen" learns of a hurdle one poll late, like a player's
            'lifePenaltyCost' => 20.0, // tile-cost units it pays to keep a life
        ];
    }

    public static function saboteurModel(string $intensity): array
    {
        return self::SABOTEUR_MODELS[$intensity] ?? self::SABOTEUR_MODELS[self::INTENSITY_DEFAULT];
    }

    public static function name(string $role, string $intensity): string
    {
        return self::NAMES[$role][$intensity] ?? 'Bot';
    }
}
