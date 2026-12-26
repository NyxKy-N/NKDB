import {Document,Packer,Paragraph,TextRun,HeadingLevel,ImageRun,Footer,PageNumber,
  AlignmentType,Table,TableRow,TableCell,WidthType,PageOrientation,PageBreak} from 'docx';

async function diagram(node) {
  const img = new Image();
  img.src = node.tagName.toLowerCase()==='img' ? node.src :
    'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(node));
  await img.decode();
  const vb=node.viewBox?.baseVal;
  const attrW=Number(node.getAttribute?.('width'))||0;
  const attrH=Number(node.getAttribute?.('height'))||0;
  const srcW=(vb?.width>0?vb.width:attrW)||img.naturalWidth||600;
  const srcH=(vb?.height>0?vb.height:attrH)||img.naturalHeight||360;
  const ratio=Math.max(0.2,Math.min(5,srcW/Math.max(1,srcH)));
  const width=Math.max(1,Math.round(Math.min(590,620*ratio)));
  const height=Math.max(1,Math.round(width/ratio));
  const canvas=document.createElement('canvas');
  canvas.width=width*3;canvas.height=height*3;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(img,0,0,canvas.width,canvas.height);
  const bytes=await new Promise(resolve=>canvas.toBlob(resolve));
  return new Paragraph({children:[new ImageRun({type:'png',data:await bytes.arrayBuffer(),transformation:{width,height}})]});
}

function makeTable(node){
  return new Table({width:{size:100,type:WidthType.PERCENTAGE},
    rows:Array.from(node.rows,row=>new TableRow({tableHeader:row.rowIndex===0,
      children:Array.from(row.cells,cell=>new TableCell({children:[new Paragraph(cell.textContent)]}))}))});
}

async function appendNode(node,children){
  const tag=node.tagName.toLowerCase();
  if(tag==='svg'||tag==='img') children.push(await diagram(node));
  else if(tag==='table') children.push(makeTable(node));
  else if(tag==='div'||tag==='figure'||tag==='section'){
    for(const child of node.children) await appendNode(child,children);
  }else if(tag==='nav'){
    children.push(new Paragraph({children:[new PageBreak()]}));
    for(const entry of node.children)children.push(new Paragraph(entry.textContent));
  }else{
    const heading=({h1:HeadingLevel.TITLE,h2:HeadingLevel.HEADING_1,h3:HeadingLevel.HEADING_2})[tag];
    for(const text of node.textContent.split('\n')) children.push(new Paragraph({heading,text,spacing:{after:120}}));
  }
}

window.NKWord=async (stage,paper,landscape)=>{
  const children=[];
  for(const node of stage.children){
    await appendNode(node,children);
  }
  const doc=new Document({sections:[{
    properties:{page:{size:{width:paper==='A3'?16838:11906,height:paper==='A3'?23811:16838,
      orientation:landscape?PageOrientation.LANDSCAPE:PageOrientation.PORTRAIT},
      margin:{top:940,right:940,bottom:940,left:940}}},
    footers:{default:new Footer({children:[new Paragraph({alignment:AlignmentType.CENTER,
      children:[new TextRun({children:[PageNumber.CURRENT,' / ',PageNumber.TOTAL_PAGES]})]})]})},children
  }]});
  return Packer.toBlob(doc);
};
