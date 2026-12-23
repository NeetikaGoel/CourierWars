<?php

declare(strict_types=1);

//bot opponent tests on the rules-engine test map; included by tests/run.php after MatchRulesEngineTest.php
//(uses its rulesTestSnapshotCreate / rulesTestStateCreate and $grid)

require_once __DIR__ . '/../config/BotConfig.php';
require_once __DIR__ . '/../constants/BotIntensityValue.php';
require_once __DIR__ . '/../constants/MatchModeValue.php';
require_once __DIR__ . '/../service/MatchBotService.php';

//hands the test grid to the bot without the cache
final class FixedGridService extends MatchRulesGridService
{
    public function __construct(private array $fixedGrid)
    {
    }

    public function gridForMatchStateOrNull(array $matchState): ?array
    {
        return $this->fixedGrid;
    }
}

//plays the bot in poll-sized steps until the match ends or the time runs out
function botPlay(MatchBotService $botService, array $state, int $fromMs, int $untilMs, int $stepMs = 500): array
{
    $actedCount = 0;

    for ($nowMs = $fromMs; $nowMs <= $untilMs; $nowMs += $stepMs) {
        [$state, $acted] = $botService->advance($state, $nowMs);
        $actedCount += $acted ? 1 : 0;

        if ((int)$state[MatchStateFieldName::STATUS] !== MatchStatusValue::ACTIVE) {
            break;
        }
    }

    return [$state, $actedCount];
}

$botGridService = new FixedGridService($grid);
$botService = new MatchBotService($botGridService);
$botStartMs = 2_000_000;

// ---------- courier bot ----------
foreach (BotIntensityValue::all() as $intensity) {
    $courierBotState = rulesTestStateCreate($botStartMs);
    $courierBotState['bot'] = MatchBotService::botCreate(RoleValue::COURIER, $intensity, $botStartMs);
    [$courierBotState, $courierActed] = botPlay($botService, $courierBotState, $botStartMs, $botStartMs + 30000);

    expectSame(MatchEndReasonValue::DELIVERED, $courierBotState[MatchStateFieldName::END_REASON], $intensity . ' courier bot delivers on an empty map');
    expectTrue($courierActed > 0, $intensity . ' courier bot reports its moves so the version goes up');
}

$quickState = rulesTestStateCreate($botStartMs);
$quickState['bot'] = MatchBotService::botCreate(RoleValue::COURIER, BotIntensityValue::INTENSE, $botStartMs);
[, $quickActed] = $botService->advance($quickState, $botStartMs + 20);
expectSame(false, $quickActed, 'bot does nothing within one tick');

[$countdownState] = $botService->advance(array_replace($quickState, [MatchStateFieldName::STARTED_AT_MS => $botStartMs + 3000]), $botStartMs + 1000);
expectSame(['x' => 1, 'y' => 5], $countdownState[MatchStateFieldName::COURIER][MatchStateFieldName::POSITION], 'courier bot waits for the countdown');

$casualState = rulesTestStateCreate($botStartMs);
$casualState['bot'] = MatchBotService::botCreate(RoleValue::COURIER, BotIntensityValue::CASUAL, $botStartMs);
$intenseState = rulesTestStateCreate($botStartMs);
$intenseState['bot'] = MatchBotService::botCreate(RoleValue::COURIER, BotIntensityValue::INTENSE, $botStartMs);
[$casualState] = botPlay($botService, $casualState, $botStartMs, $botStartMs + 30000, 100);
[$intenseState] = botPlay($botService, $intenseState, $botStartMs, $botStartMs + 30000, 100);
expectTrue((int)$intenseState['endedAtMs'] < (int)$casualState['endedAtMs'], 'the intense courier bot is faster than the casual one');

// ---------- saboteur bot ----------
$saboteurBotState = rulesTestStateCreate($botStartMs);
$saboteurBotState['bot'] = MatchBotService::botCreate(RoleValue::SABOTEUR, BotIntensityValue::INTENSE, $botStartMs);
[$saboteurBotState, $saboteurActed] = botPlay($botService, $saboteurBotState, $botStartMs, $botStartMs + 8000);
expectTrue((int)$saboteurBotState[MatchStateFieldName::COUNTERS]['hurdlesActivated'] > 0, 'saboteur bot places hurdles ahead of a waiting courier');
expectTrue($saboteurActed > 0, 'saboteur bot reports its hurdles so the version goes up');
expectSame($botStartMs + 8000, (int)$saboteurBotState['bot']['lastTickMs'], 'bot clock stops at the last processed tick');

$endedBotState = array_replace(rulesTestStateCreate($botStartMs), [MatchStateFieldName::STATUS => MatchStatusValue::COMPLETED]);
$endedBotState['bot'] = MatchBotService::botCreate(RoleValue::SABOTEUR, BotIntensityValue::INTENSE, $botStartMs);
[$endedAfter, $endedActed] = $botService->advance($endedBotState, $botStartMs + 5000);
expectSame(false, $endedActed, 'bot does not act in an ended match');
expectSame($endedBotState, $endedAfter, 'an ended bot match is left unchanged');

