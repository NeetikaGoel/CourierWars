// this file draws the Saboteur's overview map: walkable roads from the rules grid, the delivery point,
// active hurdles and the last radar pings, in the same isometric orientation as the main map

import { gridIsWalkable, type MatchRulesGrid } from "../../../game/v7/rules/MatchRulesGridClient";
import type { CoordinateTilePoint } from "../../../game/v7/types/CoordinateType";
import type { MatchLiveView } from "../../../game/v7/scene/MatchLiveView";

const MINIMAP_STYLE = {
  background: "rgba(2, 8, 14, 0.9)",
  road: "rgba(150, 170, 190, 0.42)",
  start: "#7dd3fc",
  delivery: "#ffd24a",
  ping: "#ff4545",
  trail: "rgba(255, 139, 130, 0.75)",
  hurdleByEffect: {
    block: "#ff3b3b",
    slow: "#ffa31a",
    hazard: "#d946ef",
    signal: "#ff2d55",
  } as Record<string, string>,
  paddingPixels: 8,
};

export class MatchGameMinimap {
  private readonly baseCanvas = document.createElement("canvas");
  private scale = 1;
  private offsetX = 0;
  private offsetY = 0;
  private pixelRatio = 1;

  private readonly canvas: HTMLCanvasElement;
  private readonly grid: MatchRulesGrid;

  constructor(canvas: HTMLCanvasElement, grid: MatchRulesGrid) {
    this.canvas = canvas;
    this.grid = grid;
    this.resize();
  }

  // the canvas follows its css size; call again after a window resize
  resize(): void {
    const widthCss = Math.max(80, this.canvas.clientWidth);
    const heightCss = Math.max(60, this.canvas.clientHeight);

    this.pixelRatio = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(widthCss * this.pixelRatio);
    this.canvas.height = Math.round(heightCss * this.pixelRatio);
    this.baseCanvas.width = this.canvas.width;
    this.baseCanvas.height = this.canvas.height;

    // isometric extent: x - y spans width + height, (x + y) / 2 spans half of that
    const isoWidth = this.grid.widthTiles + this.grid.heightTiles;
    const isoHeight = isoWidth / 2;
    const padding = MINIMAP_STYLE.paddingPixels * this.pixelRatio;

    this.scale = Math.min((this.canvas.width - padding * 2) / isoWidth, (this.canvas.height - padding * 2) / isoHeight);
    this.offsetX = (this.canvas.width - isoWidth * this.scale) / 2 + this.grid.heightTiles * this.scale;
    this.offsetY = (this.canvas.height - isoHeight * this.scale) / 2;
    this.baseDraw();
  }

  draw(view: MatchLiveView | null, serverNowMs: number): void {
    const context = this.canvas.getContext("2d");

    if (!context) {
      return;
    }

    context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    context.drawImage(this.baseCanvas, 0, 0);

    if (!view) {
      return;
    }

    view.hurdles.forEach((hurdle) => {
      if (hurdle.expiresAtMs > 0 && hurdle.expiresAtMs <= serverNowMs) {
        return;
      }

      const color = MINIMAP_STYLE.hurdleByEffect[hurdle.effect] ?? MINIMAP_STYLE.hurdleByEffect.block;
      hurdle.tilePoints.forEach((tilePoint) => this.tileFill(context, tilePoint, color, 1.6));
    });

    view.radar.trail.forEach((tilePoint) => this.dotDraw(context, tilePoint, MINIMAP_STYLE.trail, 2));

    if (view.radar.position) {
      const center = this.project(view.radar.position);
      const pulse = (serverNowMs % 1200) / 1200;

      context.strokeStyle = MINIMAP_STYLE.ping;
      context.globalAlpha = 1 - pulse;
      context.lineWidth = 1.5 * this.pixelRatio;
      context.beginPath();
      context.arc(center.x, center.y, (4 + pulse * 8) * this.pixelRatio, 0, Math.PI * 2);
      context.stroke();
      context.globalAlpha = 1;
      this.dotDraw(context, view.radar.position, MINIMAP_STYLE.ping, 3.2);
    }
  }

  private baseDraw(): void {
    const context = this.baseCanvas.getContext("2d");

    if (!context) {
      return;
    }

    context.fillStyle = MINIMAP_STYLE.background;
    context.fillRect(0, 0, this.baseCanvas.width, this.baseCanvas.height);

    for (let y = 0; y < this.grid.heightTiles; y++) {
      for (let x = 0; x < this.grid.widthTiles; x++) {
        if (gridIsWalkable(this.grid, x, y)) {
          this.tileFill(context, { x, y }, MINIMAP_STYLE.road, 1);
        }
      }
    }

    this.dotDraw(context, this.grid.startTilePoint, MINIMAP_STYLE.start, 3);
    this.dotDraw(context, this.grid.deliveryTilePoint, MINIMAP_STYLE.delivery, 4);
  }

  private project(tilePoint: CoordinateTilePoint): { x: number; y: number } {
    return {
      x: this.offsetX + (tilePoint.x - tilePoint.y) * this.scale,
      y: this.offsetY + ((tilePoint.x + tilePoint.y) / 2) * this.scale,
    };
  }

  // one tile is a small diamond; grow makes hurdles readable at minimap scale
  private tileFill(context: CanvasRenderingContext2D, tilePoint: CoordinateTilePoint, color: string, grow: number): void {
    const center = this.project({ x: tilePoint.x + 0.5, y: tilePoint.y + 0.5 });
    const halfWidth = this.scale * grow;
    const halfHeight = (this.scale / 2) * grow;

    context.fillStyle = color;
    context.beginPath();
    context.moveTo(center.x, center.y - halfHeight);
    context.lineTo(center.x + halfWidth, center.y);
    context.lineTo(center.x, center.y + halfHeight);
    context.lineTo(center.x - halfWidth, center.y);
    context.closePath();
    context.fill();
  }

  private dotDraw(context: CanvasRenderingContext2D, tilePoint: CoordinateTilePoint, color: string, radiusCss: number): void {
    const center = this.project({ x: tilePoint.x + 0.5, y: tilePoint.y + 0.5 });

    context.fillStyle = color;
    context.beginPath();
    context.arc(center.x, center.y, radiusCss * this.pixelRatio, 0, Math.PI * 2);
    context.fill();
  }
}
