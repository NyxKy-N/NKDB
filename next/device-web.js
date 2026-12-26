import './device-sync/main.js'
import {confirmRemoval} from './removal-dialog.ts'
window.nkConfirmAccountRemoval=confirmRemoval
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{
 document.querySelector('[data-offline-error]').hidden=false
})
