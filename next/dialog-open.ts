// Re-evaluate the live dialog collection for native and app-hosted modals.
export function dialogOpen(){
  for(const dialog of document.getElementsByTagName('dialog'))if(dialog.open)return true
  return !!document.getElementById('modalHost')?.getElementsByClassName('modal-backdrop').length
}
