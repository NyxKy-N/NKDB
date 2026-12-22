import {fields as flattenFields} from './field-tree'
import {effect} from './surface-effect'
import {springOpen} from './container-motion'
import {h,Fragment,render as mountView} from 'vue'
type Translate=(en:string,it:string,zh:string)=>string
type Attr={id?:string,name:string,type:string,key?:boolean,nocard?:boolean,min?:number,max?:string,derived?:{expression:string,sources?:string[],stored?:boolean},multi?:boolean,children?:Attr[]}
type Participant={entityId:string,min:number,max:string,role:string}
type CandidateKey={id:string,name:string,members:string[]}
type Item={id:string,x:number,y:number,name:string,weak?:boolean,candidateKeys?:CandidateKey[],attributes:Attr[],participants?:Participant[]}
type Isa={id:string,name?:string,parentId:string|null,childIds:string[],totality?:string,exclusivity?:string}
type Domain={id:string,name:string,type:string}
type Model={name:string,entities:Item[],relationships:Item[],isas?:Isa[],domains?:Domain[]}
export type ReportSections={er:boolean,isa:boolean,relational:boolean,noer:boolean,ra:boolean,checks:boolean}
export const defaultSections:ReportSections={er:true,isa:true,relational:true,noer:true,ra:true,checks:true}
type Page={main:HTMLElement,$:(selector:string)=>HTMLInputElement,v:(id:string)=>string,actions:Record<string,(...args:never[])=>unknown>}
type Html=(...args:unknown[])=>string
type Hooks={model?:Model,draft:Record<string,unknown>,t:Translate,save:(k:string,v:object)=>void,
 current:()=>{name:string},json:Html,esc:Html,table:(fields:string[],rows:unknown[][])=>string,pre:Html,
 pickER:()=>void,reportFrom:(file:File)=>Promise<unknown>,fail:(e:unknown)=>void,
 WS:{reportSvg?:{signature:string,src:string}},extras:(m:Model|undefined,t:Translate,sections?:ReportSections)=>string,sql:()=>string,
 load:(url:string)=>Promise<void>,word:(node:HTMLElement,paper:string,landscape:boolean)=>Promise<Blob>,
 dl:(name:string,html:string)=>void,download:(name:string,b:Blob,type:string)=>void}

function readSections(raw:unknown):ReportSections{
  const obj=(raw&&typeof raw==='object'?raw:{}) as Partial<ReportSections>
  return {
    er:obj.er!==false,
    isa:obj.isa!==false,
    relational:obj.relational!==false,
    noer:obj.noer!==false,
    ra:obj.ra!==false,
    checks:obj.checks!==false
  }
}

