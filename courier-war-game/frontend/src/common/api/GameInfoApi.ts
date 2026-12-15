// this file connects frontend screens to backend game rules and matchmaking info apis

import { apiJsonGet } from "./ApiClient";
import type { DifficultyProfile, GameConfigResponse, MatchmakingStatsResponse } from "../apiType/GameInfoApiType";

let gameConfigPromise: Promise<GameConfigResponse> | null = null;

export const gameInfoApi = {
  // the rules only change on deploy, so one request per page load is enough
  gameConfigGet(): Promise<GameConfigResponse> {
    if (gameConfigPromise === null) {
      gameConfigPromise = apiJsonGet<GameConfigResponse>("/game/config").catch((errorObject: unknown) => {
        gameConfigPromise = null;
        throw errorObject;
      });
    }

    return gameConfigPromise;
  },

  matchmakingStatsGet(): Promise<MatchmakingStatsResponse> {
    return apiJsonGet<MatchmakingStatsResponse>("/matchmaking/stats");
  },
};

export function difficultyProfileFind(config: GameConfigResponse, difficulty: string | undefined): DifficultyProfile | null {
  return config.difficulties.find((profile) => profile.id === difficulty) ?? null;
}
