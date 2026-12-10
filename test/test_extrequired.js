// The page reading is a required step before a report can be downloaded.
//
// Nine checks are a judgement until something reads the page, and on a site
// that refuses the server that judgement is made with nothing in front of it.
// The approval gate already blocks on the two other ways an untrue statement
// reaches a client; a report produced with no reading at all is the same
// class of problem, so it blocks on that too.
//
// The second half matters as much as the first. A reading still in the
// clipboard from the LAST client's tab would satisfy a naive "has a reading
// been applied" gate while answering nine checks about someone else's
// website -- quietly, and in a document with this client's name on it.
const path=require('path');
const PAGE='file://'+path.resolve(__dirname,'..','index.html');
const { chromium }=require('playwright');
let failures=0;
const check=(l,c,d)=>{console.log((c?'  PASS  ':'  FAIL  ')+l+(d?'   → '+d:'')); if(!c) failures++;};

// A minimal reading the app will accept, for whichever site is named.
const reading = url => JSON.stringify({
  source:'growthline-extension/1.3.0', url,
  analytics:true, viewport:true, schema:false, metaDescription:'x',
  text:'Some page text.', headings:['Welcome']
});

(async()=>{
  const b=await chromium.launch({executablePath:require('../chromium-path.js')()});
  const page=await b.newPage();
  const errs=[]; page.on('pageerror',e=>errs.push(e.message));
  await page.goto(PAGE);

  // Everything the gate asks for EXCEPT a reading.
  const setup = () => page.evaluate(()=>{
    resetAudit();
    document.getElementById('clientName').value='Archstone Financial';
    document.getElementById('clientURL').value='https://www.archstonefinancial.net';
    document.getElementById('preparer').value='Jimmy Hampton';
    AD.coverSummary='Your digital presence is on track.';
    document.getElementById('ack-judgment').checked=true;
    renderApproval();
    const a=approvalState();
    return { blockers:a.blockers, dl:document.getElementById('dlBtn').disabled };
  });

  console.log('\nA. without a reading, the download is blocked');
  const before=await setup();
  check('the download button is disabled', before.dl===true, String(before.dl));
  check('and the reason names the extension',
        before.blockers.some(x=>/page reading from the browser extension/.test(x)),
        before.blockers.join('; ')||'no blockers');
  // If anything ELSE were missing this test would prove nothing about the
  // reading, so pin that the reading is the only thing left.
  check('and it is the only thing still missing', before.blockers.length===1,
        before.blockers.join('; '));

  console.log('\nB. applying a reading for this site releases it');
  const after=await page.evaluate(paste=>{
    document.getElementById('extPaste').value=paste;
    applyExtension();
    const a=approvalState();
    return { blockers:a.blockers, dl:document.getElementById('dlBtn').disabled,
             recorded:!!AD.extReading, url:AD.extReading && AD.extReading.url };
  }, reading('https://www.archstonefinancial.net/services'));
  check('the reading is recorded', after.recorded, after.url||'nothing');
  // The WHOLE reading, not a summary of it. AD.extReading is the payload the
  // extension produced, and AD goes into auditState() and from there into the
  // audits table -- so this is what a reopened audit gets back, and the only
  // record of what the page actually said on the day. A two-field
  // {at, url} summary passed every other check in this file while throwing
  // all of it away.
  const kept=await page.evaluate(()=>({
    isPayload: !!(AD.extReading && AD.extReading.source),
    keys: Object.keys(AD.extReading||{}).length,
    text: !!(AD.extReading||{}).text,
    pageText: !!AD.pageText,
    at: !!AD.extReadingAt,
    inState: (()=>{ const st=auditState();
      return !!(st.AD && st.AD.extReading && st.AD.extReading.source); })()
  }));
  check('what is kept is the reading itself, not a summary', kept.isPayload,
        kept.keys+' keys');
  check('including the page text it carried', kept.text && kept.pageText);
  check('and when it was applied', kept.at);
  // The point of all of it: it has to survive into what gets saved.
  check('and it is inside auditState(), which is what the audits table stores',
        kept.inState);
  // Not "no blockers remain". Applying a reading CHANGES answers, and by
  // design that invalidates a cover summary written against the old ones and
  // clears the sign-off. Those re-open correctly and are another test's
  // subject; what this one proves is that the reading requirement itself is
  // satisfied.
  check('the page-reading blocker is gone',
        !after.blockers.some(x=>/page reading/.test(x)), after.blockers.join('; ')||'none');

  // And once the sign-off is redone against the corrected answers, it finishes.
  const done=await page.evaluate(()=>{
    AD.coverSummary='Rewritten against the corrected answers.';
    AD.coverSummaryStale=false;
    document.getElementById('ack-judgment').checked=true;
    const u=document.getElementById('ack-unmeasured'); if (u) u.checked=true;
    renderApproval();
    const a=approvalState();
    return { blockers:a.blockers, dl:document.getElementById('dlBtn').disabled };
  });
  check('no blockers remain once it is signed off again',
        done.blockers.length===0, done.blockers.join('; ')||'none');
  check('and the download is enabled', done.dl===false, String(done.dl));

  console.log('\nC. a reading of a DIFFERENT site does not count');
  const wrong=await page.evaluate(paste=>{
    resetAudit();
    document.getElementById('clientName').value='Archstone Financial';
    document.getElementById('clientURL').value='https://www.archstonefinancial.net';
    document.getElementById('preparer').value='Jimmy Hampton';
    AD.coverSummary='Your digital presence is on track.';
    document.getElementById('ack-judgment').checked=true;
    document.getElementById('extPaste').value=paste;
    applyExtension();
    const a=approvalState();
    return { blockers:a.blockers, dl:document.getElementById('dlBtn').disabled };
  }, reading('https://www.totuswm.com/'));
  check('the download stays blocked', wrong.dl===true, String(wrong.dl));
  check('and the message names the site it actually came from',
        wrong.blockers.some(x=>/totuswm\.com/.test(x)), wrong.blockers.join('; '));

  console.log('\nD. www and a deep path still count as the same site');
  // The reading is of a PAGE; the audit names a SITE. Blocking because one
  // said www and the other did not would be a gate that fires on nothing.
  const variants=await page.evaluate(()=>{
    const out=[];
    for (const [site, read] of [
      ['https://archstonefinancial.net',        'https://www.archstonefinancial.net/about'],
      ['https://www.archstonefinancial.net',    'https://archstonefinancial.net/'],
      ['archstonefinancial.net',                'https://www.archstonefinancial.net/']
    ]) {
      document.getElementById('clientURL').value=site;
      AD.extReading={ at:new Date().toISOString(), url:read };
      out.push({ site, read, ok:extReadingOk() });
    }
    return out;
  });
  variants.forEach(v=>check('"'+v.site+'" accepts a reading of '+v.read, v.ok));

  console.log('\nE. reopening an audit shows the reading again');
  // It was always saved; nothing ever put it back on screen, so a reopened
  // audit showed an empty paste box and no sign a reading had been applied.
  // Data that is present and invisible reads exactly like data that was lost.
  const reopened=await page.evaluate(paste=>{
    resetAudit();
    document.getElementById('clientName').value='Archstone Financial';
    document.getElementById('clientURL').value='https://www.archstonefinancial.net';
    document.getElementById('extPaste').value=paste;
    applyExtension();
    const saved=auditState();          // what the audits table stores
    resetAudit();                      // close it
    const afterClose={ box:document.getElementById('extPaste').value,
                       msg:document.getElementById('extMsg').textContent };
    applyState(saved);                 // reopen it
    return { afterClose,
             box:document.getElementById('extPaste').value,
             msg:document.getElementById('extMsg').textContent,
             parses:(()=>{ try { return !!JSON.parse(
               document.getElementById('extPaste').value).source; }
               catch(e){ return false; } })() };
  }, reading('https://www.archstonefinancial.net/services'));
  check('closing it empties the box', reopened.afterClose.box==='', reopened.afterClose.box.slice(0,40));
  check('and clears the applied line', reopened.afterClose.msg==='', reopened.afterClose.msg.slice(0,40));
  check('reopening puts the reading back in the box', reopened.box.length>0,
        reopened.box.length+' chars');
  check('and it is the real reading, not a stub', reopened.parses);
  check('with a line saying when and from where',
        /Reading applied/.test(reopened.msg) && /archstonefinancial/.test(reopened.msg),
        reopened.msg.slice(0,90));

  console.log('\nF. starting a new audit clears it');
  const cleared=await page.evaluate(()=>{
    resetAudit();
    return { recorded:!!AD.extReading,
             blocked:approvalState().blockers.some(x=>/page reading/.test(x)) };
  });
  check('no reading is carried over', cleared.recorded===false);
  check('and the next audit is blocked again until one is applied', cleared.blocked);

  check('zero page errors', errs.length===0, errs.join(' | ')||'none');
  await b.close();
  console.log(failures?`\n${failures} FAILURE(S)`:'\nall checks passed');
  process.exit(failures?1:0);
})();
