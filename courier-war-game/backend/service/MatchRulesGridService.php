<?php
declare(strict_types=1);

require_once __DIR__ . '/../cache/CacheServerClient.php';
require_once __DIR__ . '/../cache/CacheServerKeyFactory.php';
require_once __DIR__ . '/../cache/CacheServerTtlConfig.php';
require_once __DIR__ . '/../config/MapGenerationConfig.php';
require_once __DIR__ . '/../constants/MatchStateFieldName.php';
require_once __DIR__ . '/MapBootstrapService.php';
require_once __DIR__ . '/MatchRulesGrid.php';

//loads the compact rules grid for a match: one cached grid per map seed, built from the full map only on a cache miss
class MatchRulesGridService
{
    private CacheServerClient $_cacheServerClient;

    private MapBootstrapService $_mapBootstrapService;

    private static array $_gridBySeed = []; // grids already loaded in this request

    public function __construct(?CacheServerClient $cacheServerClient = null, ?MapBootstrapService $mapBootstrapService = null)
    {
        $this->_cacheServerClient = $cacheServerClient ?? new CacheServerClient();
        $this->_mapBootstrapService = $mapBootstrapService ?? new MapBootstrapService($this->_cacheServerClient);
    }

    //grid for a stored match state; throws when neither the grid nor the map can be found
    public function gridForMatchState(array $matchState): array
    {
        $matchId = (int)($matchState[MatchStateFieldName::MATCH_ID] ?? 0);
        $mapSeed = (int)($matchState[MatchStateFieldName::MAP_SEED] ?? 0);

        if (isset(self::$_gridBySeed[$mapSeed])) {
            return self::$_gridBySeed[$mapSeed];
        }

        $gridKey = CacheServerKeyFactory::mapGridKey(MapGenerationConfig::MAP_VERSION, $mapSeed);
        $grid = $this->_cacheServerClient->cacheGet($gridKey);

        if (!is_array($grid) || (int)($grid['gridVersion'] ?? 0) !== MatchRulesGrid::GRID_VERSION || (int)($grid['mapSeed'] ?? -1) !== $mapSeed) {
            $mapSnapshot = $this->_mapBootstrapService->activeMatchMapGet($matchId);

            if ($mapSnapshot === null) {
                throw new RuntimeException('match map was not found');
            }

            $grid = MatchRulesGrid::fromMapSnapshot($mapSnapshot);
            $this->_cacheServerClient->cacheSet($gridKey, $grid, CacheServerTtlConfig::bootstrapMapTtlSeconds());
        }

        self::$_gridBySeed[$mapSeed] = $grid;

        return $grid;
    }

    //stores the grid for a freshly generated or loaded map when the cache does not have it yet
    public function gridStoreIfMissing(array $mapSnapshot): void
    {
        $mapSeed = (int)($mapSnapshot['mapSeed'] ?? 0);
        $gridKey = CacheServerKeyFactory::mapGridKey(MapGenerationConfig::MAP_VERSION, $mapSeed);
        $grid = $this->_cacheServerClient->cacheGet($gridKey);

        if (is_array($grid) && (int)($grid['gridVersion'] ?? 0) === MatchRulesGrid::GRID_VERSION) {
            return;
        }

        $this->_cacheServerClient->cacheSet($gridKey, MatchRulesGrid::fromMapSnapshot($mapSnapshot), CacheServerTtlConfig::bootstrapMapTtlSeconds());
    }

    //same as gridForMatchState but returns null instead of throwing, for read-only views
    public function gridForMatchStateOrNull(array $matchState): ?array
    {
        try {
            return $this->gridForMatchState($matchState);
        } catch (Throwable) {
            return null;
        }
    }
}
