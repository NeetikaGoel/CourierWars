// Every menu page is designed on a canvas 800 px tall and at least 1280 px wide, then zoomed to the
// window. The canvas width follows the window's shape, so the page always fills the screen exactly:
// nothing scrolls, nothing overlaps, and Chrome, Edge and Firefox show the same composition.

export const STAGE_DESIGN_HEIGHT = 800;
export const STAGE_MIN_WIDTH = 1280;

export interface StageSize {
  scale: number;
  width: number;
  height: number;
}

export function stageSizeGet(viewportWidth: number, viewportHeight: number): StageSize {
  let scale = viewportHeight / STAGE_DESIGN_HEIGHT;

  if (viewportWidth / scale < STAGE_MIN_WIDTH) {
    scale = viewportWidth / STAGE_MIN_WIDTH;
  }

  return { scale, width: viewportWidth / scale, height: viewportHeight / scale };
}

let installed = false;

export function stageFitInstall(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;

  const apply = (): void => {
    const size = stageSizeGet(window.innerWidth, window.innerHeight);
    const style = document.documentElement.style;

    style.setProperty("--cw-s", size.scale.toFixed(4));
    style.setProperty("--cw-w", `${size.width.toFixed(2)}px`);
    style.setProperty("--cw-h", `${size.height.toFixed(2)}px`);
  };

  apply();
  window.addEventListener("resize", apply);
}
