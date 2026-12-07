// A downloaded PDF landed in the bucket and no row appeared in the table.
// Supabase's request log:
//
//   POST /storage/v1/object/audit-reports/<domain>/<stamp>.pdf   200
//   POST /rest/v1/audits                                         400
//
// and nothing at all in postgres_logs -- so PostgREST refused the insert before
// Postgres saw it, which rules out the data and points at the request.
//
// sbJson merged Content-Type into the headers and then called
// Object.assign({headers: merged}, opts), with opts SECOND. opts.headers
// overwrote the merged object wholesale. Exactly one call site passes headers
// of its own -- the audits insert, with Prefer: return=representation -- so
// that one request went out with Prefer and no Content-Type. Everything else
// hid it: GETs carry no body, and the storage sign call passes no headers, so
// its merged Content-Type survived.
//
// The suite missed it because the old mock recorded method and path only and
// answered 200 regardless. This one answers the way PostgREST does.
process.env.ANTHROPIC_KEY='t'; process.env.PORT='3981'; delete process.env.AUDIT_KEY;
process.env.SUPABASE_URL='https://proj.supabase.co';
process.env.SUPABASE_SERVICE_KEY='sb_secret_abcd';

let failures=0;
const check=(l,c,d)=>{console.log((c?'  PASS  ':'  FAIL  ')+l+(d?'   → '+d:'')); if(!c) failures++;};

let seen = [];
let rejectInsert = false;
const realFetch = global.fetch;
global.fetch = async (u,o) => {
  const s = String(u);
  if (!s.includes('proj.supabase.co')) return realFetch(u,o);
  const h = {}; Object.entries((o && o.headers) || {}).forEach(([k,v]) => h[k.toLowerCase()] = v);
  const path = s.replace('https://proj.supabase.co','');
  const method = (o && o.method) || 'GET';
  seen.push({ method, path, headers: h, hasBody: o && o.body != null });

  // PostgREST refuses a body it cannot type. This is the behaviour the old
  // mock did not have, which is why a green suite shipped a broken insert.
  if (rejectInsert && method === 'POST' && path.startsWith('/rest/v1/audits'))
    return new Response('{"code":"23502","message":"null value in column violates not-null constraint"}',
      { status:400, headers:{'content-type':'application/json'} });

  if (method === 'POST' && path.startsWith('/rest/') && o.body != null &&
      !/^application\/json/.test(h['content-type'] || ''))
    return new Response(
      '{"code":"PGRST102","message":"Content-Type not acceptable: ' +
      (h['content-type'] || 'none') + '"}',
      { status:400, headers:{'content-type':'application/json'} });

  return new Response('[{"id":"abc-123"}]', {status:200, headers:{'content-type':'application/json'}});
};
require('../server.js');

const post = async (path, body) => {
  seen = [];
  const r = await realFetch('http://127.0.0.1:3981' + path, {
    method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
  const txt = await r.text();
  let j=null; try { j=JSON.parse(txt); } catch {}
  return { status:r.status, json:j, text:txt };
};

setTimeout(async () => {
  console.log('\nA. the audits insert carries a Content-Type');
  const r = await post('/history/save', {
    clientUrl:'https://www.archstonefinancial.net', clientName:'Archstone Financial',
    clientCity:'Worcester, MA', preparedBy:'Jimmy Hampton',
    state:{ v:1, checks:[['c-ga',true]] }, scores:{ overall:96, v:96, w:96, s:97 },
    kpisPassed:34, kpisTotal:40, build:'2026-10-02.8',
    pdfBase64: Buffer.alloc(300*1024, 7).toString('base64')
  });
  const ins = seen.find(x => x.method==='POST' && x.path.startsWith('/rest/v1/audits'));
  const up  = seen.find(x => x.method==='POST' && x.path.startsWith('/storage/v1/object/audit-reports/'));

  check('the PDF is uploaded', !!up, up ? up.path : 'no upload');
  check('the upload types itself as a PDF',
        up && /application\/pdf/.test(up.headers['content-type']||''),
        up ? (up.headers['content-type']||'none') : '-');
  check('the row insert is attempted', !!ins);
  check('the insert types itself as JSON',
        ins && /^application\/json/.test(ins.headers['content-type']||''),
        ins ? (ins.headers['content-type']||'NONE — this is the bug') : '-');
  check('the caller\'s own header survives too',
        ins && /return=representation/.test(ins.headers['prefer']||''),
        ins ? (ins.headers['prefer']||'none') : '-');
  check('both auth headers are still sent',
        ins && ins.headers['apikey']==='sb_secret_abcd' &&
        /^Bearer /.test(ins.headers['authorization']||''));
  check('the save succeeds', r.status===200, r.status + ' ' + r.text.slice(0,120));
  check('and reports the new row', r.json && r.json.id==='abc-123', JSON.stringify(r.json));

  console.log('\nB. a rejected insert is reported, not swallowed');
  // The upload runs first, so a rejected insert leaves a file in the bucket
  // with nothing pointing at it -- which is exactly what happened in
  // production, twice. The app can only say so if the proxy passes the refusal
  // up instead of answering ok.
  rejectInsert = true;
  const bad = await post('/history/save', {
    clientUrl:'https://www.archstonefinancial.net', clientName:'Archstone Financial',
    state:{ v:1, checks:[] }, scores:{ overall:96 }, kpisPassed:34, kpisTotal:40,
    pdfBase64: Buffer.alloc(40*1024, 7).toString('base64')
  });
  rejectInsert = false;
  check('the save does not answer ok', bad.status!==200, String(bad.status));
  check('it names the refusal', bad.json && /400|PGRST/.test(bad.json.error||''),
        (bad.json && bad.json.error || bad.text).slice(0,110));
  check('the upload had already happened',
        seen.some(x => x.path.startsWith('/storage/v1/object/audit-reports/')));

  console.log('\nC. the paths that masked it keep working');
  seen = [];
  let g = await realFetch('http://127.0.0.1:3981/history/list');
  await g.text();
  const list = seen.find(x => x.path.startsWith('/rest/v1/audits'));
  check('a GET needs no body and still carries its key',
        list && list.headers['apikey']==='sb_secret_abcd' && !list.hasBody);

  seen = [];
  g = await realFetch('http://127.0.0.1:3981/history/pdf?path=' + encodeURIComponent('d.com/a.pdf'));
  await g.text();
  const sign = seen.find(x => x.path.includes('/storage/v1/object/sign/'));
  check('the sign call passes no headers of its own and keeps JSON',
        sign && /^application\/json/.test(sign.headers['content-type']||''),
        sign ? (sign.headers['content-type']||'none') : 'no sign call');

  console.log('\nD. the merge itself, in isolation');
  // Pinned directly, because this is a two-argument ordering mistake that
  // reads as correct and can be reintroduced in one keystroke.
  const merge = opts => Object.assign({}, opts, {
    headers: Object.assign({ 'Content-Type':'application/json' }, (opts||{}).headers||{}) });
  check('caller headers do not replace the defaults',
        merge({headers:{Prefer:'x'}}).headers['Content-Type']==='application/json');
  check('caller headers are kept', merge({headers:{Prefer:'x'}}).headers.Prefer==='x');
  check('a caller may still override the default on purpose',
        merge({headers:{'Content-Type':'text/csv'}}).headers['Content-Type']==='text/csv');
  check('no options at all is fine', merge().headers['Content-Type']==='application/json');
  check('other options survive', merge({method:'POST',body:'b'}).method==='POST');

  console.log(failures?`\n${failures} FAILURE(S)`:'\nall checks passed');
  process.exit(failures?1:0);
}, 400);
