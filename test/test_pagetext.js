// The page text the reader captures, and the model that never saw it.
//
// The extension collects 12,000 characters of rendered homepage text and the
// first 25 headings. AD.pageText has been written since the day it was added
// and read by nothing. The comment above it says it exists "for the passes
// that read rather than measure" -- which is exactly what was not happening:
// the model was left to web_fetch the site from infrastructure these firms'
// WAFs refuse, and answered null on 8 of 32 runs because it never saw the page.
//
// The sequencing is the whole problem and the reason this needed more than a
// one-line wiring. The AI passes run in Phase 2 of the automated run; the
// reader's text arrives later, when a person pastes it. At the moment the
// prompt is built AD.pageText is empty and always was, so handing the prompt a
// variable that is never set would have been a fix that looks done and changes
// nothing.
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

let failures = 0;
const check = (l, c, d) => {
  console.log((c ? '  PASS  ' : '  FAIL  ') + l + (d ? '   → ' + d : ''));
  if (!c) failures++;
};

(async () => {
  const b = await chromium.launch({ executablePath: require('../chromium-path.js')() });
  const p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + path.resolve(__dirname, '..', 'index.html'));

  console.log('\nA. with no reading, the prompt is unchanged');
  let r = await p.evaluate(() => {
    AD.pageText = null; AD.pageHeadings = null;
    return pageEvidence();
  });
  check('nothing is appended', r === '', JSON.stringify(r).slice(0, 60));

  console.log('\nB. with a reading, the homepage goes in the prompt');
  r = await p.evaluate(() => {
    AD.pageText = 'Retire five years earlier. Schedule a consultation. ' +
                  'Frequently asked questions: What does a fiduciary do?';
    AD.pageHeadings = ['Retire five years earlier', 'Our Process', 'FAQs'];
    return pageEvidence();
  });
  check('the rendered text is included', /Retire five years earlier/.test(r));
  check('and the headings, in order',
        /Our Process/.test(r) && /FAQs/.test(r));
  check('it says where the text came from, so the model can weigh it',
        /captured this from the live site/.test(r));
  check('and that it is not subject to whatever blocks a fetch',
        /not subject to whatever blocks a fetch/.test(r));

  console.log('\nC. it must not turn one page into a verdict on the whole site');
  // The text is whichever page the reviewer had open. A thing that lives on an
  // About or Services page being absent from it is not a finding.
  check('absence on this page is explicitly NOT a finding',
        /Absence here is not a finding/.test(r));
  check('and the model is told to answer null in that case',
        /the answer is still null/.test(r));
  check('while naming what the homepage CAN settle',
        /nav labels that\s+name a Blog/.test(r.replace(/\s+/g, ' ')) ||
        /headlines/.test(r));

  console.log('\nD. both model passes receive it');
  const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  check('the website pass appends it',
        (src.match(/\+ pageEvidence\(\)/g) || []).length === 2,
        (src.match(/\+ pageEvidence\(\)/g) || []).length + ' call sites');
  check('and the visibility pass can now answer null at all',
        /"sitemap": true or false or null/.test(src));
  check('with the rule that says why that matters',
        /NEVER answer false because you\s*\n?could not look/.test(src));

  console.log('\nE. the text is useless unless the model is asked again');
  check('a re-run of the two passes exists',
        /async function rerunModelPasses/.test(src));
  check('it runs both, not just one',
        /runAIVisibility\(a\.name, a\.url\)[\s\S]{0,80}runAIWebsite\(a\.name, a\.url\)/
          .test(src.slice(src.indexOf('rerunModelPasses'))));
  check('and re-reads the answers afterwards rather than leaving them stale',
        /rerunModelPasses[\s\S]{0,700}buildReport\(\)/.test(src));

  console.log('\nF. offered, not forced — and only when it would buy something');
  r = await p.evaluate(() => {
    UNK.clear();
    AD.pageText = 'some text';
    const slot = document.getElementById('ext-rerun-slot');
    slot.innerHTML = '';
    // Nothing unanswered: a re-read cannot change anything.
    document.getElementById('extPaste').value = JSON.stringify(
      { source: 'growthline-extension/1.0', text: 'some text' });
    applyExtension();
    const none = slot.innerHTML;
    // Now with a check the model could not answer.
    unk('c-faq', 'the model could not load the site');
    applyExtension();
    return { none, offered: slot.innerHTML };
  });
  check('no button when every model check is answered', r.none === '',
        r.none.slice(0, 50));
  check('a button when some are not', /ext-rerun/.test(r.offered));

  console.log('\nF2. the paste sits where the work actually happens');
  // Setup is what you fill in before pressing Run, and the run is automatic
  // from there. Pasting a reading is a manual step taken afterwards, against
  // results already on screen. Under Client info it read as something required
  // before starting, which is the one thing it is not.
  r = await p.evaluate(() => {
    const ta = document.getElementById('extPaste');
    const card = ta.closest('.card');
    return { pane: (ta.closest('.tp') || {}).id,
             next: card.nextElementSibling &&
                   card.nextElementSibling.querySelector('.ct').textContent.trim() };
  });
  check('it is on the Export tab, not Setup', r.pane === 'tp-export', r.pane);
  check('and directly above the cover summary', r.next === 'Cover summary', r.next);

  console.log('\nG. the pasted reading never reaches the DOM as markup');
  // extMsg is assigned with textContent and the button lives in its own slot,
  // because that message is built from the pasted JSON.
  check('extMsg is still set as text, not HTML',
        /msg\.textContent = \[/.test(src) && !/msg\.innerHTML = \[/.test(src));
  check('and the slot\'s markup carries nothing from the paste',
        /slot\.innerHTML = \(AD\.pageText[\s\S]{0,260}Re-read with this text<\/button>'/.test(src));
  r = await p.evaluate(() => {
    document.getElementById('extPaste').value = JSON.stringify({
      source: 'growthline-extension/1.0', host: '<img src=x onerror=alert(1)>',
      bytes: 10, text: 't' });
    applyExtension();
    return document.getElementById('extMsg').innerHTML;
  });
  check('a hostile host string is escaped, not rendered',
        !/<img/.test(r) && /&lt;img/.test(r), r.slice(-60));

  check('zero page errors', errs.length === 0, errs.join(' | ') || 'none');
  await b.close();
  console.log();
  console.log(failures ? failures + ' check(s) failed' : 'all checks passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.log('  FAIL  threw: ' + e.message); process.exit(1); });
