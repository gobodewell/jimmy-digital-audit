// "But it would still be coming from a crawler."
//
// Correct, and it is why widening the patterns never helped. Every
// source-reading route runs from this server, and to a firewall that is a
// crawler on a cloud IP: refused, or handed an interstitial. You cannot parse
// your way out of being shown a different page.
//
// One fetcher is not refused. Lighthouse already ran on these URLs from
// GOOGLE's addresses -- the audit's own progress list shows PageSpeed passing
// on the sites where every other route failed -- and network-requests is its
// complete enumeration of what the page loaded. A page running Google
// Analytics loads it from googletagmanager.com. Nothing can be blocked out of
// that list, and it sees a tag injected at runtime, which is in nobody's HTML.
process.env.GOOGLE_PSI_KEY='g'; process.env.ANTHROPIC_KEY='t';
process.env.PORT='3980'; delete process.env.AUDIT_KEY;

let failures=0;
const check=(l,c,d)=>{console.log((c?'  PASS  ':'  FAIL  ')+l+(d?'   → '+d:'')); if(!c) failures++;};

let audits = {};
const realFetch = global.fetch;
global.fetch = async (u,o) => {
  if (!String(u).includes('pagespeedonline')) return realFetch(u,o);
  return new Response(JSON.stringify({ lighthouseResult:{ audits, categories:{} } }), {status:200});
};
require('../server.js');
const get = async () => (await realFetch(
  'http://127.0.0.1:3980/site/lighthouse?url=https%3A%2F%2Fx.com')).json();

const net = urls => ({ 'network-requests': { details: { items:
  urls.map(u => ({ url:u, resourceType:'Script', transferSize: 1000 })) } } });

setTimeout(async () => {
  console.log('\nA. the page was seen loading the tag — that settles it');
  audits = net([
    'https://x.com/',
    'https://www.googletagmanager.com/gtag/js?id=G-0Y7KR0RT0H',
    'https://x.com/style.css'
  ]);
  let d = await get();
  check('analytics confirmed', d.hasGA === true, JSON.stringify(d.hasGA));
  check('and the request is quoted', /googletagmanager/.test(d.gaFrom||''), d.gaFrom);

  console.log('\nB. a tag manager injecting GA at runtime — in nobody\'s HTML');
  audits = net([
    'https://x.com/',
    'https://www.googletagmanager.com/gtm.js?id=GTM-M4XK2PQ',
    'https://www.google-analytics.com/g/collect?v=2&tid=G-ABC123'
  ]);
  d = await get();
  check('still confirmed', d.hasGA === true, JSON.stringify(d.hasGA));

  console.log('\nC. the entity name catches a first-party-served tag');
  // Loaded from the firm's own domain, so no Google URL to match on.
  audits = Object.assign(net(['https://x.com/', 'https://metrics.x.com/t.js']), {
    'third-party-summary': { details: { items: [{ entity: 'Google Tag Manager' }] } } });
  d = await get();
  check('confirmed by entity', d.hasGA === true, JSON.stringify(d.hasGA));
  check('credited as such', /third-party/.test(d.gaFrom||''), d.gaFrom);

  console.log('\nD. a page that loaded no analytics at all');
  audits = net(['https://x.com/', 'https://x.com/app.js', 'https://x.com/logo.png']);
  d = await get();
  check('a real no', d.hasGA === false, JSON.stringify(d.hasGA));

  console.log('\nE. Lighthouse produced neither audit — unmeasured, not a no');
  audits = {};
  d = await get();
  check('null, not false', d.hasGA === null, JSON.stringify(d.hasGA));

  console.log(failures?`\n${failures} FAILURE(S)`:'\nall checks passed');
  process.exit(failures?1:0);
}, 700);
