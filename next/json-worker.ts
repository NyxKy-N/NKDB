export {}
self.onmessage=async({data}:MessageEvent<Blob>)=>{
  try{self.postMessage({ok:true,value:JSON.parse(await data.text())})}
  catch{self.postMessage({ok:false})}
}
