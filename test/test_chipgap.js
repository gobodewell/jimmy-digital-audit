// Nothing prints on top of a chip. On any page.
//
// A chip is a table, and pdfmake draws a table at its cell width PLUS the
// layout padding -- so a chip asked for at 11pt occupies 15. Declaring the
// column as 11 does not clip it; it just means whatever comes next starts
// underneath. Both call sites did exactly that, and the labels stayed legible
// only because a hand-tuned left margin happened to absorb the overflow. The
// legend cleared its chip by 3pt at 7.4pt type, which reads as touching.
//
// This renders the real report and measures every chip on every page against
// the text beside it. Geometry, not a document definition: the defect is in
// what pdfmake DRAWS, which the definition cannot show.
//
// The fixture carries an unmeasured check on purpose -- that is the widest the
// legend ever gets, three chips instead of two, and the case most likely to
// collide.
const path=require('path'), fs=require('fs'), cp=require('child_process'), os=require('os');
let failures=0;
const check=(l,c,d)=>{console.log((c?'  PASS  ':'  FAIL  ')+l+(d?'   → '+d:'')); if(!c) failures++;};
const ROOT=path.join(__dirname,'..');

// Clearance the design asks for. Not "more than zero": a gap that small is a
// collision one font substitution away, which is how this got shipped.
const MIN_GAP = 4;

(async()=>{
  const { chromium }=require('playwright');
  const b=await chromium.launch({executablePath:require('../chromium-path.js')()});
  const page=await (await b.newContext({ignoreHTTPSErrors:true})).newPage();
  const errs=[]; page.on('pageerror',e=>errs.push(e.message));
  await page.goto('file://'+path.join(ROOT,'index.html'));
  const b64=await page.evaluate(async()=>{
    document.getElementById('clientName').value='Totus wealth Managment';
    document.getElementById('clientURL').value='https://totuswm.com';
    AD.url='https://totuswm.com'; AD.name='Totus wealth Managment';
    AD.coverSummary='Your digital presence is on track.';
    document.querySelectorAll('.ci input').forEach((i,n)=>{ i.checked = n%3!==0; });
    // The three-chip legend, and an unknown mark in a checklist row.
    UNK.set('c-ga','the homepage returned a Cloudflare challenge');
    recalc();
    const A=window.REPORT_ASSETS;
    pdfMake.vfs=Object.assign({},pdfMake.vfs||{},A.vfs); pdfMake.fonts=A.fonts;
    const doc=buildReportDoc(assembleReport(),
      {logoWhite:A.logoWhite,logoPurple:A.logoPurple,coverBg:A.cover});
    return await new Promise(r=>pdfMake.createPdf(doc).getBase64(x=>r(x)));
  });
  await b.close();
  check('the page rendered without errors', errs.length===0, errs.join(' | ')||'none');

  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'chip-'));
  const pdf=path.join(dir,'chips.pdf');
  fs.writeFileSync(pdf, Buffer.from(b64,'base64'));

  const out=JSON.parse(cp.execSync(`python3 -I -c "
import pymupdf, json
d = pymupdf.open('${pdf}')
pages = []
for i in range(d.page_count):
    p = d[i]
    words = p.get_text('words')
    # A chip is a small filled rectangle. The big fills -- panels, bars, the
    # cover -- are not chips and are not what text sits beside.
    chips = [dr['rect'] for dr in p.get_drawings()
             if dr.get('fill') and dr['rect'].width < 30 and dr['rect'].height < 30]
    rows = []
    for c in chips:
        mid = (c.y0 + c.y1) / 2
        line = [w for w in words if abs((w[1]+w[3])/2 - mid) < 5 and w[2] > c.x0]
        # A word sitting WHOLLY inside the box is that box's own label -- the
        # grade letter on its purple square, the word AEO in its pill. Text on
        # the box is the design there. What this test is looking for is text
        # that belongs BESIDE a chip and has drifted onto it, which always
        # extends past the box's right edge.
        line = [w for w in line if not (w[0] >= c.x0 - 0.5 and w[2] <= c.x1 + 0.5)]
        if not line: continue
        first = min(line, key=lambda w: w[0])
        rows.append({'chip': [c.x0, c.x1], 'word': first[4],
                     'wx': [first[0], first[2]], 'gap': first[0] - c.x1})
    pages.append({'page': i+1, 'chips': len(chips), 'measured': rows})
print(json.dumps(pages))
"`).toString());
  fs.rmSync(dir,{recursive:true,force:true});

  console.log('\nA. every page was looked at');
  check('the report has pages to check', out.length>0, String(out.length)+' pages');
  const withChips=out.filter(p=>p.measured.length);
  check('and chips were found on the scorecard pages', withChips.length>=3,
        withChips.map(p=>'p'+p.page+':'+p.measured.length).join(' '));

  console.log('\nB. no text is printed on top of a chip');
  const overlaps=[];
  for (const p of out) for (const m of p.measured)
    if (m.gap < 0) overlaps.push('p'+p.page+' '+JSON.stringify(m.word)+' overlaps by '+(-m.gap).toFixed(2)+'pt');
  check('nothing overlaps, on any page', overlaps.length===0, overlaps.slice(0,6).join('; '));

  console.log('\nC. and the gap is a real gap, not a near miss');
  let worst=null;
  for (const p of out) for (const m of p.measured)
    if (!worst || m.gap < worst.gap) worst = Object.assign({page:p.page}, m);
  check('the tightest clearance on any page is at least '+MIN_GAP+'pt',
        worst && worst.gap >= MIN_GAP,
        worst ? worst.gap.toFixed(2)+'pt on page '+worst.page+' before '+JSON.stringify(worst.word) : 'nothing measured');
  console.log('         (tightest: ' + (worst ? worst.gap.toFixed(2)+'pt, page '+worst.page : '—') + ')');

  console.log(failures?`\n${failures} FAILURE(S)`:'\nall checks passed');
  process.exit(failures?1:0);
})();