// ---------- the player's view ----------
$viewState = rulesTestStateCreate($botStartMs);
$viewState['bot'] = MatchBotService::botCreate(RoleValue::COURIER, BotIntensityValue::STEADY, $botStartMs);
[$viewState] = $botService->advance($viewState, $botStartMs + 1000);
$saboteurView = (new PollingStateService(new InMemoryMatchStateService($viewState), $botGridService, new RecordingMatchHistoryService()))
    ->viewForRole($viewState, RoleValue::SABOTEUR, true, $botStartMs + 1000);
expectTrue(!isset($saboteurView['bot']), 'the bot plan (its route) is not sent to the player');
expectSame(true, $saboteurView['opponentIsBot'], 'the view says the opponent is a bot');
expectSame(BotIntensityValue::STEADY, $saboteurView['botIntensity'], 'the view names the bot intensity');

// ---------- match create request ----------
$botRequestValidator = new MatchRequestValidator();
$botRequestBase = ['difficulty' => 'easy', 'rolePreference' => 'any', 'mapVersion' => MapGenerationConfig::MAP_VERSION, 'mapGenerationVersion' => MapGenerationConfig::MAP_GENERATION_VERSION];
$onlineRequest = $botRequestValidator->matchCreateValidate($botRequestBase);
expectSame(MatchModeValue::ONLINE, $onlineRequest['mode'], 'mode defaults to online');
expectSame(0, $onlineRequest['timerSeconds'], 'timer defaults to the difficulty timer');
expectSame(null, $onlineRequest['cityPlan'], 'no city plan means the shared random maps');
$practiceRequest = $botRequestValidator->matchCreateValidate($botRequestBase + ['mode' => 'practice', 'botIntensity' => 'intense', 'timerSeconds' => 120, 'cityPlan' => 'river']);
expectSame(['practice', 'intense', 120, 'river'], [$practiceRequest['mode'], $practiceRequest['botIntensity'], $practiceRequest['timerSeconds'], $practiceRequest['cityPlan']], 'bot options are accepted');
expectSame(null, $botRequestValidator->matchCreateValidate($botRequestBase + ['cityPlan' => 'any'])['cityPlan'], 'city plan "any" means random');
expectThrows(fn() => $botRequestValidator->matchCreateValidate($botRequestBase + ['mode' => 'ranked']), 'unknown mode is rejected');
expectThrows(fn() => $botRequestValidator->matchCreateValidate($botRequestBase + ['botIntensity' => 'godlike']), 'unknown bot intensity is rejected');
expectThrows(fn() => $botRequestValidator->matchCreateValidate($botRequestBase + ['timerSeconds' => BotConfig::TIMER_SECONDS_MIN - 1]), 'a timer below the minimum is rejected');
expectThrows(fn() => $botRequestValidator->matchCreateValidate($botRequestBase + ['timerSeconds' => BotConfig::TIMER_SECONDS_MAX + 1]), 'a timer above the maximum is rejected');
expectThrows(fn() => $botRequestValidator->matchCreateValidate($botRequestBase + ['cityPlan' => 'moon']), 'unknown city plan is rejected');

// ---------- draw offers against the bot ----------
//the bot accepts unless it is clearly winning (delivery percent against the share of the 120 s timer used)
$drawStateAt = function (string $botRole, int $progressPct, int $elapsedMs, int $lives = 3, bool $timed = true) use ($botStartMs): array {
    $state = rulesTestStateCreate($botStartMs);
    $state['bot'] = MatchBotService::botCreate($botRole, BotIntensityValue::STEADY, $botStartMs);
    $state['deliveryProgressPct'] = $progressPct;
    $state['timerEnabled'] = $timed;
    $state[MatchStateFieldName::COURIER][MatchStateFieldName::LIVES] = $lives;

    return [$state, $botStartMs + $elapsedMs];
};

[$drawState, $drawNow] = $drawStateAt(RoleValue::COURIER, 0, 0);
expectTrue(MatchBotService::drawAccepts($drawState, $drawNow), 'courier bot accepts a draw at an even start');
[$drawState, $drawNow] = $drawStateAt(RoleValue::COURIER, 60, 12000);
expectSame(false, MatchBotService::drawAccepts($drawState, $drawNow), 'courier bot declines when it is well ahead of the clock');
[$drawState, $drawNow] = $drawStateAt(RoleValue::SABOTEUR, 0, 72000);
expectSame(false, MatchBotService::drawAccepts($drawState, $drawNow), 'saboteur bot declines when the courier is far behind');
[$drawState, $drawNow] = $drawStateAt(RoleValue::SABOTEUR, 50, 60000);
expectTrue(MatchBotService::drawAccepts($drawState, $drawNow), 'saboteur bot accepts a close match');
[$drawState, $drawNow] = $drawStateAt(RoleValue::SABOTEUR, 45, 48000, 1);
expectSame(false, MatchBotService::drawAccepts($drawState, $drawNow), 'a courier on its last life counts as behind');
[$drawState, $drawNow] = $drawStateAt(RoleValue::COURIER, 70, 600000, 3, false);
expectSame(false, MatchBotService::drawAccepts($drawState, $drawNow), 'untimed practice: the courier bot past half the route declines');
[$drawState, $drawNow] = $drawStateAt(RoleValue::COURIER, 30, 600000, 3, false);
expectTrue(MatchBotService::drawAccepts($drawState, $drawNow), 'untimed practice: the courier bot short of half the route accepts');
