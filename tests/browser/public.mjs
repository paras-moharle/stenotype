import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { URL_UNDER_TEST, skip, test, waitForTyping, openBrowser } from './browser.mjs';

test('public routes fit compact to 4K viewports and theme preference persists', { skip }, async (t) => {
  const { browser } = await openBrowser(t);
  await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });

  for (const theme of ['light', 'dark']) {
    await browser.send('Emulation.setEmulatedMedia', { features: [
      { name: 'prefers-reduced-motion', value: 'reduce' },
      { name: 'prefers-color-scheme', value: theme },
    ] });
    for (const path of ['/', '/about', '/login', '/missing-preview']) {
      await browser.send('Page.navigate', { url: new URL(path, URL_UNDER_TEST).href });
      await browser.waitFor(`location.pathname === ${JSON.stringify(path)} && document.readyState === "complete" && !!document.querySelector('h1')`);
      for (const width of [320, 393, 768, 1100, 1440, 3840]) {
        await browser.send('Emulation.setDeviceMetricsOverride', {
          width, height: width === 768 ? 360 : 900, deviceScaleFactor: 1, mobile: false,
        });
        if (path !== '/missing-preview') {
          const navigation = await browser.evaluate(`Array.from(document.querySelectorAll('nav[aria-label="Main navigation"] a'))
            .filter(link => link.getBoundingClientRect().width > 0)
            .map(link => ({ height: link.getBoundingClientRect().height, active: link.getAttribute('aria-current'), path: link.pathname }))`);
          assert.ok(navigation.every(item => item.height >= 44));
          assert.equal(navigation.find(item => item.path === path)?.active, 'page');
        }
        const overflow = await browser.evaluate('document.documentElement.scrollWidth - innerWidth');
        assert.ok(overflow <= 1, `${path} at ${width}px overflows by ${overflow}px`);
      }
    }
  }

  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await browser.send('Page.navigate', { url: new URL('/', URL_UNDER_TEST).href });
  await browser.waitFor('location.pathname === "/" && document.readyState === "complete"');
  const themeButton = `document.querySelector('button[title="Change theme"]')`;
  await browser.waitFor(`!!(${themeButton})`);
  const screenshotDir = process.env.STENO_QA_SCREENSHOTS;
  for (const expected of ['light', 'dark']) {
    if (await browser.evaluate('document.documentElement.dataset.theme') !== expected) {
      await browser.click(themeButton);
    }
    await browser.waitFor(`document.documentElement.dataset.theme === ${JSON.stringify(expected)}`);
    assert.equal(await browser.evaluate("localStorage.getItem('stenotype-theme')"), expected);
    assert.equal(await browser.evaluate('getComputedStyle(document.documentElement).colorScheme'), expected);
    const ratios = await browser.evaluate(`(() => {
      const sample = document.createElement('span');
      document.body.append(sample);
      function luminance(color) {
        sample.style.color = color;
        const units = getComputedStyle(sample).color.match(/[\\d.]+/g).slice(0, 3).map(Number);
        return units.map(n => n / 255).map(n => n <= .04045 ? n / 12.92 : Math.pow((n + .055) / 1.055, 2.4))
          .reduce((sum, n, i) => sum + n * [.2126, .7152, .0722][i], 0);
      }
      const palette = [
        ['text', 'foreground', 'background'], ['secondary text', 'muted-foreground', 'surface'],
        ['primary button', 'brand-foreground', 'brand'], ['selection', 'brand', 'brand-soft'],
        ['correct', 'typing-correct', 'surface'], ['wrong', 'typing-incorrect', 'surface'], ['missed', 'typing-missed', 'surface'],
        ['keyboard focus', 'ring', 'surface'],
      ];
      const results = palette.map(([label, first, second]) => {
        const values = [first, second].map(name => luminance('var(--color-' + name + ')'));
        return [label, (Math.max(...values) + .05) / (Math.min(...values) + .05)];
      });
      sample.remove();
      return results;
    })()`);
    for (const [label, ratio] of ratios) {
      assert.ok(ratio >= (label === 'keyboard focus' ? 3 : 4.5), `${expected}: ${label} contrast was ${ratio.toFixed(2)}`);
    }
    t.diagnostic(`${expected} contrast: ${ratios.map(([label, ratio]) => label + ' ' + ratio.toFixed(2)).join(', ')}`);

    if (screenshotDir && expected === 'light') {
      const light = await browser.send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(screenshotDir, 'practice-light.png'), Buffer.from(light.data, 'base64'));
    }

  }
  if (screenshotDir) {
    const dark = await browser.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(screenshotDir, 'practice-dark.png'), Buffer.from(dark.data, 'base64'));
  }
  await browser.send('Page.reload');
  await browser.waitFor("document.readyState === 'complete' && document.documentElement.dataset.theme === 'dark'");
  if (screenshotDir) {
    for (const route of ['/about', '/login']) {
      await browser.send('Page.navigate', { url: new URL(route, URL_UNDER_TEST).href });
      await browser.waitFor(`location.pathname === ${JSON.stringify(route)} && document.readyState === "complete"`);
      const screenshot = await browser.send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(screenshotDir, route.slice(1) + '-dark.png'), Buffer.from(screenshot.data, 'base64'));
    }
  }

  await browser.send('Page.navigate', { url: new URL('/about', URL_UNDER_TEST).href });
  const homeLink = "document.querySelector('nav[aria-label=\"Main navigation\"] a[href=\"/\"]')";
  await browser.click(homeLink);
  await waitForTyping(browser, '/');
  await browser.focus("document.querySelector('[data-typing-input]')");
  await browser.send('Input.insertText', { text: 'Do not lose this draft' });
  await browser.waitFor("document.querySelector('[data-typing-input]')?.value === 'Do not lose this draft'");
  await browser.evaluate('window.backPrompts = 0; window.confirm = () => { window.backPrompts++; return false; }; history.back()');
  await browser.waitFor('window.backPrompts === 1');
  assert.equal(await browser.evaluate('location.pathname'), '/');
  assert.equal(await browser.evaluate("document.querySelector('[data-typing-input]').value"), 'Do not lose this draft');
  // Chromium allows a subsequent browser traversal after a fresh user gesture.
  await browser.evaluate('window.confirm = () => true');
  await browser.focus("document.querySelector('[data-typing-input]')");
  await browser.send('Input.insertText', { text: '.' });
  await browser.evaluate('history.back()');
  await browser.waitFor("location.pathname === '/about' && !!document.querySelector('main h1')");
  await browser.evaluate('history.forward()');
  await waitForTyping(browser, '/');
  assert.equal(await browser.evaluate("document.querySelector('[data-typing-input]').value"), '');

  const exits = [
    ['button[aria-label^="Dictation."]', '/login'],
    ['button[aria-label^="Custom."]', '/login'],
    ['nav[aria-label="Main navigation"] a[href="/login"]', '/login'],
    ['nav[aria-label="Main navigation"] a[href="/about"]', '/about'],
  ];
  for (const [selector, destination] of exits) {
    await browser.send('Page.navigate', { url: new URL('/', URL_UNDER_TEST).href });
    await waitForTyping(browser, '/');
    await browser.focus("document.querySelector('[data-typing-input]')");
    await browser.send('Input.insertText', { text: 'Keep this draft' });
    await browser.waitFor("document.querySelector('[data-typing-input]')?.value === 'Keep this draft'");
    await browser.evaluate('window.practicePrompts = 0; window.confirm = () => { window.practicePrompts++; return false; }');
    const control = `document.querySelector(${JSON.stringify(selector)})`;
    await browser.click(control);
    assert.equal(await browser.evaluate('window.practicePrompts'), 1);
    assert.equal(await browser.evaluate('location.pathname'), '/');
    assert.equal(await browser.evaluate("document.querySelector('[data-typing-input]').value"), 'Keep this draft');
    await browser.evaluate('window.confirm = () => true');
    await browser.click(control);
    await browser.waitFor(`location.pathname === ${JSON.stringify(destination)} && !!document.querySelector('main h1')`);
  }

});
