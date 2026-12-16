<?php
declare(strict_types=1);

require_once __DIR__ . '/../cache/CacheServerClient.php';
require_once __DIR__ . '/../cache/CacheServerKeyFactory.php';
require_once __DIR__ . '/../cache/CacheServerTtlConfig.php';
require_once __DIR__ . '/../cache/MapSnapshotCacheCodec.php';
require_once __DIR__ . '/../config/MapGenerationConfig.php';
require_once __DIR__ . '/../constants/CityPlanValue.php';
require_once __DIR__ . '/../utility/Clock.php';
require_once __DIR__ . '/MapGenerationService.php';

//this service pre-generates maps and stores them in cache
class MapBootstrapService
{
    private CacheServerClient $_cacheServerClient; // cache client
    private MapGenerationService $_mapGenerationService; // map generator service

    //constructor creates dependencies
    public function __construct(?CacheServerClient $cacheServerClient = null, ?MapGenerationService $mapGenerationService = null)
    {
        $this->_cacheServerClient = $cacheServerClient ?? new CacheServerClient();
        $this->_mapGenerationService = $mapGenerationService ?? new MapGenerationService();
    }

    //this generates bootstrap maps and stores them in cache
    public function bootstrapMapsStore(?int $mapCount = null): array
    {
        $count = $mapCount ?? MapGenerationConfig::GENERATED_MAP_COUNT_INITIAL;
        $storedItems = [];

        for ($index = 0; $index < $count; $index++) {
            $seed = $this->seedForIndexGet($index);
            $mapSnapshot = $this->_mapGenerationService->previewMapGenerate((string)$seed);
            $mapKey = CacheServerKeyFactory::mapBootstrapItemKey(MapGenerationConfig::MAP_VERSION, $index);

            //here too hehe
            $stored=$this->_cacheServerClient->cacheSet(
                $mapKey,
                MapSnapshotCacheCodec::encode($mapSnapshot),
                CacheServerTtlConfig::bootstrapMapTtlSeconds()
            );

            if (!$stored) {
                throw new RuntimeException('cache store failed');
            }

            $storedItems[] = [
                'index' => $index,
                'cacheKey' => $mapKey,
                'mapSeed' => $mapSnapshot['mapSeed'] ?? $seed,
                'snapshotHash' => $mapSnapshot['snapshotHash'] ?? null,
            ];
        }

        $listPayload = [
            'mapVersion' => MapGenerationConfig::MAP_VERSION,
            'mapGenerationVersion' => MapGenerationConfig::MAP_GENERATION_VERSION,
            'mapCount' => count($storedItems),
            'generatedAtMs' => Clock::unixMilliseconds(),
            'items' => $storedItems,
        ];

        $stored = $this->_cacheServerClient->cacheSet(
            CacheServerKeyFactory::mapBootstrapListKey(MapGenerationConfig::MAP_VERSION),
            $listPayload,
            CacheServerTtlConfig::bootstrapMapTtlSeconds()
        );

        //here also okay
        if (!$stored) {
            throw new RuntimeException('cache store failed');
        }

        return $listPayload;
    }

    //this gets bootstrap map list from cache
    public function bootstrapMapListGet(): ?array
    {
        $value = $this->_cacheServerClient->cacheGet(
            CacheServerKeyFactory::mapBootstrapListKey(MapGenerationConfig::MAP_VERSION)
        );

        return is_array($value) ? $value : null;
    }

    //this gets one bootstrap map by index
    public function bootstrapMapGet(int $mapIndex): ?array
    {
        $value = $this->_cacheServerClient->cacheGet(
            CacheServerKeyFactory::mapBootstrapItemKey(MapGenerationConfig::MAP_VERSION, $mapIndex)
        );

        return MapSnapshotCacheCodec::decode($value);
    }

