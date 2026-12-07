// PostgREST answers `Prefer: return=minimal` with 204 and no body at all, and
// .json() on that throws "Unexpected end of JSON input".
//
// The queue's bookkeeping uses return=minimal. So a finished audit -- seven
// minutes of real work, filed, scored 92, 32 of 40 -- was marked FAILED
// because the row recording its success came back empty. The write had already
// landed; only the parse failed, and the error named nothing useful.
process.env.ANTHROPIC_KEY='t'; process.env.PORT='3985'; delete process.env.AUDIT_KEY;
process.env.SUPABASE_URL='https://proj.supabase.co';
process.env.SUPABASE_SERVICE_KEY='sb_secret_abcd';

let failures=0;
const check=(l,c,d)=>{console.log((c?'  PASS  ':'  FAIL  ')+l+(d?'   -> '+d:'')); if(!c) failures++;};

let reply = null;
const realFetch = global.fetch;
global.fetch = async (u,o) => {
  const s = String(u);
  if (!s.includes('proj.supabase.co')) return realFetch(u,o);
  return reply(u, o);
};
require('../server.js');

const post = async (path, body) => {
  const r = await realFetch('http://127.0.0.1:3985' + path, {
    method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
  const t = await r.text();
  let j=null; try { j=JSON.parse(t); } catch {}
  return { status:r.status, json:j, text:t };
};

setTimeout(async () => {
  console.log('\nA. a 204 with no body is a success, not a parse error');
  reply = () => new Response(null, { status: 204 });
  // /queue/status PATCHes with return=representation, but the path through
  // sbJson is the same one the queue's finish() uses.
  let r = await post('/queue/status', { id: 'abc', status: 'approved' });
  check('it does not fail', r.status === 200, r.status + ' ' + r.text.slice(0,90));
  check('and says nothing came back rather than inventing a row',
        r.json && r.json.job === null, JSON.stringify(r.json));

  console.log('\nB. an empty 200 body is treated the same way');
  reply = () => new Response('', { status: 200, headers:{'content-type':'application/json'} });
  r = await post('/queue/status', { id: 'abc', status: 'approved' });
  check('still a success', r.status === 200, String(r.status));

  console.log('\nC. a reply that is genuinely not JSON says so, and names the call');
  // "Unexpected end of JSON input" says nothing about which call produced it,
  // or what came back instead -- which is what made this take a database
  // round-trip to find.
  reply = () => new Response('<html>502 Bad Gateway</html>',
                             { status: 200, headers:{'content-type':'text/html'} });
  r = await post('/queue/status', { id: 'abc', status: 'approved' });
  check('it fails', r.status >= 400, String(r.status));
  check('names the path', /audit_jobs/.test(r.json && r.json.error || ''), (r.json||{}).error);
  check('shows what came back instead', /502 Bad Gateway/.test((r.json||{}).error||''),
        ((r.json||{}).error||'').slice(0,110));
  check('and never says "Unexpected end of JSON input"',
        !/Unexpected end of JSON/.test((r.json||{}).error||''));

  console.log('\nD. a real body still parses');
  reply = () => new Response('[{"id":"abc","status":"approved"}]',
                             { status: 200, headers:{'content-type':'application/json'} });
  r = await post('/queue/status', { id: 'abc', status: 'approved' });
  check('the row comes back', r.json && r.json.job && r.json.job.id === 'abc',
        JSON.stringify(r.json));

  console.log(failures?`\n${failures} FAILURE(S)`:'\nall checks passed');
  process.exit(failures?1:0);
}, 400);
