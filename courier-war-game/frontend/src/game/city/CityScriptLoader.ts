// Loads the city renderer scripts and the sprite manifest from public/city once per page load.
import type { CityRuntime } from "./CityRuntimeType";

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
