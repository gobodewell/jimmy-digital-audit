// The audit's rule is that something unmeasured is never reported as failed.
// Every source obeyed it -- PageSpeed, the sitemap, the Google listing, the
// markup reads -- except the one place it was written as a prompt.
//
// The website review asked ten yes/no questions and the instructions said "if
// you did not fetch evidence for an item, mark it false". The answer form had
// no third option. So a site that refused the fetch came back false ten times,
// and the client was told their firm had no FAQs, no blog, poor photos and no
// analytics -- 43 points of findings about a page nobody could open.
const path = require('path');
const PAGE = 'file://' + path.resolve(__dirname, '..', 'index.html');
const { chromium } = require('playwright');
let failures = 0;
const check = (l, c, d) => {
  console.log((c ? '  PASS  ' : '  FAIL  ') + l + (d ? '   → ' + d : ''));
  if (!c) failures++;
};

const IDS = ['c-nav','c-lnk','c-pho','c-hdl','c-cta','c-res','c-faq','c-rcta','c-awd'];

(async () => {
  const b = await chromium.launch({ executablePath: require('../chromium-path.js')() });
  const page = await b.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(PAGE);

  // Drive the handler with a given JSON verdict, as claudeStream would.
  const apply = json => page.evaluate(([j, ids]) => {
    UNK.clear(); DIRECT.clear();
    ids.forEach(id => { document.getElementById(id).checked = false; });
    window.claudeStream = async () => '---JSON---\n' + JSON.stringify(j) + '\n---END---';
    return runAIWebsite('Test Firm', 'https://x.com').then(() => ({
      state: ids.map(id => ({
        id, checked: document.getElementById(id).checked, unk: UNK.get(id) || null }))
    }));
  }, [json, IDS]);

  console.log('\nA. the site could not be read — nothing is asserted against it');
  let r = await apply({ fetched: false, nav: null, linkedContent: null, photos: null,
    headlines: null, ctas: null, resources: null, faqs: null, reviewCTA: null,
    awards: null, analytics: null, notes: 'The site returned a challenge page.' });
  check('none are ticked', r.state.every(s => !s.checked));
  check('ALL nine are unmeasured, not failed', r.state.every(s => s.unk),
        JSON.stringify(r.state.filter(s => !s.unk).map(s => s.id)));
  check('and the reason says the site would not load',
        /could not load the site/.test(r.state[0].unk || ''), r.state[0].unk);

  console.log('\nB. the site WAS read — a no is a real finding again');
  r = await apply({ fetched: true, nav: true, linkedContent: true, photos: false,
    headlines: false, ctas: true, resources: false, faqs: false, reviewCTA: true,
    awards: false, analytics: true, notes: 'Read the site.' });
  const by = id => r.state.find(s => s.id === id);
  check('the trues are ticked', by('c-nav').checked && by('c-cta').checked && by('c-rcta').checked);
  check('the falses are findings, not blanks',
        !by('c-pho').checked && !by('c-pho').unk, JSON.stringify(by('c-pho')));
  check('nothing is wrongly unmeasured', r.state.every(s => s.checked || !s.unk),
        JSON.stringify(r.state.filter(s => s.unk).map(s => s.id)));

  console.log('\nC. a partial read — only what it could not reach goes unmeasured');
  r = await apply({ fetched: true, nav: true, linkedContent: true, photos: true,
    headlines: true, ctas: true, resources: null, faqs: null, reviewCTA: true,
    awards: false, analytics: true, notes: 'Could not reach the blog.' });
  check('the two it could not reach are unmeasured',
        by('c-res').unk && by('c-faq').unk, JSON.stringify([by('c-res'), by('c-faq')]));
  check('the explicit no is still a finding', !by('c-awd').checked && !by('c-awd').unk);
  check('and the rest are ticked', by('c-nav').checked && by('c-pho').checked);

  console.log('\nD. a field the model simply left out is not a failure either');
  r = await apply({ fetched: true, nav: true, notes: 'Short answer.' });
  check('the missing ones are unmeasured',
        IDS.filter(i => i !== 'c-nav').every(i => by(i).unk),
        JSON.stringify(r.state.filter(s => !s.unk).map(s => s.id)));

  console.log('\nE. page health');
  check('zero page errors', errs.length === 0, errs.join(' | ') || 'none');
  await b.close();
  console.log(failures ? `\n${failures} FAILURE(S)` : '\nall checks passed');
  process.exit(failures ? 1 : 0);
})();
