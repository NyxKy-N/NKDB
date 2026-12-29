import {pathToFileURL} from 'node:url'
import {service} from './service.ts'
export {service}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)service().listen(Number(process.env.PORT||8790),'127.0.0.1')
