import {createMemoryRouter} from 'react-router'

// Hash navigation belongs to the browser. The capture-phase leave guard may
// reject it. Only deliver approved routes to React Router, never OAuth data,
// project query parameters or invite tokens. Do not duplicate browser history.
let client:ReturnType<typeof createMemoryRouter>|undefined
function activate(path:string,keys:string[],commit:(id:string)=>void){
  if(!client){
    client=createMemoryRouter(keys.map(key=>({id:'/'+key,path:'/'+key,caseSensitive:true})),{initialEntries:['/'+path]})
  }
  const router=client
  const settle=()=>{
    const match=router.state.matches[0]?.route.id
    if(match==='/'+path)commit(match.slice(1))
  }
  if(router.state.location.pathname==='/'+path)settle()
  else void router.navigate('/'+path,{replace:true}).then(settle)
}
Object.assign(window,{nkActivateRoute:activate})
import * as runtime from './react-ui'
Object.assign(window,{nkUI:runtime})
import './panel-controller'
import './projects'
import './native'
import './screens'
import './workspace'
import {sameSnapshot} from '../tools/collab/snapshot'
Object.assign(window,{nkSameSnapshot:sameSnapshot})
import './geometry'
import './records'

import './isa'
import './schema-export'

import './models'
import './board'
