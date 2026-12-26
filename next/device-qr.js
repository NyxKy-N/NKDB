import QRCode from 'qrcode-generator'
import decode from 'jsqr'

window.nkQr={
 draw(code){
   const qr=QRCode(0,'M')
   qr.addData('nkdb:pair:1:'+code)
   qr.make()
   const n=qr.getModuleCount(),canvas=document.createElement('canvas')
   canvas.width=canvas.height=(n+8)*8
   const c=canvas.getContext('2d')
   c.fillStyle='#fff';c.fillRect(0,0,canvas.width,canvas.height)
   c.fillStyle='#171526'
   for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))c.fillRect((x+4)*8,(y+4)*8,8,8)
   return canvas
 },
 async read(file){
   if(!file||file.size>12*1024*1024||!/^image\/(png|jpeg|webp|heic|heif)$/.test(file.type))throw Error('QR')
   const url=URL.createObjectURL(file)
   try{
     const img=new Image()
     img.src=url
     await img.decode()
     const scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight))
     const canvas=document.createElement('canvas')
     const w=canvas.width=Math.round(img.naturalWidth*scale),h=canvas.height=Math.round(img.naturalHeight*scale)
     const c=canvas.getContext('2d')
     c.drawImage(img,0,0,w,h)
     const code=decode(c.getImageData(0,0,w,h).data,w,h)?.data
     if(!/^nkdb:pair:1:[\w-]{43}$/.test(code))throw Error('QR')
     return code.slice(12)
   }finally{URL.revokeObjectURL(url)}
 }
}
