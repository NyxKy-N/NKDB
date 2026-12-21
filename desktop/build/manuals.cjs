const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('../dist/qa/node_modules/playwright');
const guides=require('./guide-data.cjs'),extra=require('./guide-chapters.cjs');
const v=process.env.NKDB_VERSION||require('../../next/src-tauri/tauri.conf.json').version;
const folder=path.resolve(process.argv[2]),dir='NKDB-'+v+'-macOS',zip=dir+'-Universal.zip';
const min=process.env.MAC_MIN||'14.0';
const release='https://github.com/NyxKy-N/NKDB/releases/tag/v'+v;
const pad=i=>String(i).padStart(2,'0');
const styles=`
*{box-sizing:border-box}
@page{size:A4;margin:0}
body{margin:0;color:#242331;background:white;font:17px/1.56 Arial,"Noto Sans SC",sans-serif}
section{width:210mm;height:297mm;position:relative;padding:50px 60px;break-after:page}
section:last-child{break-after:auto}
header,footer,.path,.bar{display:flex;align-items:center;justify-content:space-between}
header,footer,.eyebrow{font-size:13px;font-weight:bold;letter-spacing:1px;color:#625b78}
header{border-bottom:1px solid #dedde8;padding-bottom:15px}
header b,em,.eyebrow{color:#6534ca;font-style:normal}
footer{position:absolute;bottom:40px;left:60px;right:60px}
.eyebrow{margin-top:30px}
h1{font-size:37px;line-height:1.18;letter-spacing:-.9px;margin:6px 0 22px}
h2{font-size:19px;margin:0 0 4px;line-height:1.35}
article{display:grid;grid-template-columns:52px 1fr;margin:30px 0;overflow-wrap:anywhere}
article b{display:grid;place-items:center;background:#eee9fc;border-radius:12px;width:36px;height:36px;color:#6332c5}
aside{padding:16px 21px;background:#f3f0fb;border-left:4px solid #7042d9;border-radius:0 12px 12px 0}
aside b,a{color:#5d32c5}
a{text-decoration:none}
.bar{padding:10px 0;border-bottom:1px solid #dfdeeb;color:#232132;font-size:16px}
.bar b{color:#6238c2;font-variant-numeric:tabular-nums}
.path{background:#242036;color:#fff;font-size:15px;line-height:1.4;border-radius:14px;gap:8px;min-height:94px;padding:15px 20px}
.path span{flex:1;text-align:center;font-weight:bold;overflow-wrap:anywhere}
.path i{color:#bda0ff;font-style:normal;font-size:21px}
.path.model span{border:1.5px solid #d5c7ff;border-radius:8px;padding:11px 0}
.path.model span:nth-child(3){border:0;background:#8151e4;clip-path:polygon(0 50%,50% 0,100% 50%,50% 100%);padding:24px 0}
.cover{background:#f7f7fb}
.cover .brand{display:flex;align-items:center;gap:24px;margin-top:55px}
.cover h1{font-size:78px;letter-spacing:-4px;margin:0}
.cover h2{font-size:30px;font-weight:400;margin:16px 0 36px}
.cover img{width:78px;height:78px;border-radius:18px}
.cover nav{margin-top:6px}
.cover .note{font-size:15px;margin-top:28px;color:#585568}
.source{display:flex;gap:22px;margin-top:19px;font-size:14px;font-weight:600}
:lang(zh) article{font-size:18px;line-height:1.72}
.path.disk{min-height:154px;gap:12px}
.path.disk img{width:53px;height:53px;border-radius:12px;display:block;margin:0 auto 10px}
.path.disk .folder{display:block;width:67px;height:46px;background:#a2d4ff;margin:8px auto 10px;position:relative;border-radius:5px}
.folder:before{content:'';position:absolute;top:-6px;left:0;width:29px;height:8px;border-radius:5px 5px 0 0;background:#a2d4ff}
.path.disk i{font-size:30px}
.path.model i{font-size:0;width:22px;border-top:2px solid #bea5ff}
:lang(zh) h1{letter-spacing:0}
:lang(zh) .brand h1{letter-spacing:-4px}
`;
const row=(items,model)=>'<div class="path'+(model?' model':'')+'">'+items.map(x=>'<span>'+x+'</span>').join('<i>→</i>')+'</div>';
(async()=>{
  fs.mkdirSync(folder,{recursive:true});
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const p=await browser.newPage({viewport:{width:740,height:420}});
    for(const [lang,[name,title,contents,tip,page,settings,security,allow,base]] of Object.entries(guides)){
      const [systems,alerts,exercise,backup,help]=extra[lang];
      const modern=parseInt(v)>=4;
      const pages=modern?[...base.slice(0,3),systems,alerts,exercise,base[3],backup,base[4],base[5],help]:base;
      const root='https://support.apple.com/'+({zh:'zh-cn',en:'en-us',it:'it-it'})[lang]+'/';
      const link=(url,caption)=>'<a href="'+url+'">'+caption+' ↗</a>';
      const source=chapter=>{
        let links='';
        if(chapter===base[0])links=link(release,'GitHub · NKDB '+v)+link(root+'109033','Apple · macOS');
        if(chapter===base[2]||chapter===alerts)links=link(root+'102445','Apple · Gatekeeper')+link(root+'guide/mac-help/mh40617/mac','Apple · '+allow);
        if(chapter===systems)links=link(root+'109033','Apple · macOS')+link('https://developer.apple.com/news/?id=saqachfa','Apple · Sequoia');
        if(chapter===help)links=link(release.split('/releases/')[0]+'/issues','GitHub · Issues');
        return links?'<div class="source">'+links+'</div>':'';
      };
      const head='<header>NK<b>.DB</b><span style="margin-right:auto">　/　macOS</span><span>v'+v+'　·　'+lang.toUpperCase()+'</span></header>';
      const foot=n=>'<footer><a href="#contents">'+contents+'</a><span>'+page+'　'+pad(n)+' / '+pad(pages.length+1)+'</span></footer>';
      const downloads={zh:'下载',en:'Downloads',it:'Download'}[lang];
      const apps={zh:'应用程序',en:'Applications',it:'Applicazioni'}[lang];
      const disk='<div class="path disk"><span><img src="../../assets/img/nkdb-512.png" alt="">NKDB.app</span><span><img src="../../assets/img/nkdb-512.png" alt="">NKDB Exam.app</span><i>→</i><span><b class="folder"></b>'+apps+'</span></div>';
      const diagrams=[['Finder',downloads,dir],['NKDB.app<br>NKDB Exam.app',apps],[settings,security,allow],
        ['designER','Command + S','.nkdb'],['designER','P2P','NKDB'],['.nkdb','Command + Q','NKDB '+v]];
      const html='<!doctype html><html lang="'+lang+'"><meta charset="utf-8"><title>NKDB '+v+' · '+title+'</title>'+
        [400,700].map(w=>'<link rel="stylesheet" href="qa/node_modules/@fontsource/noto-sans-sc/'+w+'.css">').join('')+
        '<style>'+styles+'</style><section id="contents" class="cover">'+head+
        '<div class="brand"><img src="../../assets/img/nkdb-512.png" alt="N&amp;K"><h1>NK<em>.DB</em></h1></div><h2>'+title+'</h2><b>'+contents+'</b><nav>'+
        pages.map(([title],i)=>'<a class="bar" href="#chapter-'+i+'">'+title+'<b>'+pad(i+2)+'</b></a>').join('')+'</nav>'+
        '<div class="note">macOS '+min+'+　·　Universal　/　Intel + Apple Silicon<br>NKDB　/　NKDB Exam</div>'+foot(1)+'</section>'+
        pages.map((chapter,i)=>{
          const [heading,...lines]=chapter;
          return '<section id="chapter-'+i+'">'+head+'<div class="eyebrow">'+pad(i+1)+'　/　'+pad(pages.length)+'</div><h1>'+heading+'</h1>'+
            (chapter===base[1]?disk:row(lines[7]||diagrams[base.indexOf(chapter)],chapter===exercise))+
            [0,2,4].map(n=>'<article><b>'+pad(n/2+1)+'</b><div><h2>'+lines[n]+'</h2>'+lines[n+1]+'</div></article>').join('')+
            '<aside><b>'+tip+'</b>　'+lines[6]+'</aside>'+source(chapter)+foot(i+2)+'</section>';
        }).join('')+'</html>';
      const src=path.resolve('dist/'+lang+'.html');
      fs.writeFileSync(src,html.replaceAll('{v}',v).replaceAll('{min}',min).replaceAll('{zip}',zip).replaceAll('{dir}',dir));
      await p.goto(require('node:url').pathToFileURL(src).href);
      await p.evaluate(async()=>{ await document.fonts.ready;await Promise.all([...document.images].map(img=>img.decode())); });
      const fit=await p.evaluate(()=>Array.from(document.querySelectorAll('section'),s=>s.lastChild.offsetTop-(s.lastChild.previousSibling.offsetTop+s.lastChild.previousSibling.offsetHeight)));
      console.log(lang,fit);
      if(Math.min(...fit)<8)throw Error('Guide overflow');
      await p.pdf({path:path.join(folder,name+'.pdf'),printBackground:true,preferCSSPageSize:true,outline:true,tagged:true});
    }
    await p.setContent('<style>body{background:#f7f7fb;text-align:center;color:#21212d;font:17px Arial;margin:0}h1{font-size:38px;padding-top:30px;margin:0 0 10px}b{color:#7042d9}div{position:absolute;left:447px;top:194px;font-size:60px;color:#7042d9}footer{margin-top:244px;color:#606473;font-size:14px}</style><h1>NK<b>.DB</b></h1>Drag one or both apps to Applications<div>→</div><footer>Trascina una o entrambe le app in Applicazioni &nbsp; · &nbsp; 将一个或两个应用拖入“应用程序”</footer>');
    await p.screenshot({path:'dist/installer.png'});
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exit(1)});