function report({model,draft,t,save,current,json,esc,table,pre,pickER,reportFrom,fail,WS,extras,sql,load,word,dl,download}:Hooks){
  function diagram(m:Model) {
    if (!m) return '';
    const nodes = m.entities.concat(m.relationships),
      byId = new Map(nodes.map((n) => [n.id, n]));
    if (!nodes.length) return '';
    const x = Math.min(...nodes.map((n) => +n.x)),
      y = Math.min(...nodes.map((n) => +n.y));
    const style = json('style', 'chen');
    const halfHeight=(n:Item)=>style==='chen'?(n.participants?32:24):24+n.attributes.length*8
    const width=Math.max(...nodes.map(n=>+n.x))-x+230
    const height=Math.max(...nodes.map(n=>+n.y+2*halfHeight(n)))-y+72
    const measure=document.createElement('canvas').getContext('2d')
    if(measure)measure.font='bold 13px Arial'
    const fit=(label:string,limit:number)=>(measure?.measureText(label).width||0)>limit
      ? ' textLength="'+limit+'" lengthAdjust="spacingAndGlyphs"':''
    const shapes = nodes
      .map((n) => {
        const rel = !!n.participants,
          box = style !== 'chen';
        const lines = box ? n.attributes.map((a) => (a.key ? 'PK ' : '') + a.name) : [];
        return (
          '<g data-ref="' +
          esc(n.id) +
          '" transform="translate(' +
          Number(n.x) +
          ' ' +
          (Number(n.y)+(style==='chen'&&!rel?8:0)) +
          ')">' +
          (rel && !box
            ? '<polygon points="0,32 85,0 170,32 85,64" fill="#ffe4d5" stroke="#ad5236"/>'
            : '<rect width="170" height="' +
              (48 + lines.length * 16) +
              '" fill="' +
              (rel ? '#ffe4d5' : '#e2e8ff') +
              '" stroke="#3854a7" rx="6"/>') +
          '<text x="85" y="'+(rel&&!box?36:28)+'" text-anchor="middle" font-weight="bold"'+fit(n.name,rel&&!box?118:150)+'>' +
          esc(n.name) +
          '</text>' +
          lines.map((l, i) => '<text x="9" y="' + (46 + i * 16) + '"'+fit(l,151)+'>' + esc(l) + '</text>').join('') +
          '</g>'
        );
      })
      .join('');
    const links = m.relationships
      .flatMap((r) =>
        (r.participants||[]).map((p) => {
          const n = byId.get(p.entityId);
          if (!n) return '';
          // Centre the label on the exposed segment, not between node origins.
          const x=+r.x+85,y=+r.y+halfHeight(r),u=+n.x+85,w=+n.y+(style==='chen'?32:halfHeight(n))
          const dx=u-x,dy=w-y
          const edge=(node:Item)=>{
            const a=Math.abs(dx)/85,b=Math.abs(dy)/halfHeight(node)
            return 1/Math.max(1,node.participants&&style==='chen'?a+b:Math.max(a,b))
          }
          const t=(edge(r)+1-edge(n))/2
          const horizontal=Math.abs(dx)>=Math.abs(dy)
          const tx=x+dx*t+(horizontal?0:8),ty=y+dy*t-(horizontal?8:-4)
          return '<path d="M'+(x+dx*edge(r))+' '+(y+dy*edge(r))+' L'+(u-dx*edge(n))+' '+(w-dy*edge(n))+'" stroke="#74758b" stroke-width="1.5"/>'+
            '<text x="'+tx+'" y="'+ty+'" text-anchor="'+(horizontal?'middle':'start')+'" stroke="white" stroke-width="4" paint-order="stroke" stroke-linejoin="round">'+
            esc(
              style === 'uml'
                ? p.min + '..' + (p.max === 'N' ? '*' : p.max)
                : style === 'crow'
                  ? (p.min ? '|' : '○') + (p.max === 'N' ? '⋔' : '|')
                  : '(' + p.min + ',' + p.max + ')',
            ) +
            '</text>';
        }),
      )
      .join('');
    return (
      '<svg viewBox="' +
      [x - 30, y - 30, width, height].join(' ') +
      '" xmlns="http://www.w3.org/2000/svg" font-family="Arial, sans-serif" font-size="13" fill="#222338">' +
      shapes +
      links +
      '</svg>'
    );
  }
  function mount({main,$,v,actions:a}:Page){
    a.erReport = pickER;
    const d = draft, m = model;
    const str=(k:string)=>typeof d[k]==='string'?d[k] as string:''
    const sections:ReportSections=readSections(d.sections)
    const names = new Map((m?.entities || []).map(e => [e.id,e.name]));
    const rt:Translate = (...labels) => labels[Number(v('outlang'))] || t(...labels);
    const dropEnd=()=>main.classList.remove('nk-drop-ready')
    main.ondragover = event => {
      event.preventDefault()
      if(event.dataTransfer?.types.includes('Files'))main.classList.add('nk-drop-ready')
    }
    main.ondragleave = event => {
      if(!(event.relatedTarget instanceof Node&&main.contains(event.relatedTarget)))dropEnd()
    }
    main.ondragend=dropEnd
    main.ondrop = event => {
      event.preventDefault();
      dropEnd()
      const f = event.dataTransfer?.files[0];
      if (f) reportFrom(f).catch(fail);
    };
    const labeled=(label:string,node:ReturnType<typeof h>)=>h('label',{class:'ws-labeled'},[label,node])
    const field=(id:string,label:string)=>{
      const input=h('input',{id,'aria-label':label,value:str(id)})
      return labeled(id==='student'?t('Student or ID','Studente o matricola','学生姓名或学号'):label,input)
    }
    const action=(id:string,label:string)=>h('button',{'data-do':id,class:id==='print'?'primary':''},label)
    const choice=(id:string,label:string,items:string[][])=>labeled(label,h('select',{id,'aria-label':label},
      items.map(([value,caption])=>h('option',{value},caption||value))))
    const sectionDefs:[keyof ReportSections,string][]=[
      ['er',t('ER diagram & entities','Diagramma ER ed entità','ER 图与实体关系')],
      ['isa',t('ISA strategy & constraints','Strategia ISA e vincoli','ISA 策略与语义约束')],
      ['relational',t('Relational schema, FKs & FDs','Schema relazionale, FK e DF','关系模式、外键与函数依赖')],
      ['noer',t('NoSQL document model (noER)','Modello documentale (noER)','NoSQL 文档模型 (noER)')],
      ['ra',t('Relational algebra (designQT)','Algebra relazionale (designQT)','关系代数表达式 (designQT)')],
      ['checks',t('Model check summary','Riepilogo controlli','模型检查汇总')]
    ]
    mountView(h(Fragment,[
      h('div',{class:'nk-report-config'},[
      h('div',{class:'ws-er-import'},[
        h('div',[
          h('p',t('Choose .er, ER JSON or .nkdb. The report opens in a new project.',
            'Scegli un file .er, JSON ER o .nkdb. La relazione si apre in un nuovo progetto.',
            '选择 .er、ER JSON 或 .nkdb 文件，报告将在独立项目中打开。'))
        ]),
        action('erReport',t('Import ER diagram','Importa diagramma ER','导入 ER 图'))
      ]),
      h('div',{class:'nk-paper-grid'},[
        field('cover',t('Report title','Titolo relazione','报告标题')),
        field('school',t('School / Class','Scuola / Classe','学校 / 班级')),
        field('student',t('Student / ID','Studente / ID','姓名 / 学号')),
        choice('outlang',t('Report language','Lingua della relazione','报告语言'),[['0','English'],['1','Italiano'],['2','简体中文']]),
        choice('paper',t('Paper size','Formato carta','纸张大小'),[['A4'],['A3']]),
        choice('orientation',t('Orientation','Orientamento','方向'),[
          ['portrait',t('Portrait','Verticale','纵向')],['landscape',t('Landscape','Orizzontale','横向')]]),
      ]),
      h('details',{class:'ws-fold','data-report-sections':''},[
        h('summary',t('Report sections','Sezioni della relazione','报告章节')),
        h('div',{style:{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(210px,1fr))',gap:'8px',marginTop:'8px'}},
          sectionDefs.map(([key,label])=>h('label',{style:{display:'flex',alignItems:'center',gap:'8px'}},[
            h('input',{type:'checkbox',id:'sec_'+key,'data-sec':key,checked:sections[key]}),
            label
          ])))
      ]),
      labeled(t('Report notes','Note della relazione','报告备注'),h('textarea',{id:'requirements',rows:3,spellcheck:false,value:str('requirements'),
        'aria-label':t('Report notes','Note della relazione','报告备注')})),
      labeled(t('Manual conclusions (preserved on regenerate)','Conclusioni manuali (conservate alla rigenerazione)','人工分析与结论（重新生成时保留）'),
        h('textarea',{id:'manualNotes',rows:3,spellcheck:false,value:str('manualNotes'),
          placeholder:t('Add design rationale, trade-offs, or commentary…','Aggiungi scelte progettuali, compromessi o commenti…','记录设计权衡、补充说明或分析结论…'),
          'aria-label':t('Manual conclusions','Conclusioni manuali','人工分析与结论')}))
      ]),
      h('div',{class:'ws-row nk-paper-actions'},[
        action('print','PDF / '+t('Print','Stampa','打印')),action('docx','Word (.docx)'),
        action('word',t('Save HTML','Salva HTML','保存 HTML')),
        action('regenerate',t('Regenerate','Rigenera','重新生成'))
      ]),
      h('article',{id:'paperBody'})
    ]),main)
    const signature=m&&WS.reportSvg?JSON.stringify(m):undefined
    let lastRenderKey=''
    const readCurrentSections=():ReportSections=>({
      er:!!$('#sec_er')?.checked,
      isa:!!$('#sec_isa')?.checked,
      relational:!!$('#sec_relational')?.checked,
      noer:!!$('#sec_noer')?.checked,
      ra:!!$('#sec_ra')?.checked,
      checks:!!$('#sec_checks')?.checked
    })
    const render = (force=false) => {
      const currentSections=readCurrentSections()
      const fields = {
        cover:v('cover'),school:v('school'),student:v('student'),
        requirements:v('requirements'),manualNotes:v('manualNotes'),
        language:v('outlang'),paper:v('paper'),orientation:v('orientation'),
        sections:currentSections
      };
      const stage = $('#paperBody');
      stage.dataset.stock=fields.paper
      stage.dataset.orientation=fields.orientation
      const heading = [fields.cover||current().name,fields.school,fields.student,fields.requirements]
      const renderKey=fields.language+'|'+JSON.stringify(currentSections)+'|'+fields.manualNotes
      if(!force&&lastRenderKey===renderKey&&stage.childElementCount>=4){
        heading.forEach((value,i)=>{
          const el=stage.children[i]
          if(el&&el.textContent!==value)el.textContent=value
        })
        return fields
      }
      const erSection=(m&&currentSections.er)
        ? '<h2>01 / designER</h2><p>' +
          rt('Entities','Entità','实体') + ' · ' + m.entities.length + ' &nbsp; ' +
          rt('Relationships','Associazioni','关系') + ' · ' + m.relationships.length + '</p>' +
          (WS.reportSvg && WS.reportSvg.signature === signature
            ? '<img alt="designER" style="max-width:100%" src="' + esc(WS.reportSvg.src) + '">'
            : diagram(m)) +
          m.entities
            .map(
              (e) =>
                '<h3>' +
                esc(e.name) + (e.weak ? ' (' + rt('Weak','Debole','弱实体') + ')' : '') +
                '</h3>' +
                table(
                  [
                    rt('Attribute', 'Attributo', '属性'),
                    rt('Type', 'Tipo', '类型'),
                    'PK',
                    rt('Cardinality', 'Cardinalità', '基数'),
                  ],
                  flattenFields(e.attributes)
                    .map((c) => [
                      c.name,
                      c.type+(c.derived?' · '+c.derived.expression:''),
                      c.key ? '✓' : '',
                      c.nocard ? '1,1' : (c.min || 0) + ',' + (c.max??(c.multi ? 'N' : '1')),
                    ]),
                ),
            )
            .join('') +
          (m.relationships?.length ? '<h2>' + rt('Relationships','Associazioni','关系') + '</h2>' +
            table([rt('Name','Nome','名称'),rt('Entity','Entità','实体'),rt('Role','Ruolo','角色'),rt('Cardinality','Cardinalità','基数')],
              m.relationships.flatMap(r => (r.participants?.length ? r.participants : [{entityId:''} as Participant]).map(p =>
                [r.name, names.get(p.entityId) || '—', p.role || '—', p.min == null ? '—' : '('+p.min+', '+p.max+')']))) : '')
        : ''
      const extraHtml=extras(m,rt,currentSections)
      const sqlHtml=currentSections.relational?sql():''
      const manualHtml=fields.manualNotes.trim()
        ? '<h2>'+rt('Manual Notes & Conclusions','Note manuali e conclusioni','人工分析与结论')+'</h2>'+pre(fields.manualNotes)
        : ''
      stage.innerHTML =
        '<h1>' +
        esc(fields.cover || current().name) +
        '</h1><p>' + esc(fields.school) + '</p><p>' +
        esc(fields.student) +
        '</p>' +
        pre(fields.requirements) +
        erSection +
        extraHtml +
        sqlHtml +
        manualHtml;
      if (!m?.entities?.length && !m?.relationships?.length && !extraHtml.trim()) {
        const empty = document.createElement('p');
        empty.textContent = t('Import an ER diagram or add entities in designER to populate this report.',
          'Importa un diagramma ER o aggiungi entità in designER per compilare la relazione.',
          '导入 ER 图或在 designER 中添加实体，即可生成报告。');
        stage.append(empty);
      }
      const picture=stage.querySelector(':scope > svg,:scope > img[alt=designER]')
      if(picture){
        picture.setAttribute('role','button')
        picture.setAttribute('tabindex','0')
        picture.setAttribute('aria-haspopup','dialog')
        picture.setAttribute('aria-label',t('Enlarge ER diagram','Ingrandisci diagramma ER','放大 ER 图'))
      }
      const headings=Array.from(stage.querySelectorAll('h2'));
      if(headings.length){
        const toc=document.createElement('nav'), caption=document.createElement('strong');
        caption.textContent=rt('Contents','Indice','目录');toc.append(caption);
        headings.forEach((h,i)=>{
          h.id='paper-section-'+i;
          const link=document.createElement('a');
          link.href='#'+h.id;link.textContent=h.textContent;
          link.onclick=e=>{e.preventDefault();h.scrollIntoView({block:'start'});};
          toc.append(link);
        });
        headings[0].before(toc);
      }
      stage.dataset.language=fields.language
      lastRenderKey=renderKey
      window.nkMotion?.enter(stage,'panel')
      return fields;
    };
    $('#outlang').value =
      str('language') || { en: '0', it: '1', zh: '2' }[document.documentElement.lang.slice(0, 2)] || '0';
    if (str('paper') === 'A3') $('#paper').value = 'A3';
    if (str('orientation') === 'landscape') $('#orientation').value = 'landscape';
    main.oninput = main.onchange = event => {
      save('report', render())
      if(event.target instanceof HTMLSelectElement&&event.target.matches('#paper,#outlang,#orientation'))
        effect($('#paperBody'),'page',[{opacity:.52,transform:'scale(.989)'},{opacity:1,transform:'none'}],180,springOpen)
    }
    render();
    a.regenerate = () => {
      save('report', render(true))
      effect($('#paperBody'),'page',[{opacity:.52,transform:'scale(.989)'},{opacity:1,transform:'none'}],180,springOpen)
    };
    a.docx = async () => {
      const copy=$('#paperBody').cloneNode(true) as HTMLElement;
      const name=(v('cover').trim() || current().name).replace(/[\\/:*?"<>|]/g,'-');
      await load('assets/vendor/word.js');
      const blob=await word(copy,v('paper'),v('orientation')==='landscape');
      return download(name+'.docx',blob,'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    };
    a.print = () => {
      const style = document.createElement('style');
      style.textContent = '@page{size:' + v('paper') + ' ' + v('orientation') + '; margin:14mm; @bottom-center {font:9pt Arial;color:#646579;content:counter(page) " / " counter(pages)}}';
      document.head.append(style);
      // beforeprint confirms that a print view was prepared. Browsers do not
      // expose whether the user saved a PDF or cancelled the system dialog.
      let prepared=false
      const ready=()=>{prepared=true}
      window.addEventListener('beforeprint',ready,{once:true})
      try{window.print()}finally{
        window.removeEventListener('beforeprint',ready)
        style.remove()
      }
      if(prepared&&main.isConnected)$('[data-do=print]').dispatchEvent(new Event('nk:preview',{bubbles:true}))
    };
    a.word = () =>
      dl(current().name + '.html', '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' +
        esc(current().name) + '</title><style>nav a{display:block}body{max-width:960px;margin:4% auto;padding:16px;font:16px/1.5 system-ui;color:#222}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ccc;padding:8px;text-align:left}pre{white-space:pre-wrap}svg,img{max-width:100%}svg{width:100%}h2,h3{break-after:avoid}tr{break-inside:avoid}</style>' + $('#paperBody').innerHTML);
  };
  return mount
}
  async function reportFrom(file:File, parsed:unknown,{t,load,check,parse,create}:{t:Translate,load:(url:string)=>Promise<unknown>,check:(raw:unknown)=>void,parse:(raw:unknown)=>Model,create:(name:string,data:object,page:string)=>Promise<unknown>}) {
    if (file.size > 32 * 1024 * 1024) throw Error(t('Maximum 32 MB','Massimo 32 MB','文件上限为 32 MB'));
    if (!('DDB_ER_IMPORT' in window)) await load('assets/js/er.js');
    let model;
    try {
      const raw = parsed || JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
      check(raw);
      model = parse(raw);
    } catch {
      throw Error(t('Select a valid ER model with at least one node.', 'Scegli un modello ER valido con almeno un nodo.', '请选择至少包含一个节点的有效 ER 模型。'));
    }
    const name = file.name.replace(/\.[^.]+$/, '') || model.name;
    return create(name, {data:{er:{model}}}, 'report');
  }
export {report,reportFrom,type Model,type Hooks as ReportHooks}
