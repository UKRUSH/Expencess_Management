/**
 * Generates the PWA icons (spec §8) from one SVG master, using the locally
 * installed Chrome in headless mode to rasterize (no extra dependencies).
 * Run after changing the glyph or colours:  node scripts/pwa/generate-icons.mjs
 * Outputs are committed: public/icons/*.png, src/app/icon.svg, src/app/apple-icon.png.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, existsSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const BLUE = "#0073c4"; // --primary-solid, oklch(0.54 0.16 245): white glyph contrast 4.9:1
const GLYPH = `<path d="M12 5v16"/><path d="M20.001 19A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2 5 5 0 0 1 4-2z"/>`;

/** size: canvas px; glyphScale: glyph size as a share of the canvas; rounded: corner radius share (0 = full bleed). */
function svg(size, glyphScale, rounded) {
  const g = size * glyphScale;
  const offset = (size - g) / 2;
  const scale = g / 24;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
    `<rect width="${size}" height="${size}" rx="${size * rounded}" fill="${BLUE}"/>` +
    `<g transform="translate(${offset} ${offset}) scale(${scale})" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${GLYPH}</g>` +
    `</svg>`;
}

const CHROME = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
].find((p) => existsSync(p));
if (!CHROME) throw new Error("Chrome not found; install Chrome or rasterize the SVGs another way.");

const work = mkdtempSync(join(tmpdir(), "clergy-icons-"));
try {
  const targets = [
    // "any" icons: rounded square, generous glyph.
    { file: "public/icons/icon-192.png", size: 192, glyph: 0.62, rounded: 0.22 },
    { file: "public/icons/icon-512.png", size: 512, glyph: 0.62, rounded: 0.22 },
    // Maskable: full bleed, glyph inside the 80% safe zone.
    { file: "public/icons/icon-maskable-512.png", size: 512, glyph: 0.46, rounded: 0 },
    // Apple touch icon: full bleed (iOS applies its own mask).
    { file: "src/app/apple-icon.png", size: 180, glyph: 0.56, rounded: 0 },
  ];
  for (const t of targets) {
    const html = join(work, "icon.html");
    writeFileSync(html, `<!doctype html><html><body style="margin:0;background:transparent">${svg(t.size, t.glyph, t.rounded)}</body></html>`);
    const out = join(work, "out.png");
    execFileSync(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--default-background-color=00000000",
      `--window-size=${t.size},${t.size}`, `--screenshot=${out}`, pathToFileURL(html).href], { stdio: "ignore" });
    copyFileSync(out, t.file);
    console.log("wrote", t.file);
  }
  writeFileSync("src/app/icon.svg", svg(64, 0.62, 0.22) + "\n");
  console.log("wrote src/app/icon.svg");
} finally {
  rmSync(work, { recursive: true, force: true });
}
