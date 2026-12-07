// The History tab sat on "Looking…" for ever. Not an error, not an empty list
// -- nothing. The free Render instance sleeps after a while, and no call the
// page makes had a deadline, so a request to a waking server simply never came
// back and the page waited for it in silence. Silence reads as a broken
// feature rather than a sleeping server.
const path = require('path');
const PAGE = 'file://' + path.resolve(__dirname, '..', 'index.html');
const { chromium } = require('playwright');
let failures = 0;
const check = (l, c, d) => {
  console.log((c ? '  PASS  ' : '  FAIL  ') + l + (d ? '   → ' + d : ''));
  if (!c) failures++;
};

(async () => {
  const b = await chromium.launch({ executablePath: require('../chromium-path.js')() });
  const page = await b.newPage();
  // A path of its own, answered far later than any deadline under test.
  await page.route('**/__slow*', async route => {
    await new Promise(r => setTimeout(r, 6000));
    route.fulfill({ status:200, contentType:'application/json', body:'{}' });
  });
  await page.route('**/__quick*', route =>
    route.fulfill({ status:200, contentType:'application/json', body:'{"ok":true}' }));
  await page.goto(PAGE);

  const call = (p, opts) => page.evaluate(async ([p, opts]) => {
    const t0 = Date.now();
    try { const r = await pf(p, opts); return { threw:false, status:r.status, ms:Date.now()-t0 }; }
    catch (e) { return { threw:true, name:e.name, msg:e.message, ms:Date.now()-t0 }; }
  }, [p, opts]);

  console.log('\nA. a proxy that does not answer is given up on, not waited for');
  let r = await call('/__slow', { timeout: 1000 });
  check('it threw rather than hanging', r.threw === true, JSON.stringify(r));
  check('at its deadline, not six seconds later', r.ms < 3000, r.ms + 'ms');
  check('and says the free instance sleeps', /sleeps/.test(r.msg || ''), r.msg);
  check('naming how long it waited', /within 1 seconds/.test(r.msg || ''), r.msg);

  console.log('\nB. a call that answers is unaffected');
  r = await call('/__quick', { timeout: 5000 });
  check('resolved', r.threw === false, JSON.stringify(r));
  check('promptly', r.ms < 2000, r.ms + 'ms');

  console.log('\nC. every call has a deadline, even without being given one');
  const src = await page.evaluate(() => pf.toString());
  check('a default is applied', /opts\.timeout \|\| \d+/.test(src), 'none found');
  check('the request carries the abort signal', /signal: ctl\.signal/.test(src));
  check('and the timer is cleared on both paths',
        (src.match(/clearTimeout\(timer\)/g) || []).length >= 2,
        String((src.match(/clearTimeout\(timer\)/g) || []).length) + ' call(s)');

  await b.close();
  console.log(failures ? `\n${failures} FAILURE(S)` : '\nall checks passed');
  process.exit(failures ? 1 : 0);
})();
