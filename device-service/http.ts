import Fastify,{type FastifyReply} from 'fastify'
import type {IncomingMessage,Server} from 'node:http'

// Keep the bounded raw input and the original signed property order. Never
// log query strings, OAuth callbacks or decoded body data.
export function transport(handler:(request:IncomingMessage,reply:FastifyReply)=>Promise<unknown>):Server{
  const app=Fastify({logger:false,exposeHeadRoutes:false})
  app.removeAllContentTypeParsers()
  app.addContentTypeParser('*',(_request,stream,done)=>done(null,stream))
  app.route({method:['OPTIONS','POST'],url:'/device',handler:(req,reply)=>handler(req.raw,reply)})
  app.get('/callback/:provider',(req,reply)=>handler(req.raw,reply))
  app.setNotFoundHandler((_request,reply)=>reply.header('Cache-Control','no-store').code(403).send('NKDB 403'))
  const server=app.server
  const listen=server.listen.bind(server)
  server.listen=((...args:Parameters<typeof listen>)=>{
    void Promise.resolve(app.ready()).then(()=>listen(...args)).catch(error=>server.emit('error',error))
    return server
  }) as Server['listen']
  return server
}
