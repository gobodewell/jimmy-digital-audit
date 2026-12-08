// The Action Items page: the spreadsheet, and the copy each audit check prints.
//
// Two views, because they are different things and conflating them lost data
// once already. audit_copy is the app's 40 CHECKS with copy attached -- a
// PROJECTION. Four sheet rows drive no check and so were in no table at all,
// one of them carrying approved copy, along with the weight and differential
// columns. Section C is that bug, written down.
//
// The other sharp edge is st(), which pairs tab BUTTONS with panel names BY
// INDEX, so a button added or removed in one place and not the other silently
// shows the wrong panel for every tab after it. Checked first, for every tab.
//
// This lived as a seventh tab on the audit page until it moved to the left nav.
// It is not about the audit in front of you -- it is the same 40 rows whatever
// client is on screen -- so it sat oddly beside Visibility, Website and Social.
// The nav is keyed off data-page rather than position, which is why adding to
// it is safe where adding a tab was not.
const path=require('path'), fs=require('fs'), os=require('os');
let failures=0;
const check=(l,c,d)=>{console.log((c?'  PASS  ':'  FAIL  ')+l+(d?'   → '+d:'')); if(!c) failures++;};
const ROOT=path.join(__dirname,'..');
const sheetDoc=JSON.parse(fs.readFileSync(path.join(ROOT,'reference','audit-sheet.json'),'utf8'));
const copyDoc =JSON.parse(fs.readFileSync(path.join(ROOT,'reference','audit-copy.json'),'utf8'));

// Shaped exactly as server.js answers, so this exercises the real client path.
const sheetBody=JSON.stringify({ count:sheetDoc.rows.length,
  source:{file:sheetDoc.generated_from, tab:sheetDoc.tab},
  rows: sheetDoc.rows.map(r=>({ sheet_row:r.row, tab:sheetDoc.tab,
    source_file:sheetDoc.generated_from, category:r.category, section:r.section,
    aeo_relevant:r.aeo_relevant, question:r.question, weight:r.weight,
    action_title:r.action_title||null, action_items:r.action_items||null,
    body_length:r.body_length, differential:r.differential,
    character_limit:r.character_limit, allocated_points:r.allocated_points,
    check_id:r.check_id||null })) });
const copyBody=JSON.stringify({ count:copyDoc.checks.length,
  source:{file:copyDoc.generated_from, tab:copyDoc.tab}, checks:copyDoc.checks });

const readCsv = async (page, clickSel) => {
  const [dl]=await Promise.all([ page.waitForEvent('download',{timeout:20000}),
                                 page.click(clickSel) ]);
  const out=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'csv-')), dl.suggestedFilename());
  await dl.saveAs(out);
  const raw=fs.readFileSync(out,'utf8');
  fs.rmSync(path.dirname(out),{recursive:true,force:true});
  return { name: dl.suggestedFilename(), raw };
};
// Parsed properly rather than split on commas: the approved copy is full of
// commas, curly quotes and the odd hard line break straight from the cells.
const parseCsv = t => {
  const recs=[]; let row=[], f='', q=false;
  for (let i=0;i<t.length;i++){
    const c=t[i];
    if (q) { if (c==='"') { if (t[i+1]==='"'){f+='"';i++;} else q=false; } else f+=c; }
    else if (c==='"') q=true;
    else if (c===',') { row.push(f); f=''; }
    else if (c==='\r' && t[i+1]==='\n') { row.push(f); recs.push(row); row=[]; f=''; i++; }
    else f+=c;
  }
  if (f!=='' || row.length) { row.push(f); recs.push(row); }
  return recs;
};

