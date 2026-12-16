<?php

declare(strict_types=1);

// packs a map snapshot into one compressed string before it goes to the cache server
// a city map is about 4 MB of JSON; the cache server keeps values as decoded PHP arrays,
// which take many times that, so a few plain snapshots filled its 128 MB memory limit
final class MapSnapshotCacheCodec
{
    public const ENCODING = 'gzip-json-base64';

    private const COMPRESSION_LEVEL = 6;

    //snapshot array -> small cache value
    public static function encode(array $mapSnapshot): array
    {
        $json = json_encode($mapSnapshot, JSON_THROW_ON_ERROR);
        $packed = gzencode($json, self::COMPRESSION_LEVEL);

        if ($packed === false) {
            throw new RuntimeException('map snapshot compression failed');
        }

        return [
            'encoding' => self::ENCODING,
            'data' => base64_encode($packed),
        ];
    }

    //cache value -> snapshot array; plain snapshots written before this codec still read
    public static function decode(mixed $cacheValue): ?array
    {
        if (!is_array($cacheValue)) {
            return null;
        }

        if (($cacheValue['encoding'] ?? null) !== self::ENCODING) {
            return isset($cacheValue['tileRows']) ? $cacheValue : null;
        }

        $packed = is_string($cacheValue['data'] ?? null) ? base64_decode($cacheValue['data'], true) : false;
        $json = $packed === false ? false : gzdecode($packed);

        if ($json === false) {
            return null;
        }

        $mapSnapshot = json_decode($json, true);

        return is_array($mapSnapshot) ? $mapSnapshot : null;
    }
}
