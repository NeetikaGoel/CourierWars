<?php
declare(strict_types=1);

//for storing version strings
class MapVersionValue
{
    public const MAP_V1 = 'v1';
    public const MAP_V2 = 'v2'; // city-plan maps: new cache keys, so maps from the old generator are never reused
    public const CITY_MAP_GENERATION_V7 = 'city_map_generation_v7';
    public const CITY_MAP_GENERATION_V8 = 'city_map_generation_v8'; // five city plans, drivable-only tiles

    //getting curr version
    public static function currentMapVersion(): string
    {
        return self::MAP_V2;
    }

    //getting curr gen version
    public static function currentGenerationVersion(): string 
    {
        return self::CITY_MAP_GENERATION_V8;
    }
}
