// Running the audit with nobody watching.
//
// The proxy could already BUILD a report. It could not work one out: the forty
// checks and the scoring live in the page on purpose, because two engines
// would drift and the one nobody watches would be the one that drifted. So the
// runner opens the real page in a headless browser and calls the same
// runAudit() the Run button calls.
//
// The thing this test exists for is what that surfaced. Individual checks tell
// "measured and failed" apart from "not measured". A RUN does not: with every
// data source failing, 34 of 40 checks sat unticked with no reason recorded and
// the audit reported 61 "Critical" as though it had looked. A person sees the
// error panels and bins it. Nobody sees a headless run.
process.env.ANTHROPIC_KEY='t'; process.env.PORT='3987'; delete process.env.AUDIT_KEY;
process.env.CHROMIUM_PATH = require('../chromium-path.js')();

let failures=0;
const check=(l,c,d)=>{console.log((c?'  PASS  ':'  FAIL  ')+l+(d?'   -> '+d:'')); if(!c) failures++;};

// Every outbound call fails: the catastrophic case, and the one the refusal
// exists for. The page's own calls back to the proxy still work.
const realFetch = global.fetch;
global.fetch = async (u,o) => {
  const s = String(u);
  if (s.includes('127.0.0.1') || s.includes('localhost')) return realFetch(u,o);
  throw new Error('no outbound network');
};
const { runnerStatus, runAudit } = require('../runner.js');
require('../server.js');

const post = async (path, body) => {
  const r = await realFetch('http://127.0.0.1:3987' + path, {
    method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json() };
};

setTimeout(async () => {
 try {
  console.log('\nA. the proxy says whether it can run an audit at all');
  const st = await runnerStatus();
  check('a browser is available', st.ok === true, st.ok ? st.browser : st.why);
  const h = await (await realFetch('http://127.0.0.1:3987/health')).json();
  check('/health reports the runner', h.runner && typeof h.runner.ok === 'boolean',
        JSON.stringify(h.runner).slice(0,70));
  // Two capabilities, two failure modes: the renderer needs asset files, the
  // runner needs playwright and a browser binary.
  check('and reports it separately from the renderer',
        !!h.report && !!h.runner && h.report.ok !== undefined && h.runner.ok !== undefined);

  console.log('\nB. a run with no URL is refused before a browser is launched');
  const none = await post('/audit/run', { clientName: 'X' });
  check('refused', none.status === 400, String(none.status));
  check('and says why', /website URL/.test(none.json.error||''), none.json.error);

  console.log('\nC. a run that measured NOTHING is refused, not scored');
  const dead = await post('/audit/run', {
    clientName: 'Archstone Financial', clientUrl: 'https://www.archstonefinancial.net' });
  check('not a 200', dead.status === 422, String(dead.status));
  // Not "measured === 0": HTTPS is derivable from the URL without reaching the
  // site, so one trivially-true check made a run that learned nothing else look
  // legitimate. What matters is how much of the score rests on nothing.
  check('it says the run was ungrounded',
        dead.json.silentlyFailed.length > dead.json.grounded,
        dead.json.silentlyFailed.length + ' ungrounded vs ' + dead.json.grounded + ' grounded');
  check('and names what would have been counted unfairly',
        /counted against this firm/.test(dead.json.error||''), (dead.json.error||'').slice(0,110));
  // The specific trap: a score looks usable, and an unattended caller will use
  // it. 61 "Critical" from a run that reached nothing is a libel, not a result.
  check('no score is returned at all',
        dead.json.scores === undefined && dead.json.report === undefined);
  check('the reasons it DID record still come back',
        Array.isArray(dead.json.unmeasured) && dead.json.unmeasured.length > 0,
        (dead.json.unmeasured||[]).length + ' with reasons');
  check('it reports how long it took', typeof dead.json.ranMs === 'number',
        (dead.json.ranMs||0) + 'ms');

  console.log('\nD. the run really did drive the whole page');
  const out = await runAudit({
    clientUrl: 'https://www.archstonefinancial.net', clientName: 'Archstone Financial',
    proxy: 'http://127.0.0.1:3987', auditKey: '' });
  check('all forty checks were answered', out.state.checks.length === 40,
        String(out.state.checks.length));
  check('the report assembled, with its three sections',
        !!out.report && out.report.sections.length === 3);
  check('the page threw no errors', (out.pageErrors||[]).length === 0,
        (out.pageErrors||[]).join(' | ') || 'none');
  check('and it knows the run was ungrounded', out.ungrounded === true,
        out.silentlyFailed.length + ' vs ' + out.grounded);
  check('naming every check that would have failed silently',
        out.silentlyFailed.length > 20, out.silentlyFailed.length + ' of 40');
 } catch (e) { console.log('  FAIL  threw: ' + e.message); failures++; }
  console.log(failures?`\n${failures} FAILURE(S)`:'\nall checks passed');
  process.exit(failures?1:0);
}, 500);
