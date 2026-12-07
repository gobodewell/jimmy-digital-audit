// The two copy-library routes, and what they say when something is missing.
//
// /copy and /copy/sync are the only way the Copy tab reaches the approved
// wording, and the proxy they run on has twice been deployed without a folder
// it needed. So this boots the real server.js and asks it, rather than trusting
// that the handlers look right.
//
// The distinction that matters: "this proxy has no database configured" and
// "this deploy did not carry reference/audit-copy.json" are different problems
// with different fixes, and a route that blurs them sends whoever is debugging
// to the wrong place.
const path=require('path'), fs=require('fs'), os=require('os');
const { execFileSync }=require('child_process');
let failures=0;
const check=(l,c,d)=>{console.log((c?'  PASS  ':'  FAIL  ')+l+(d?'   → '+d:'')); if(!c) failures++;};
const ROOT=path.join(__dirname,'..');

// Boot server.js in `dir` with no Supabase configured and ask it for things.
const probe = (dir, port) => JSON.parse(execFileSync('node', ['-e', `
  process.env.PORT='${port}';
  delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY;
  require('${dir.replace(/\\/g,'/')}/server.js');
  setTimeout(async () => {
    const get = await fetch('http://127.0.0.1:${port}/copy');
    const getBody = await get.json().catch(()=>({}));
    const sh = await fetch('http://127.0.0.1:${port}/sheet');
    const shBody = await sh.json().catch(()=>({}));
    const syn = await fetch('http://127.0.0.1:${port}/copy/sync', { method:'POST' });
    const synBody = await syn.json().catch(()=>({}));
    console.log(JSON.stringify({ booted:true,
      sheet:{status:sh.status, error:shBody.error},
      get:{status:get.status, error:getBody.error},
      sync:{status:syn.status, error:synBody.error, hint:synBody.hint} }));
    process.exit(0);
  }, 700);
`], { cwd: dir, encoding:'utf8', stdio:['ignore','pipe','ignore'] }).trim().split('\n').pop());

console.log('\nA. a proxy with no database says so, and does not fall over');
const full = probe(ROOT, 3996);
check('the proxy boots with the copy routes present', full.booted===true);
check('GET /copy answers 501, not 500', full.get.status===501, String(full.get.status));
check('and names what is unconfigured', /SUPABASE|not configured/i.test(full.get.error||''),
      (full.get.error||'').slice(0,80));
check('GET /sheet answers the same way', full.sheet.status===501, String(full.sheet.status));

console.log('\nB. /copy/sync reads the committed file before it touches the database');
// If the file could not be found this would be a 500 with the deploy hint. A
// 501 proves the read SUCCEEDED and only the database was missing -- which is
// also how we know reference/audit-copy.json resolves from server.js's own
// directory, not from whatever the working directory happens to be.
check('it got past the file read to the database', full.sync.status===501,
      String(full.sync.status)+' '+(full.sync.error||'').slice(0,60));
check('and did not blame the file', !/audit-copy\.json/.test(full.sync.error||''),
      (full.sync.error||'').slice(0,80));

console.log('\nC. a deploy missing reference/ is told exactly that');
// The failure this guards: Netlify and Render are served from a repo that has
// not always tracked every folder this one does.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nocopy-'));
['server.js','render.js','package.json'].forEach(f =>
  fs.copyFileSync(path.join(ROOT,f), path.join(dir,f)));
fs.mkdirSync(path.join(dir,'assets'), { recursive:true });
['report-doc.js'].forEach(f => { const s=path.join(ROOT,'assets',f);
  if (fs.existsSync(s)) fs.copyFileSync(s, path.join(dir,'assets',f)); });
fs.symlinkSync(path.join(ROOT,'node_modules'), path.join(dir,'node_modules'));
const bare = probe(dir, 3997);
fs.rmSync(dir, { recursive:true, force:true });
check('the proxy still boots without reference/', bare.booted===true);
// 500, not 501: the database is not the problem here, the deploy is.
check('/copy/sync answers 500, not 501', bare.sync.status===500, String(bare.sync.status));
check('and names the file', /audit-copy\.json/.test(bare.sync.error||''),
      (bare.sync.error||'').slice(0,90));
check('and says it is a deploy problem, with the fix',
      /deployed|redeploy/.test(bare.sync.hint||''), (bare.sync.hint||'').slice(0,90));
// The two cases must not be confusable, which is the whole point of the test.
check('the two failures are genuinely different', full.sync.status!==bare.sync.status,
      full.sync.status+' vs '+bare.sync.status);

console.log('\nD. the committed files are shaped the way the routes expect');
const doc=JSON.parse(fs.readFileSync(path.join(ROOT,'reference','audit-copy.json'),'utf8'));
check('audit-copy has a checks array', Array.isArray(doc.checks), typeof doc.checks);
check('40 of them', doc.checks.length===40, String(doc.checks.length));
check('each has an id and a source', doc.checks.every(c=>c.check_id&&c.copy_source));
check('it records which sheet and tab it came from',
      /\.xlsx$/.test(doc.generated_from||'') && !!doc.tab,
      (doc.generated_from||'')+' / '+(doc.tab||''));
// /copy/sync loads BOTH tables in one call, so a deploy carrying one file and
// not the other must fail rather than half-load.
const sheet=JSON.parse(fs.readFileSync(path.join(ROOT,'reference','audit-sheet.json'),'utf8'));
check('audit-sheet has a rows array', Array.isArray(sheet.rows), typeof sheet.rows);
check('40 sheet rows', sheet.rows.length===40, String(sheet.rows.length));
check('each has a row number and a question',
      sheet.rows.every(r=>Number.isInteger(r.row)&&r.question));
check('four of them drive no check',
      sheet.rows.filter(r=>!r.check_id).length===4,
      String(sheet.rows.filter(r=>!r.check_id).length));
check('both files name the same workbook and tab',
      sheet.generated_from===doc.generated_from && sheet.tab===doc.tab,
      sheet.generated_from+' / '+sheet.tab);

console.log(failures?`\n${failures} FAILURE(S)`:'\nall checks passed');
process.exit(failures?1:0);
