import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { URL_UNDER_TEST, skip, test, waitForTyping, assertAnchored, openBrowser } from './browser.mjs';

test('a ready passage captures the first key once and respects other focus', { skip }, async (t) => {
  const { browser } = await openBrowser(t);
  await browser.send('Page.navigate', { url: new URL('/', URL_UNDER_TEST).href });
  const input = "document.querySelector('[data-typing-input]')";
  const clock = "document.querySelector('[data-typing-clock]')";
  await waitForTyping(browser, '/');
  await browser.waitFor(`document.readyState === 'complete' && !!(${input}) && !!(${clock})`);
  const press = async (key, code, keyCode, text = undefined) => {
    await browser.send('Input.dispatchKeyEvent', {
      type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, text,
    });
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode });
  };
  assert.equal(await browser.evaluate('document.activeElement === document.body'), true);
  assert.equal(await browser.evaluate(`(${clock}).textContent`), '0:30');

  // Focused form controls, modal contents and browser shortcuts must
  // never route input to the typing exercise.
  await browser.evaluate(`(() => {
    const search = document.createElement('input');
    search.type = 'search';
    search.id = 'focus-probe';
    document.body.append(search);
    search.focus();
  })()`);
  await press('a', 'KeyA', 65, 'a');
  assert.equal(await browser.evaluate("document.querySelector('#focus-probe').value"), 'a');
  assert.equal(await browser.evaluate(`(${input}).value`), '');
  await browser.evaluate(`(() => {
    const dialog = document.createElement('dialog');
    const field = document.createElement('textarea');
    field.id = 'modal-probe';
    dialog.append(field);
    document.body.append(dialog);
    dialog.showModal();
    field.focus();
  })()`);
  await press('b', 'KeyB', 66, 'b');
  assert.equal(await browser.evaluate("document.querySelector('#modal-probe').value"), 'b');
  assert.equal(await browser.evaluate(`(${input}).value`), '');
  await browser.evaluate(`(() => {
    document.querySelector('dialog').close();
    document.querySelector('dialog').remove();
    document.querySelector('#focus-probe').remove();
    document.activeElement.blur();
    for (const init of [{ key: 'x', ctrlKey: true }, { key: 'q', altKey: true },
      { key: 'e', metaKey: true }, { key: '你', isComposing: true }, { key: 'Dead' }]) {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true }));
    }
  })()`);
  assert.equal(await browser.evaluate(`(${input}).value`), '');
  assert.equal(await browser.evaluate('document.activeElement === document.body'), true);

  await press('s', 'KeyS', 83, 's');
  await browser.waitFor(`(${input}).value === 's'`);
  assert.equal(await browser.evaluate(`document.activeElement === (${input})`), true);
  await press('t', 'KeyT', 84, 't');
  assert.equal(await browser.evaluate(`(${input}).value`), 'st');
  await browser.waitFor(`(${clock}).textContent === '0:29'`);
  await press('Backspace', 'Backspace', 8);
  assert.equal(await browser.evaluate(`(${input}).value`), 's');

  // Chromium's native IME commit follows the input path, not the handoff.
  await browser.send('Input.imeSetComposition', { text: 'é', selectionStart: 1, selectionEnd: 1 });
  await browser.send('Input.insertText', { text: 'é' });
  assert.equal(await browser.evaluate(`(${input}).value`), 'sé');

  await browser.click(`Array.from(document.querySelectorAll('button')).find((button) => button.textContent.trim() === 'Restart')`);
  await browser.waitFor(`(${input}).value === '' && (${clock}).textContent === '0:30'`);
  await browser.focus(`(${input})`);
  await browser.send('Input.imeSetComposition', { text: 'é', selectionStart: 1, selectionEnd: 1 });
  // Observe an uncommitted draft across a full timer tick.
  await browser.evaluate(`new Promise(resolve => {
    const start = performance.now();
    const tick = now => now - start >= 1100 ? resolve() : requestAnimationFrame(tick);
    requestAnimationFrame(tick);
  })`);
  assert.equal(await browser.evaluate(`(${clock}).textContent`), '0:30', 'an IME draft started the timer');
  await browser.send('Input.insertText', { text: 'é' });
  await browser.waitFor(`(${input}).value === 'é' && (${clock}).textContent === '0:29'`);
  await browser.click(`Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === 'Restart')`);
  await browser.waitFor(`(${input}).value === '' && (${clock}).textContent === '0:30'`);
  await press('z', 'KeyZ', 90, 'z');
  await browser.waitFor(`(${input}).value === 'z'`);
  await press('Enter', 'Enter', 13);
  const result = "document.querySelector('[aria-label=\"Passage coloured by result\"]')";
  await browser.waitFor(`!(${input}) && !!(${result})`);
  const text = await browser.evaluate(`(${result}).textContent`);
  await press('x', 'KeyX', 88, 'x');
  assert.equal(await browser.evaluate(input), null);
  assert.equal(await browser.evaluate(`(${result}).textContent`), text);
});

