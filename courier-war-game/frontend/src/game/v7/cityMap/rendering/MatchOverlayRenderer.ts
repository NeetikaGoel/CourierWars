// this file draws the live match layer on top of the city: route help, hurdle footprints, radar pings,
// placement preview, start/delivery markers and an edge arrow pointing to the delivery point

import Phaser from "phaser";
import { isometricTileCenterWorldPointGet, isometricTileDiamondPointListGet } from "../../iso/IsometricCoordinateCalculator";
import type { CoordinateTilePoint } from "../../types/CoordinateType";
import type { MatchLiveHurdle, MatchLiveView } from "../../scene/MatchLiveView";

export interface MatchPlacementPreview {
  tilePoints: CoordinateTilePoint[];
  valid: boolean;
}

// colours follow the hud: cyan = courier, red/orange = saboteur threats
const OVERLAY_STYLE = {
  depth: 860000,
  route: { color: 0x18ddff, alpha: 0.9, width: 4, dotRadius: 2.5 },
  hurdleColorByEffect: {
    block: 0xff3b3b,
    slow: 0xffa31a,
    hazard: 0xd946ef,
    signal: 0xff2d55,
  } as Record<string, number>,
  hurdleFillAlpha: 0.5,
  hurdleExpiringFillAlpha: 0.22,
  hurdleExpiringMs: 1500,
  preview: { valid: 0x34ff8e, invalid: 0xff4545, fillAlpha: 0.42 },
  delivery: { color: 0xffd24a },
  start: { color: 0x7dd3fc },
  radar: { color: 0xff4545, trailColor: 0xff8b82, ringMs: 1200 },
  arrow: { color: 0xffd24a, insetPixels: 46, sizePixels: 16 },
} as const;

export class MatchOverlayRenderer {
  private readonly scene: Phaser.Scene;
  private readonly graphics: Phaser.GameObjects.Graphics;
  private readonly arrowGraphics: Phaser.GameObjects.Graphics;
  private readonly startTilePoint: CoordinateTilePoint;
  private readonly deliveryTilePoint: CoordinateTilePoint;

  constructor(scene: Phaser.Scene, startTilePoint: CoordinateTilePoint, deliveryTilePoint: CoordinateTilePoint) {
    this.scene = scene;
    this.startTilePoint = startTilePoint;
    this.deliveryTilePoint = deliveryTilePoint;
    this.graphics = scene.add.graphics().setDepth(OVERLAY_STYLE.depth);
    this.arrowGraphics = scene.add.graphics().setDepth(OVERLAY_STYLE.depth + 2);
  }

  draw(view: MatchLiveView | null, serverNowMs: number, preview: MatchPlacementPreview | null): void {
    const graphics = this.graphics;
    graphics.clear();
    this.arrowGraphics.clear();

    this.endpointMarkerDraw(this.startTilePoint, OVERLAY_STYLE.start.color, serverNowMs, false);
    this.endpointMarkerDraw(this.deliveryTilePoint, OVERLAY_STYLE.delivery.color, serverNowMs, true);

    if (!view) {
      return;
    }

    view.hurdles.forEach((hurdle) => this.hurdleDraw(hurdle, serverNowMs));

    if (view.role === "courier") {
      this.routeDraw(view.courierPosition, view.routeTilePoints);
      this.deliveryArrowDraw();
    } else {
      this.radarDraw(view, serverNowMs);
    }

    if (preview) {
      const color = preview.valid ? OVERLAY_STYLE.preview.valid : OVERLAY_STYLE.preview.invalid;
      preview.tilePoints.forEach((tilePoint) => this.tileFill(tilePoint, color, OVERLAY_STYLE.preview.fillAlpha, true));
    }
  }

  destroy(): void {
    this.graphics.destroy();
    this.arrowGraphics.destroy();
  }

  private tileFill(tilePoint: CoordinateTilePoint, color: number, alpha: number, outline: boolean): void {
    const pointList = isometricTileDiamondPointListGet(tilePoint).map((point) => new Phaser.Math.Vector2(point.x, point.y));

    this.graphics.fillStyle(color, alpha);
    this.graphics.fillPoints(pointList, true);

    if (outline) {
      this.graphics.lineStyle(1.5, color, Math.min(1, alpha + 0.4));
      this.graphics.strokePoints(pointList, true);
    }
  }

  private hurdleDraw(hurdle: MatchLiveHurdle, serverNowMs: number): void {
    if (hurdle.expiresAtMs <= serverNowMs) {
      return;
    }

    const color = OVERLAY_STYLE.hurdleColorByEffect[hurdle.effect] ?? OVERLAY_STYLE.hurdleColorByEffect.block;
    const expiring = hurdle.expiresAtMs - serverNowMs < OVERLAY_STYLE.hurdleExpiringMs;
    // the footprint blinks while it is about to expire
    const alpha = expiring && Math.floor(serverNowMs / 180) % 2 === 0 ? OVERLAY_STYLE.hurdleExpiringFillAlpha : OVERLAY_STYLE.hurdleFillAlpha;

    hurdle.tilePoints.forEach((tilePoint) => this.tileFill(tilePoint, color, alpha, true));

    // a shrinking bar above the anchor tile shows the time left
    const total = Math.max(1, hurdle.expiresAtMs - hurdle.startedAtMs);
    const left = Math.max(0, Math.min(1, (hurdle.expiresAtMs - serverNowMs) / total));
    const center = isometricTileCenterWorldPointGet(hurdle.anchor);

    this.graphics.fillStyle(0x000000, 0.65);
    this.graphics.fillRect(center.x - 14, center.y - 20, 28, 4);
    this.graphics.fillStyle(color, 1);
    this.graphics.fillRect(center.x - 14, center.y - 20, 28 * left, 4);
  }

