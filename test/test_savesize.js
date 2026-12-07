// A PDF downloaded, and nothing appeared in history. Supabase's own request log
// showed reads arriving and not one write -- so the save was failing before it
// ever left the proxy.
//
// app.use(express.json()) applied EXPRESS'S DEFAULT 100KB LIMIT to every route,
// and ran before /history/save's own 25MB parser, which therefore never saw a
// request. A filed audit carries its report as base64: ~300KB of PDF arrives as
// ~400KB of JSON, and came back 413 with an HTML error page. The page then
// parsed that page as JSON and reported "Unexpected token <", which says
// nothing at all about a body-size limit.
process.env.ANTHROPIC_KEY='t'; process.env.PORT='3976'; delete process.env.AUDIT_KEY;
process.env.SUPABASE_URL='https://proj.supabase.co';
process.env.SUPABASE_SERVICE_KEY='sb_secret_abcd';

let failures=0;
const check=(l,c,d)=>{console.log((c?'  PASS  ':'  FAIL  ')+l+(d?'   → '+d:'')); if(!c) failures++;};

let seen = [];
const realFetch = global.fetch;
global.fetch = async (u,o) => {
  const s = String(u);
  if (!s.includes('proj.supabase.co')) return realFetch(u,o);
  seen.push((o.method || 'GET') + ' ' + s.replace('https://proj.supabase.co',''));
  return new Response('[{"id":"abc-123"}]', {status:200, headers:{'content-type':'application/json'}});
};
require('../server.js');

const save = async kb => {
  seen = [];
  const body = JSON.stringify({
    clientUrl:'https://archstonefinancial.net', clientName:'Archstone Financial',
    state:{ checks:[] }, scores:{ overall:80, v:1, w:2, s:3 },
    kpisPassed:20, kpisTotal:40,
    pdfBase64: Buffer.alloc(kb*1024, 7).toString('base64')
  });
  const r = await realFetch('http://127.0.0.1:3976/history/save', {
    method:'POST', headers:{'Content-Type':'application/json'}, body });
  const txt = await r.text();
  let j = null; try { j = JSON.parse(txt); } catch {}
  return { status:r.status, json:j, text:txt, sentKb: Math.round(body.length/1024) };
};

setTimeout(async () => {
  console.log('\nA. a report-sized save is accepted');
  // 300KB of PDF is an ordinary five-page report; as base64 it is ~400KB.
  let r = await save(300);
  check('the body really is past the old limit', r.sentKb > 100, r.sentKb + 'KB');
  check('accepted', r.status === 200, r.status + ' ' + r.text.slice(0,80));
  check('the PDF was stored', seen.some(x => /POST \/storage\/v1\/object\/audit-reports\//.test(x)),
        JSON.stringify(seen));
  check('and the row was inserted', seen.some(x => x === 'POST /rest/v1/audits'),
        JSON.stringify(seen));
  check('it reports where the PDF went', /\.pdf$/.test((r.json||{}).pdfPath||''),
        (r.json||{}).pdfPath);

  console.log('\nB. a large one too — the limit is 25MB, not 100KB');
  r = await save(4000);
  check('4MB of PDF accepted', r.status === 200, r.status + ' ' + r.sentKb + 'KB');

  console.log('\nC. a small save still works, and still writes both');
  r = await save(5);
  check('accepted', r.status === 200, String(r.status));
  check('both calls made', seen.length === 2, JSON.stringify(seen));

  console.log('\nD. the guards that should still refuse');
  const bad = async body => {
    const r = await realFetch('http://127.0.0.1:3976/history/save', {
      method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  let g = await bad({ clientName:'No URL', state:{} });
  check('no URL is refused', g.status === 400, String(g.status));
  check('and says why', /client URL is required/.test(g.body.error||''), g.body.error);
  g = await bad({ clientUrl:'https://x.com' });
  check('no state is refused', g.status === 400, String(g.status));

  console.log(failures?`\n${failures} FAILURE(S)`:'\nall checks passed');
  process.exit(failures?1:0);
}, 700);