test('passage picker restores the complete reference and settings reflow by container width', { skip }, async (t) => {
  const { browser: cdp } = await openBrowser(t);
  await cdp.send('Page.navigate', { url: new URL('/', URL_UNDER_TEST).href });
  const picker = 'document.querySelector(\'[role="combobox"][aria-label="Passage length"]\')';
  const passage = "document.querySelector('.typing-surface .overflow-hidden').textContent";
  await waitForTyping(cdp, '/');
  await cdp.waitFor(`!!(${picker}) && !(${picker}).disabled`);
  const source = await cdp.evaluate(passage);
  const prefix = source.split(/\s+/).slice(0, 30).join(' ');
  assert.ok(source.length > prefix.length);
  const key = async (key, code, windowsVirtualKeyCode) => {
    for (const type of ['rawKeyDown', 'keyUp']) await cdp.send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode });
  };
  for (let repeat = 0; repeat < 2; repeat++) {
    for (const [move, keyCode, expected] of [['End', 35, prefix], ['Home', 36, source]]) {
      await cdp.focus(`(${picker})`);
      await key('Enter', 'Enter', 13);
      // Radix positions the portal before moving focus into its open listbox.
      await cdp.waitFor(`(${picker}).getAttribute('aria-expanded') === 'true' && document.activeElement?.matches('[role=listbox] [role=option]')`);
      await assertAnchored(cdp, picker, '[role=listbox]');
      await key(move, move, keyCode);
      await cdp.waitFor(`document.activeElement?.textContent.includes(${JSON.stringify(move === 'End' ? 'First 30' : 'Full passage')})`);
      await key('Enter', 'Enter', 13);
      await cdp.waitFor(`${passage} === ${JSON.stringify(expected)}`);
      // The exit animation retains the menu and its focus scope briefly.
      await cdp.waitFor(`!document.querySelector('[role=listbox]') && document.activeElement === (${picker})`);
      assert.equal(await cdp.evaluate("document.querySelector('.reference-preview p').textContent"), expected);
      assert.equal(await cdp.evaluate("document.querySelector('[data-typing-input]').value"), '');
    }
  }

  for (const width of [320, 390, 600, 768, 960, 1100, 1440, 3840]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    const summary = "document.querySelector('.practice-summary')";
    if (width === 320) await cdp.click(`(${summary})`);
    const [mode, topic, length, time] = await cdp.evaluate("['mode','topic','length','time'].map(name => document.querySelector('.practice-' + name).offsetTop)");
    assert.equal(topic, length);
    if (width <= 430) assert.ok(mode < topic && topic < time);
    else if (width >= 1100) assert.equal(mode, topic);
    else assert.ok((mode === time && mode < topic) || (mode === topic && mode === time) || (mode < topic && topic < time));
  }

  await cdp.click("document.querySelector('[aria-label=\"Test duration\"] button:last-child')");
  await cdp.waitFor("document.querySelector('[aria-label=\"Test duration\"] button:last-child').getAttribute('aria-pressed') === 'true'");
  await cdp.focus("document.querySelector('[data-typing-input]')");
  await cdp.send('Input.insertText', { text: await cdp.evaluate(passage) });
  await cdp.waitFor("!!document.querySelector('[aria-label=\"Passage coloured by result\"]')");
});

