import {readPreferences} from './motion-policy'
import {loadingPanel} from './loading-panel.mjs'

export function routeLoading(route:string,label:string){
  const prefs=readPreferences()
  return loadingPanel(route,label,['auto','full'].includes(prefs.mode)&&!prefs.disabled.includes('decoration'))
}
