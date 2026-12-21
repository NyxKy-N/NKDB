const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('../dist/qa/node_modules/playwright');
const guides=require('./guide-data.cjs'),v=process.env.NKDB_VERSION||require('../package.json').version;
const folder=path.resolve(process.argv[2]),dir='NKDB-'+v+'-macOS',zip=dir+'-Universal.zip';
const min=process.env.MAC_MIN||'13.0';
const release='https://github.com/NyxKy-N/NKDB/releases/tag/v'+v;
const pad=i=>String(i).padStart(2,'0');
const logo='<img width="66" src="../../assets/img/nkdb-512.png">';
const styles=`
*{box-sizing:border-box} @page{size:A4;margin:0}
body{margin:0;color:#21212d;background:white;font:17px/1.56 Arial,"Noto Sans SC",sans-serif}
section{width:210mm;height:297mm;position:relative;padding:55px 62px;break-after:page}
header,footer,.path,.bar{display:flex;align-items:center;justify-content:space-between}
header,footer{font-size:13px;font-weight:bold;letter-spacing:1px;color:#625b78}
header{border-bottom:1px solid #dedde8;padding-bottom:15px}
footer{position:absolute;bottom:40px;left:62px;right:62px}
h1{font-size:45px;line-height:1.13;letter-spacing:-1.6px;margin:32px 0}
h2{font-size:20px;margin:0 0 6px}
article{display:grid;grid-template-columns:52px 1fr;margin:30px 0}
article b{display:grid;place-items:center;background:#eee9fc;border-radius:12px;width:38px;height:38px;color:#6332c5}
aside{padding:17px 22px;background:#f1eefb;border-left:4px solid #7042d9;border-radius:0 14px 14px 0}
aside b,a{color:#5d32c5}
.bar{margin-top:19px;border-bottom:1px solid #dfdeeb;padding-bottom:9px}
.path{padding:26px 18px;background:#f6f6fa;font-weight:bold;font-size:15px;border-radius:14px;gap:12px}
.path span{border:1px solid #dfdfea;padding:12px;border-radius:10px;background:white;text-align:center;flex:1}
.path i{color:#7042d9;font-style:normal;font-size:22px}
.cover{background:#f7f7fb}
.cover h1{font-size:85px;margin:34px 0 0}.cover h1 em{color:#7042d9;font-style:normal}
.cover h2{font-size:34px;font-weight:400;margin-bottom:50px}
.cover img{width:104px;border-radius:22px;display:block;margin-top:55px}
a{font-size:14px}
`;
const row=items=>'<div class="path">'+items.map(x=>'<span>'+x+'</span>').join('<i>→</i>')+'</div>';
(async()=>{
  fs.mkdirSync(folder,{recursive:true});
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const p=await browser.newPage({viewport:{width:740,height:420}});
    for(const [lang,[name,title,contents,tip,page,settings,security,allow,pages]] of Object.entries(guides)){
      const head='<header>NKDB / macOS <span>v'+v+' &nbsp; · &nbsp; '+lang.toUpperCase()+'</span></header>';
      const foot=n=>'<footer>NKDB &nbsp; / &nbsp; UNIVERSAL <span>'+page+' &nbsp; '+pad(n)+' / 07</span></footer>';
      const diagrams=[['Finder','Downloads',dir],['NKDB<br>NKDB Exam','Applications'],[settings,security,allow],
        ['designER','Command + S','.nkdb'],['designER','P2P','4 / 4'],['.nkdb','Command + Q','NKDB '+v]];
      const html='<!doctype html><meta charset="utf-8">'+[400,700].map(w=>'<link rel="stylesheet" href="qa/node_modules/@fontsource/noto-sans-sc/'+w+'.css">').join('')+
        '<style>'+styles+'</style><section class="cover">'+head+logo+'<h1>NK<em>.DB</em></h1><h2>'+title+'</h2><b>'+contents+'</b>'+
        pages.map(([title],i)=>'<div class="bar">'+title+'<b>'+pad(i+2)+'</b></div>').join('')+foot(1)+'</section>'+
        pages.map(([title,...lines],i)=>'<section>'+head+'<h1>'+title+'</h1>'+row(diagrams[i])+
          [0,2,4].map(n=>'<article><b>'+pad(n/2+1)+'</b><div><h2>'+lines[n]+'</h2>'+lines[n+1]+'</div></article>').join('')+
          '<aside><b>'+tip+'</b> &nbsp; '+lines[6]+'</aside>'+
          (!i?'<p><a href="'+release+'">'+release+'</a></p>':i===2?'<p><a href="https://support.apple.com/'+({zh:'zh-cn',en:'en-us',it:'it-it'})[lang]+'/102445">Apple Support · Gatekeeper</a></p>':'')+foot(i+2)+'</section>').join('');
      const src=path.resolve('dist/'+lang+'.html');
      fs.writeFileSync(src,html.replaceAll('{v}',v).replaceAll('{min}',min).replaceAll('{zip}',zip).replaceAll('{dir}',dir));
      await p.goto(require('node:url').pathToFileURL(src).href);
      await p.evaluate(async()=>{ await document.fonts.ready;await document.images[0].decode(); });
      const fit=await p.evaluate(()=>Array.from(document.querySelectorAll('section'),s=>s.lastChild.offsetTop-(s.lastChild.previousSibling.offsetTop+s.lastChild.previousSibling.offsetHeight)));
      console.log(lang,fit);
      if(Math.min(...fit)<8)throw Error('Guide overflow');
      await p.pdf({path:path.join(folder,name+'.pdf'),printBackground:true,preferCSSPageSize:true});
    }
    await p.setContent('<style>body{background:#f7f7fb;text-align:center;color:#21212d;font:17px Arial;margin:0}h1{font-size:38px;padding-top:30px;margin:0 0 10px}b{color:#7042d9}div{position:absolute;left:447px;top:194px;font-size:60px;color:#7042d9}footer{margin-top:244px;color:#606473;font-size:14px}</style><h1>NK<b>.DB</b></h1>Drag one or both apps to Applications<div>→</div><footer>Trascina una o entrambe le app in Applicazioni &nbsp; · &nbsp; 将一个或两个应用拖入“应用程序”</footer>');
    await p.screenshot({path:'dist/installer.png'});
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exit(1)});
