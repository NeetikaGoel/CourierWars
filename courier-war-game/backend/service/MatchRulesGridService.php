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
//lookup order: this request, a local file copy, the cache server, then a rebuild from the match map
//the grid is derived only from the map seed, so a local copy can never disagree with the shared one
class MatchRulesGridService
{
    private const LOCAL_FILE_DIRECTORY_NAME = 'courier-war-rules-grid';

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

        $grid = $this->localGridGet($mapSeed);

        if ($grid !== null) {
            self::$_gridBySeed[$mapSeed] = $grid;
            return $grid;
        }

        $gridKey = CacheServerKeyFactory::mapGridKey(MapGenerationConfig::MAP_VERSION, $mapSeed);
        $grid = $this->_cacheServerClient->cacheGet($gridKey);

        if (!self::gridMatchesSeed($grid, $mapSeed)) {
            $mapSnapshot = $this->_mapBootstrapService->activeMatchMapGet($matchId);

            if ($mapSnapshot === null) {
                throw new RuntimeException('match map was not found');
            }

            $grid = MatchRulesGrid::fromMapSnapshot($mapSnapshot);
            $this->_cacheServerClient->cacheSet($gridKey, $grid, CacheServerTtlConfig::bootstrapMapTtlSeconds());
        }

        self::$_gridBySeed[$mapSeed] = $grid;
        $this->localGridStore($mapSeed, $grid);

        return $grid;
    }

    private static function gridMatchesSeed(mixed $grid, int $mapSeed): bool
    {
        return is_array($grid) && (int)($grid['gridVersion'] ?? 0) === MatchRulesGrid::GRID_VERSION && (int)($grid['mapSeed'] ?? -1) === $mapSeed;
    }

    private static function localGridPath(int $mapSeed): string
    {
        return sys_get_temp_dir() . DIRECTORY_SEPARATOR . self::LOCAL_FILE_DIRECTORY_NAME . DIRECTORY_SEPARATOR
            . MapGenerationConfig::MAP_VERSION . '-' . $mapSeed . '-v' . MatchRulesGrid::GRID_VERSION . '.json';
    }

    //a local copy older than the cache TTL is ignored, so it never outlives the shared grid
    private function localGridGet(int $mapSeed): ?array
    {
        $path = self::localGridPath($mapSeed);
        $modifiedAt = @filemtime($path);

        if ($modifiedAt === false || time() - $modifiedAt > CacheServerTtlConfig::bootstrapMapTtlSeconds()) {
            return null;
        }

        $grid = json_decode((string)@file_get_contents($path), true);

        return self::gridMatchesSeed($grid, $mapSeed) ? $grid : null;
    }

    //best effort: a failed write only means the next request asks the cache server again
    private function localGridStore(int $mapSeed, array $grid): void
    {
        $path = self::localGridPath($mapSeed);
        $directory = dirname($path);

        if (!is_dir($directory) && !@mkdir($directory, 0775, true) && !is_dir($directory)) {
            return;
        }

        $temporaryPath = $path . '.' . bin2hex(random_bytes(4)) . '.tmp';

        if (@file_put_contents($temporaryPath, json_encode($grid)) === false) {
            return;
        }

        if (!@rename($temporaryPath, $path)) {
            @unlink($temporaryPath);
        }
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
