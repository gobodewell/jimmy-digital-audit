// Builds reference/audit-copy.json: the app's 40 checks, each carrying the
// Action Title and Action Items approved for it in the spreadsheet.
//
//   node tools/sheet-to-copy.js [--check]
//
// This is the answer to "can we pull the xls data into the app". It runs at
// build time, not in the browser: the parser is larger than the file it reads,
// a fetch that fails at runtime would print a report with no recommendations at
// all, and a generated file arrives as a reviewable diff instead of changing
// what clients see with nothing in git to show it.
//
// What it will NOT do is guess. The sheet and the app word 20 of their 40
// questions differently ("GMB" vs "GBP", "ChatGPT" vs "AI", "500KB" vs
// "500 KB"), so the join is read from reference/copy-map.json, which was
// checked by hand. An automatic best-match over the same data paired the schema
// markup check with a row reading "Linkedin" -- confidently, and wrongly.
//
// --check exits non-zero if the generated file is out of date, for CI.
const fs = require('fs'), path = require('path'), cp = require('child_process');

const ROOT  = path.resolve(__dirname, '..');
const MAPF  = path.join(ROOT, 'reference', 'copy-map.json');
const OUT   = path.join(ROOT, 'reference', 'audit-copy.json');
const SHEET = path.join(ROOT, 'reference', 'audit-sheet.json');
const CHECK = process.argv.includes('--check');

const norm = s => String(s == null ? '' : s).toLowerCase()
  .replace(/[‘’]/g, "'").replace(/[^a-z0-9]+/g, ' ').trim();

