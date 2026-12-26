// Isolated OAuth provider stub, never imported by server.mjs or shipped to clients.
import {service} from './server.mjs'
import {createHash} from 'node:crypto'
import {strict as assert} from 'node:assert'
const port=Number(process.argv[2])
const origin=process.argv[3]==='android'?'https://nkdb-fixture.invalid':'http://127.0.0.1:'+port
global.fetch=async (url,options)=>{
 const u=new URL(url)
 if(u.pathname.endsWith('token')){
   const form=options.body
   assert.equal(form.get('code'),createHash('sha256').update(form.get('code_verifier')).digest('base64url'))
   return Response.json({access_token:'local-fixture'})
 }
 assert.equal(options.headers.Authorization,'Bearer local-fixture')
 if(u.hostname==='api.github.com')return Response.json({id:42,name:'Test',email:'same@example.invalid'})
 return Response.json({sub:'42',name:'Test',email:'same@example.invalid'})
}
const app=service({ACCOUNT_DB:':memory:',CLIENT_ORIGINS:'http://localhost:4174,https://companion.nkdb.invalid',PUBLIC_ORIGIN:origin,
 GOOGLE_CLIENT_ID:'test',GOOGLE_CLIENT_SECRET:'fixture',GITHUB_CLIENT_ID:'test',GITHUB_CLIENT_SECRET:'fixture'})
app.listen(port,'127.0.0.1',()=>console.log('READY'))