    //this links an active match to its map
    //a full map is about 4 MB of json and much more as a php array in the cache server's memory,
    //so a match stores only a small pointer: copying the map per match exhausted the cache server's memory after a few matches
    //$sharedMapKey is the bootstrap item key when the map came from the bootstrap list
    //the checked map of one city plan (MapGenerationConfig::FEATURED_MAP_SEEDS), generated once and shared by matches
    //returns ['mapSnapshot' => readable map, 'sharedMapKey' => its cache key]
    public function featuredMapAllocate(string $cityPlan): array
    {
        $seed = MapGenerationConfig::FEATURED_MAP_SEEDS[0];

        foreach (MapGenerationConfig::FEATURED_MAP_SEEDS as $featuredSeed) {
            if (CityPlanValue::fromSeed($featuredSeed) === $cityPlan) {
                $seed = $featuredSeed;
                break;
            }
        }

        $mapKey = CacheServerKeyFactory::mapSeedKey(MapGenerationConfig::MAP_VERSION, $seed);
        $mapSnapshot = MapSnapshotCacheCodec::decode($this->_cacheServerClient->cacheGet($mapKey));

        if ($mapSnapshot === null) {
            $mapSnapshot = $this->_mapGenerationService->previewMapGenerate((string)$seed);
            $this->_cacheServerClient->cacheSet($mapKey, MapSnapshotCacheCodec::encode($mapSnapshot), CacheServerTtlConfig::bootstrapMapTtlSeconds());
        }

        return ['mapSnapshot' => $mapSnapshot, 'sharedMapKey' => $mapKey];
    }

    public function activeMatchMapStore(int $matchId, array $mapSnapshot, int $timerTotalMs, ?string $sharedMapKey = null): void
    {
        $mapSeed = (int)($mapSnapshot['mapSeed'] ?? MapGenerationConfig::PREVIEW_MAP_SEED_DEFAULT);
        $matchTtlSeconds = CacheServerTtlConfig::activeMatchMapTtlSeconds($timerTotalMs);

        if ($sharedMapKey === null) {
            //maps generated on demand are shared by seed, so two matches on one seed still keep one copy
            $sharedMapKey = CacheServerKeyFactory::mapSeedKey(MapGenerationConfig::MAP_VERSION, $mapSeed);

            if (!$this->_cacheServerClient->cacheSet($sharedMapKey, MapSnapshotCacheCodec::encode($mapSnapshot), $matchTtlSeconds)) {
                throw new RuntimeException('cache store failed!!');
            }
        }

        $stored = $this->_cacheServerClient->cacheSet(
            CacheServerKeyFactory::matchMapKey($matchId),
            [
                'mapKey' => $sharedMapKey,
                'mapSeed' => $mapSeed,
                'mapVersion' => MapGenerationConfig::MAP_VERSION,
            ],
            $matchTtlSeconds
        );

        //here also we use cache set so adding verification
        if (!$stored) {
            throw new RuntimeException('cache store failed!!');
        }
    }

    //this gets active match map from cache by following the match's map pointer
    public function activeMatchMapGet(int $matchId): ?array
    {
        $pointer = $this->_cacheServerClient->cacheGet(
            CacheServerKeyFactory::matchMapKey($matchId)
        );

        if (!is_array($pointer)) {
            return null;
        }

        //a match created before pointers existed holds the full map itself
        if (isset($pointer['tileRows'])) {
            return $pointer;
        }

        $mapKey = $pointer['mapKey'] ?? null;

        if (!is_string($mapKey) || $mapKey === '') {
            return null;
        }

        $mapSnapshot = MapSnapshotCacheCodec::decode($this->_cacheServerClient->cacheGet($mapKey));

        if ($mapSnapshot !== null) {
            return $mapSnapshot;
        }

        //the shared map expired or the cache lost it: a seed always generates the same map, so rebuild and store it again
        try {
            $mapSnapshot = $this->_mapGenerationService->previewMapGenerate((string)(int)($pointer['mapSeed'] ?? 0));
        } catch (Throwable) {
            return null;
        }

        $this->_cacheServerClient->cacheSet($mapKey, MapSnapshotCacheCodec::encode($mapSnapshot), CacheServerTtlConfig::bootstrapMapTtlSeconds());

        return $mapSnapshot;
    }

    //this returns deterministic seed for bootstrap index
    private function seedForIndexGet(int $index): int
    {
        $seed = MapGenerationConfig::PREVIEW_MAP_SEED_DEFAULT + ($index * MapGenerationConfig::GENERATION_RETRY_SEED_OFFSET);

        if ($seed > MapGenerationConfig::MAP_SEED_MAX) {
            $seed = MapGenerationConfig::MAP_SEED_MIN + ($seed % MapGenerationConfig::MAP_SEED_MAX);
        }

        return $seed;
    }
}
