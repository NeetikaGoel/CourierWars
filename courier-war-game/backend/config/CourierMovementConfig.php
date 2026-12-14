<?php

declare(strict_types=1);

require_once __DIR__ . '/../map/type/CityTileValue.php';

//this file stores movt costs shared by backend map generation and later movt validation
class CourierMovementConfig
{
    //time to enter a tile of cost 1.0: one step takes BASE_MOVE_DURATION_MS x tile cost x slow and boost multipliers
    //the server stores when the Courier may take the next step and rejects earlier moves
    public const BASE_MOVE_DURATION_MS = 400;
    public const MOVE_EARLY_TOLERANCE_MS = 80; // allowance for network and clock jitter before a move counts as too early
    public const LIFE_LOSS_STUN_MS = 1500; // the Courier cannot move for this long after losing a life

    public const LOCAL_ROAD_MOVEMENT_COST = 1.25;
    public const DISTRICT_ROAD_MOVEMENT_COST = 1.0;
    public const AVENUE_ROAD_MOVEMENT_COST = 0.7;

    public const BRIDGE_MOVEMENT_COST = 0.78;
    public const TUNNEL_MOVEMENT_COST = 0.62;
    public const SHORTCUT_MOVEMENT_COST = 1.65;

    //this returns the default movement cost for a tile path and road class
    public static function baseMovementCostFor(string $roadClass, string $pathKind): float
    {
        if ($pathKind === CityTileValue::PATH_KIND_BRIDGE) {
            return self::BRIDGE_MOVEMENT_COST;
        }

        if ($pathKind === CityTileValue::PATH_KIND_TUNNEL) {
            return self::TUNNEL_MOVEMENT_COST;
        }

        if ($pathKind === CityTileValue::PATH_KIND_SHORTCUT) {
            return self::SHORTCUT_MOVEMENT_COST;
        }

        if ($roadClass === CityTileValue::ROAD_CLASS_LOCAL_ROAD) {
            return self::LOCAL_ROAD_MOVEMENT_COST;
        }

        if ($roadClass === CityTileValue::ROAD_CLASS_AVENUE_ROAD) {
            return self::AVENUE_ROAD_MOVEMENT_COST;
        }

        return self::DISTRICT_ROAD_MOVEMENT_COST;
    }
}
