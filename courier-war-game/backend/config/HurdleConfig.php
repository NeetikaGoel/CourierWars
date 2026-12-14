<?php
declare(strict_types=1);

require_once __DIR__ . '/../constants/HurdleEffectValue.php';
require_once __DIR__ . '/../constants/HurdleTypeValue.php';

//Saboteur tuning: energy, placement limits and every hurdle's effect, footprint, duration, cooldown and cost
//values were tuned with backend/scripts/balance-simulate.php, see docs/gameplay-and-map.md before changing them
class HurdleConfig
{
    public const SABOTEUR_ENERGY_MAX = 100;
    public const SABOTEUR_ENERGY_START = 80;
    //energy refill per second and the active hurdle limit depend on difficulty: see DifficultyConfig

    public const COURIER_DISTANCE_MIN_TILES = 5; // no tile of a hurdle may be this close (x+y steps) to the Courier
    public const COURIER_ZONE_PROTECTED = false; // true forbids hurdles anywhere in the Courier's current map zone

    public const ROAD_FOOTPRINT_WIDTH_MAX_TILES = 3; // widest road (avenue) so one hurdle spans every lane

    //the deck the Saboteur plays with, in hotkey order (1, 2, 3...)
    //the other types stay defined below but are switched off: see docs/gameplay-and-map.md for why
    public const ENABLED_HURDLE_TYPES = [
        HurdleTypeValue::ROAD_BLOCK,
        HurdleTypeValue::TRAFFIC_JAM,
        HurdleTypeValue::RED_TRAFFIC_LIGHT,
        HurdleTypeValue::MOVING_BARRIER,
        HurdleTypeValue::CLOSED_GATE,
    ];

