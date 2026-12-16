<?php

declare(strict_types=1);

// The five city plans a map can follow. The plan decides where the avenues run and what sits in the
// middle of the city (a shifted grid, a central park, a lake with bridges, a ring road, a river).
class CityPlanValue
{
    public const GRID = 'grid';
    public const CENTRAL_PARK = 'central-park';
    public const LAKE = 'lake';
    public const RING = 'ring';
    public const RIVER = 'river';

    public const LABELS = [
        self::GRID => 'Grid city',
        self::CENTRAL_PARK => 'Central park',
        self::LAKE => 'Lake city',
        self::RING => 'Ring road',
        self::RIVER => 'River city',
    ];

    public static function isValid(string $plan): bool
    {
        return isset(self::LABELS[$plan]);
    }

    public static function fromSeed(int $seed): string
    {
        $planList = array_keys(self::LABELS);
        return $planList[abs($seed) % count($planList)];
    }
}

