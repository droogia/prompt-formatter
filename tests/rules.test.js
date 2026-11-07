'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadLogic } = require('./helpers/load-app');

const app = loadLogic();
const format = (text, { deleteLoras = true } = {}) => {
  app.SETTINGS.deleteLoras = deleteLoras;
  return app.formatText(text);
};

test('rules are registered in a consistent order', () => {
  assert.equal(app.RULES.length, 19);
  assert.equal(app.RULES[0].name, 'ruleDeleteLoras');
  assert.equal(app.RULES.at(-1).name, 'ruleBreakLongLines');
  assert.equal(new Set(app.RULES).size, app.RULES.length, 'a rule is registered twice');
});

test('collapse repeated punctuation and spaces', () => {
  assert.equal(app.ruleCollapseMultipleDots('cellar..cellar.... end'), 'cellar.cellar. end');
  assert.equal(app.ruleCollapseMultipleSpaces('a   b  c'), 'a b c');
  assert.equal(app.ruleCollapseMultipleCommas('a,, b'), 'a, b');
  assert.equal(app.ruleCollapseMultipleCommas('a, , b'), 'a, b');
  assert.equal(app.ruleCollapseMultipleSemicolons('a;; b'), 'a; b');
});

test('space after a comma, only if missing', () => {
  assert.equal(app.ruleCommaSpace('a,b, c,\nd'), 'a, b, c,\nd');
});

test('semicolon ends the line, without blank lines', () => {
  assert.equal(app.ruleSemicolonNewline('one; two;\nthree;'), 'one;\ntwo;\nthree;\n');
});

test('full stop starts a new line, decimals are left alone', () => {
  // the space after "One." is trimmed later, by ruleCapitalizeAfterNewline
  assert.equal(app.ruleFullStopNewline('One. Two.\nThree 1.5 four.'), 'One.\n Two.\nThree 1.5 four.\n');
  // input that already ends with a full stop keeps a trailing newline
  assert.equal(format('One. Two.\nThree 1.5 four.'), 'One.\nTwo.\nThree 1.5 four.\n');
});

test('colons become full stops, except before a digit', () => {
  assert.equal(app.ruleColon2Dot('Note: (word:1.2) at 10:30'), 'Note. (word:1.2) at 10:30');
});

test('comma before a closing quote moves outside the quote', () => {
  assert.equal(app.ruleNoCommaBeforeQuote('"MY TEXT, HERE,"'), '"MY TEXT, HERE",');
});

test('markdown: bold label, bold, italic, bullets, headers, backticks', () => {
  assert.equal(app.ruleStripMarkdownBoldLabel('* **Foo Bar**: text'), '\nFoo Bar.\ntext');
  assert.equal(app.ruleStripMarkdownEmphasis('**Subject**'), 'Subject');
  assert.equal(app.ruleStripMarkdownEmphasis('*Subject*'), 'Subject');
  assert.equal(app.ruleStripMarkdownEmphasis('* item\n- item\n# Header'), 'item\nitem\nHeader');
  assert.equal(app.ruleStripMarkdownEmphasis('use `code` here'), 'use code here');
});

test('mojibake table: the double-encoded apostrophe is repaired', () => {
  assert.equal(app.ruleFixCommonMojibake('itâ\u0080\u0099s'), "it's");
  assert.equal(app.ruleFixCommonMojibake('château'), 'château', 'a lone a-circumflex must survive');
  for (const [bad, good] of app.MOJIBAKE) {
    assert.equal(app.ruleFixCommonMojibake('x' + bad + 'y'), 'x' + good + 'y');
  }
});

test('stray comma at the start of a line is dropped', () => {
  assert.equal(app.ruleStripLeadingComma('One.\n, two'), 'One.\ntwo');
});

test('every line is capitalized and ends with a full stop (no double punctuation)', () => {
  assert.equal(app.ruleCapitalizeAfterNewline('one\n  two'), 'One\nTwo');
  assert.equal(app.ruleEndRowWithFullStop('one,\ntwo;\nthree.\n\nfour'), 'one.\ntwo.\nthree.\n\nfour.');
});

test('pipeline: LoRA tags are deleted when the option is on', () => {
  assert.equal(format('a red fox, <lora:snofs_krea:1>, dawn light'), 'A red fox, dawn light.');
  assert.equal(format('cat, <LoRA:y:0.5>, forest'), 'Cat, forest.');
});

test('pipeline: LoRA tags survive intact when the option is off', () => {
  assert.equal(
    format('a red fox, <lora:snofs_krea:1>, dawn light', { deleteLoras: false }),
    'A red fox, <lora:snofs_krea:1>, dawn light.',
  );
  assert.equal(format('<lora:a:0.8>, dog. <lyco:b:1> cat', { deleteLoras: false }), '<lora:a:0.8>, dog.\n<lyco:b:1> cat.');
});

test('pipeline: other angle brackets are never treated as LoRA tags', () => {
  assert.equal(format('a < b and c > d'), 'A < b and c > d.');
});

test('pipeline: markdown label, colon, weights and decimals', () => {
  assert.equal(format('* **Foo Bar**: some text here'), '\nFoo Bar.\nSome text here.');
  assert.equal(format('Note: a (masterpiece:1.2) girl at 10:30, 3.5 meters'), 'Note.\nA (masterpiece:1.2) girl at 10:30, 3.5 meters.');
});

test('pipeline: semicolons act as full stops', () => {
  assert.equal(format('one; two;\nthree;; four'), 'One.\nTwo.\nThree.\nFour.');
});

test('long lines are broken only after a comma, 4-space indent, case unchanged', () => {
  const words = Array.from({ length: 60 }, (_, i) => 'word' + i);
  const out = format(words.join(', '));
  const lines = out.split('\n');
  assert.ok(lines.length > 1);
  for (const line of lines) assert.ok(line.length <= app.LINE_LIMIT, 'line too long: ' + line.length);
  for (const line of lines.slice(1)) assert.match(line, /^ {4}[a-z]/);
  for (const line of lines.slice(0, -1)) assert.ok(line.endsWith(','), 'a break did not follow a comma');
  assert.equal(out.replace(/\n {4}/g, ' ').toLowerCase(), words.join(', ').toLowerCase() + '.');
});

test('long lines without a usable comma are left alone', () => {
  const out = format('x'.repeat(200));
  assert.equal(out, 'X' + 'x'.repeat(199) + '.');
});

test('a kept LoRA tag is not split when a long line is wrapped', () => {
  const words = Array.from({ length: 30 }, (_, i) => 'word' + i);
  const tail = Array.from({ length: 10 }, (_, i) => 'tail' + i);
  const out = format(words.join(', ') + ', <lora:longname_krea:0.75>, ' + tail.join(', '), { deleteLoras: false });
  assert.ok(out.includes('<lora:longname_krea:0.75>'));
});