    //every hurdle rule
    //effect: what it does (HurdleEffectValue), target: where it can be placed, footprint: which tiles it covers
    //footprintAlongTiles: tiles covered along the road for road footprints, movementMultiplier: slow factor
    public static function hurdleRules(): array
    {
        return [
            HurdleTypeValue::ROAD_BLOCK => [
                'label' => 'Road Block',
                'description' => 'Closes the whole road at one point. The Courier has to go around.',
                'effect' => HurdleEffectValue::BLOCK,
                'target' => HurdleEffectValue::TARGET_ROAD,
                'footprint' => HurdleEffectValue::FOOTPRINT_ROAD,
                'footprintAlongTiles' => 1,
                'durationMs' => 7000,
                'durationMsMin' => 5000,
                'durationMsMax' => 9000,
                'cooldownMs' => 9000,
                'energyCost' => 25,
            ],
            HurdleTypeValue::TRAFFIC_JAM => [
                'label' => 'Traffic Jam',
                'description' => 'Fills a stretch of road with traffic. The Courier moves much slower through it.',
                'effect' => HurdleEffectValue::SLOW,
                'target' => HurdleEffectValue::TARGET_ROAD,
                'footprint' => HurdleEffectValue::FOOTPRINT_ROAD,
                'footprintAlongTiles' => 5,
                'movementMultiplier' => 2.5,
                'durationMs' => 8000,
                'durationMsMin' => 6000,
                'durationMsMax' => 10000,
                'cooldownMs' => 8000,
                'energyCost' => 20,
            ],
            HurdleTypeValue::RED_TRAFFIC_LIGHT => [
                'label' => 'Red Light',
                'description' => 'Turns a junction signal red. Running the red light costs the Courier a life.',
                'effect' => HurdleEffectValue::SIGNAL,
                'target' => HurdleEffectValue::TARGET_SIGNAL,
                'footprint' => HurdleEffectValue::FOOTPRINT_JUNCTION,
                'footprintAlongTiles' => 1,
                'durationMs' => 6000,
                'durationMsMin' => 4000,
                'durationMsMax' => 8000,
                'cooldownMs' => 7000,
                'energyCost' => 15,
            ],
            HurdleTypeValue::MOVING_BARRIER => [
                'label' => 'Moving Barrier',
                'description' => 'Swings a barrier across the road, even close to the Courier. Crashing through it costs a life.',
                'courierDistanceMinTiles' => 3, // a surprise: it may land closer than other hurdles
                'effect' => HurdleEffectValue::HAZARD,
                'target' => HurdleEffectValue::TARGET_ROAD,
                'footprint' => HurdleEffectValue::FOOTPRINT_ROAD,
                'footprintAlongTiles' => 1,
                'durationMs' => 8000,
                'durationMsMin' => 6000,
                'durationMsMax' => 10000,
                'cooldownMs' => 12000,
                'energyCost' => 25,
            ],
            HurdleTypeValue::CLOSED_GATE => [
                'label' => 'Closed Gate',
                'description' => 'Shuts a whole bridge, tunnel or shortcut.',
                'effect' => HurdleEffectValue::BLOCK,
                'target' => HurdleEffectValue::TARGET_FEATURE,
                'footprint' => HurdleEffectValue::FOOTPRINT_FEATURE,
                'footprintAlongTiles' => 1,
                'durationMs' => 9000,
                'durationMsMin' => 6000,
                'durationMsMax' => 12000,
                'cooldownMs' => 14000,
                'energyCost' => 25,
            ],
            //switched off: works like Traffic Jam, two slow cards made the deck harder to read
            HurdleTypeValue::CONSTRUCTION_WORK => [
                'label' => 'Construction Work',
                'description' => 'Road works slow the Courier on a short stretch of road.',
                'effect' => HurdleEffectValue::SLOW,
                'target' => HurdleEffectValue::TARGET_ROAD,
                'footprint' => HurdleEffectValue::FOOTPRINT_ROAD,
                'footprintAlongTiles' => 3,
                'movementMultiplier' => 2.5,
                'durationMs' => 8000,
                'durationMsMin' => 6000,
                'durationMsMax' => 10000,
                'cooldownMs' => 15000,
                'energyCost' => 15,
            ],
            //switched off: works like Road Block
            HurdleTypeValue::BROKEN_ROAD => [
                'label' => 'Broken Road',
                'description' => 'A collapsed stretch of road that cannot be crossed.',
                'effect' => HurdleEffectValue::BLOCK,
                'target' => HurdleEffectValue::TARGET_ROAD,
                'footprint' => HurdleEffectValue::FOOTPRINT_ROAD,
                'footprintAlongTiles' => 2,
                'durationMs' => 6000,
                'durationMsMin' => 5000,
                'durationMsMax' => 9000,
                'cooldownMs' => 15000,
                'energyCost' => 25,
            ],
            //switched off: works like Moving Barrier
            HurdleTypeValue::SECURITY_CHECKPOINT => [
                'label' => 'Security Checkpoint',
                'description' => 'A checkpoint across the road. Pushing through costs a life.',
                'effect' => HurdleEffectValue::HAZARD,
                'target' => HurdleEffectValue::TARGET_ROAD,
                'footprint' => HurdleEffectValue::FOOTPRINT_ROAD,
                'footprintAlongTiles' => 1,
                'durationMs' => 4000,
                'durationMsMin' => 3000,
                'durationMsMax' => 6000,
                'cooldownMs' => 12000,
                'energyCost' => 15,
            ],
            //switched off: the Courier sees the whole map, so a fake sign had no effect worth paying for
            HurdleTypeValue::WRONG_DIRECTION_SIGN => [
                'label' => 'Wrong Direction Sign',
                'description' => 'A misleading sign at a junction.',
                'effect' => HurdleEffectValue::MISDIRECT,
                'target' => HurdleEffectValue::TARGET_INTERSECTION,
                'footprint' => HurdleEffectValue::FOOTPRINT_ROAD,
                'footprintAlongTiles' => 1,
                'durationMs' => 5000,
                'durationMsMin' => 4000,
                'durationMsMax' => 8000,
                'cooldownMs' => 15000,
                'energyCost' => 15,
            ],
        ];
    }

    //closest a hurdle may land to the Courier: a rule can set its own courierDistanceMinTiles (hazards may be sprung close)
    public static function courierDistanceMinTiles(string $hurdleType): int
    {
        return (int)(self::ruleFor($hurdleType)['courierDistanceMinTiles'] ?? self::COURIER_DISTANCE_MIN_TILES);
    }

    public static function isEnabled(string $hurdleType): bool
    {
        return in_array($hurdleType, self::ENABLED_HURDLE_TYPES, true);
    }

    //clamps a duration the Saboteur picked into the allowed range (null means the default duration)
    //$durationMultiplier is the difficulty's hurdleDurationMultiplier and scales the default and the range
    public static function durationMsResolve(string $hurdleType, ?int $durationMsRequested, float $durationMultiplier = 1.0): int
    {
        $rule = self::ruleFor($hurdleType);
        $durationMsMin = (int)round((int)$rule['durationMsMin'] * $durationMultiplier);
        $durationMsMax = (int)round((int)$rule['durationMsMax'] * $durationMultiplier);

        if ($durationMsRequested === null) {
            return (int)round((int)$rule['durationMs'] * $durationMultiplier);
        }

        return max($durationMsMin, min($durationMsMax, $durationMsRequested));
    }

    public static function ruleFor(string $hurdleType): array
    {
        return self::hurdleRules()[$hurdleType] ?? [];
    }
}
