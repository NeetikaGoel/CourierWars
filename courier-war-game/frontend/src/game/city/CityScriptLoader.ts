// Loads the city renderer scripts and the sprite manifest from public/city once per page load.
import type { CityRuntime, CitySpriteLibrary } from "./CityRuntimeType";

const CITY_BASE = `${import.meta.env.BASE_URL}city/`;
const CITY_SCRIPTS = ["assets/asset-manifest.js", "js/CityMapModel.js", "js/CityDecorator.js", "js/GroundPainter.js", "js/TrafficSimulation.js", "js/CityRenderer.js"];

interface CityWindow {
  CityMap?: CityRuntime;
  CityAssetManifest?: unknown;
}

let loading: Promise<{ runtime: CityRuntime; manifest: unknown }> | null = null;

function scriptLoad(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = false;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`could not load ${src}`));
    document.head.appendChild(script);
  });
}

export function cityAssetBaseGet(): string {
  return `${CITY_BASE}assets/`;
}

export function cityRuntimeLoad(): Promise<{ runtime: CityRuntime; manifest: unknown }> {
  if (!loading) {
    loading = (async () => {
      for (const file of CITY_SCRIPTS) {
        await scriptLoad(CITY_BASE + file);
      }

      const cityWindow = window as unknown as CityWindow;

      if (!cityWindow.CityMap || !cityWindow.CityAssetManifest) {
        throw new Error("the city renderer did not start");
      }

      return { runtime: cityWindow.CityMap, manifest: cityWindow.CityAssetManifest };
    })();
    loading.catch(() => {
      loading = null; // let a later match try again
    });
  }

  return loading;
}

type SpriteProgress = (done: number, total: number) => void;

let spritesLoading: Promise<CitySpriteLibrary> | null = null;
const spriteListeners = new Set<SpriteProgress>();

// the building and prop sprites, loaded once and shared: the loading screen starts this and the
// match screen picks up the same library, so the city is ready the moment the match opens
export function citySpritesLoad(onProgress?: SpriteProgress): Promise<CitySpriteLibrary> {
  if (onProgress) {
    spriteListeners.add(onProgress);
  }

  if (!spritesLoading) {
    spritesLoading = (async () => {
      const { runtime, manifest } = await cityRuntimeLoad();
      const sprites = new runtime.SpriteLibrary(manifest, cityAssetBaseGet());
      await sprites.load((done, total) => spriteListeners.forEach((listener) => listener(done, total)));
      return sprites;
    })();
    spritesLoading.catch(() => {
      spritesLoading = null;
    });
  }

  const loadingNow = spritesLoading;

  return onProgress ? loadingNow.finally(() => spriteListeners.delete(onProgress)) : loadingNow;
}
