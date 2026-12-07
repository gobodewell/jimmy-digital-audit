// Wappalyzer can see the tags because it runs INSIDE the browser, on a page the
// firewall already let through. It is not defeating bot management; it is on
// the other side of it. Its server-side API would be making the same request
// this proxy makes, from the same kind of address, and would meet the same wall.
//
// But Wappalyzer identifies technology mostly by WHICH URLS A PAGE LOADS, and
// Lighthouse's network-requests audit is exactly that list -- gathered by
// Google, from Google's addresses, which these sites do allow. Two more fields
// in the same response were never read: stackPacks, where Lighthouse names the
// CMS outright, and js-libraries, which needs a category the request was not
// even asking for.
process.env.GOOGLE_PSI_KEY='g'; process.env.ANTHROPIC_KEY='t';
process.env.PORT='3979'; delete process.env.AUDIT_KEY;

let failures=0;
const check=(l,c,d)=>{console.log((c?'  PASS  ':'  FAIL  ')+l+(d?'   → '+d:'')); if(!c) failures++;};

let result = {}, asked = '';
const realFetch = global.fetch;
global.fetch = async (u,o) => {
  if (!String(u).includes('pagespeedonline')) return realFetch(u,o);
  asked = String(u);
  return new Response(JSON.stringify({ lighthouseResult: result }), {status:200});
};
require('../server.js');
const get = async () => (await realFetch(
  'http://127.0.0.1:3979/site/lighthouse?url=https%3A%2F%2Fx.com')).json();
const net = urls => ({ 'network-requests': { details: { items: urls.map(u => ({ url:u })) } } });
const has = (d, n) => (d.tech || []).some(t => t.name === n);

setTimeout(async () => {
  console.log('\nA. the category carrying js-libraries is actually requested');
  result = { audits: net([]) };
  await get();
  check('best-practices asked for', /category=best-practices/.test(asked), asked.slice(-60));

  console.log('\nB. an FMG advisory site, read from what it loaded');
  result = { audits: net([
    'https://www.archstonefinancial.net/',
    'https://www.googletagmanager.com/gtag/js?id=G-0Y7KR0RT0H',
    'https://www.datadoghq-browser-agent.com/datadog-rum.js',
    'https://cdn.fmgsuite.com/widget.js',
    'https://connect.facebook.net/en_US/fbevents.js',
    'https://snap.licdn.com/li.lms-analytics/insight.min.js'
  ]) };
  let d = await get();
  check('Google Analytics', has(d,'Google Analytics'), JSON.stringify((d.tech||[]).map(t=>t.name)));
  check('Datadog RUM', has(d,'Datadog RUM'));
  check('FMG Suite — the platform itself', has(d,'FMG Suite'));
  check('Meta Pixel', has(d,'Meta Pixel'));
  check('LinkedIn Insight', has(d,'LinkedIn Insight'));
  check('each says how it was found',
        (d.tech||[]).every(t => t.via), JSON.stringify((d.tech||[])[0]));

  console.log('\nC. Lighthouse names the CMS itself — better than guessing');
  result = { audits: net(['https://x.com/']), stackPacks: [{ id:'wordpress', title:'WordPress' }] };
  d = await get();
  check('WordPress reported', has(d,'WordPress'));
  check('credited to Lighthouse',
        (d.tech||[]).some(t => t.name==='WordPress' && /Lighthouse/.test(t.via)));

  console.log('\nD. and the libraries in the running page');
  result = { audits: Object.assign(net(['https://x.com/']),
    { 'js-libraries': { details: { items: [{ name:'jQuery', version:'3.6.0' }] } } }) };
  d = await get();
  check('jQuery with its version', has(d,'jQuery 3.6.0'), JSON.stringify((d.tech||[]).map(t=>t.name)));

  console.log('\nE. nothing is claimed from a page that loaded nothing');
  result = { audits: net(['https://x.com/', 'https://x.com/app.css']) };
  d = await get();
  check('empty, not invented', (d.tech||[]).length === 0, JSON.stringify(d.tech));

  console.log(failures?`\n${failures} FAILURE(S)`:'\nall checks passed');
  process.exit(failures?1:0);
}, 700);
