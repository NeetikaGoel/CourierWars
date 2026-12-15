<?php
declare(strict_types=1);

require_once __DIR__ . '/../constants/AbilityTypeValue.php';

//Courier abilities: duration, cooldown and effect strength
//values were tuned with backend/scripts/balance-simulate.php, see docs/gameplay-and-map.md
class AbilityConfig
{
    public const SPEED_BOOST_DURATION_MS = 5000;

    public const SPEED_BOOST_COOLDOWN_MS = 20000;

    public const SPEED_BOOST_MOVEMENT_MULTIPLIER = 0.65; // step time is multiplied by this, so lower is faster

    public const SHIELD_DURATION_MS = 6000;

    public const SHIELD_COOLDOWN_MS = 25000;

    public const SHIELD_BLOCKED_EFFECT_COUNT = 1; // one life loss or one blocked tile is absorbed

    public const REVEAL_ROUTE_DURATION_MS = 6000;

    public const REVEAL_ROUTE_COOLDOWN_MS = 20000;

    //hotkey order on the Courier screen (Q, W, E)
    public const ABILITY_ORDER = [
        AbilityTypeValue::SPEED_BOOST,
        AbilityTypeValue::SHIELD,
        AbilityTypeValue::REVEAL_ROUTE,
    ];

    public static function abilityRules(): array
    {
        return [
            AbilityTypeValue::SPEED_BOOST => [
                'label' => 'Speed Boost',
                'description' => 'Move faster for a few seconds.',
                'durationMs' => self::SPEED_BOOST_DURATION_MS,
                'cooldownMs' => self::SPEED_BOOST_COOLDOWN_MS,
                'movementMultiplier' => self::SPEED_BOOST_MOVEMENT_MULTIPLIER,
            ],
            AbilityTypeValue::SHIELD => [
                'label' => 'Shield',
                'description' => 'Absorbs the next life loss, or lets you pass one blocked tile.',
                'durationMs' => self::SHIELD_DURATION_MS,
                'cooldownMs' => self::SHIELD_COOLDOWN_MS,
                'blockedEffectCount' => self::SHIELD_BLOCKED_EFFECT_COUNT,
            ],
            AbilityTypeValue::REVEAL_ROUTE => [
                'label' => 'Reveal Route',
                'description' => 'Shows the fastest route around active hurdles for a few seconds.',
                'durationMs' => self::REVEAL_ROUTE_DURATION_MS,
                'cooldownMs' => self::REVEAL_ROUTE_COOLDOWN_MS,
            ],
        ];
    }

    public static function abilityExists(string $abilityType): bool
    {
        return array_key_exists($abilityType, self::abilityRules());
    }

    public static function ruleFor(string $abilityType): array
    {
        return self::abilityRules()[$abilityType] ?? [];
    }

    public static function durationMsFor(string $abilityType): int
    {
        return (int)(self::ruleFor($abilityType)['durationMs'] ?? 0);
    }

    public static function cooldownMsFor(string $abilityType): int
    {
        return (int)(self::ruleFor($abilityType)['cooldownMs'] ?? 0);
    }
}
