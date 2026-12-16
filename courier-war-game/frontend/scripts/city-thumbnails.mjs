// makes the home page city previews (public/assets/homepage/cities/<plan>.jpg) from the city preview's
// whole-city screenshots: crops the map out of the viewer and scales it to 480 x 270
//   node scripts/city-thumbnails.mjs
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const SOURCE = new URL("../../../courier-war-city-map/screenshots/", import.meta.url);
const TARGET = new URL("../public/assets/homepage/cities/", import.meta.url);
const CROP = { x: 300, y: 140, width: 1000, height: 562 };
const SIZE = { width: 480, height: 270 };
const PLANS = {
  grid: "09-viewer-grid-city.jpg",
  "central-park": "07-viewer-central-park.jpg",
  lake: "06-viewer-lake-city.jpg",
  ring: "05-viewer-ring-road.jpg",
  river: "08-viewer-river-city.jpg",
};

const browser = await chromium.launch({ channel: process.platform === "win32" ? "msedge" : "chrome" });
const page = await browser.newPage();

for (const [plan, file] of Object.entries(PLANS)) {
  const source = await readFile(fileURLToPath(new URL(file, SOURCE)));
  const dataUrl = await page.evaluate(
    async ({ base64, crop, size }) => {
      const image = new Image();
      image.src = `data:image/jpeg;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext("2d");
      context.imageSmoothingQuality = "high";
      context.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, size.width, size.height);
      return canvas.toDataURL("image/jpeg", 0.82);
    },
    { base64: source.toString("base64"), crop: CROP, size: SIZE }
  );
  const target = fileURLToPath(new URL(`${plan}.jpg`, TARGET));
  await writeFile(target, Buffer.from(dataUrl.split(",")[1], "base64"));
  console.log(`saved ${plan}.jpg`);
}

await browser.close();
