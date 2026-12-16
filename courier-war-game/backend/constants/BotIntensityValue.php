<?php

declare(strict_types=1);

//how hard the bot opponent plays (separate from difficulty, which sets the rules: lives, hurdle limit, route help)
final class BotIntensityValue
{
    public const CASUAL = 'casual';
    public const STEADY = 'steady';
    public const INTENSE = 'intense';

    public static function all(): array
    {
        return [self::CASUAL, self::STEADY, self::INTENSE];
    }

    public static function isValid(string $intensity): bool
    {
        return in_array($intensity, self::all(), true);
    }
}
