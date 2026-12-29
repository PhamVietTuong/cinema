// Export every page of cinema.drawio to png/<NN>-<slug>.png at 2x.
// Run:  node docs/en/03-technical/drawio/export-png.js   (needs e2e/node_modules/playwright + its chromium)
const path = require('path');
const { chromium } = require(path.join(__dirname, '../../../../e2e/node_modules/playwright'));
const fs = require('fs'), os = require('os');
const SRC = path.join(__dirname, 'cinema.drawio');
const OUT = path.join(__dirname, 'png');
const slug = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g,'d').replace(/Đ/g,'D')
  .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase();
const unesc = s => s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&');

(async () => {
  const txt = fs.readFileSync(SRC, 'utf8');
  const pages = [...txt.matchAll(/<diagram id="(\w+)" name="([^"]*)">([\s\S]*?)<\/diagram>/g)];
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  for (let i = 0; i < pages.length; i++) {
    const [, id, name, body] = pages[i];
    const model = body.match(/<mxGraphModel[\s\S]*<\/mxGraphModel>/)[0];
    const data = JSON.stringify({ highlight: '#0000ff', nav: false, resize: true, xml: model })
      .replace(/&/g, '&amp;').replace(/'/g, '&#39;').replace(/</g, '&lt;');
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>html,body{margin:0;background:#fff}</style></head><body>
<div class="mxgraph" data-mxgraph='${data}'></div>
<script src="https://viewer.diagrams.net/js/viewer-static.min.js"></script></body></html>`;
    const f = path.join(os.tmpdir(), `drawio_x_${id}.html`);
    fs.writeFileSync(f, html, 'utf8');
    await page.setViewportSize({ width: 1600, height: 1200 });
    await page.goto('file:///' + f);
    await page.waitForSelector('.mxgraph svg', { timeout: 20000 });
    await page.waitForTimeout(600);
    const el = await page.$('.mxgraph');
    const file = path.join(OUT, String(i + 1).padStart(2, '0') + '-' + slug(unesc(name).replace(/^\d+\.\s*/, '')) + '.png');
    await el.screenshot({ path: file });
    console.log(path.basename(file), fs.statSync(file).size);
  }
  await browser.close();
})();
