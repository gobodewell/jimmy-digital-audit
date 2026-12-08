// Applying the extension reading AFTER the automatic run.
//
// The run answers what it can reach; a Cloudflare-fronted site refuses it, and
// the extension is the only route that sees the real page. So the order is:
// run, then read the page, then correct. That order was never actually
// supported -- applyExtension was written for a blank form.
//
// take() was `if (val) ck(id)`: tick on true, do NOTHING on false, while
// deleting the unmeasured reason and marking the check measured either way. On
// a blank form that is harmless, because every box starts unticked. After a run
// it inverts the rule the audit is built on -- a real measurement saying "no"
// was discarded, and the guess it disagreed with kept the box AND was promoted
// to measured, which locks out every later correction.
const path=require('path');
const PAGE='file://'+path.resolve(__dirname,'..','index.html');
const { chromium }=require('playwright');
let failures=0;
const check=(l,c,d)=>{console.log((c?'  PASS  ':'  FAIL  ')+l+(d?'   → '+d:'')); if(!c) failures++;};

const reading = extra => JSON.stringify(Object.assign({
  source:'growthline-extension/1.1', host:'archstonefinancial.net', bytes:420000,
  analytics:true, analyticsIds:['G-ABC123'], viewport:true, schema:true,
  schemaTypes:['LocalBusiness'], metaDescription:'An advisory firm.',
  gbpLinks:[], hasFaq:false, hasResources:true, internalLinks:9, socialLinks:{}
}, extra||{}));

(async()=>{
  const b=await chromium.launch({executablePath:require('../chromium-path.js')()});
  const page=await b.newPage();
  const errs=[]; page.on('pageerror',e=>errs.push(e.message));
  await page.goto(PAGE);

  console.log('\nA. a page reading can CORRECT an answer the run got wrong');
  const corrected = await page.evaluate(paste=>{
    // What a run behind Cloudflare leaves: the AI guessed these, because
    // nothing could read the page.
    ck('c-ga'); ck('c-mob'); ck('c-faq');
    const before = ['c-ga','c-mob','c-faq'].map(id =>
      [id, document.getElementById(id).checked]);
    document.getElementById('extPaste').value = paste;
    applyExtension();
    return {
      before,
      after: ['c-ga','c-mob','c-faq'].map(id => [id, document.getElementById(id).checked]),
      msg: document.getElementById('extMsg').textContent,
      measured: ['c-ga','c-mob','c-faq'].filter(id => DIRECT.has(id))
    };
  }, reading({ hasFaq:false }));

  check('the run had guessed all three as passes',
        corrected.before.every(([,v])=>v===true), JSON.stringify(corrected.before));
  check('a true reading keeps the pass',
        corrected.after[0][1]===true && corrected.after[1][1]===true);
  check('a FALSE reading unticks it',
        corrected.after[2][1]===false, 'c-faq is ' + corrected.after[2][1]);
  check('the correction is named, not silently applied',
        /Corrected to NO/.test(corrected.msg), corrected.msg.slice(0,140));
  check('all three now count as measured', corrected.measured.length===3,
        corrected.measured.join(', '));

  console.log('\nB. correcting the audit invalidates what was signed off against it');
  const stale = await page.evaluate(paste=>{
    resetAudit();
    document.getElementById('clientName').value='Archstone Financial';
    document.getElementById('clientURL').value='https://www.archstonefinancial.net';
    document.getElementById('preparer').value='Jimmy Hampton';
    ck('c-faq');
    AD.coverSummary='Your digital presence is strong, scoring 96 out of 100.';
    document.getElementById('ack-judgment').checked = true;
    // A reading is a required step now, so "already signed off" means one had
    // been applied. The point of this section is what a LATER reading does to
    // that sign-off, not what the first one does.
    AD.extReading = { at: new Date().toISOString(),
                      url: 'https://www.archstonefinancial.net/' };
    renderApproval();
    const beforeBlockers = approvalState().blockers.length;
    const beforeDl = document.getElementById('dlBtn').disabled;

    document.getElementById('extPaste').value = paste;
    applyExtension();
    const a = approvalState();
    return { beforeBlockers, beforeDl, blockers:a.blockers,
             ack: document.getElementById('ack-judgment').checked,
             dl: document.getElementById('dlBtn').disabled,
             summaryKept: AD.coverSummary };
  }, reading({ hasFaq:false }));

  check('it was approved and downloadable first',
        stale.beforeBlockers===0 && stale.beforeDl===false,
        stale.beforeBlockers+' blockers, download enabled '+(!stale.beforeDl));
  check('the sign-off is cleared', stale.ack===false);
  check('download is blocked again', stale.dl===true);
  check('and it says the summary is now out of date',
        stale.blockers.some(x=>/written again/.test(x)), stale.blockers.join('; '));
  // Cleared, not deleted: the preparer should see what it used to say while
  // deciding what it should say now.
  check('the old summary is still there to read', /scoring 96/.test(stale.summaryKept||''));

  console.log('\nC. rewriting the summary clears the block');
  const rewritten = await page.evaluate(()=>{
    AD.coverSummary='Your digital presence is on track, scoring 88 out of 100.';
    AD.coverSummaryStale=false;              // what runCoverSummary sets
    renderApproval();
    const a=approvalState();
    return { blockers:a.blockers, dl:document.getElementById('dlBtn').disabled };
  });
  check('the summary block is gone',
        !rewritten.blockers.some(x=>/written again/.test(x)), rewritten.blockers.join('; ')||'none');
  // The judgement acknowledgement is still required -- it was cleared on
  // purpose and only a person can set it again.
  check('but the sign-off still has to be given again',
        rewritten.blockers.some(x=>/Claude/.test(x)) && rewritten.dl===true,
        rewritten.blockers.join('; '));

  console.log('\nD. a reading that changes nothing disturbs nothing');
  const noop = await page.evaluate(paste=>{
    resetAudit();
    ['c-ga','c-mob','c-sch','c-meta','c-res'].forEach(ck);
    setCk('c-faq', false); setCk('c-lnk', true);
    AD.coverSummary='A summary.';
    document.getElementById('ack-judgment').checked = true;
    document.getElementById('extPaste').value = paste;
    applyExtension();
    return { stale: !!AD.coverSummaryStale,
             ack: document.getElementById('ack-judgment').checked,
             msg: document.getElementById('extMsg').textContent };
  }, reading({ hasFaq:false, internalLinks:9 }));
  check('nothing was corrected, so the summary stands', noop.stale===false);
  check('and the sign-off stands', noop.ack===true);
  check('the message says nothing was changed',
        !/Corrected to NO/.test(noop.msg), noop.msg.slice(0,120));

  console.log('\nE. page health');
  check('zero page errors', errs.length===0, errs.join(' | ')||'none');

  await b.close();
  console.log(failures?`\n${failures} FAILURE(S)`:'\nall checks passed');
  process.exit(failures?1:0);
})();
