'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadLogic } = require('./helpers/load-app');
const img = require('./helpers/images');

const app = loadLogic();

const PROMPT = [
  'Photography in the style of home magazine.',
  'A weird furniture exposition featuring:',
  'An armchair in the shape of an avocado with half cut seed',
  'A table in the shape of a fungus',
].join('\n');
const SETTINGS_LINE = 'Steps: 8, Sampler: Euler, Schedule type: Simple, CFG scale: 1, Seed: 1000000, ' +
  'Size: 3200x2048, Model: krea2_turbo_fp8_scaled, Model hash: eb4dd8c612, Module 1: qwen_image_vae, ' +
  'Module 2: qwen3vl_4b_fp8_scaled, RNG: CPU, Lora hashes: "snofs_krea: 5a4aaa85a7ce", Version: neo-2.31';
const FULL = PROMPT + '\n\n' + SETTINGS_LINE;
const EXPECTED_PARAMS = [
  'Steps: 8', 'Sampler: Euler', 'Schedule type: Simple', 'CFG scale: 1', 'Seed: 1000000',
  'Size: 3200x2048', 'Model: krea2_turbo_fp8_scaled', 'Model hash: eb4dd8c612',
  'Module 1: qwen_image_vae', 'Module 2: qwen3vl_4b_fp8_scaled',
].join('\n');

const expectFull = result => {
  assert.equal(result.prompt, PROMPT);
  assert.equal(result.params, EXPECTED_PARAMS, 'parameters must stop before RNG:');
};

test('parameter block: split at "Steps:", one Key: value per line, stop at "RNG:"', () => {
  const { prompt, settings } = app.splitParameters(FULL);
  assert.equal(prompt, PROMPT);
  assert.ok(settings.startsWith('Steps: 8,'));
  assert.equal(app.formatSettings(settings), EXPECTED_PARAMS);
  assert.equal(app.formatSettings(''), '');
  assert.deepEqual(app.splitParameters('just a prompt'), { prompt: 'just a prompt', settings: '' });
});

test('PNG: tEXt chunk, UTF-8 or Latin-1 bytes', async () => {
  expectFull(await app.extractFromImage(img.makePng({ before: [img.textChunk('parameters', FULL)] })));
  const latin = await app.extractFromImage(img.makePng({
    before: [img.textChunk('parameters', 'café scene, warm light\nSteps: 30, Sampler: DPM++', 'latin1')],
  }));
  assert.equal(latin.prompt, 'café scene, warm light');
  assert.equal(latin.params, 'Steps: 30\nSampler: DPM++');
});

test('PNG: UTF-8 text keeps curly quotes (no mojibake)', async () => {
  const result = await app.extractFromImage(img.makePng({
    before: [img.textChunk('parameters', 'it’s dawn\nSteps: 4, Sampler: Euler')],
  }));
  assert.equal(result.prompt, 'it’s dawn');
});

test('PNG: compressed zTXt, iTXt and iTXt (compressed), and chunks after the image data', async () => {
  expectFull(await app.extractFromImage(img.makePng({ before: [img.ztxtChunk('parameters', FULL)] })));
  expectFull(await app.extractFromImage(img.makePng({ before: [img.itxtChunk('parameters', FULL)] })));
  expectFull(await app.extractFromImage(img.makePng({ before: [img.itxtChunk('parameters', FULL, true)] })));
  expectFull(await app.extractFromImage(img.makePng({ after: [img.textChunk('parameters', FULL)] })));
});

test('PNG: unrelated text chunks are ignored; a missing parameters chunk is reported', async () => {
  expectFull(await app.extractFromImage(img.makePng({
    before: [img.textChunk('Software', 'foo'), img.textChunk('parameters', FULL)],
  })));
  await assert.rejects(
    app.extractFromImage(img.makePng({ before: [img.textChunk('Software', 'foo')] })),
    /No "parameters" metadata found in this PNG/,
  );
});

test('JPEG: Exif UserComment, UTF-16 big-endian (the layout Forge writes)', async () => {
  expectFull(await app.extractFromImage(img.makeJpeg(FULL)));
});

test('JPEG: little-endian Exif, and text whose byte order disagrees with the header', async () => {
  expectFull(await app.extractFromImage(img.makeJpeg(FULL, { order: 'II' })));
  expectFull(await app.extractFromImage(img.makeJpeg(FULL, { order: 'MM', textBigEndian: false })));
});

test('JPEG: ASCII-coded comment and extra JFIF/XMP segments before the Exif one', async () => {
  expectFull(await app.extractFromImage(img.makeJpeg(FULL, { code: 'ASCII', asciiBytes: true })));
  expectFull(await app.extractFromImage(img.makeJpeg(FULL, { before: [img.jfifSegment, img.xmpSegment] })));
});

test('JPEG: non-Latin text and curly quotes survive', async () => {
  const result = await app.extractFromImage(img.makeJpeg('猫と桋田, ’quote’\nSteps: 4, Sampler: Euler, RNG: CPU'));
  assert.equal(result.prompt, '猫と桋田, ’quote’');
  assert.equal(result.params, 'Steps: 4\nSampler: Euler');
});

test('JPEG: no Exif, or a truncated file, is reported', async () => {
  await assert.rejects(
    app.extractFromImage(img.makeJpeg(FULL, { exif: false, before: [img.jfifSegment] })),
    /No parameters metadata found in this JPEG/,
  );
  await assert.rejects(app.extractFromImage(img.makeJpeg(FULL).slice(0, 0x120)), /No parameters metadata found in this JPEG/);
});

test('other files are rejected', async () => {
  await assert.rejects(app.extractFromImage(Uint8Array.from([71, 73, 70, 56, 57]).buffer), /Not a PNG or JPEG file/);
  await assert.rejects(app.extractFromImage(new ArrayBuffer(0)), /Not a PNG or JPEG file/);
});