test('mobile settings stay compact and focus and rotation preserve an active run', { skip }, async (t) => {
  const { browser: cdp } = await openBrowser(t);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 393, height: 660, deviceScaleFactor: 1, mobile: true });
  await cdp.send('Page.navigate', { url: URL_UNDER_TEST });
  const summary = "document.querySelector('.practice-summary')";
  const input = "document.querySelector('[data-typing-input]')";
  const options = "document.getElementById('free-practice-options')";
  await waitForTyping(cdp, '/');
  await cdp.waitFor(`document.readyState === 'complete' && !!(${input})`);
  assert.equal(await cdp.evaluate(`(${summary}).getAttribute('aria-expanded')`), 'false');
  assert.equal(await cdp.evaluate(`getComputedStyle(${options}).display`), 'none');
  assert.ok(await cdp.evaluate("document.querySelector('.typing-line-window').getBoundingClientRect().bottom < innerHeight"));
  await cdp.click(`(${summary})`);
  await cdp.waitFor(`(${summary}).getAttribute('aria-expanded') === 'true'`);
  assert.equal(await cdp.evaluate(`getComputedStyle(${options}).display`), 'contents');
  await cdp.click(summary);
  await cdp.focus(input);
  assert.equal(await cdp.evaluate("document.querySelector('[data-typing-clock]').textContent"), '0:30');
  await cdp.send('Input.insertText', { text: 'some text' });
  await cdp.waitFor(`(${input}).value === 'some text' && !!Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === 'Restart')`);
  await cdp.click(`(${summary})`);
  await cdp.waitFor(`(${summary}).getAttribute('aria-expanded') === 'true'`);
  assert.equal(await cdp.evaluate(`document.querySelector('[aria-label="Passage topic"]').disabled`), true);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 740, height: 350, deviceScaleFactor: 1, mobile: true });
  assert.equal(await cdp.evaluate(`(${input}).value`), 'some text');
});

test('restart preserves the passage, category and new passage update it, and the timer expires', { skip }, async (t) => {
  const { browser } = await openBrowser(t);
  await browser.send('Page.navigate', { url: new URL('/', URL_UNDER_TEST).href });
  await waitForTyping(browser, '/');
  const preview = "document.querySelector('.reference-preview p')?.textContent";
  const button = (label) => `Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === ${JSON.stringify(label)})`;
  const press = async (key, code, windowsVirtualKeyCode) => {
    for (const type of ['rawKeyDown', 'keyUp']) {
      await browser.send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode });
    }
  };
  await browser.waitFor(`document.readyState === 'complete' && !!(${preview})`);
  const initial = await browser.evaluate(preview);
  await browser.focus("document.querySelector('[aria-label=\"Passage topic\"]')");
  await press('Enter', 'Enter', 13);
  await browser.waitFor("document.activeElement?.matches('[role=listbox] [role=option]')");
  await press('ArrowDown', 'ArrowDown', 40);
  await browser.waitFor("document.activeElement?.textContent === 'Legal'");
  await press('Enter', 'Enter', 13);
  await browser.waitFor(`!!(${preview}) && ${preview} !== ${JSON.stringify(initial)}`);
  const legal = await browser.evaluate(preview);
  await browser.click(`(${button('New passage')})`);
  await browser.waitFor(`!!(${preview}) && ${preview} !== ${JSON.stringify(legal)}`);
  const selected = await browser.evaluate(preview);
  await browser.focus("document.querySelector('[data-typing-input]')");
  await browser.send('Input.insertText', { text: selected.slice(0, 1) });
  await browser.waitFor(`!!(${button('Restart')})`);
  await browser.click(`(${button('Restart')})`);
  await browser.waitFor(`!!(${preview})`);
  assert.equal(await browser.evaluate(preview), selected);
  await browser.click(`(${button('15s')})`);
  await browser.waitFor("document.querySelector('[data-typing-clock]').textContent === '0:15'");
  await browser.focus("document.querySelector('[data-typing-input]')");
  await browser.send('Input.insertText', { text: selected.slice(0, 1) });
  await browser.waitFor("!!document.querySelector('[aria-label=\"Passage coloured by result\"]')", 20_000);
});

