// Reopening a filed audit brought back every ticked box and not one finding:
// metric tiles showing dashes, follower counts at zero, the evidence panels
// hidden and all three AI reviews reading "Not run yet" -- above a heading
// saying "Score 96 - 34 of 40 checks passed". That reads as a broken save, and
// it was two separate faults.
//
// The follower counts were genuinely never saved: m-fb, m-lif, m-ig and m-yt
// are inputs, and they were missing from STATE_FIELDS. A rebuilt report would
// have printed those zeros as measurements.
//
// Everything else WAS saved -- the filed row carries 41 AD keys including da,
// traffic, lh and all three reviews -- but applyState never painted it back.
// The functions that draw the panels live inside the runners and take the API
// response as an argument, which is not what gets saved.
const path=require('path');
const PAGE='file://'+path.resolve(__dirname,'..','index.html');
const { chromium }=require('playwright');
let failures=0;
const check=(l,c,d)=>{console.log((c?'  PASS  ':'  FAIL  ')+l+(d?'   → '+d:'')); if(!c) failures++;};

(async()=>{
  const b=await chromium.launch({executablePath:require('../chromium-path.js')()});
  const page=await b.newPage();
  const errs=[]; page.on('pageerror',e=>errs.push(e.message));
  await page.goto(PAGE);

  console.log('\nA. an audit with findings on screen is captured whole');
  const cap = await page.evaluate(()=>{
    document.getElementById('clientName').value='Archstone Financial';
    document.getElementById('clientURL').value='https://www.archstonefinancial.net';
    document.getElementById('clientCity').value='Worcester, MA';
    // Pulled by the audit, then correctable by hand -- real data, and the part
    // that was being silently dropped.
    document.getElementById('m-fb').value='412';
    document.getElementById('m-lif').value='1860';
    document.getElementById('m-ig').value='95';
    document.getElementById('m-yt').value='7';
    document.getElementById('h-li').value='https://linkedin.com/company/archstone-financial';

    // What a finished run leaves on screen.
    setMV('da', 21, true); setMV('kw', '340', true); setMV('tr', '1,403', true);
    setMV('bl', '2,110', true); setMV('rd', '64', true);
    setMV('spd', '2.1s', true); setMV('sz', '4.4MB', false); setMV('ps', 72, true);
    document.getElementById('ai-vis-text').innerHTML =
      '<p>Archstone ranks for 340 terms and holds a domain authority of 21.</p>';
    document.getElementById('ai-vis-status').textContent='done';
    document.getElementById('ai-vis-status').className='badge bg';
    document.getElementById('ai-web-text').innerHTML='<p>The homepage is 4.4MB.</p>';
    document.getElementById('ai-web-status').textContent='done';
    document.getElementById('ai-soc-text').innerHTML='<p>LinkedIn is the active channel.</p>';
    document.getElementById('ai-soc-status').textContent='done';
    const panel=(block,body,html)=>{
      document.getElementById(block).style.display='';
      const e=document.getElementById(body); if(e) e.innerHTML=html;
    };
    panel('crawl-block','crawl-body','<div>Google Analytics: yes — found in network requests</div>');
    panel('dirs-block','dirs-body','<div>7 of 12 free directories claimed</div>');
    panel('schema-block','schema-body','<div>LocalBusiness, FAQPage</div>');
    panel('tech-block','tech-body','<div>WordPress · Cloudflare</div>');
    panel('weight-block','weight-body','<div>hero.jpg — 1.2MB</div>');
    panel('aiment-block','aiment-body','<div>Cited in 3 of 10 Google AI answers</div>');
    document.getElementById('gbp-block').style.display='';
    document.getElementById('gbp-details').innerHTML='<span class="badge bp">41 reviews</span>';
    document.getElementById('cover-summary').textContent='Your digital presence is strong, scoring 96.';

    CHECKS.forEach((c,n)=>{ const e=document.getElementById(c.id); if(e) e.checked = n%3!==0; });
    UNK.set('c-ga','the homepage returned a Cloudflare challenge');
    DIRECT.add('c-spd');
    AD.da=21; AD.traffic=1403; AD.coverSummary='Your digital presence is strong, scoring 96.';
    AD.aiVisibility='Archstone ranks for 340 terms.';
    recalc();
    return auditState();
  });

  check('the record is versioned for the new shape', cap.v===2, String(cap.v));
  const f=Object.fromEntries(cap.fields);
  check('follower counts are in the record',
        f['m-fb']==='412' && f['m-lif']==='1860' && f['m-ig']==='95' && f['m-yt']==='7',
        ['m-fb','m-lif','m-ig','m-yt'].map(k=>k+'='+(f[k]||'MISSING')).join(' '));
  check('the findings are in the record', (cap.out||[]).length>20, String((cap.out||[]).length)+' elements');
  const kb=Math.round(JSON.stringify(cap).length/1024);
  check('and it is still a sane size', kb>0 && kb<400, kb+'KB');

  console.log('\nB. reopening it brings the findings back, not just the ticks');
  const back = await page.evaluate(st=>{
    resetAudit();                       // prove nothing survives by accident
    const blankDa = document.getElementById('m-da').textContent;
    applyState(st);
    const vis = id => getComputedStyle(document.getElementById(id)).display!=='none';
    return {
      blankDa,
      fb:getVal('m-fb'), li:getVal('m-lif'), ig:getVal('m-ig'), yt:getVal('m-yt'),
      da:document.getElementById('m-da').textContent,
      daCls:document.getElementById('m-da').className,
      kw:document.getElementById('m-kw').textContent,
      tr:document.getElementById('m-tr').textContent,
      sz:document.getElementById('m-sz').textContent,
      szCls:document.getElementById('m-sz').className,
      aiVis:document.getElementById('ai-vis-text').textContent,
      aiVisBadge:document.getElementById('ai-vis-status').textContent,
      aiWeb:document.getElementById('ai-web-text').textContent,
      aiSoc:document.getElementById('ai-soc-text').textContent,
      shown:['gbp-block','dirs-block','crawl-block','schema-block',
             'tech-block','weight-block','aiment-block'].filter(vis),
      crawl:document.getElementById('crawl-body').textContent,
      dirs:document.getElementById('dirs-body').textContent,
      gbp:document.getElementById('gbp-details').textContent,
      cover:document.getElementById('cover-summary').textContent,
      name:getVal('clientName'),
      ticked:CHECKS.filter(c=>(document.getElementById(c.id)||{}).checked).length,
      unk:[...UNK.entries()], direct:[...DIRECT]
    };
  }, cap);

  check('the reset really did blank the tiles first', back.blankDa!=='21', back.blankDa);
  check('follower counts come back',
        back.fb==='412' && back.li==='1860' && back.ig==='95' && back.yt==='7',
        'fb '+back.fb+', li '+back.li+', ig '+back.ig+', yt '+back.yt);
  check('metric tiles come back', back.da==='21' && back.kw==='340' && back.tr==='1,403',
        back.da+' / '+back.kw+' / '+back.tr);
  check('and keep their pass-fail colour', /good/.test(back.daCls) && /bad/.test(back.szCls),
        back.daCls+' | '+back.szCls);
  check('the three AI reviews come back',
        /340 terms/.test(back.aiVis) && /4\.4MB/.test(back.aiWeb) && /LinkedIn/.test(back.aiSoc));
  check('with their badges', back.aiVisBadge==='done', back.aiVisBadge);
  check('every evidence panel is shown again', back.shown.length===7, back.shown.join(', '));
  check('the crawl evidence is intact', /Google Analytics: yes/.test(back.crawl), back.crawl);
  check('the directory count is intact', /7 of 12/.test(back.dirs), back.dirs);
  check('the GBP panel is intact', /41 reviews/.test(back.gbp), back.gbp);
  check('the cover summary is intact', /scoring 96/.test(back.cover), back.cover);
  check('the answers still come back too', back.ticked>0 && back.name==='Archstone Financial',
        back.ticked+' ticked');
  check('unmeasured reasons still come back',
        back.unk.length===1 && /Cloudflare/.test(back.unk[0][1]) && back.direct.includes('c-spd'));

  console.log('\nC. an audit filed before any of this still opens');
  // Three rows already exist with no `out` and no follower counts. They must
  // load as what they are -- answers without findings -- not throw.
  const legacy = await page.evaluate(st=>{
    const old = JSON.parse(JSON.stringify(st));
    old.v = 1; delete old.out;
    old.fields = old.fields.filter(([k]) => !['m-fb','m-lif','m-ig','m-yt'].includes(k));
    resetAudit();
    let threw = null;
    try { applyState(old); } catch(e) { threw = e.message; }
    return { threw, name:getVal('clientName'),
             ticked:CHECKS.filter(c=>(document.getElementById(c.id)||{}).checked).length,
             da:document.getElementById('m-da').textContent,
             fb:getVal('m-fb') };
  }, cap);
  check('it does not throw', legacy.threw===null, legacy.threw||'no error');
  check('its answers still load', legacy.name==='Archstone Financial' && legacy.ticked>0,
        legacy.ticked+' ticked');
  check('and it honestly shows no findings, rather than inventing them',
        legacy.da!=='21' && !legacy.fb, 'DA tile "'+legacy.da+'", followers "'+legacy.fb+'"');

  console.log('\nD. page health');
  check('zero page errors', errs.length===0, errs.join(' | ')||'none');

  await b.close();
  console.log(failures?`\n${failures} FAILURE(S)`:'\nall checks passed');
  process.exit(failures?1:0);
})();