(async () => {
  const cfg = JSON.parse(fs.readFileSync(MAPF, 'utf8'));
  const sheetPath = path.join(ROOT, cfg.source.replace(/^reference\//, 'reference/'));
  if (!fs.existsSync(sheetPath)) throw new Error('sheet not found: ' + sheetPath);

  const rows = JSON.parse(cp.execSync(
    'python3 -I ' + JSON.stringify(path.join(__dirname, 'sheet-copy.py')) + ' ' +
    JSON.stringify(sheetPath) + ' ' + JSON.stringify(cfg.tab), { maxBuffer: 1 << 24 }).toString());

  // The app is the authority for the question wording, so read it from the app
  // rather than keeping a second copy here that could drift.
  const { chromium } = require('playwright');
  const b = await chromium.launch({ executablePath: require('../chromium-path.js')() });
  const page = await b.newPage();
  await page.goto('file://' + path.join(ROOT, 'index.html'));
  const app = await page.evaluate(() => ({
    checks: CHECKS.map(c => ({ id: c.id, q: c.q, pts: c.pts, cat: c.cat, grp: c.grp, aeo: !!c.aeo })),
    draft: GTEXT_DRAFT
  }));
  await b.close();

  const byQ = new Map();
  for (const r of rows) {
    const k = norm(r.question);
    if (byQ.has(k)) throw new Error('two sheet rows ask the same question: rows ' +
      byQ.get(k).row + ' and ' + r.row + ' — ' + JSON.stringify(r.question));
    byQ.set(k, r);
  }

  const claimed = new Map();
  const out = [], problems = [];
  for (const c of app.checks) {
    const m = cfg.map[c.id];
    let r = null;
    if (m) {
      r = byQ.get(norm(m.sheet_question)) || null;
      // Fail, never fall back to a near match: a wrong row is approved copy
      // printed under the wrong question, which no test downstream would catch.
      if (!r) problems.push(c.id + ': copy-map points at ' + JSON.stringify(m.sheet_question) +
        ', which no row in ' + cfg.tab + ' asks any more');
      else {
        if (r.row !== m.row) problems.push(c.id + ': matched row ' + r.row +
          ' but copy-map recorded row ' + m.row + ' — rows moved, re-check the mapping');
        if (claimed.has(r.row)) problems.push('rows claimed twice: ' + claimed.get(r.row) +
          ' and ' + c.id + ' both map to row ' + r.row);
        claimed.set(r.row, c.id);
      }
    }
    const d = app.draft[c.id];
    const fromSheet = !!(r && r.action_items);
    out.push({
      check_id: c.id,
      question: c.q,                         // the app's wording, as-is
      action_title: fromSheet ? r.action_title : (d ? d.title : null),
      action_items: fromSheet ? r.action_items : (d ? d.text : null),
      copy_source: fromSheet ? 'sheet' : (d ? 'draft' : 'none'),
      category: c.cat, group: c.grp, aeo: c.aeo,
      sheet_row: r ? r.row : null,
      // Kept so the tab can show where the two sides word a question
      // differently, which is how the GMB/GBP drift stayed invisible for months.
      sheet_question: r ? r.question : null,
      sheet_category: r ? r.category : null,
      sheet_section: r ? r.section : null,
      sheet_aeo: r ? r.aeo_relevant : null,
      character_limit: r ? r.character_limit : null,
      body_length: r ? r.body_length : null,
      // REFERENCE ONLY. The sheet re-allocates the same 300 points very
      // differently from the app (31 of 36 disagree: navigation 8 -> 25,
      // LinkedIn 20 -> 5). Adopting it would re-grade every audit ever issued,
      // so it is stored beside the score the app actually uses and wired to
      // nothing. Scoring lives in CHECKS.
      sheet_allocated_points: r ? r.allocated_points : null,
      app_points: c.pts
    });
  }

  for (const r of rows) if (!claimed.has(r.row) && r.action_items)
    problems.push('row ' + r.row + ' has approved copy no check uses: ' + JSON.stringify(r.question));

  const known = new Set((cfg.rows_with_no_check || []).filter(r => r.has_copy).map(r => 'row ' + r.row));
  const real = problems.filter(p => !known.has(p.split(' has approved')[0]));
  if (real.length) {
    console.error('\n' + real.length + ' problem(s) — nothing written:\n');
    real.forEach(p => console.error('  ' + p));
    process.exit(1);
  }

  const payload = {
    generated_from: cfg.source, tab: cfg.tab,
    note: 'Generated by tools/sheet-to-copy.js. Do not hand-edit — edit the sheet and re-run.',
    checks: out
  };
  const text = JSON.stringify(payload, null, 2) + '\n';

  // The spreadsheet itself: every row, every column, as typed.
  //
  // Kept separate from audit-copy.json on purpose. That file is the app's 40
  // CHECKS with copy attached, which is a projection -- four sheet rows map to
  // no check ("Pass the business listing review?", which has approved copy,
  // plus two Semrush thresholds and a bare "Linkedin"), and two columns
  // (weight, differential) belong to the sheet and to nothing in the app. A
  // projection stored as if it were the source loses exactly those, silently.
  const sheetPayload = {
    generated_from: cfg.source, tab: cfg.tab,
    note: 'A faithful mirror of the tab: every row and column as typed. ' +
          'Generated by tools/sheet-to-copy.js — edit the sheet and re-run.',
    rows: rows.map(r => Object.assign({}, r, {
      // Which app check this row drives, where it drives one. Null is a real
      // answer here and is left visible rather than filled in.
      check_id: claimed.get(r.row) || null
    }))
  };
  const sheetText = JSON.stringify(sheetPayload, null, 2) + '\n';
  if (CHECK) {
    const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    const curSheet = fs.existsSync(SHEET) ? fs.readFileSync(SHEET, 'utf8') : '';
    if (cur !== text || curSheet !== sheetText) {
      console.error('reference/audit-copy.json or audit-sheet.json is out of date — run: node tools/sheet-to-copy.js');
      process.exit(1);
    }
    console.log('audit-copy.json and audit-sheet.json are up to date'); return;
  }
  fs.writeFileSync(OUT, text);
  fs.writeFileSync(SHEET, sheetText);
  console.log('wrote ' + path.relative(ROOT, SHEET) + ' — ' + rows.length +
              ' sheet rows, ' + rows.filter(r => !claimed.get(r.row)).length + ' mapped to no check');
  const n = out.filter(c => c.copy_source === 'sheet').length;
  console.log('wrote ' + path.relative(ROOT, OUT));
  console.log('  ' + out.length + ' checks: ' + n + ' with approved copy from the sheet, ' +
              out.filter(c => c.copy_source === 'draft').length + ' still on draft, ' +
              out.filter(c => c.copy_source === 'none').length + ' with none');
})();