test('60-second reference stays fixed through successful completion', { skip }, async (t) => {
  const { browser } = await openBrowser(t);
  await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 900, deviceScaleFactor: 1, mobile: false });
  await browser.send('Page.navigate', { url: new URL('/', URL_UNDER_TEST).href });
  const preview = "document.querySelector('.reference-preview p')?.textContent";
  const viewport = "document.querySelector('.typing-surface .overflow-hidden')";
  await waitForTyping(browser, '/');
  await browser.waitFor(`document.readyState === 'complete' && !!(${preview})`);
  await browser.click("Array.from(document.querySelectorAll('button')).find(button => button.textContent === '60s')");
  await browser.waitFor(`${preview}.length >= 1200`);
  const source = await browser.evaluate(preview);
  assert.equal(await browser.evaluate(`${viewport}.textContent`), source);
  await browser.focus("document.querySelector('[data-typing-input]')");
  await browser.send('Input.insertText', { text: source.slice(0, -1) });
  await browser.waitFor(`${viewport}.scrollTop > 0`);
  assert.equal(await browser.evaluate(`${viewport}.textContent`), source);
  await browser.send('Input.insertText', { text: source.at(-1) });
  await browser.waitFor("!!document.querySelector('[aria-label=\"Passage coloured by result\"]')");
  assert.equal(await browser.evaluate("document.querySelector('[aria-label=\"Passage coloured by result\"]').textContent"), source);
  assert.equal(await browser.evaluate("JSON.parse(localStorage.getItem('stenotype:passages:v1')).length > 0"), true);
});

