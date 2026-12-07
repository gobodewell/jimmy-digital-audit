// The prospect report's skeleton.
//
// It is a second document, not a restyle. The GrowthLine report footers every
// page with "For financial professional use only. Not for use with the
// public." -- and a prospect running their own audit is exactly the public.
// Its disclosure has not been through compliance, so this template renders
// only when a draft is asked for on purpose.
const path=require('path'), fs=require('fs');
const { renderReport, templateInfo } = require(path.join(__dirname,'..','render.js'));
const P = require(path.join(__dirname,'..','assets','report-doc-prospect.js'));
let failures=0;
const check=(l,c,d)=>{console.log((c?'  PASS  ':'  FAIL  ')+l+(d?'   → '+d:'')); if(!c) failures++;};

// A run with all three states present, which is the case the design exists to
// handle and the one a two-state design silently breaks.
const DATA = {
  firm:'Archstone Financial', url:'https://www.archstonefinancial.net',
  reviewed:'10/02/2026', summary:'On track.', preparedBy:'Jimmy Hampton',
  kpiPassed:'26 of 40', needWork:'14 items', aeoPassed:'12 of 19',
  failedCount:14, ptsAvailable:'+8 pts', projected:94, projectedBand:'Strong',
  scores:{ overall:86, band:'On track', v:84, w:85, s:90, passed:26, total:40,
           aeoPassed:12, aeoTotal:19, floor:60, prior:null },
  actions:[{ title:'A New Website Update May help', q:'Is the site loaded in under 3 seconds?',
             why:'Upgrading your website technology may reduce technical issues.',
             pts:2, cat:'Website Performance', effort:'Medium effort', aeo:false }],
  sections:['Company Visibility','Website Performance','Social Media'].map((name,i)=>({
    name, weight:[0.4,0.35,0.25][i], score:[84,85,90][i], band:'On track',
    passed:[10,8,8][i], total:[15,13,12][i],
    blurb:'A blurb.', intro:'An intro.', legend:'',
    tiles:[{label:'Business listings', value:null, unit:'', good:'Above 3 is good', ok:null},
           {label:'Domain authority', value:21, unit:'', good:'Above 5 is good', ok:true},
           {label:'Homepage size', value:4.4, unit:'MB', good:'Under 3MB', ok:false},
           {label:'Reviews', value:41, unit:'', good:'', ok:true}],
    groups:[{ name:'A group', items:[
        {state:'pass', q:'A question that passed?', aeo:1, note:null},
        {state:'fail', q:'A question that failed?', aeo:0, note:null},
        {state:'unknown', q:'A question nothing could answer?', aeo:1,
         note:'the homepage returned a Cloudflare challenge'}]}]
  }))
};

(async()=>{
  console.log('\nA. a draft cannot be rendered by accident');
  const info = templateInfo();
  check('both templates are listed', info.length===2, JSON.stringify(info));
  check('growthline is not a draft', info.find(t=>t.name==='growthline').draft===false);
  check('prospect is marked a draft', info.find(t=>t.name==='prospect').draft===true);
  let err=null;
  try { await renderReport(DATA, { template:'prospect' }); } catch(e){ err=e; }
  check('rendering it without asking for a draft is refused', !!err, err?'refused':'IT RENDERED');
  check('and the refusal says why', err && /compliance/.test(err.message), err?err.message.slice(0,90):'-');
  check('the disclosure is still a placeholder', P.DISCLOSURE_PENDING===true);

  console.log('\nB. asked for on purpose, it builds');
  const pdf = await renderReport(DATA, { template:'prospect', draft:true });
  check('a PDF comes back', Buffer.isBuffer(pdf) && pdf.length>10000, Math.round(pdf.length/1024)+'KB');
  const out = path.join(__dirname,'..','.prospect-test.pdf');
  fs.writeFileSync(out, pdf);
  const { execFileSync } = require('child_process');
  const info2 = JSON.parse(execFileSync('python3',['-c',`
import pymupdf, json, sys
d = pymupdf.open(sys.argv[1])
print(json.dumps({"pages": d.page_count, "text": [p.get_text() for p in d],
  "w": round(d[0].rect.width), "h": round(d[0].rect.height)}))
`, out]).toString());
  fs.unlinkSync(out);
  check('five pages', info2.pages===5, String(info2.pages));
  check('US Letter', info2.w===612 && info2.h===792, info2.w+'x'+info2.h);
  check('the cover carries the firm and the score',
        /Archstone Financial/.test(info2.text[0]) && /86/.test(info2.text[0]));
  check('page 2 is the priorities page', /Where to start/.test(info2.text[1]));
  check('one page per category',
        /Company Visibility/.test(info2.text[2]) && /Website Performance/.test(info2.text[3]) &&
        /Social Media/.test(info2.text[4]));

  console.log('\nC. an unmeasured check is not drawn as a failure');
  // The rule the whole audit rests on. A prospect run has MORE unknowns than
  // an internal one -- the extension that beats Cloudflare needs a person at a
  // keyboard, and a prospect run has nobody.
  check('three states exist, not two', Object.keys(P.MARK).length===3,
        Object.keys(P.MARK).join(', '));
  check('unknown has its own glyph',
        P.MARK.unknown.glyph!==P.MARK.fail.glyph && P.MARK.unknown.glyph!==P.MARK.pass.glyph,
        JSON.stringify([P.MARK.pass.glyph,P.MARK.fail.glyph,P.MARK.unknown.glyph]));
  check('and its own colour',
        P.MARK.unknown.color!==P.MARK.fail.color && P.MARK.unknown.color!==P.MARK.pass.color);
  check('the reason reaches the page',
        info2.text.slice(2).some(t=>/Cloudflare challenge/.test(t)),
        'the note under an unknown check');
  // A tile whose value is null must read as unmeasured, never as a zero.
  check('an unmeasured tile prints a dash, not 0',
        info2.text.slice(2).some(t=>/Business listings/.test(t)) &&
        !/Business listings\s*\n?\s*0\b/.test(info2.text[2]),
        'Business listings tile');

  console.log('\nD. the draft is visibly a draft');
  check('a DRAFT watermark is on the pages', /DRAFT/.test(info2.text[0]));
  check('the footer says the disclosure is pending',
        /pending compliance/.test(info2.text[0]), 'cover footer');
  // Inheriting the internal footer would tell a prospect the document is not
  // for them, which is the specific mistake this template exists to avoid.
  check('it does NOT carry the internal disclosure',
        !info2.text.some(t=>/For financial professional use only/.test(t)));

  console.log('\nE. the brief a designer works from exists');
  const brief = fs.readFileSync(path.join(__dirname,'..','reference','REPORT_DESIGN_BRIEF.md'),'utf8');
  check('it names the three states', /pass.*fail.*unknown|three states/i.test(brief));
  check('it says the score floor is 60', /60/.test(brief) && /floor/i.test(brief));
  check('it lists the embedded fonts', /Gelasio/.test(brief) && /Arimo/.test(brief));
  check('it warns that pdfmake is not CSS', /not CSS/i.test(brief));

  console.log(failures?`\n${failures} FAILURE(S)`:'\nall checks passed');
  process.exit(failures?1:0);
})();
