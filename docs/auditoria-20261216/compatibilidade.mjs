// Requer Playwright numa pasta descartável e o E2E local.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { verificar } from './verificar.mjs';

const playwright = await import(pathToFileURL(process.argv[2]));
const origin = `http://localhost:${Number(process.env.PORT) || 3100}`;
const paths = ['/', '/contactos/', '/trabalhe-connosco/', '/privacidade/', '/cookies/',
  '/informacao-legal/', '/login/', '/newsletter/', '/qa-pagina-inexistente'];
const rows = [];
const engines = {};
for (const name of ['firefox', 'webkit']) {
  let browser;
  try {
    browser = await playwright[name].launch({ headless: true });
    const details = { version: browser.version(), exceptions: [], menu: {} };
    engines[name] = details;
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    await context.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    const page = await context.newPage();
    page.on('pageerror', error => details.exceptions.push(error.name));
    for (const [width, height] of [[320, 568], [844, 390], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      for (const path of paths) {
        const response = await page.goto(origin + path);
        await page.locator('main').waitFor();
        const layout = await page.evaluate(async () => {
          await document.fonts.ready;
          const root = document.documentElement;
          const initialOverflow = root.scrollWidth - root.clientWidth;
          window.scrollBy(0, root.scrollHeight);
          return {
            initialOverflow, finalOverflow: root.scrollWidth - root.clientWidth,
            scroll: window.scrollY, title: Boolean(document.title),
            h1Visible: [...document.querySelectorAll('h1')].filter(node => node.getClientRects().length > 0).length
          };
        });
        rows.push({ engine: name, path, width, height, status: response.status(), ...layout });
        assert.equal(response.status(), path === '/qa-pagina-inexistente' ? 404 : 200);
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(origin + '/');
    const toggle = page.locator('button.menu');
    await toggle.focus();
    await page.keyboard.press('Enter');
    details.menu.expanded = await toggle.getAttribute('aria-expanded');
    details.menu.focusEntered = await page.locator('#navigation').evaluate(node => node.contains(document.activeElement));
    await page.keyboard.press('Escape');
    details.menu.focusReturned = await toggle.evaluate(node => node === document.activeElement && node.getAttribute('aria-expanded') === 'false');
  } catch (error) {
    engines[name] ??= {};
    engines[name].error = error.name;
    process.exitCode = 1;
  } finally {
    await browser?.close();
  }
}
console.log(JSON.stringify({ engines, rows }, null, 2));
verificar({ engines, rows });
