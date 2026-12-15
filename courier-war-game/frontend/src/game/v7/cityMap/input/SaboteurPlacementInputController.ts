// this file turns a Saboteur click on the map into a hurdle placement request
// hurdle selection (keys 1-5, deck cards, Esc) lives in the match page because the deck comes from /game/config

import Phaser from "phaser";
import type { CityMapGenerated, CityTile } from "../../types/CityMapType";
import { PlayerRole } from "../../types/PlayerRoleType";
import type { MatchPrototypeStateShape } from "../../types/MatchRuntimeStateType";
import type { SaboteurHurdlePlacementResult } from "../../types/SaboteurHurdleType";
import { PointerTileInputResolver } from "./PointerTileInputResolver";

export interface SaboteurPlacementInputControllerCallback {
  // currently selected hurdle type, or null when nothing is selected
  hurdleTypeSelectedGet: () => string | null;

  // local pre-check (same footprint rules as the server); the server still decides
  placementCheck: (cityTile: CityTile | undefined, hurdleType: string) => SaboteurHurdlePlacementResult;

  // sends the placement to the server; resolves true when accepted
  saboteurPlacementRequested: (cityTile: CityTile, hurdleType: string) => Promise<boolean>;

  saboteurPlacementRejected?: (placementResult: SaboteurHurdlePlacementResult) => void;

  saboteurPlacementActivated?: (cityTile: CityTile, hurdleType: string) => void;
}

// a press that moves further than this is a camera drag, not a click
const PLACEMENT_CLICK_DISTANCE_MAX_PIXELS = 5;

export class SaboteurPlacementInputController {
  private readonly scene: Phaser.Scene;
  private readonly matchPrototypeState: MatchPrototypeStateShape;
  private readonly pointerTileInputResolver: PointerTileInputResolver;
  private readonly callback: SaboteurPlacementInputControllerCallback;
  private placementPointerPressActive = false;
  private placementPointerStartX = 0;
  private placementPointerStartY = 0;
  private placementRequestPending = false;

  constructor(
    scene: Phaser.Scene,
    _cityMapGenerated: CityMapGenerated,
    matchPrototypeState: MatchPrototypeStateShape,
    pointerTileInputResolver: PointerTileInputResolver,
    callback: SaboteurPlacementInputControllerCallback
  ) {
    this.scene = scene;
    this.matchPrototypeState = matchPrototypeState;
    this.pointerTileInputResolver = pointerTileInputResolver;
    this.callback = callback;
    this.saboteurPlacementPointerSetup();
  }

  private isLeftButton(pointer: Phaser.Input.Pointer): boolean {
    const pointerEvent = pointer.event as PointerEvent | undefined;

    return pointer.button === 0 || pointerEvent?.button === 0;
  }

  private saboteurPlacementPointerSetup(): void {
    this.scene.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      if (this.matchPrototypeState.playerRole !== PlayerRole.Saboteur || !this.isLeftButton(pointer)) {
        return;
      }

      this.placementPointerPressActive = true;
      this.placementPointerStartX = pointer.x;
      this.placementPointerStartY = pointer.y;
    });

    this.scene.input.on("pointerup", (pointer: Phaser.Input.Pointer) => {
      if (!this.placementPointerPressActive) {
        return;
      }

      this.placementPointerPressActive = false;

      if (this.matchPrototypeState.playerRole !== PlayerRole.Saboteur || !this.isLeftButton(pointer)) {
        return;
      }

      const movedTooFar =
        Math.abs(pointer.x - this.placementPointerStartX) > PLACEMENT_CLICK_DISTANCE_MAX_PIXELS ||
        Math.abs(pointer.y - this.placementPointerStartY) > PLACEMENT_CLICK_DISTANCE_MAX_PIXELS;

      if (movedTooFar) {
        return;
      }

      void this.saboteurPlacementTileClickHandle(this.pointerTileInputResolver.pointerTileFromPointerGet(pointer));
    });

    this.scene.input.on("pointerout", () => {
      this.placementPointerPressActive = false;
    });
  }

  async saboteurPlacementTileClickHandle(cityTile: CityTile | undefined): Promise<void> {
    if (this.placementRequestPending) {
      return;
    }

    const hurdleType = this.callback.hurdleTypeSelectedGet();

    // with no hurdle selected a click only looks at the map
    if (!hurdleType) {
      return;
    }

    const placementResult = this.callback.placementCheck(cityTile, hurdleType);

    if (!placementResult.valid || !cityTile) {
      this.callback.saboteurPlacementRejected?.(placementResult);
      return;
    }

    this.placementRequestPending = true;

    try {
      const accepted = await this.callback.saboteurPlacementRequested(cityTile, hurdleType);

      if (accepted) {
        this.matchPrototypeState.tileInteraction.tilePointSelected = { x: cityTile.x, y: cityTile.y };
        this.callback.saboteurPlacementActivated?.(cityTile, hurdleType);
      }
    } finally {
      this.placementRequestPending = false;
    }
  }
}
