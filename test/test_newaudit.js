// "New audit" has to mean a new audit. The nav item said New Audit but only
// switched to the page, so finishing one firm and clicking it showed that
// firm's findings under a heading promising a blank one -- and the Export tab
// still read "Approved by <name>. Ready to download." over it.
//
// This pins the two halves the user asked for: New audit resets and asks
// first, Current audit navigates without touching anything and says whose
// audit it is holding.
const path=require('path');
const PAGE='file://'+path.resolve(__dirname,'..','index.html');
const { chromium }=require('playwright');
let failures=0;
const check=(l,c,d)=>{console.log((c?'  PASS  ':'  FAIL  ')+l+(d?'   → '+d:'')); if(!c) failures++;};

// Fills a finished-looking audit: client, answers, an unmeasured reason, the
// evidence blocks a run reveals, and a signed-off approval card.
const RUN = () => {
  document.getElementById('clientName').value='Archstone Financial';
  document.getElementById('clientURL').value='https://www.archstonefinancial.net';
  document.getElementById('clientCity').value='Worcester, MA';
  document.getElementById('preparer').value='Jimmy';
  document.getElementById('n-web').value='Homepage is behind Cloudflare.';
  document.getElementById('man-spd').value='4.2';
  document.getElementById('h-li').value='https://linkedin.com/company/archstone';
  CHECKS.forEach((c,n)=>{ const e=document.getElementById(c.id); if(e) e.checked = n%3!==0; });
  UNK.set('c-ga','the homepage returned a Cloudflare challenge');
  DIRECT.add('c-spd');
  AD.da=21; AD.traffic=1403; AD.coverSummary='A summary of the last firm.';
  ['gbp-block','dirs-block','crawl-block','schema-block','aiment-block',
   'aivis-block','tech-block','weight-block','stepsWrap'].forEach(id=>{
     const e=document.getElementById(id); if(e) e.style.display='';
   });
  document.getElementById('ai-vis-text').textContent='The last firm ranks for 12 terms.';
  document.getElementById('ai-vis-status').textContent='done';
  document.getElementById('cover-summary').textContent='A summary of the last firm.';
  document.getElementById('ack-judgment').checked=true;
  // Required now, and part of what makes this fixture a signed-off audit.
  AD.extReading={ at:new Date().toISOString(), url:'https://www.archstonefinancial.net/' };
  renderApproval();
  // renderApproval writes this one, and it is required because c-ga is left
  // unticked above while UNK holds a reason for it. Without it the fixture is
  // one blocker short of signed off and section B proves nothing.
  const un=document.getElementById('ack-unmeasured');
  if (un) { un.checked=true; renderApproval(); }
};

