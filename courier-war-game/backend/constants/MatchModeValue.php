<?php

declare(strict_types=1);

//how a match is played: against a matched player, against a bot with a timer, or against a bot without one
final class MatchModeValue
{
    public const ONLINE = 'online';
    public const BOT = 'bot';
    public const PRACTICE = 'practice';

    public static function all(): array
    {
        return [self::ONLINE, self::BOT, self::PRACTICE];
    }

    public static function isValid(string $mode): bool
    {
        return in_array($mode, self::all(), true);
    }

    public static function hasBot(string $mode): bool
    {
        return $mode === self::BOT || $mode === self::PRACTICE;
    }
}
