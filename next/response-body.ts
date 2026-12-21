// Limit decoded bytes as well as advertised Content-Length. Proxies may
// compress the body or stream it with no length header at all.
export async function boundedBody(response:Response,limit:number,problem:(status:number)=>Error){
  if(!response.body)throw problem(422)
  const reader=response.body.getReader(),chunks:BlobPart[]=[]
  let total=0
  try{
    if(Number(response.headers.get('content-length'))>limit)throw problem(413)
    for(;;){
      const {done,value}=await reader.read()
      if(done)return new Blob(chunks)
      total+=value.byteLength
      if(total>limit)throw problem(413)
      chunks.push(value)
    }
  }catch(error){
    void reader.cancel().catch(()=>{})
    throw error
  }finally{reader.releaseLock()}
}
