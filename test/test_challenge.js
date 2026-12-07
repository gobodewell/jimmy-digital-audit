// Three checks that read the raw HTML -- analytics, structured data and the
// mobile viewport -- all came back empty on a page that plainly has all three.
// Three independent readers do not fail the same way at once; one shared input
// does.
//
// The fallback chain is triggered by `if (!pr.ok)`. A Cloudflare JavaScript
// challenge answers HTTP 200. So the proxy believed it had read the homepage,
// found nothing in an interstitial, reported three measured negatives, and
// never asked OnPage's crawler, the model's fetcher or Google's index. Every
// route built for exactly this sat unused because the door was never opened.
process.env.DATAFORSEO_LOGIN='u'; process.env.DATAFORSEO_PASSWORD='p';
process.env.ANTHROPIC_KEY='t'; process.env.PORT='3981'; delete process.env.AUDIT_KEY;

let failures=0;
const check=(l,c,d)=>{console.log((c?'  PASS  ':'  FAIL  ')+l+(d?'   → '+d:'')); if(!c) failures++;};

const enc = new TextEncoder();
const sse = text => new ReadableStream({ start(c) {
  for (const e of [
    { type:'content_block_start', index:0, content_block:{ type:'text', text:'' } },
    { type:'content_block_delta', index:0, delta:{ type:'text_delta', text } },
    { type:'content_block_stop', index:0 },
    { type:'message_delta', delta:{ stop_reason:'end_turn' } }
  ]) c.enqueue(enc.encode('data: ' + JSON.stringify(e) + '\n\n'));
  c.close();
}});

// What Cloudflare actually serves, with HTTP 200 and a cf-ray header.
const CHALLENGE = '<!DOCTYPE html><html><head><title>Just a moment...</title>'
  + '<meta http-equiv="refresh" content="390"></head><body>'
  + '<div id="cf-wrapper"><h1>www.archstonefinancial.net</h1>'
  + '<p>Enable JavaScript and cookies to continue</p>'
  + '<script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1"></script>'
  + '</div></body></html>';
// What the real page carries.
const REAL = '<html><head><title>Archstone Financial</title>'
  + '<meta name="viewport" content="width=device-width, initial-scale=1">'
  + '<script async src="https://www.googletagmanager.com/gtag/js?id=G-0Y7KR0RT0H"></script>'
  + '</head><body>real</body></html>';

let serve = CHALLENGE, crawlerSees = REAL;
const realFetch = global.fetch;
global.fetch = async (u,o) => {
  const s = String(u);
  if (s.includes('dataforseo.com') && s.includes('content_parsing'))
    return new Response(JSON.stringify({ status_code:20000, tasks:[{ status_code:20000,
      result:[{ items:[{ page_content: crawlerSees }] }] }]}), {status:200});
  if (s.includes('dataforseo.com'))
    return new Response(JSON.stringify({ status_code:20000, tasks:[{ status_code:20000, result:[] }]}), {status:200});
  if (s.includes('api.anthropic.com'))
    return { ok:true, body: sse('---HEAD---\n' + crawlerSees + '\n---END---') };
  if (s.includes('archstonefinancial.net'))
    // HTTP 200. This is the whole point.
    return new Response(serve, {status:200, headers:{'content-type':'text/html','cf-ray':'abc123'}});
  return realFetch(u,o);
};
require('../server.js');
const get = async () => (await realFetch('http://127.0.0.1:3981/site/check?url=' +
  encodeURIComponent('https://www.archstonefinancial.net'))).json();

setTimeout(async () => {
  console.log('\nA. a 200 that is a challenge is recognised as not the page');
  let d = await get();
  check('named as a challenge', /challenge|JavaScript gate|moment/i.test(d.homeChallenge||''),
        d.homeChallenge);
  check('and the edge is named too', d.homeBlockedBy === 'Cloudflare', d.homeBlockedBy);
  check('the status is still reported honestly', d.homeStatus === 200, String(d.homeStatus));

  console.log('\nB. and the fallbacks it was blocking now run');
  check('analytics found by another route', d.ga === true, JSON.stringify(d.ga) + ' ' + (d.gaNote||''));
  check('viewport found by another route', d.viewport === true, JSON.stringify(d.viewport));
  check('neither is a measured negative',
        d.ga !== false && d.viewport !== false,
        JSON.stringify({ ga: d.ga, viewport: d.viewport }));
  check('credited to a fallback, not the markup',
        !/homepage markup/.test((d.gaRoute||[]).join(' ')) &&
        /model|OnPage|crawler/i.test(d.gaNote || ''),
        (d.gaNote||'') + ' | ' + JSON.stringify(d.gaRoute));

  console.log('\nC. nothing anywhere — unmeasured, never a finding');
  crawlerSees = '<html><head><title>x</title></head></html>';
  d = await get();
  check('analytics unmeasured', d.ga == null, JSON.stringify(d.ga));
  check('viewport unmeasured', d.viewport == null, JSON.stringify(d.viewport));

  console.log('\nD. a real page is NOT mistaken for a challenge');
  serve = REAL; crawlerSees = REAL;
  d = await get();
  check('no challenge claimed', !d.homeChallenge, d.homeChallenge);
  check('read directly', /homepage markup/.test((d.gaRoute||[])[0]||''), JSON.stringify(d.gaRoute));
  check('analytics found in the markup', d.ga === true, JSON.stringify(d.ga));
  check('viewport found in the markup', d.viewport === true, JSON.stringify(d.viewport));

  console.log('\nE. a small but genuine page is not a challenge either');
  serve = '<html><head><title>Smith Advisors</title>'
        + '<meta name="viewport" content="width=device-width"></head><body>Hello</body></html>';
  d = await get();
  check('not called a challenge', !d.homeChallenge, d.homeChallenge);
  check('its viewport is read', d.viewport === true, JSON.stringify(d.viewport));

  console.log(failures?`\n${failures} FAILURE(S)`:'\nall checks passed');
  process.exit(failures?1:0);
}, 700);
