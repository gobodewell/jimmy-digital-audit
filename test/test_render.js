// Building the report without a browser.
//
// Until now a report existed only if a person was sitting in front of the app
// with pdfmake loaded. A prospect running their own audit, an Airtable batch
// and a rebuild from history all need the same pages with nobody watching.
//
// The scoring engine deliberately did NOT move. Two engines would drift and the
// one nobody watches would be the one that drifted, so the page still assembles
// the report DATA and this renders it -- from assets/report-doc.js, the same
// document builder the browser uses.
const path=require('path'), fs=require('fs');
const { chromium }=require('playwright');
const { renderReport, reportName, templateNames, checkReport } =
  require(path.join(__dirname,'..','render.js'));
const PAGE='file://'+path.resolve(__dirname,'..','index.html');
let failures=0;
const check=(l,c,d)=>{console.log((c?'  PASS  ':'  FAIL  ')+l+(d?'   → '+d:'')); if(!c) failures++;};

(async()=>{
  console.log('\nA. the page assembles, the server renders');
  const b=await chromium.launch({executablePath:require('../chromium-path.js')()});
  const p=await b.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto(PAGE);
  const d = await p.evaluate(()=>{
    document.getElementById('clientName').value='Archstone Financial';
    document.getElementById('clientURL').value='https://www.archstonefinancial.net';
    document.getElementById('preparer').value='Jimmy Hampton';
    document.getElementById('m-lif').value='1860';
    CHECKS.forEach((c,n)=>{ const e=document.getElementById(c.id); if(e) e.checked = n%3!==0; });
    UNK.set('c-ga','the homepage returned a Cloudflare challenge');
    AD.da=21; AD.traffic=1403; AD.keywords=340; AD.refDomains=64;
    AD.size='4.4'; AD.speed='2.1';
    AD.coverSummary='Your digital presence is on track.';
    recalc();
    const r = assembleReport(); r.preparedBy = 'Jimmy Hampton'; return r;
  });
  await b.close();
  check('the page produced report data with no errors', errs.length===0, errs.join(' | ')||'none');
  check('three scorecard sections', (d.sections||[]).length===3, String((d.sections||[]).length));

  const pdf = await renderReport(d, { template:'growthline' });
  check('a PDF came back', Buffer.isBuffer(pdf) && pdf.length>50000, Math.round(pdf.length/1024)+'KB');
  check('it really is a PDF', pdf.slice(0,5).toString()==='%PDF-', pdf.slice(0,8).toString());
  const out = path.join(__dirname,'..','.render-test.pdf');
  fs.writeFileSync(out, pdf);

  console.log('\nB. it is the same five-page report, not an approximation');
  const { execFileSync } = require('child_process');
  const info = JSON.parse(execFileSync('python3', ['-c', `
import pymupdf, json, sys
d = pymupdf.open(sys.argv[1])
print(json.dumps({
  "pages": d.page_count,
  "text": [p.get_text()[:400] for p in d],
  "footers": [("For financial professional use only" in p.get_text()) for p in d],
  "fonts": sorted({f[3].split("+")[-1] for p in d for f in p.get_fonts()}),
  "cover_images": len(d[0].get_images()),
  "w": round(d[0].rect.width), "h": round(d[0].rect.height)}))
`, out]).toString());
  check('five pages', info.pages===5, String(info.pages));
  check('US Letter', info.w===612 && info.h===792, info.w+'x'+info.h);
  // The cover is white now, so nothing is drawn on page 1 -- and the JPEG that
  // used to fill it was most of the file: 302KB became 88KB.
  check('no cover art is embedded', info.cover_images===0, String(info.cover_images));
  check('and the report is far smaller for it', pdf.length < 180000,
        Math.round(pdf.length/1024)+'KB');
  check('both typefaces are embedded, not substituted',
        info.fonts.some(f=>/Gelasio/.test(f)) && info.fonts.some(f=>/Arimo/.test(f)),
        info.fonts.join(', '));
  check('the cover names the firm', /Archstone Financial/.test(info.text[0]));
  check('the cover carries the summary', /on track/i.test(info.text[0]));
  check('page 2 is the priorities page', /Do These/i.test(info.text[1]), info.text[1].slice(0,40));
  check('pages 3-5 are the three scorecards',
        /Company Visibility/.test(info.text[2]) && /Website Performance/.test(info.text[3]) &&
        /Social Media/.test(info.text[4]));
  // The footer is a compliance statement, not decoration. A server-rendered
  // report dropping it would be the quietest possible way to ship a document
  // that no longer says who it is for.
  // A compliance statement, not decoration. A server-rendered report dropping
  // it would be the quietest possible way to ship a document that no longer
  // says who it is for -- and it is why a prospect-facing template has to be a
  // separate document rather than a restyle of this one.
  check('the compliance footer is on every page',
        info.footers.every(Boolean), info.footers.map((v,i)=>'p'+(i+1)+':'+v).join(' '));
  check('the filename matches the browser\'s', /^Digital Audit - Archstone Financial - /.test(reportName(d)),
        reportName(d));
  fs.unlinkSync(out);

  console.log('\nC. an unknown template is refused, never guessed');
  // The default footer says "Not for use with the public". Quietly falling back
  // to it would hand a prospect a document telling them it is not for them.
  check('the proxy says what it can build', templateNames().includes('growthline'),
        templateNames().join(', '));
  let err=null;
  // Not 'prospect' any more -- that one exists now, as a draft, and its own
  // refusal is covered by test_prospect.js. This needs a name that genuinely
  // is not a template.
  try { await renderReport(d, { template:'no-such-template' }); } catch(e){ err=e; }
  check('an unknown template throws', !!err, err?err.message:'it rendered anyway');
  check('and names the ones that exist', err && /growthline/.test(err.message), err?err.message:'-');
  check('reported as the caller\'s mistake, not a crash', err && err.badRequest===true);
  const dflt = await renderReport(d, {});
  check('no template named still builds the default', Buffer.isBuffer(dflt) && dflt.length>50000);

  console.log('\nD. missing data is named, not thrown as a stack trace');
  check('no data', checkReport(null)==='no report data was sent', checkReport(null));
  check('no firm', /firm name/.test(checkReport({scores:{},sections:[1]})));
  check('no scores', /scores/.test(checkReport({firm:'X',sections:[1]})));
  check('no sections', /sections/.test(checkReport({firm:'X',scores:{}})));
  check('complete data passes', checkReport(d)===null, String(checkReport(d)));

  console.log('\nE. a half-finished deploy degrades instead of dying');
  // report-doc.js and report-assets.js were served to the browser only until
  // now, so uploading server.js without the assets folder is the likely
  // mistake. A top-level require turned that into "Cannot find module" before
  // app.listen -- taking down every audit route, history and the AI reviews,
  // as a crash loop. The renderer loads on first use instead.
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodeps-'));
  ['server.js','render.js','package.json'].forEach(f =>
    fs.copyFileSync(path.join(__dirname,'..',f), path.join(dir,f)));
  fs.symlinkSync(path.join(__dirname,'..','node_modules'), path.join(dir,'node_modules'));
  const probeOut = execFileSync('node', ['-e', `
    process.env.PORT='3994';
    require('${dir.replace(/\\/g,'/')}/server.js');
    setTimeout(async () => {
      const h = await (await fetch('http://127.0.0.1:3994/health')).json();
      const r = await fetch('http://127.0.0.1:3994/report/build', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ report:{firm:'X',scores:{},sections:[1]} }) });
      console.log(JSON.stringify({ booted:true, report:h.report,
        status:r.status, error:(await r.json()).error }));
      process.exit(0);
    }, 600);
  `], { cwd: dir, encoding:'utf8' });
  const probe = JSON.parse(probeOut.trim().split('\n').pop());
  fs.rmSync(dir, { recursive:true, force:true });
  check('the proxy still boots without the report assets', probe.booted===true);
  check('health says the renderer is unavailable', probe.report && probe.report.ok===false,
        JSON.stringify(probe.report).slice(0,80));
  check('and names the missing file', /report-(doc|assets)\.js/.test(probe.report.why||''),
        (probe.report.why||'').slice(0,110));
  // 503, not 400: a missing asset is the server's problem. Answering 400 tells
  // whoever asked that THEY sent something wrong and hides a half-finished
  // deploy behind a client error.
  check('the report route answers 503, not 400', probe.status===503, String(probe.status));
  check('the error explains the deploy, not just the file',
        /assets folder/.test(probe.error||''), (probe.error||'').slice(0,100));

  console.log(failures?`\n${failures} FAILURE(S)`:'\nall checks passed');
  process.exit(failures?1:0);
})();