test('timed results collapse the unreached tail and keep genuine omissions marked', { skip }, async (t) => {
  const { browser } = await openBrowser(t);
  await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 1000, deviceScaleFactor: 1, mobile: false });
  await browser.send('Page.navigate', { url: new URL('/', URL_UNDER_TEST).href });
  const comparison = "document.querySelector('[aria-label=\"Passage coloured by result\"]')";
  await waitForTyping(browser, '/');
  const source = "document.querySelector('.reference-preview p')?.textContent";
  const screenshots = process.env.STENO_QA_SCREENSHOTS;
  const capture = async (name) => {
    if (!screenshots) return;
    await browser.evaluate("document.querySelector('table').scrollIntoView({block:'start',behavior:'instant'})");
    const { data } = await browser.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(screenshots, name + '.png'), Buffer.from(data, 'base64'));
  };
  await browser.waitFor(`document.readyState === 'complete' && !!(${source})`);
  await browser.click("Array.from(document.querySelectorAll('button')).find(b=>b.textContent === '15s')");
  await browser.waitFor("document.querySelector('[data-typing-clock]').textContent === '0:15'");
  const reference = await browser.evaluate(source);
  const firstWords = reference.split(' ').slice(0, 3).join(' ');
  await browser.focus("document.querySelector('[data-typing-input]')");
  await browser.send('Input.insertText', { text: firstWords });
  await browser.waitFor(`!!(${comparison})`, 20_000);
  const remaining = `Array.from((${comparison}).parentElement.querySelectorAll('details')).find(item => item.querySelector('summary')?.textContent.startsWith('Show remaining reference'))`;
  assert.equal(await browser.evaluate(`${remaining}.open`), false);
  assert.equal(await browser.evaluate(`${comparison}.querySelectorAll('.text-typing-missed').length`), 0);
  assert.equal(await browser.evaluate(`${comparison}.textContent + ${remaining}.querySelector('p').textContent`), reference);
  await capture('timed-attempt');
  await browser.click(`${remaining}.querySelector('summary')`);
  assert.equal(await browser.evaluate(`${remaining}.open`), true);
  await capture('timed-expanded');

  await browser.click("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim() === 'Try again')");
  await browser.waitFor(`!!(${source})`);
  const words = reference.split(' ');
  const skipped = words.slice(0, 9).filter((_, index) => index !== 2).join(' ');
  await browser.focus("document.querySelector('[data-typing-input]')");
  await browser.send('Input.insertText', { text: skipped });
  await browser.click("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim() === 'Submit')");
  await browser.waitFor(`!!(${comparison})`);
  assert.ok(await browser.evaluate(`${comparison}.querySelector('.text-typing-missed')?.textContent.trim()`));
  await capture('skipped-word');

  await browser.click("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim() === 'Try again')");
  await browser.waitFor(`!!(${source})`);
  const match = /[A-Za-z]+/.exec(reference);
  assert.ok(match);
  const changed = match[0][0] === match[0][0].toUpperCase() ? match[0].toLowerCase() : match[0].toUpperCase();
  const changedReference = reference.slice(0, match.index) + changed + reference.slice(match.index + match[0].length);
  await browser.focus("document.querySelector('[data-typing-input]')");
  await browser.send('Input.insertText', { text: changedReference + ' qqzz' });
  await browser.click("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim() === 'Submit')");
  await browser.waitFor(`!!(${comparison})`);
  assert.equal(await browser.evaluate(`${comparison}.querySelector('.line-through')?.textContent`), 'qqzz');
  const wrong = `${comparison}.querySelector('button[aria-expanded=false]')`;
  await browser.waitFor(`!!(${wrong})`);
  const beforeLayout = await browser.evaluate(`(${comparison}).offsetTop + ':' + (${comparison}).clientHeight`);
  await browser.focus(`(${wrong})`);
  await browser.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  const detail = `document.getElementById((${comparison}).querySelector('button[aria-expanded=true]')?.getAttribute('aria-controls'))`;
  await browser.waitFor(`(${detail})?.textContent.includes(${JSON.stringify(changed)})`);
  assert.equal(await browser.evaluate(`(${comparison}).querySelectorAll('[role=status]').length`), 0);
  assert.equal(await browser.evaluate(`(${detail}).querySelectorAll('dd').length`), 2);
  assert.equal(await browser.evaluate(`(${comparison}).offsetTop + ':' + (${comparison}).clientHeight`), beforeLayout);
  const mistakeSummary = `Array.from((${comparison}).parentElement.querySelectorAll('summary')).find(item => item.textContent.startsWith('Review all mistakes'))`;
  const mistakeDetails = `(${mistakeSummary}).parentElement`;
  assert.equal(await browser.evaluate(`(${mistakeDetails}).open`), false);
  await browser.click(`(${mistakeSummary})`);
  await browser.waitFor(`(${mistakeDetails}).querySelectorAll('tbody tr').length === 2`);
  const rows = await browser.evaluate(`Array.from((${mistakeDetails}).querySelectorAll('tbody tr'), row => Array.from(row.cells, cell => cell.textContent.trim()))`);
  assert.deepEqual(rows, [[match[0], changed], ['Extra item', 'qqzz']]);
  assert.equal(await browser.evaluate(`(${comparison}).querySelector('button[aria-expanded=true]') !== null`), true);
  await capture('inline-corrections');

});
