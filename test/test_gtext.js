// Page 2 is a list of things the firm may actually go and do, so its wording
// is the approved copy from the spreadsheet and nothing else. This pins that
// the rendered PDF contains that text VERBATIM -- not paraphrased, not
// shortened, not regenerated -- and that a check with no approved row is
// passed over rather than filled in with language the tool wrote itself.
//
// Read the "Last UpdatedApproved 62426" tab specifically. The workbook's second
// tab is the pre-social-update draft and its rows differ. The older workbook,
// SA_Digital_Audit_Questions.xlsx, is kept for history: it words 20 of the 40
// questions differently ("GMB" where the app says "GBP") and carries nine fewer
// rows, so it is no longer what approved copy is checked against.
const path=require('path'), fs=require('fs'), cp=require('child_process');
let failures=0;
const check=(l,c,d)=>{console.log((c?'  PASS  ':'  FAIL  ')+l+(d?'   → '+d:'')); if(!c) failures++;};

const SHEET = path.join(__dirname,'..','reference','SA_Digital_Audit_Questions_6-24-26.xlsx');
const TAB   = 'Last UpdatedApproved 62426';
const src = fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');

(async()=>{
  console.log('\nA. the approved copy is present and complete');
  const { chromium } = require('playwright');
  const b = await chromium.launch({executablePath:require('../chromium-path.js')()});
  const page = await b.newPage();
  await page.goto('file://' + path.resolve(__dirname,'..','index.html'));
  const g = await page.evaluate(()=>({ gtext: GTEXT, draft: GTEXT_DRAFT, missing: GTEXT_MISSING,
    ids: CHECKS.map(c=>c.id), n: TOP_N, word: TOP_N_WORD }));
  check('31 checks carry approved copy', Object.keys(g.gtext).length===31,
        String(Object.keys(g.gtext).length));
  check('9 carry draft copy', Object.keys(g.draft).length===9, String(Object.keys(g.draft).length));
  check('nothing is left with neither', g.missing.length===0, String(g.missing.length));
  check('every check is accounted for',
        Object.keys(g.gtext).length + Object.keys(g.draft).length === g.ids.length,
        Object.keys(g.gtext).length+'+'+Object.keys(g.draft).length+' vs '+g.ids.length);
  // The boundary is the point: approved and draft never overlap, so it is
  // always unambiguous which wording a recommendation came from.
  check('no check is in both', !Object.keys(g.draft).some(id=>g.gtext[id]),
        Object.keys(g.draft).filter(id=>g.gtext[id]).join(','));
  check('drafts name no vendor or service',
        !Object.values(g.draft).some(v=>/MarketingCentral|Growth360|Smarsh|hire an?|agency|consultant/i.test(v.text)));
  check('no id is both mapped and missing',
        !g.missing.some(id => g.gtext[id]), g.missing.filter(id=>g.gtext[id]).join(','));
  check('every mapped id is a real check',
        Object.keys(g.gtext).every(id => g.ids.includes(id)));
  check('no entry is empty',
        Object.values(g.gtext).every(v => v.title.trim() && v.text.trim()));

  console.log('\nB. it matches the spreadsheet character for character');
  const sheet = JSON.parse(cp.execSync(`python3 -c "
import openpyxl, json
ws = openpyxl.load_workbook('${SHEET}')['${TAB}']
# Rows with no body are scoring rows -- eight of them allocate points and carry
# no copy at all. Keeping them would put eight entries under the key '' in the
# lookup below and let an empty string match something.
out = [{'q': str(r[3]).strip(), 'title': (str(r[5]).strip() if r[5] else ''),
        'text': (str(r[6]).strip() if r[6] else '')}
       for r in ws.iter_rows(min_row=2, values_only=True) if r[3] and r[6]]
print(json.dumps(out, ensure_ascii=False))
"`).toString());
  // Verbatim, or a correction listed in GTEXT_CORRECTIONS with the proof
  // comment that asked for it. The guard is worth more than any one
  // correction, so a correction is not allowed to quietly weaken it: an entry
  // that differs from the sheet and is NOT on that list still fails.
  const DOC = require(path.join(__dirname,'..','assets','report-doc.js'));
  const corr = DOC.GTEXT_CORRECTIONS || {};
  const byText = new Map(sheet.map(r => [r.text, r]));
  let verbatim = 0, drift = [], corrected = [];
  for (const [id, v] of Object.entries(g.gtext)) {
    const row = byText.get(v.text);
    if (row && row.title === v.title) verbatim++;
    else if (row && corr[id] && corr[id].was === row.title) corrected.push(id);
    else drift.push(id);
  }
  check('every entry is verbatim from the sheet or a listed correction',
        drift.length===0, drift.join(','));
  check('and each correction says which proof comment asked for it',
        corrected.every(id => /proof|comment/i.test(corr[id].why || '')),
        corrected.join(','));
  // The sheet still carries the old spelling. Whoever owns it has to make the
  // same change or the next transcription undoes this, and that is a fact
  // worth printing on every run rather than leaving in a commit message.
  if (corrected.length)
    console.log('        note: ' + corrected.length + ' title(s) corrected against the ' +
                'sheet — the sheet itself still needs updating: ' + corrected.join(', '));
  check('and the sheet really has that many usable rows', sheet.length>=31, String(sheet.length));

  console.log('\nC. page 2 prints that copy and nothing invented');
  cp.execSync('node ' + path.join(__dirname,'render_cover.js'), { stdio:'pipe' });
  const out = cp.execSync(`python3 -c "
import pymupdf, json
d = pymupdf.open('${path.join(__dirname,'cover.pdf')}')
print(json.dumps({'pages': d.page_count, 'p1': d[0].get_text(), 'p2': d[1].get_text()}, ensure_ascii=False))
"`).toString();
  const r = JSON.parse(out);
  check('still five pages', r.pages===5, String(r.pages));

  // Compare with ALL whitespace removed. pdfmake hyphenates across line breaks
  // ("pre-scheduled" wraps as "pre- scheduled") and the extractor keeps that
  // space, so collapsing runs is not enough -- but stripping whitespace still
  // catches any actual change of wording.
  const strip = t => t.replace(/\s+/g,'');
  const flat = strip(r.p2);
  // Matched on the BODY: two different rows share the title "Match Your
  // Profile to Your Brand", so counting titles over-counts.
  // Both sources count: page 2 prints approved copy where it exists and a draft
  // where it does not, and either way the words are not the tool's improvisation.
  const every = Object.assign({}, g.draft, g.gtext);
  const printed = Object.entries(every)
    .filter(([,v]) => flat.includes(strip(v.text)));
  check('page 2 printed TOP_N items, all from a fixed source', printed.length===g.n,
        printed.length+' of '+g.n);
  const fromSheet = printed.filter(([id]) => g.gtext[id]).length;
  console.log('         (' + fromSheet + ' approved, ' + (printed.length-fromSheet) + ' draft)');
  const titlesOk = printed.filter(([,v]) => flat.includes(strip(v.title))).length;
  check('each one carries its approved title', titlesOk===printed.length,
        titlesOk+' of '+printed.length);

  console.log('\nD. the heading promises exactly as many as it prints');
  // The count drove a slice in one place and the word in four strings. A
  // heading offering six things over a list of five is the kind of error
  // nobody catches until a client does.
  check('heading says "'+g.word+'"', flat.toLowerCase().includes(strip('Do these '+g.word+' things first').toLowerCase()),
        r.p2.split('\n')[0]);
  // Conditional, because the band is not always printed. This fixture scores
  // into the top grade and projects into it too, and grade mode prints no band
  // for a firm with nowhere above it to move. When there IS one, its count word
  // must still match the heading -- that is the error this check exists for.
  const hasBand = flat.includes(strip('Completing'));
  if (hasBand)
    check('projection band agrees with the heading count',
          flat.toLowerCase().includes(strip('Completing all '+g.word).toLowerCase()));
  else {
    // Read the grade off the cover rather than recomputing it: the only
    // acceptable reason for no band is that the firm is already at A.
    const grade = (r.p1.match(/OVERALL DIGITAL GRADE\s*\n\s*.*\n\s*([A-D])\b/) || [])[1];
    check('no band printed, and only because the firm is already at the top grade',
          grade === 'A', 'cover grade: ' + grade);
  }
  check('word matches the number', ['zero','one','two','three','four','five','six','seven','eight','nine','ten'][g.n]===g.word,
        g.n+' vs '+g.word);

  console.log('\nE. the sheet always wins over a draft');
  const wins = await page.evaluate(()=>{
    // Simulate an approved row arriving for a check that currently has a draft.
    //
    // Whichever check still has a draft, not a named one. This was pinned to
    // c-hli until the 6/24/26 sheet gave c-hli approved copy -- at which point
    // the test crashed on a null rather than reporting anything, because the
    // id it probed was no longer in either place. The whole point of the
    // fixture is a check that has a draft TODAY, so ask for one.
    const id=Object.keys(GTEXT_DRAFT)[0], before=gtextFor(id).title;
    GTEXT[id]={title:'APPROVED TITLE', text:'Approved text from the sheet.'};
    const after=gtextFor(id);
    delete GTEXT[id];
    return { id, before, afterTitle:after.title, afterText:after.text,
             backToDraft: gtextFor(id).title };
  });
  check('a draft is used while no row exists', wins.before===g.draft[wins.id].title,
        wins.id+': '+wins.before);
  check('an approved row supersedes it', wins.afterTitle==='APPROVED TITLE', wins.afterTitle);
  check('and its text too', wins.afterText==='Approved text from the sheet.');
  check('removing the row falls back to the draft', wins.backToDraft===g.draft[wins.id].title);

  console.log('\nF. a check with copy from neither source never reaches page 2');
  const labels = await page.evaluate(ids =>
    ids.map(id => (CHECKS.find(c=>c.id===id)||{}).label).filter(Boolean), g.missing);
  const leaked = labels.filter(l => flat.includes(strip(l)));
  check('none of the nine appear', leaked.length===0, leaked.join(', '));
  check('the code has no fallback that writes copy', !/why:\s*c\.action/.test(src));

  console.log('\nG. the source sheet is kept with the code');
  check('spreadsheet committed alongside', fs.existsSync(SHEET));

  console.log('\nH. the sheet\'s own line breaks do not reach the page');
  // The cells were transcribed with the hard line breaks the spreadsheet
  // column happened to wrap at, and four approved rows still carried one
  // mid-sentence. pdfmake honours a \\n, so page 2 printed "...if that image
  // is more than 500 KB it is" and broke the line there, leaving 105pt of
  // white space beside it -- measured, on the page the firm acts on.
  //
  // The constants keep the breaks: GTEXT is what was transcribed, and a
  // re-transcription must not silently differ. gtextFor cleans them on the way
  // out, which is the only path to a report.
  const RD = require(path.join(__dirname,'..','assets','report-doc.js'));
  const RAW = Object.assign({}, RD.GTEXT_DRAFT, RD.GTEXT);
  const dirty = Object.keys(RAW).filter(id => /\s\s|\n/.test(RAW[id].text + RAW[id].title));
  check('the stored copy is still byte-for-byte the transcription',
        dirty.length > 0, dirty.length + ' row(s) carry the sheet\'s breaks');
  const leaks = Object.keys(RAW).filter(id => {
    const g = RD.gtextFor(id);
    return /\n/.test(g.text + g.title) || /\s\s/.test(g.text + g.title);
  });
  check('but nothing a report can read carries one', leaks.length === 0, leaks.join(', '));
  check('and not a word was dropped doing it',
        Object.keys(RAW).every(id =>
          RD.gtextFor(id).text.split(' ').filter(Boolean).join(' ') ===
          RAW[id].text.split(/\s+/).filter(Boolean).join(' ')));

  await b.close();
  console.log(failures?`\n${failures} FAILURE(S)`:'\nall checks passed');
  process.exit(failures?1:0);
})();