(async()=>{
  const { chromium }=require('playwright');
  const b=await chromium.launch({executablePath:require('../chromium-path.js')()});

  // ---- online: the proxy answers ------------------------------------------
  const ctx=await b.newContext({acceptDownloads:true});
  await ctx.route(/\/sheet(\?|$)/, r=>r.fulfill({status:200,contentType:'application/json',body:sheetBody}));
  await ctx.route(/\/copy(\?|$)/,  r=>r.fulfill({status:200,contentType:'application/json',body:copyBody}));
  const page=await ctx.newPage();
  const errs=[]; page.on('pageerror',e=>errs.push(e.message));
  await page.goto('file://'+path.join(ROOT,'index.html'));

  console.log('\nA. the buttons and the panel list agree, tab for tab');
  const tabs=await page.evaluate(()=>{
    const order=JSON.parse((st.toString().match(/const order = (\[[^\]]*\])/)||[])[1].replace(/'/g,'"'));
    const btns=[...document.querySelectorAll('.tab')].map(b=>{
      const m=(b.getAttribute('onclick')||'').match(/st\('([^']+)'\)/); return m?m[1]:null; });
    return { order, btns, panels: order.map(n=>!!document.getElementById('tp-'+n)) };
  });
  check('one button per entry', tabs.order.length===tabs.btns.length,
        tabs.btns.length+' buttons vs '+tabs.order.length+' entries');
  check('and every button sits at its own index', tabs.order.every((n,i)=>tabs.btns[i]===n),
        tabs.btns.join(',')+'  vs  '+tabs.order.join(','));
  check('every entry has a panel', tabs.panels.every(Boolean));
  // It must NOT be a tab any more; two ways in would be two things to keep working.
  check('copy is no longer one of the tabs', !tabs.order.includes('copy'), tabs.order.join(','));
  const nav=await page.evaluate(()=>[...document.querySelectorAll('.nb')]
    .map(b=>({page:b.dataset.page, label:b.textContent.trim().split('\n')[0].trim()})));
  const ai=nav.find(n=>n.page==='actionitems');
  check('it is a left-nav page instead', !!ai, nav.map(n=>n.page||'-').join(','));
  check('labelled "Action Items"', ai && /Action Items/.test(ai.label), ai&&ai.label);
  // Below Settings, where it was asked to go.
  const idx=nav.findIndex(n=>n.page==='actionitems'), sx=nav.findIndex(n=>n.page==='settings');
  check('and sits below Settings', sx>=0 && idx===sx+1, 'settings@'+sx+' actionitems@'+idx);

  console.log('\nB. it opens on the spreadsheet');
  await page.click('.nb[data-page="actionitems"]');
  await page.waitForFunction(()=>document.querySelectorAll('#copy-body tr').length>5,null,{timeout:60000});
  const open=await page.evaluate(()=>({
    active:[...document.querySelectorAll('.page.active')].map(e=>e.id),
    heading:(document.querySelector('#page-actionitems .ph-t')||{}).textContent,
    toggleGone:!document.getElementById('copy-views'),
    rows:document.querySelectorAll('#copy-body tr').length,
    cols:document.querySelectorAll('#copy-head th').length,
    merged:MERGED?MERGED.length:null
  }));
  check('exactly one page is open, the Action Items one',
        open.active.length===1 && open.active[0]==='page-actionitems', open.active.join(','));
  check('headed "Action Items"', open.heading==='Action Items', open.heading);
  // One list, not two views. 40 sheet rows + the 4 checks the sheet does not
  // cover = 44. The two-tab version made the reader work out what "by audit
  // check" meant before they could trust either number, and each view hid the
  // other's gaps.
  check('one merged list of 44', open.rows===44, String(open.rows));
  check('and no view toggle', open.toggleGone, open.toggleGone?'':'#copy-views still present');
  check('seven columns', open.cols===7, String(open.cols));

  console.log('\nC. the rows that drive no audit check are here — this is the bug');
  // audit_copy is keyed by check, so these four could never appear in it.
  // Read the CELLS, not the row's textContent: that concatenates every cell
  // with no separator, so row 27 reads "27socialLinkedin—..." and a word-
  // boundary match for "Linkedin" fails against text that plainly contains it.
  const gaps=await page.evaluate(()=>{
    const byRow={};
    for (const tr of document.querySelectorAll('#copy-body tr')) {
      const c=[...tr.children].map(x=>x.textContent.trim());
      if (c.length>2) byRow[(c[0].match(/row (\d+)/)||[])[1]]=
        { check:c[0].replace(/row \d+/,'').trim(), question:c[1], title:c[2],
          items:c[3], source:c[4], pts:c[5] };
    }
    return { byRow, none:document.querySelectorAll('#copy-body .cpsrc.none').length };
  });
  const row=n=>gaps.byRow[String(n)]||{};
  check('row 13, which carries approved copy nothing prints',
        /Pass the business listing review/.test(row(13).question||''), row(13).question);
  check('and its approved title is shown', /Business Listing Tools/.test(row(13).title||''), row(13).title);
  check('row 14, a Semrush threshold', /Total Keywords above 50/.test(row(14).question||''), row(14).question);
  check('row 15, the other one', /Monthly Organic Traffic above 75/.test(row(15).question||''), row(15).question);
  check('row 27, the bare "Linkedin"', /^Linkedin/.test(row(27).question||''), row(27).question);
  // An em dash in the Check column is how a row says it drives nothing.
  check('all four show no audit check', [13,14,15,27].every(n=>row(n).check==='—'),
        [13,14,15,27].map(n=>n+':'+row(n).check).join(' '));
  // And the four checks the sheet does not cover are here too -- the thing
  // neither single view could show.
  const noRow=await page.evaluate(()=>MERGED.filter(r=>!r.sheet_row).map(r=>r.check_id));
  check('plus the four checks with no sheet row', noRow.length===4, noRow.join(', '));
  check('every check appears exactly once', await page.evaluate(()=>{
    const ids=MERGED.map(r=>r.check_id).filter(Boolean);
    return ids.length===40 && new Set(ids).size===40; }));
  // weight and differential belong to the spreadsheet and to nothing in the
  // app. Not worth a column on screen, but they must survive into the export,
  // which E checks.
  check('the merged rows still carry the sheet-only columns',
        await page.evaluate(()=>MERGED.some(r=>r.weight) && MERGED.some(r=>r.differential!=null)));

  console.log('\nD. filtering, in the view you are looking at');
  await page.fill('#copy-find','linkedin');
  const f1=await page.evaluate(()=>document.querySelectorAll('#copy-body tr').length);
  check('a term narrows the list', f1>0&&f1<40, String(f1));
  await page.fill('#copy-find','zzzznotathing');
  check('no match says so rather than showing nothing',
        /Nothing matches/.test(await page.evaluate(()=>document.getElementById('copy-body').textContent)));
  await page.fill('#copy-find','');
  await page.check('#copy-gaps');
  const g=await page.evaluate(()=>({
    rows:document.querySelectorAll('#copy-body tr').length,
    approved:document.querySelectorAll('#copy-body .cpsrc.sheet').length }));
  // "Not yet approved" is everything the spreadsheet has not signed off: the 9
  // printing in-house draft copy and the 3 with nothing written at all.
  check('"not yet approved" shows the 9 drafts and 3 blanks', g.rows===12, String(g.rows));
  check('and excludes everything already approved', g.approved===0, String(g.approved));
  await page.uncheck('#copy-gaps');

  console.log('\nE. the export carries the whole merged list');
  const csv1=await readCsv(page,'button:has-text("Export CSV")');
  check('named for the page and the day', /GrowthLine action items \d{4}-\d{2}-\d{2}\.csv/.test(csv1.name), csv1.name);
  check('a UTF-8 BOM, so Excel reads the curly quotes', csv1.raw.charCodeAt(0)===0xFEFF);
  const recs1=parseCsv(csv1.raw.slice(1));
  check('44 rows plus a header', recs1.length===45, String(recs1.length));
  const w1=recs1[0].length;
  check('every row has the header\'s field count', recs1.every(r=>r.length===w1),
        w1+' columns');
  check('including weight and differential', recs1[0].includes('weight')&&recs1[0].includes('Differential'),
        recs1[0].join(','));
  check('and the allocation is labelled as not what the audit scores',
        /reference only/i.test(recs1[0].join(',')));
  check('row 13 is in the export', recs1.some(r=>/Pass the business listing review/.test(r.join(''))));

  console.log('\nF. both sides of the join survive the merge');
  // The thing neither single view could show: a sheet row with approved copy
  // that no check prints, and a check printing copy the sheet does not carry.
  const both=await page.evaluate(()=>({
    orphanRowWithCopy: MERGED.some(r=>!r.check_id && r.action_items),
    checkWithNoRow:    MERGED.some(r=>r.check_id && !r.sheet_row && r.action_items),
    sources: ['sheet','draft','none'].map(k=>MERGED.filter(r=>r.source===k).length)
  }));
  check('a sheet row with copy that drives no check', both.orphanRowWithCopy);
  check('a check with copy the sheet does not carry', both.checkWithNoRow);
  check('32 approved, 9 draft, 3 with nothing', both.sources.join('/')==='32/9/3', both.sources.join('/'));

  check('no page errors throughout', errs.length===0, errs.join(' | ')||'none');
  await ctx.close();

  // ---- offline: the proxy is asleep ---------------------------------------
  console.log('\nG. with the proxy unreachable the tab is still not blank');
  const ctx2=await b.newContext({acceptDownloads:true});
  await ctx2.route(/\/(sheet|copy)(\?|$|\/)/, r=>r.abort());
  const p2=await ctx2.newPage();
  await p2.goto('file://'+path.join(ROOT,'index.html'));
  await p2.click('.nb[data-page="actionitems"]');
  await p2.waitForFunction(()=>document.querySelectorAll('#copy-body tr').length>5,null,{timeout:60000});
  const off=await p2.evaluate(()=>({
    rows:document.querySelectorAll('#copy-body tr').length,
    note:document.getElementById('copy-note').textContent,
    sheet:document.querySelectorAll('#copy-body .cpsrc.sheet').length
  }));
  // There is no in-page copy of the SPREADSHEET to fall back to -- only the
  // copy compiled into the build, which knows the 40 checks and nothing about
  // the workbook. So the offline list is 40, not 44: the four rows that drive
  // no check cannot be known offline, and it says so rather than looking whole.
  check('it shows the 40 checks it can know offline', off.rows===40, String(off.rows));
  check('from the copy compiled into the build', off.sheet===31, String(off.sheet));
  check('and it says so rather than looking current',
        /compiled into this build/.test(off.note), off.note.slice(0,80));
  await b.close();

  console.log(failures?`\n${failures} FAILURE(S)`:'\nall checks passed');
  process.exit(failures?1:0);
})();
