// Makes the app icons, the favicon and the install QR codes from milk-tea.svg.
//   node client/assets-src/pwa/build.mjs [poster.png]
// Writes client/public/favicon.svg (and its copy for the portal), client/public/assets/pwa/*.png and, when a path is
// given, the printable poster. Every QR code is read back from its finished picture; a wrong one fails the run.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import QRCode from "qrcode";

const INSTALL_URL = "https://tea-party-game.eridev.asia/cai-dat/";
const APP_NAME = "Quán Trà Sữa";
const PINK = "#f9b8c6";
const DARK = "#1e1b2e";

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(here, "../../public");
const poster = process.argv[2] && path.resolve(process.argv[2]);

const art = (await readFile(path.join(here, "milk-tea.svg"), "utf8")).match(/<svg[^>]*>([\s\S]*)<\/svg>/)[1];
const browser = await chromium.launch();
const page = await browser.newPage();

// The drawing doesn't fill its own canvas: centre it by what is really drawn.
await page.setContent(`<svg id="s" viewBox="0 0 1024 1024" width="1024" height="1024"><g>${art}</g></svg>`);
const box = await page.evaluate(() => {
  const { x, y, width, height } = document.querySelector("#s g").getBBox();
  return { x, y, width, height };
});

/** The cup on pink; `size` is its height as a share of the icon, `radius` rounds the corners (of 64). */
function icon(size, radius) {
  const scale = (64 * size) / box.height;
  const x = 32 - (box.x + box.width / 2) * scale;
  const y = 32 - (box.y + box.height / 2) * scale;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="${radius}" fill="${PINK}"/><g transform="translate(${x.toFixed(3)} ${y.toFixed(3)}) scale(${scale.toFixed(5)})">${art}</g></svg>\n`;
}

async function shoot(html, width, height, file) {
  await page.setViewportSize({ width, height });
  await page.setContent(`<style>*{box-sizing:border-box}body{margin:0}body>svg{display:block;width:100vw;height:100vh}</style>${html}`);
  const png = await page.screenshot({ path: file, omitBackground: true });
  return png;
}

const reader = await browser.newPage();
await reader.addScriptTag({ path: fileURLToPath(import.meta.resolve("jsqr")) });

/** What a reader finds in the picture, also when it is photographed small. */
const decode = (png, scale) =>
  reader.evaluate(
    async ([src, s]) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * s);
      canvas.height = Math.round(img.height * s);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data;
    },
    [`data:image/png;base64,${png.toString("base64")}`, scale],
  );

async function checked(png, file, scales) {
  for (const scale of scales) {
    const found = await decode(png, scale);
    if (found !== INSTALL_URL) throw new Error(`${file} at ${scale}x reads ${found}`);
  }
  console.log(`${file}: reads ${INSTALL_URL}`);
}

const out = (name) => path.join(publicDir, "assets/pwa", name);
const favicon = icon(0.86, 14);
await writeFile(path.join(publicDir, "favicon.svg"), favicon);
await writeFile(path.resolve(here, "../../../server/portal/favicon.svg"), favicon);
for (const size of [192, 512]) {
  await shoot(icon(0.78, 14), size, size, out(`icon-${size}.png`));
  // Android cuts its own shape: everything that matters stays inside the middle 80%.
  await shoot(icon(0.64, 0), size, size, out(`maskable-${size}.png`));
}
await shoot(icon(0.76, 0), 180, 180, out("apple-touch-icon.png")); // iOS rounds it and shows transparency as black

// Level H: a third of the code may be covered, the logo in the middle hides about 5%.
const code = (await QRCode.toString(INSTALL_URL, { type: "svg", errorCorrectionLevel: "H", margin: 4, color: { dark: DARK, light: "#ffffff" } }))
  .replace("<svg ", '<svg style="display:block;width:100%;height:100%" ');
const qr = (side) => `<div style="position:relative;width:${side}px;height:${side}px">${code}
  <div style="position:absolute;inset:0;margin:auto;width:21%;height:21%;padding:1.2%;border-radius:22%;background:#fff">${icon(0.86, 14)}</div></div>`;

await checked(await shoot(qr(560), 560, 560, out("qr-install.png")), "qr-install.png", [1, 0.4]);

if (poster) {
  const html = `<div style="width:1800px;height:2400px;padding:110px 0 0;background:${PINK};color:#3d2c29;font-family:'Segoe UI',system-ui,sans-serif;text-align:center">
    <div style="font-size:170px;font-weight:800;line-height:1.1">${APP_NAME}</div>
    <div style="margin:24px 0 64px;font-size:74px;font-weight:600">Quét mã để cài game vào máy</div>
    <div style="display:inline-block;padding:20px;border-radius:80px;background:#fff">${qr(1500)}</div>
    <div style="margin-top:56px;font-size:58px;font-weight:600">${INSTALL_URL.replace(/^https:\/\/|\/$/g, "")}</div></div>`;
  await checked(await shoot(html, 1800, 2400, poster), poster, [1, 0.25]);
}
await browser.close();
