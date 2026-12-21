// Sixteen covers. Only rasterize when a screenshot becomes available.
function buildCovers(shots,side=512,labels=names,only=-1) {
 const paper='#f6f5f0', ink='#141218', violet='#6232d6'
 const colors=[ink,paper,violet,'#c7c1ee','#fc6743',ink,paper,'#3b2465','#afcde0','#f2efeb',ink,violet,paper,'#19112c','#ece1d5','#4f2dc0']
 return colors.map((bg,i)=>{
  if(only>=0&&i!==only)return null
  const canvas=typeof document==='undefined'?new OffscreenCanvas(side,side):document.createElement('canvas')
  canvas.width=canvas.height=side
  const g=canvas.getContext('2d',{alpha:false,willReadFrequently:true})
  g.scale(side/360,side/440)
  g.imageSmoothingQuality='high'
  const fg=[1,3,6,8,9,12,14].includes(i)?ink:paper
  const type=(label,x,y,size,color=fg,bold=600)=>{
   g.fillStyle=color;g.font=bold+' '+size+'px Arial'
   g.letterSpacing=(-size*.062)+'px'
   g.fillText(label,x,y,330)
  }
  const shade=(x,y,r,a,b)=>{
   const m=g.createRadialGradient(x,y,0,x,y,r)
   m.addColorStop(0,a);m.addColorStop(1,b);return m
  }
  function draw(){
   g.fillStyle=bg;g.fillRect(0,0,360,440)
   g.save()
   if([0,5,8,13].includes(i)){
    // Reflective stacked disks in the studio's colours.
    const tint=['#8c53ff','#ff6036','#7cdafa','#bf8fff'][i%4===1?(i===5?1:3):i===8?2:0]
    g.translate(183,225);g.rotate(i===8?.42:-.52)
    for(let n=0;n<11;n++){
     const y=114-n*23
     const w=143-35*Math.cos(n*.48+i)
     const grad=g.createLinearGradient(-w,0,w,0)
     for(const [x,c] of [[0,ink],[.15,tint],[.28,paper],[.32,tint],[.57,'#100e18'],[.72,'#393143'],[1,tint]])grad.addColorStop(x,c)
     g.fillStyle=grad;g.fillRect(-w,y,w*2,12)
     for(const offset of [12,0]){
      g.fillStyle=offset?grad:shade(-55,y-30,180,tint,'#0e0b1c')
      g.beginPath();g.ellipse(0,y+offset,w,46,0,0,Math.PI*2);g.fill()
      g.lineWidth=1.5;g.strokeStyle='#ffffff91';g.stroke()
     }
    }
   }else if([1,4,11,14].includes(i)){
    g.translate(-13,50);g.rotate(-.08)
    type(['ER','SQL','01','DB'][[1,4,11,14].indexOf(i)],0,255,330,fg,900)
    g.fillStyle=i===1?violet:fg
    g.fillRect(20,274,350,9)
    type(labels[i%4],25,345,54)
   }else if([3,6,9,15].includes(i)){
    const shot=shots[i%4]
    const width=shot.naturalWidth??shot.width,height=shot.naturalHeight??shot.height
    if(width){
     g.translate(185,241);g.rotate(i%2?.13:-.13)
     g.shadowColor='#170e4344';g.shadowBlur=27*side/400;g.shadowOffsetY=14*side/440
     const w=height*.91
     g.drawImage(shot,(width-w)/2,0,w,height,-138,-152,276,304)
    }
   }else{
    g.translate(180,219);g.rotate(i*.28)
    for(let n=0;n<45;n++){
     const t=n/44
     g.strokeStyle=i===12?violet:fg;g.lineWidth=2.2
     g.beginPath()
     if(i===2||i===12)g.ellipse(0,0,145,38+t*80,t*2.7,0,Math.PI*2)
     else{g.rotate(.052);g.roundRect(-128+t*118,-128+t*118,256-t*236,256-t*236,20-t*19)}
     g.stroke()
    }
   }
   g.restore()
   type('NK.DB',16,33,23)
   type(String(i+1).padStart(2,'0')+' / 16',289,30,15)
   if(![1,4,11,14].includes(i))type(labels[i%4],15,414,32)
  }
  draw()
  if([3,6,9,15].includes(i)&&shots[i%4].complete===false)shots[i%4].addEventListener('load',draw,{once:true})
  return canvas
 })
}
