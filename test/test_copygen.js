// The spreadsheet supplies COPY. It must not supply scoring.
//
// The 6/24/26 workbook carries an "Allocated Points" column that distributes
// the same 300-point budget very differently from CHECKS -- 31 of the 36 mapped
// rows disagree, and not by rounding: navigation 8 -> 25, LinkedIn 20 -> 5,
// site speed 15 -> 5, mobile 14 -> 5. Adopting it would re-grade every audit
// the tool has ever issued, including the ones already sent to clients.
//
// So the allocation is carried in reference/audit-copy.json for reference and
// wired to nothing, and the live allocation is PINNED below. Changing what the
// audit scores is a decision someone makes on purpose; this test is the thing
// that makes it impossible to do by accident while importing copy.
const path=require('path'), fs=require('fs'), cp=require('child_process');
let failures=0;
const check=(l,c,d)=>{console.log((c?'  PASS  ':'  FAIL  ')+l+(d?'   → '+d:'')); if(!c) failures++;};
const ROOT=path.join(__dirname,'..');

// The allocation as it stands. If you are here because this failed, the
// question is not "what number do I paste in" -- it is whether every grade
// already issued should change.
const PINNED={"c-gbp-f":12,"c-gbp-d":8,"c-gbp-r":8,"c-gbp-v":6,"c-gbp-l":3,"c-gbp-p":3,
"c-idx":10,"c-cgpt":9,"c-sm":8,"c-meta":8,"c-aicite":7,"c-da5":7,"c-ga":4,"c-rcta":4,
"c-awd":3,"c-spd":15,"c-mob":14,"c-szp":11,"c-https":10,"c-img":10,"c-sch":8,"c-faq":7,
"c-nav":8,"c-cta":5,"c-res":4,"c-pho":4,"c-lnk":2,"c-hdl":2,"c-hli":20,"c-hfb":12,
"c-hig":5,"c-hyt":4,"c-pst":14,"c-bhd":10,"c-sum":8,"c-cni":8,"c-url":6,"c-lgp":5,
"c-sln":5,"c-tag":3};

