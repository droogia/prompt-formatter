// Loads the formatting/extraction logic out of the single-file app, so the
// tests exercise exactly what ships in prompt-formatter.html.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const APP_PATH = path.join(__dirname, '..', '..', 'prompt-formatter.html');
const UI_MARKER = '/* =========================================================\n   UI WIRING';

function readHtml() {
  return fs.readFileSync(APP_PATH, 'utf8');
}

// Everything in the <script> block that comes before the UI wiring (no DOM needed).
function loadLogic() {
  const html = readHtml();
  const script = html.slice(html.indexOf('<script>') + '<script>'.length, html.indexOf('</script>'));
  const cut = script.indexOf(UI_MARKER);
  if (cut === -1) throw new Error('UI WIRING marker not found in prompt-formatter.html');
  const logic = script.slice(0, cut);
  const exported = [
    'formatText', 'SETTINGS', 'RULES', 'MOJIBAKE', 'LINE_LIMIT', 'CONTINUATION_INDENT',
    'extractFromImage', 'formatSettings', 'splitParameters',
    'ruleUnwrapLongLines', 'ruleCollapseMultipleDots', 'ruleCollapseMultipleSpaces', 'ruleCollapseMultipleCommas',
    'ruleCollapseMultipleSemicolons', 'ruleClosingQuotes', 'ruleCommaSpace',
    'ruleCollapseBlanks', 'collectLoras',
    'ruleColon2Dot', 'ruleFixCommonMojibake', 'ruleStripMarkdownBoldLabel',
    'ruleStripMarkdownEmphasis', 'ruleSemicolonNewline', 'ruleFullStopNewline',
    'ruleStripLeadingComma', 'ruleCapitalizeAfterNewline', 'ruleEndRowWithFullStop',
    'ruleBreakLongLines',
  ];
  return new Function(logic + '\nreturn { ' + exported.join(', ') + ' };')();
}

module.exports = { readHtml, loadLogic, APP_PATH };
