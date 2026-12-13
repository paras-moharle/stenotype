import assert from 'node:assert/strict';
import { URL_UNDER_TEST, skip, localStudent, test, waitForTyping, openBrowser, signInStudent } from './browser.mjs';

const readGeometry = `(() => {
  const input = document.querySelector('[data-typing-input]');
  const surface = input.parentElement;
  const viewport = surface.querySelector('.typing-line-window');
  const content = viewport.firstElementChild;
  const section = document.querySelector('[aria-label="Typing practice"]');
  const current = viewport.querySelector('span.bg-brand\\\\/10');
  const lineHeight = parseFloat(getComputedStyle(content).lineHeight);
  const box = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      top: Math.round(r.top * 10) / 10,
      bottom: Math.round(r.bottom * 10) / 10,
      left: Math.round(r.left * 10) / 10,
      right: Math.round(r.right * 10) / 10,
      width: Math.round(r.width * 10) / 10,
      height: Math.round(r.height * 10) / 10,
    };
  };
  const surfaceStyle = getComputedStyle(surface);
  return JSON.stringify({
    surface: box(surface),
    viewport: box(viewport),
    content: box(content),
    current: box(current),
    input: box(input),
    section: box(section),
    sectionPaddingTop: parseFloat(getComputedStyle(section).paddingTop),
    lineHeight,
    scrollTop: viewport.scrollTop,
    scrollHeight: viewport.scrollHeight,
    clientHeight: viewport.clientHeight,
    surfacePaddingTop: parseFloat(surfaceStyle.paddingTop),
    surfacePaddingBottom: parseFloat(surfaceStyle.paddingBottom),
    surfaceBorderTop: parseFloat(surfaceStyle.borderTopWidth),
    surfaceBorderBottom: parseFloat(surfaceStyle.borderBottomWidth),
    inputOpacity: getComputedStyle(input).opacity,
    activeElement:
      document.activeElement === input
        ? 'input'
        : document.activeElement?.tagName ?? 'none',
    typed: input.value.length,
    docWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  });
})()`;

test('long custom input keeps the caret and correction responsive while the worker scores', {
  skip: skip || (!localStudent && 'requires local URL and seeded student credentials'),
}, async (t) => {
  const origin = new URL(URL_UNDER_TEST).origin;
  const { browser: cdp } = await openBrowser(t);
  await signInStudent(cdp, origin);
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.alignmentReplies = 0; const OriginalWorker = window.Worker;
      window.Worker = class extends OriginalWorker {
        constructor(...args) {
          super(...args);
          this.addEventListener('message', (event) => { if (event.data?.alignment) window.alignmentReplies++; });
        }
        postMessage(...args) {
          if (!window.suppressAlignment) super.postMessage(...args);
        }
      };`,
  });
  await cdp.send('Page.navigate', { url: `${origin}/student/typing?mode=custom` });
  await waitForTyping(cdp, '/student/typing?mode=custom');
  const pasteButton = "Array.from(document.querySelectorAll('button')).find((button) => button.textContent.trim() === 'Paste text')";
  await cdp.waitFor(`!!(${pasteButton})`);
  await cdp.click(`(${pasteButton})`);
  await cdp.waitFor("!!document.querySelector('dialog[open] textarea')");
  await cdp.focus("document.querySelector('dialog[open] textarea')");
  const reference = 'alpha beta gamma delta '.repeat(175).trim();
  await cdp.send('Input.insertText', { text: reference });
  const startButton = "Array.from(document.querySelectorAll('button')).find((button) => button.textContent.trim() === 'Start')";
  await cdp.waitFor(`!!(${startButton}) && !(${startButton}).disabled`);
  await cdp.click(`(${startButton})`);
  await cdp.waitFor("!!document.querySelector('[data-typing-input]')");
  await cdp.focus("document.querySelector('[data-typing-input]')");
  const typed = reference.slice(0, 3_800).replaceAll('a', 'x');
  await cdp.send('Input.insertText', { text: typed });
  await cdp.waitFor(`document.querySelector('[data-typing-input]').value.length === ${typed.length}`);
  let geometry = JSON.parse(await cdp.evaluate(readGeometry));
  assert.ok(geometry.current, 'caret remains visible during worker scoring');
  assert.ok(geometry.scrollTop > 0, 'viewport follows long input');
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
  await cdp.waitFor(`document.querySelector('[data-typing-input]').value.length === ${typed.length - 1}`);
  await cdp.waitFor('window.alignmentReplies > 0');
  geometry = JSON.parse(await cdp.evaluate(readGeometry));
  assert.ok(geometry.current, 'caret remains visible after correction');
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await cdp.waitFor("!!document.querySelector('[aria-label=\"Passage coloured by result\"] span')");
  await cdp.click("Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === 'Try again')");
  await cdp.waitFor("!!document.querySelector('[data-typing-input]')");
  await cdp.evaluate('window.suppressAlignment = true');
  await cdp.focus("document.querySelector('[data-typing-input]')");
  await cdp.send('Input.insertText', { text: typed });
  await cdp.waitFor(`document.querySelector('[data-typing-input]').value === ${JSON.stringify(typed)}`);
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  const retryComparison = "Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === 'Retry comparison')";
  await cdp.waitFor(`!!(${retryComparison})`);
  await cdp.evaluate('window.suppressAlignment = false');
  await cdp.click(retryComparison);
  await cdp.waitFor("!!document.querySelector('[aria-label=\"Passage coloured by result\"] span')");
  await cdp.click("Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === 'Try again')");
  await cdp.waitFor("!!document.querySelector('[data-typing-input]')");
  await cdp.click("Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === '15s')");
  await cdp.waitFor("document.querySelector('[data-typing-clock]').textContent === '0:15'");
  assert.equal(await cdp.evaluate("document.querySelector('.typing-line-window').textContent"), reference);
  await cdp.focus("document.querySelector('[data-typing-input]')");
  await cdp.send('Input.insertText', { text: 'alpha beta gamma delta' });
  await cdp.click("Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === 'Submit')");
  const remaining = "Array.from(document.querySelectorAll('details')).find(item => item.querySelector('summary')?.textContent.startsWith('Show remaining reference'))";
  await cdp.waitFor(`!!(${remaining})`);
  assert.equal(await cdp.evaluate(`(${remaining}).open`), false);

});
