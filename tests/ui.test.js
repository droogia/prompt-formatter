'use strict';

// Drives the real page in jsdom: buttons, checkbox, status line, drag & drop.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { readHtml } = require('./helpers/load-app');
const img = require('./helpers/images');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function openApp() {
  const dom = new JSDOM(readHtml(), { runScripts: 'dangerously', pretendToBeVisual: true });
  const { window } = dom;
  window.TextDecoder = TextDecoder;     // present in every browser, but not in jsdom
  const $ = id => window.document.getElementById(id);
  const errors = [];
  window.addEventListener('error', e => errors.push(e.message));

  const clipboard = { text: null };
  Object.defineProperty(window.navigator, 'clipboard', {
    value: { writeText: async text => { clipboard.text = text; } },
    configurable: true,
  });

  const click = id => $(id).dispatchEvent(new window.Event('click', { bubbles: true }));
  const drop = async (name, arrayBuffer) => {
    const file = new window.File([Buffer.from(arrayBuffer)], name);
    file.arrayBuffer = async () => arrayBuffer;          // jsdom's File has no arrayBuffer()
    const event = new window.Event('drop', { bubbles: true, cancelable: true });
    event.dataTransfer = { types: ['Files'], files: [file] };
    window.dispatchEvent(event);
    await sleep(60);
  };
  return { window, $, click, drop, clipboard, errors };
}

const FULL = 'a red fox, <lora:snofs_krea:1>, dawn light\nSteps: 8, Sampler: Euler, Schedule type: Simple, ' +
  'CFG scale: 1, Seed: 1000000, Size: 1664x2496, Model: krea2_turbo_fp8_scaled, Model hash: eb4dd8c612, ' +
  'Module 1: qwen_image_vae, Module 2: qwen3vl_4b_fp8_scaled, RNG: CPU, Version: x';

test('Delete LoRAs is ticked by default and controls what Format does', () => {
  const { $, click, errors } = openApp();
  assert.equal($('deleteLorasBox').checked, true);
  $('inputArea').value = 'a red fox, <lora:snofs_krea:1>, dawn light';
  click('formatBtn');
  assert.equal($('outputArea').value, 'A red fox, dawn light.');
  $('deleteLorasBox').checked = false;
  click('formatBtn');
  assert.equal($('outputArea').value, 'A red fox, <lora:snofs_krea:1>, dawn light.');
  assert.deepEqual(errors, []);
});

test('both Copy buttons copy their own pane', async () => {
  const { $, click, clipboard } = openApp();
  $('inputArea').value = 'in';
  $('outputArea').value = 'out';
  click('copyInputBtn');
  await sleep(20);
  assert.equal(clipboard.text, 'in');
  click('copyBtn');
  await sleep(20);
  assert.equal(clipboard.text, 'out');
});

test('status messages stay until replaced, and flash every time', () => {
  const { $, click } = openApp();
  click('formatBtn');
  assert.equal($('status').textContent, 'Formatted.');
  assert.ok($('status').classList.contains('flash'));
  click('clearBtn');
  assert.equal($('status').textContent, 'Cleared.');
});

test('dropping a PNG fills Input and the aligned Parameters pane', async () => {
  const { $, drop } = openApp();
  await drop('forge.png', img.makePng({ before: [img.textChunk('parameters', FULL)] }));
  assert.equal($('inputArea').value, 'a red fox, <lora:snofs_krea:1>, dawn light');
  assert.equal($('status').textContent, 'Prompt extracted from forge.png');

  const lines = $('paramsArea').textContent.split('\n');
  assert.equal(lines.length, 10, 'RNG: and later parameters must not be shown');
  for (const line of lines) {
    assert.equal(line[23], ' ');
    assert.notEqual(line[24], ' ', 'values start at column 24');
  }
  assert.equal($('paramsArea').querySelectorAll('b').length, 10, 'parameter names are bold');
});

test('dropping a JPEG works the same way', async () => {
  const { $, drop } = openApp();
  await drop('forge.jpg', img.makeJpeg(FULL));
  assert.equal($('inputArea').value, 'a red fox, <lora:snofs_krea:1>, dawn light');
  assert.equal($('paramsArea').textContent.split('\n')[0].trim().startsWith('Steps:'), true);
});

test('dropping something else shows an error and changes nothing', async () => {
  const { $, drop } = openApp();
  $('inputArea').value = 'keep me';
  await drop('notes.txt', Uint8Array.from(Buffer.from('hello')).buffer);
  assert.equal($('status').textContent, 'Not a PNG or JPEG file.');
  assert.equal($('inputArea').value, 'keep me');
});

test('parameter values are inserted as text, never as markup', async () => {
  const { window, $ } = openApp();
  window.eval("setParams('Model: <img src=x onerror=alert(1)>')");
  assert.equal($('paramsArea').querySelectorAll('img').length, 0);
  assert.ok($('paramsArea').textContent.includes('<img src=x onerror=alert(1)>'));
});

test('Clear empties input, output, LoRAs and parameters', async () => {
  const { $, click, drop } = openApp();
  await drop('forge.png', img.makePng({ before: [img.textChunk('parameters', FULL)] }));
  click('formatBtn');
  assert.equal($('lorasArea').value, '<lora:snofs_krea:1>');
  click('clearBtn');
  assert.equal($('inputArea').value, '');
  assert.equal($('outputArea').value, '');
  assert.equal($('lorasArea').value, '');
  assert.equal($('paramsArea').childNodes.length, 0);
});

test('the LoRAs box sits between Input and Parameters, with its own Copy button', () => {
  const { window, $ } = openApp();
  const after = (a, b) => Boolean(a.compareDocumentPosition(b) & window.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.ok(after($('inputArea'), $('lorasArea')));
  assert.ok(after($('lorasArea'), $('paramsArea')));
  assert.equal($('lorasArea').parentElement, $('inputArea').parentElement, 'same (left) column');
  assert.equal($('lorasArea').value, '');
  assert.equal($('copyLorasBtn').closest('.pane-head').querySelector('label').textContent, 'LoRAs');
});

test('Format fills the LoRAs box, whatever the Delete LoRAs setting, without duplicates', () => {
  const { $, click } = openApp();
  const expected = '<lora:a:0.8>\n<lora:b:1>\n<lyco:c:2>\n<lora:a:1>';   // same tag once, other weight kept
  $('inputArea').value = 'fox, <lora:a:0.8>, <lora:b:1>, snow <lora:a:0.8> <lyco:c:2>, <lora:a:1>';

  click('formatBtn');                                    // Delete LoRAs ticked
  assert.equal($('lorasArea').value, expected);
  assert.ok(!$('outputArea').value.includes('<lora'), 'tags removed from the output');

  $('deleteLorasBox').checked = false;
  click('formatBtn');                                    // Delete LoRAs unticked
  assert.equal($('lorasArea').value, expected);
  assert.ok($('outputArea').value.includes('<lora:b:1>'), 'tags kept in the output');

  $('inputArea').value = 'no tags here';
  click('formatBtn');
  assert.equal($('lorasArea').value, '', 'the box follows the latest input');
});

test('the LoRAs Copy button copies the box', async () => {
  const { $, click, clipboard } = openApp();
  $('inputArea').value = 'fox <lora:a:0.8> <lora:b:1>';
  click('formatBtn');
  click('copyLorasBtn');
  await sleep(20);
  assert.equal(clipboard.text, '<lora:a:0.8>\n<lora:b:1>');
  assert.equal($('status').textContent, 'LoRAs copied!');
});