(async()=>{
  const b=await chromium.launch({executablePath:require('../chromium-path.js')()});
  const page=await b.newPage();
  const errs=[]; page.on('pageerror',e=>errs.push(e.message));
  await page.goto(PAGE);
  // Every confirm() answered yes unless a case says otherwise.
  page.on('dialog', d=>d.accept());

  // Taken before anything is typed: the state the page is in on arrival.
  const PRISTINE = await page.evaluate(()=>JSON.stringify(auditState()));
  const diff=(x,y,except=[])=>{
    const a=JSON.parse(x), b=JSON.parse(y), out=[];
    const fa=Object.fromEntries(a.fields||[]), fb=Object.fromEntries(b.fields||[]);
    Object.keys({...fa,...fb}).forEach(k=>{
      if(except.includes(k)) return;
      if(fa[k]!==fb[k]) out.push(k+': "'+(fa[k]||'')+'" vs "'+(fb[k]||'')+'"'); });
    const ca=Object.fromEntries(a.checks||[]), cb=Object.fromEntries(b.checks||[]);
    Object.keys({...ca,...cb}).forEach(k=>{ if(ca[k]!==cb[k]) out.push(k+' ticked'); });
    ['unk','direct','AD'].forEach(k=>{
      if(JSON.stringify(a[k])!==JSON.stringify(b[k])) out.push(k); });
    return out.join('; ') || 'identical';
  };

  console.log('\nA. the nav names the firm it is holding');
  const labels = await page.evaluate(()=>{
    const read=()=>({nav:document.getElementById('nav-current').textContent,
                     title:document.getElementById('audit-title').textContent,
                     sub:document.getElementById('audit-sub').textContent});
    const empty=read();
    document.getElementById('clientName').value='Archstone Financial';
    navCurrent();
    const typed=read();
    CHECKS.slice(0,7).forEach(c=>{const e=document.getElementById(c.id); if(e) e.checked=true;});
    recalc(); navCurrent();
    const ran=read();
    CHECKS.slice(0,7).forEach(c=>{const e=document.getElementById(c.id); if(e) e.checked=false;});
    recalc();
    return {empty,typed,ran};
  });
  check('empty reads as empty', /nothing in progress/.test(labels.empty.nav), labels.empty.nav);
  check('heading starts as New Audit', labels.empty.title==='New Audit', labels.empty.title);
  check('nav names the firm as it is typed', labels.typed.nav==='Archstone Financial', labels.typed.nav);
  check('heading stops claiming to be new', labels.typed.title==='Archstone Financial', labels.typed.title);
  // AD.scores exists from the first recalc, so the obvious test for it made
  // the header announce "Audit run - score 60" over an empty form. A typed
  // name is not a run.
  check('a typed name is not a run', labels.typed.sub==='Not run yet', labels.typed.sub);
  check('and a real run says what it scored', /^Score \d+ \u00b7 \d+ of 40 checks passed$/.test(labels.ran.sub),
        labels.ran.sub);

  console.log('\nB. a reset clears every trace of the previous firm');
  const after = await page.evaluate(RUN_SRC=>{
    eval('(' + RUN_SRC + ')()');
    const before = { blockers: approvalState().blockers.length,
                     dl: document.getElementById('dlBtn').disabled };
    resetAudit();
    const vis = id => { const e=document.getElementById(id);
                        return e ? getComputedStyle(e).display!=='none' : false; };
    return {
      before,
      name: getVal('clientName'), url: getVal('clientURL'), city: getVal('clientCity'),
      note: getVal('n-web'), spd: getVal('man-spd'), handle: getVal('h-li'),
      preparer: getVal('preparer'),
      ticked: CHECKS.filter(c=>(document.getElementById(c.id)||{}).checked).length,
      unk: UNK.size, direct: DIRECT.size,
      // A reload leaves AD={scores:...} as well, so the bar is not "empty" --
      // it is "whatever a reload leaves", checked against PRISTINE below.
      ad: JSON.stringify(auditState()), adKeys: Object.keys(AD).sort().join(','),
      measured: ['da','traffic','keywords','refDomains','gbpReviews','coverSummary',
                 'lh','directories','aiMentions'].filter(k=>AD[k]!=null),
      // The three the old clearAll never hid, because it was hiding three ids
      // that do not exist on the page at all.
      shown: ['gbp-block','dirs-block','crawl-block','schema-block','aiment-block',
              'aivis-block','tech-block','weight-block','stepsWrap'].filter(vis),
      aiText: document.getElementById('ai-vis-text').textContent,
      aiBadge: document.getElementById('ai-vis-status').textContent,
      cover: document.getElementById('cover-summary').textContent,
      out: document.getElementById('outBlock').textContent,
      dl: document.getElementById('dlBtn').disabled,
      apprMsg: document.getElementById('appr-msg').textContent,
      ack: document.getElementById('ack-judgment').checked,
      nav: document.getElementById('nav-current').textContent,
      title: document.getElementById('audit-title').textContent,
      tab: (document.querySelector('.tab.active')||{}).textContent
    };
  }, RUN.toString());

  check('the fixture really was a signed-off audit',
        after.before.blockers===0 && after.before.dl===false,
        'blockers '+after.before.blockers+', download enabled '+(!after.before.dl));
  check('client fields cleared', !after.name && !after.url && !after.city);
  check('notes cleared', !after.note);
  check('hand-entered figures cleared', !after.spd);
  check('social handles cleared', !after.handle);
  check('no answers left ticked', after.ticked===0, String(after.ticked));
  check('unmeasured reasons dropped', after.unk===0 && after.direct===0);
  check('no measured value survives', after.measured.length===0, after.measured.join(', ')||'none');
  check('AD holds only recomputed scores', after.adKeys==='scores', after.adKeys);
  // The whole serialised audit, against the snapshot taken before anything was
  // typed. This is the check that catches the next field someone adds to the
  // page and forgets to reset -- which is how the old clearAll came to be
  // hiding three ids that do not exist and missing three that do.
  // The preparer is the single intended exception, so it is normalised out
  // here and asserted on its own below. Anything else that starts surviving a
  // reset fails this, named.
  const d = diff(PRISTINE, after.ad, ['preparer']);
  check('nothing but the preparer survives a reset', d==='identical', d);
  check('every evidence block hidden', after.shown.length===0, after.shown.join(', ')||'none');
  check('AI review back to not-run', /Not run yet/.test(after.aiText), after.aiText.slice(0,40));
  check('AI badge back to blank', after.aiBadge==='—', after.aiBadge);
  check('cover summary back to not-written', /Not written yet/.test(after.cover));
  check('export preview reset', /Complete the audit/.test(after.out));
  check('download disabled again', after.dl===true);
  check('approval no longer claims a sign-off',
        !/Approved by/.test(after.apprMsg), after.apprMsg.slice(0,60));
  check('acknowledgement unticked', after.ack===false);
  check('nav back to empty', /nothing in progress/.test(after.nav), after.nav);
  check('heading back to New Audit', after.title==='New Audit', after.title);
  check('lands on the Setup tab', after.tab==='Setup', after.tab);
  // The same person runs several in a sitting; retyping their own name is not
  // a safeguard, so this one survives on purpose.
  check('preparer deliberately kept', after.preparer==='Jimmy', after.preparer);

  console.log('\nC. the reset stays inside the audit page');
  const outside = await page.evaluate(RUN_SRC=>{
    eval('(' + RUN_SRC + ')()');
    document.getElementById('aid-input').value='What is their domain authority?';
    document.getElementById('s-at-base').value='appecsRNq6EFnulXq';
    resetAudit();
    return { ask: document.getElementById('aid-input').value,
             base: document.getElementById('s-at-base').value };
  }, RUN.toString());
  check('the assistant ask box is left alone', outside.ask==='What is their domain authority?', outside.ask);
  check('settings are left alone', outside.base==='appecsRNq6EFnulXq', outside.base);

  console.log('\nD. New audit asks before destroying work');
  const asked = await page.evaluate(RUN_SRC=>{
    eval('(' + RUN_SRC + ')()');
    const seen=[]; const real=window.confirm;
    window.confirm = m => { seen.push(m); return false; };   // the user says no
    newAudit();
    const kept = getVal('clientName');
    window.confirm = m => { seen.push(m); return true; };    // and then yes
    newAudit();
    const gone = getVal('clientName');
    window.confirm = real;
    return { seen, kept, gone };
  }, RUN.toString());
  check('it asks', asked.seen.length===2, String(asked.seen.length));
  check('the question names the firm', /Archstone Financial/.test(asked.seen[0]), asked.seen[0].split('\n')[0]);
  check('it says where a delivered audit can be found',
        /History/.test(asked.seen[0]), asked.seen[0].includes('History')?'mentions History':'does not');
  check('declining keeps the audit', asked.kept==='Archstone Financial', asked.kept);
  check('accepting clears it', !asked.gone, asked.gone||'cleared');

  console.log('\nE. an empty audit is not worth a confirmation');
  const quiet = await page.evaluate(()=>{
    resetAudit();
    let asks=0; const real=window.confirm;
    window.confirm = () => { asks++; return true; };
    newAudit();
    // A ticked approval acknowledgement is not audit work and must not count.
    document.getElementById('ack-judgment').checked=true;
    const dirtyFromAck = auditDirty();
    newAudit();
    window.confirm = real;
    return { asks, dirtyFromAck };
  });
  check('nothing to lose, nothing to ask', quiet.asks===0, String(quiet.asks));
  check('an approval tick is not audit work', quiet.dirtyFromAck===false);

  console.log('\nF. Current audit navigates without resetting');
  const nav = await page.evaluate(RUN_SRC=>{
    eval('(' + RUN_SRC + ')()');
    let asks=0; const real=window.confirm;
    window.confirm = () => { asks++; return true; };
    showPage('history');
    showPage('audit');
    window.confirm = real;
    const active = [...document.querySelectorAll('.nb')]
      .filter(b=>b.classList.contains('active')).map(b=>b.dataset.page||'action');
    return { asks, name: getVal('clientName'),
             ticked: CHECKS.filter(c=>(document.getElementById(c.id)||{}).checked).length,
             active };
  }, RUN.toString());
  check('navigating never asks', nav.asks===0);
  check('the audit survives a round trip', nav.name==='Archstone Financial' && nav.ticked>0,
        nav.name+', '+nav.ticked+' ticked');
  // Keyed off data-page now. The old version indexed ['audit','history',
  // 'settings'] by button order, so inserting New audit above them lit up the
  // wrong item for every page.
  check('exactly one nav item is active', nav.active.length===1, nav.active.join(', '));
  check('and it is the right one', nav.active[0]==='audit', nav.active[0]);

  console.log('\nG. Settings and History still light up correctly');
  const pages = await page.evaluate(()=>['settings','history','audit'].map(n=>{
    showPage(n);
    const on=[...document.querySelectorAll('.nb')]
      .filter(b=>b.classList.contains('active')).map(b=>b.dataset.page);
    return n+':'+on.join('+');
  }));
  check('each page lights its own item',
        pages.join(' ')==='settings:settings history:history audit:audit', pages.join(' '));

  console.log('\nI. filing is opt-out, and says what it did');
  const save = await page.evaluate(()=>{
    const box = document.getElementById('save-hist');
    const onByDefault = box.checked;
    box.checked = false;
    // resetAudit clears every checkbox on the page, so this one has to be put
    // back deliberately -- opting out is a decision about one audit, and the
    // safe setting is the one you start from.
    resetAudit();
    const rearmed = document.getElementById('save-hist').checked;
    // The outcome line must be its own element: downloadReportPDF ends with
    // renderApproval(), which rewrites appr-msg, so a result written there was
    // overwritten the instant it was set.
    const r = document.getElementById('dl-result');
    r.textContent = 'Downloaded X \u00b7 filed to history';
    renderApproval();
    const survived = r.textContent;
    resetAudit();
    return { onByDefault, rearmed, survived, cleared: r.textContent,
             counted: CHECKS.some(c=>c.id==='save-hist'),
             inState: (auditState().fields||[]).some(([k])=>k==='save-hist') };
  });
  check('filing is on unless you turn it off', save.onByDefault===true);
  check('a new audit re-arms it', save.rearmed===true);
  check('the result survives renderApproval', /filed to history/.test(save.survived), save.survived);
  check('and a new audit clears it', save.cleared==='', save.cleared||'empty');
  check('it is not counted as an audit answer', save.counted===false && save.inState===false);

  console.log('\nH. page health');
  check('zero page errors', errs.length===0, errs.join(' | ')||'none');

  await b.close();
  console.log(failures?`\n${failures} FAILURE(S)`:'\nall checks passed');
  process.exit(failures?1:0);
})();