(async()=>{
  const copy=JSON.parse(fs.readFileSync(path.join(ROOT,'reference','audit-copy.json'),'utf8'));
  const map=JSON.parse(fs.readFileSync(path.join(ROOT,'reference','copy-map.json'),'utf8'));
  const { chromium }=require('playwright');
  const b=await chromium.launch({executablePath:require('../chromium-path.js')()});
  const page=await b.newPage();
  await page.goto('file://'+path.join(ROOT,'index.html'));
  const app=await page.evaluate(()=>({
    checks:CHECKS.map(c=>({id:c.id,q:c.q,pts:c.pts})),
    gtext:Object.keys(GTEXT), draft:Object.keys(GTEXT_DRAFT) }));
  await b.close();

  console.log('\nA. scoring is untouched');
  const live=Object.fromEntries(app.checks.map(c=>[c.id,c.pts]));
  const moved=Object.keys(PINNED).filter(id=>live[id]!==PINNED[id]);
  check('every check still scores what it scored', moved.length===0,
        moved.map(id=>id+' '+PINNED[id]+'->'+live[id]).join(', '));
  check('no check gained or lost', Object.keys(live).length===Object.keys(PINNED).length,
        Object.keys(live).length+' vs '+Object.keys(PINNED).length);
  check('and they still total 300',
        Object.values(live).reduce((a,n)=>a+n,0)===300,
        String(Object.values(live).reduce((a,n)=>a+n,0)));
  // Without this the test above could pass simply because the two happened to
  // agree, and would guard nothing.
  const differs=copy.checks.filter(c=>c.sheet_allocated_points!=null &&
                                      Number(c.sheet_allocated_points)!==c.app_points);
  check('the sheet really does disagree, so the pin is guarding something',
        differs.length>=25, differs.length+' of 36 mapped rows differ');
  // The allocation IS read in the browser -- the Copy tab shows it and the CSV
  // exports it, labelled as reference only, which is the point of carrying it.
  // So "never referenced" is the wrong invariant; it failed the moment the tab
  // was built, and loosening it to nothing would have been the easy mistake.
  // What must hold is narrower: only the copy library may touch it, and the
  // function that computes scores must not know it exists.
  const html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
  const at=html.indexOf('── Action Items: the approved copy library');
  const hits=[...html.matchAll(/sheet_allocated_points/g)].map(m=>m.index);
  check('the copy library is where it lives', at>0 && hits.length>0,
        at>0?hits.length+' reference(s)':'marker not found');
  const stray=hits.filter(i=>i<at);
  check('nothing above it touches the allocation', stray.length===0,
        stray.length+' reference(s) before the copy library');
  const recalcSrc=(html.match(/function recalc\(\)[\s\S]*?\n\}/)||[''])[0];
  check('and recalc(), which computes the scores, has never heard of it',
        recalcSrc.length>0 && !/sheet_allocated_points/.test(recalcSrc),
        recalcSrc.length?'recalc() found, '+recalcSrc.length+' chars':'could not find recalc()');

  console.log('\nB. the generated files are in sync with the sheet');
  const ran=(c)=>{ try { cp.execSync('node '+path.join(ROOT,'tools',c)+' --check',{stdio:'pipe'}); return true; }
                   catch(e){ return false; } };
  const okCopy=ran('sheet-to-copy.js'), okG=ran('sheet-to-gtext.js');
  check('reference/audit-copy.json matches the spreadsheet', okCopy,
        okCopy?'':'stale — run: node tools/sheet-to-copy.js');
  check('GTEXT matches reference/audit-copy.json', okG,
        okG?'':'stale — run: node tools/sheet-to-gtext.js');

  console.log('\nC. every check is accounted for, questions included');
  check('audit-copy covers all 40 checks', copy.checks.length===app.checks.length,
        copy.checks.length+' vs '+app.checks.length);
  const qbad=copy.checks.filter(c=>{ const a=app.checks.find(x=>x.id===c.check_id); return !a||a.q!==c.question; });
  // The app's wording is the authority -- the sheet words 20 of the 40
  // differently and must not quietly become the question a client is graded on.
  check('each carries the APP question verbatim, not the sheet\'s', qbad.length===0,
        qbad.map(c=>c.check_id).join(', '));
  const srcOk=copy.checks.every(c=>['sheet','draft','none'].includes(c.copy_source));
  check('each says where its copy came from', srcOk);
  check('copy_source agrees with GTEXT', copy.checks.filter(c=>c.copy_source==='sheet')
        .every(c=>app.gtext.includes(c.check_id)));
  check('and draft entries agree with GTEXT_DRAFT', copy.checks.filter(c=>c.copy_source==='draft')
        .every(c=>app.draft.includes(c.check_id)));
  check('nothing is left with no copy at all',
        copy.checks.filter(c=>c.copy_source==='none').length===0);

  console.log('\nD. the spreadsheet is stored as the spreadsheet, not as a projection');
  // audit-copy.json is the app's 40 CHECKS. Keying the stored data on check id
  // dropped the four sheet rows that drive no check -- one of them carrying
  // approved copy -- and the weight and differential columns along with them.
  // The sheet gets its own artefact; these hold it to the sheet.
  const sheetDoc=JSON.parse(fs.readFileSync(path.join(ROOT,'reference','audit-sheet.json'),'utf8'));
  check('every sheet row is stored', sheetDoc.rows.length===40, String(sheetDoc.rows.length));
  const unmapped=sheetDoc.rows.filter(r=>!r.check_id).map(r=>r.row);
  check('including the four no check claims', unmapped.join(',')==='13,14,15,27', unmapped.join(','));
  check('and row 13 keeps the approved copy nothing prints',
        !!(sheetDoc.rows.find(r=>r.row===13)||{}).action_items);
  // The two columns that belong to the sheet and to nothing in the app.
  check('the weight column survived',
        sheetDoc.rows.some(r=>r.weight), 'rows with a weight: '+sheetDoc.rows.filter(r=>r.weight).length);
  check('the differential column survived',
        sheetDoc.rows.filter(r=>r.differential!=null).length>0,
        'rows with a differential: '+sheetDoc.rows.filter(r=>r.differential!=null).length);
  // The two files must agree about every row they share, or the tab's two
  // views show different words for the same check.
  const bySheetRow=new Map(sheetDoc.rows.map(r=>[r.row,r]));
  const disagree=copy.checks.filter(c=>c.sheet_row && c.copy_source==='sheet')
    .filter(c=>{ const r=bySheetRow.get(c.sheet_row);
                 return !r || r.action_items!==c.action_items || r.action_title!==c.action_title; });
  check('the two files agree on every row they share', disagree.length===0,
        disagree.map(c=>c.check_id).join(', '));
  check('and name the same workbook',
        sheetDoc.generated_from===copy.generated_from && sheetDoc.tab===copy.tab);

  console.log('\nE. the gaps are declared, not discovered later');
  check('copy-map records the rows no check uses', (map.rows_with_no_check||[]).length===4,
        String((map.rows_with_no_check||[]).length));
  check('copy-map records the checks with no row', (map.checks_with_no_row||[]).length===4,
        String((map.checks_with_no_row||[]).length));
  const noRow=new Set((map.checks_with_no_row||[]).map(c=>c.check));
  check('and those checks really have no sheet row',
        copy.checks.filter(c=>noRow.has(c.check_id)).every(c=>c.sheet_row===null),
        [...noRow].join(', '));
  check('every other check does have one',
        copy.checks.filter(c=>!noRow.has(c.check_id)).every(c=>c.sheet_row!==null));

  console.log(failures?`\n${failures} FAILURE(S)`:'\nall checks passed');
  process.exit(failures?1:0);
})();
