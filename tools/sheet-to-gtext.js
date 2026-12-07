// Rewrites the GTEXT literal in assets/report-doc.js from reference/audit-copy.json.
//
//   node tools/sheet-to-copy.js        # sheet  -> reference/audit-copy.json
//   node tools/sheet-to-gtext.js       # that   -> assets/report-doc.js
//   node tools/sheet-to-gtext.js --check
//
// Two steps rather than one so the mapping is reviewable on its own before any
// approved copy moves. GTEXT stays a literal in the source -- not a fetch at
// runtime -- so a report never depends on a file download to have words in it,
// and a copy change arrives as a diff a person can read before a client does.
//
// Only checks whose copy came from the sheet are written here. Draft copy stays
// hand-owned in GTEXT_DRAFT, and this refuses to run if an id is in both: which
// source a recommendation came from has to stay unambiguous.
const fs = require('fs'), path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DOCF = path.join(ROOT, 'assets', 'report-doc.js');
const CHECK = process.argv.includes('--check');

// The file's own formatting, reproduced so regenerating untouched entries is a
// no-op in the diff: key padded so `{` lands in column 15, continuation at 15.
const BRACE_COL = 15;
const entry = (id, v) => {
  const key = JSON.stringify(id) + ':';
  const pad = ' '.repeat(Math.max(1, BRACE_COL - 3 - key.length));
  return '  ' + key + pad + '{ title: ' + JSON.stringify(v.action_title) + ',\n' +
         ' '.repeat(BRACE_COL) + 'text: ' + JSON.stringify(v.action_items) + ' },';
};

const copy = JSON.parse(fs.readFileSync(path.join(ROOT, 'reference', 'audit-copy.json'), 'utf8'));
const fromSheet = copy.checks.filter(c => c.copy_source === 'sheet');
if (!fromSheet.length) { console.error('audit-copy.json carries no sheet copy — refusing'); process.exit(1); }

const src = fs.readFileSync(DOCF, 'utf8');
const open = src.indexOf('const GTEXT = {');
if (open < 0) { console.error('could not find `const GTEXT = {` in assets/report-doc.js'); process.exit(1); }
const close = src.indexOf('\n};', open);
if (close < 0) { console.error('could not find the end of the GTEXT literal'); process.exit(1); }

// An id in both blocks would make gtextFor's precedence the only thing deciding
// which words a client reads. Name them and stop.
const draftBlock = src.slice(src.indexOf('const GTEXT_DRAFT = {'));
const both = fromSheet.map(c => c.check_id)
  .filter(id => draftBlock.slice(0, draftBlock.indexOf('\n};')).includes(JSON.stringify(id) + ':'));
if (both.length) {
  console.error('\nthese now have approved copy but are still in GTEXT_DRAFT:\n');
  both.forEach(id => console.error('  ' + id));
  console.error('\nRemove them from GTEXT_DRAFT and re-run. Nothing was written.');
  process.exit(1);
}

const block = 'const GTEXT = {\n' + fromSheet.map(c => entry(c.check_id, c)).join('\n') + '\n};';
const out = src.slice(0, open) + block + src.slice(close + 3);

if (CHECK) {
  if (out !== src) { console.error('assets/report-doc.js GTEXT is out of date — run: node tools/sheet-to-gtext.js'); process.exit(1); }
  console.log('GTEXT is up to date with the sheet (' + fromSheet.length + ' entries)');
  process.exit(0);
}
fs.writeFileSync(DOCF, out);
console.log('rewrote GTEXT in assets/report-doc.js — ' + fromSheet.length + ' approved entries');