  private routeDraw(from: CoordinateTilePoint, routeTilePoints: CoordinateTilePoint[]): void {
    if (routeTilePoints.length === 0) {
      return;
    }

    const style = OVERLAY_STYLE.route;
    const pointList = [from, ...routeTilePoints].map((tilePoint) => isometricTileCenterWorldPointGet(tilePoint));

    this.graphics.lineStyle(style.width + 4, 0x02121c, 0.55);
    this.graphics.strokePoints(pointList.map((point) => new Phaser.Math.Vector2(point.x, point.y)), false);
    this.graphics.lineStyle(style.width, style.color, style.alpha);
    this.graphics.strokePoints(pointList.map((point) => new Phaser.Math.Vector2(point.x, point.y)), false);

    this.graphics.fillStyle(style.color, 1);
    pointList.forEach((point, index) => {
      if (index > 0 && index % 4 === 0) {
        this.graphics.fillCircle(point.x, point.y, style.dotRadius);
      }
    });
  }

  private endpointMarkerDraw(tilePoint: CoordinateTilePoint, color: number, serverNowMs: number, pulse: boolean): void {
    const center = isometricTileCenterWorldPointGet(tilePoint);
    const phase = pulse ? (serverNowMs % 1400) / 1400 : 0;

    this.tileFill(tilePoint, color, 0.55, true);
    this.graphics.lineStyle(2, color, pulse ? 1 - phase : 0.7);
    this.graphics.strokeEllipse(center.x, center.y, 34 + phase * 40, 17 + phase * 20);

    // a flag pole marks the delivery point from far away
    if (pulse) {
      this.graphics.lineStyle(3, color, 1);
      this.graphics.lineBetween(center.x, center.y, center.x, center.y - 46);
      this.graphics.fillStyle(color, 1);
      this.graphics.fillTriangle(center.x, center.y - 46, center.x + 22, center.y - 38, center.x, center.y - 30);
    }
  }

  private radarDraw(view: MatchLiveView, serverNowMs: number): void {
    const style = OVERLAY_STYLE.radar;
    const trail = view.radar.trail;

    trail.forEach((tilePoint, index) => {
      const center = isometricTileCenterWorldPointGet(tilePoint);
      const alpha = 0.75 - index * (0.6 / Math.max(1, trail.length));

      this.graphics.fillStyle(style.trailColor, alpha);
      this.graphics.fillCircle(center.x, center.y, 5);
    });

    // the trail is drawn newest to oldest, joined to the latest ping
    const position = view.radar.position;

    if (position) {
      const linePoints = [position, ...trail].map((tilePoint) => isometricTileCenterWorldPointGet(tilePoint));

      this.graphics.lineStyle(2, style.trailColor, 0.45);
      this.graphics.strokePoints(linePoints.map((point) => new Phaser.Math.Vector2(point.x, point.y)), false);

      const center = isometricTileCenterWorldPointGet(position);
      const sinceMs = view.radar.lastPingAtMs === null ? style.ringMs : serverNowMs - view.radar.lastPingAtMs;
      const phase = Math.max(0, Math.min(1, sinceMs / style.ringMs));

      this.graphics.lineStyle(3, style.color, 1 - phase);
      this.graphics.strokeCircle(center.x, center.y, 10 + phase * 60);
      this.graphics.fillStyle(style.color, 0.9);
      this.graphics.fillCircle(center.x, center.y, 7);
    }
  }

  // when the delivery point is off screen, an arrow on the screen edge points at it
  private deliveryArrowDraw(): void {
    const camera = this.scene.cameras.main;
    const view = camera.worldView;
    const target = isometricTileCenterWorldPointGet(this.deliveryTilePoint);

    if (view.contains(target.x, target.y)) {
      return;
    }

    const inset = OVERLAY_STYLE.arrow.insetPixels / camera.zoom;
    const centerX = view.centerX;
    const centerY = view.centerY;
    const dx = target.x - centerX;
    const dy = target.y - centerY;
    const scale = Math.min(
      (view.width / 2 - inset) / Math.max(1e-6, Math.abs(dx)),
      (view.height / 2 - inset) / Math.max(1e-6, Math.abs(dy))
    );
    const arrowX = centerX + dx * scale;
    const arrowY = centerY + dy * scale;
    const angle = Math.atan2(dy, dx);
    const size = OVERLAY_STYLE.arrow.sizePixels / camera.zoom;
    const tipX = arrowX + Math.cos(angle) * size;
    const tipY = arrowY + Math.sin(angle) * size;
    const leftX = arrowX + Math.cos(angle + 2.5) * size;
    const leftY = arrowY + Math.sin(angle + 2.5) * size;
    const rightX = arrowX + Math.cos(angle - 2.5) * size;
    const rightY = arrowY + Math.sin(angle - 2.5) * size;

    this.arrowGraphics.fillStyle(0x02121c, 0.8);
    this.arrowGraphics.fillCircle(arrowX, arrowY, size * 1.25);
    this.arrowGraphics.fillStyle(OVERLAY_STYLE.arrow.color, 1);
    this.arrowGraphics.fillTriangle(tipX, tipY, leftX, leftY, rightX, rightY);
  }
}
