import {derive,remember,receipt,realmID} from './password.js'
import {id} from './fundacion.js'
const format=value=>new Date(value).toLocaleString('es-ES',{dateStyle:'medium',timeStyle:'short'})
const root=location.origin+location.pathname
function modal(call){
 const box=document.createElement('dialog')
 box.className='founder pixel-frame key-dialog'
 box.setAttribute('aria-labelledby','key-title')
 box.innerHTML='<h2 id="key-title"></h2><section></section><p role="status"></p><button class="link-btn">Cerrar</button>'
 const body=box.querySelector('section'),status=box.querySelector('p'),close=box.querySelector('button')
 close.onclick=()=>box.close()
 box.onclose=()=>box.remove()
 document.body.append(box)
 box.showModal()
 function screen(title){
  box.querySelector('h2').textContent=title
  body.replaceChildren()
  status.textContent=''
  box.scrollTop=0
 }
 function add(tag,text,parent=body){
  const node=document.createElement(tag)
  node.textContent=text
  parent.append(node)
  return node
 }
 function input(label,placeholder,secret=false){
  const field=add('input','',add('label',label))
  field.className='input'
  field.autocomplete='off'
  field.spellcheck=false
  field.type=secret?'password':'text'
  field.placeholder=placeholder
  return field
 }
 function button(text,run,style='blue',parent=body){
  const b=add('button',text,parent)
  b.className=style==='link'?'link-btn':'pixel-btn pixel-btn--'+style
  b.onclick=async()=>{
   body.inert=true
   close.disabled=true
   box.oncancel=e=>e.preventDefault()
   status.textContent=''
   try{await run(b)}catch(e){status.textContent=e.message}
   finally{body.inert=false;close.disabled=false;box.oncancel=null}
  }
  return b
 }
 function download(text,filename){
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}))
  link.download=filename+'.txt'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
 }
 function copy(text,label){
  button(label,async()=>{
   try{await navigator.clipboard.writeText(text);status.textContent='Copiado.'}
   catch{status.textContent='Selecciona el texto y cópialo manualmente.'}
  },'link')
 }
 function replace(credential,reset){
  screen('Guarda tu nueva clave')
  const next=id()
  add('p','Solo tú debes conocerla. Al activarla, la anterior dejará de funcionar. Tu lista, tu código y tu QR se conservan.')
  add('output',next).className='private-key'
  button('Descargar nueva clave',()=>download('Whispering Wishes · Acceso de dueño\n'+root+'\nClave privada de dueño\n'+next+'\nNo compartas este archivo.','Whispering-Wishes-privado-'+Date.now()))
  copy(next,'Copiar nueva clave')
  const checked=add('input','',add('label','He guardado la nueva clave '))
  checked.type='checkbox'
  const apply=button('Activar nueva clave',async()=>{
   if(!checked.checked)return
   const response=await call(reset?'redeem':'rotate',credential,{next})
   if(!response?.ok)throw Error('No se pudo confirmar el cambio. Conserva ambas claves y comprueba el acceso antes de repetirlo.')
   screen('Clave actualizada')
   add('p','La clave anterior ya no permite entrar. Podrás volver a cambiarla en 30 días.')
   button('Entrar con la nueva clave',()=>{
    sessionStorage.setItem('ww.enter',next)
    location.replace(root+'?nueva')
   },'gold')
   close.onclick=()=>location.replace(root+'?salir')
   box.onclose=close.onclick
  },'gold')
  apply.disabled=true
  checked.onchange=()=>apply.disabled=!checked.checked
 }
 function choose(credential,reset,slug){
  if(!slug)return replace(credential,reset)
  screen('Elige tu contraseña')
  add('p','Tu identificador de reino es')
  add('code',slug.toUpperCase())
  add('small','Este navegador recordará el identificador. En otro dispositivo podrás usarlo o pegar tu enlace de invitación.')
  const pass=input('Nueva contraseña','Mínimo 8 caracteres',true)
  const confirm=input('Repite la contraseña','Escríbela de nuevo',true)
  for(const field of [pass,confirm]){
   field.autocomplete='new-password'
   field.maxLength=128
   field.autocapitalize='none'
  }
  const show=add('input','',add('label','Mostrar contraseña '))
  show.type='checkbox'
  show.onchange=()=>{pass.type=confirm.type=show.checked?'text':'password'}
  add('small','Usa una frase larga y única. Se distinguen mayúsculas y minúsculas. Al guardar se desactiva la clave anterior y se conservan el QR y la lista.')
  const save=button('Guardar contraseña',async()=>{
   const value=pass.value
   if(value.trim().length<8)throw Error('Escribe al menos 8 caracteres.')
   if(value!==value.trim())throw Error('Quita los espacios del principio y del final.')
   if(value!==confirm.value)throw Error('Las contraseñas no coinciden.')
   if(/^(?:[0-9a-f]{32}|JP-[a-f0-9]{12}|WW-[a-f0-9]{20})$/i.test(value))throw Error('Elige una contraseña distinta de las claves y códigos de invitación.')
   const next=await derive(value,slug)
   if(credential===next)throw Error('Esta ya es tu contraseña. Elige otra.')
   save.textContent='Guardando…'
   try{
    const response=await call(reset?'redeem':'rotate',credential,{next})
    if(response?.error==='cooldown')throw Error('Todavía no han pasado 30 días desde el cambio anterior.')
    if(!response?.ok)throw Error('No se pudo cambiar la contraseña. Comprueba el acceso y usa una contraseña distinta.')
   }finally{save.textContent='Guardar contraseña'}
   remember(slug)
   screen('Contraseña actualizada')
   add('p','Tu identificador de reino es '+slug.toUpperCase()+'. La clave anterior ya no permite entrar. Podrás cambiar la contraseña de nuevo en 30 días.')
   button('Entrar a mi reino',()=>{
    sessionStorage.setItem('ww.enter',next)
    location.replace(root+'?nueva')
   },'gold')
   close.onclick=()=>location.replace(root+'?salir')
   box.onclose=close.onclick
  },'gold')
  confirm.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();save.click()}}
  button('Prefiero una clave aleatoria',()=>replace(credential,reset),'link')
 }
 async function owner(key,slug){
  const realm=slug
  screen('Mi clave de dueño');add('p','Identificador del reino · '+realm.toUpperCase())
  status.textContent='Consultando disponibilidad…'
  const info=await call('info',key)
  if(!info)throw Error('La clave ha caducado. Vuelve a entrar.')
  status.textContent=''
  if(info.available&&Date.parse(info.available)>Date.now())add('p','Próximo cambio disponible el '+format(info.available)+'.')
  else{
   add('p','Puedes elegir tu propia contraseña cada 30 días. Tus invitaciones seguirán funcionando.')
   button('Cambiar mi clave',()=>choose(key,false,slug),'gold')
  }
  if(!info.admin)return
  const badge=document.querySelector(".ww-keys")
  if(badge)badge.textContent="🔐 Mi clave y solicitudes"+(info.requests.length?" ("+info.requests.length+")":"")
  add('h3','Solicitudes de recuperación ('+info.requests.length+')')
  add('p','Cualquier invitado puede solicitar acceso. Confirma la identidad del dueño por un canal conocido y contrasta la referencia y su reino. Si dudas, rechaza la petición.')
  button('Actualizar solicitudes',()=>owner(key,slug),'link')
  for(const item of info.requests){
   const card=add('article','')
   add('strong',(item.name||'Reino')+' · …'+item.suffix,card)
   add('code',item.ref,card)
   add('small','Caduca el '+format(item.expires),card)
   const check=add('input','',add('label','Verifiqué al dueño y la referencia ',card))
   check.type='checkbox'
   const decide=async action=>{
    if(action==='approve'&&!check.checked)return
    if(!await call(action,key,{ref:item.ref}))throw Error('Solicitud caducada o ya atendida.')
    await owner(key,slug)
    status.textContent=action==='approve'?'Aprobada. El dueño puede usar su comprobante durante un máximo de 24 horas.':'Solicitud rechazada.'
   }
   const yes=button('Aprobar',()=>decide('approve'),'gold',card)
   yes.disabled=true
   check.onchange=()=>yes.disabled=!check.checked
   button('Rechazar',()=>decide('reject'),'link',card)
  }
 }
 function lookup(value=''){
  screen('Consultar solicitud')
  const ticket=input('Comprobante privado','REC-…',true)
  ticket.value=value
  button('Consultar estado',async()=>{
   const raw=ticket.value.trim().toUpperCase(),token=raw.includes('.')?await receipt(raw):raw
   const data=/^REC-[A-F0-9]{32}$/.test(token)&&await call('status',token)
   if(!data)throw Error('El comprobante es incorrecto o ha caducado.')
   if(data.status==='approved'){
    screen('Solicitud aprobada')
    add('p','Completa el cambio antes del '+format(data.expires)+'.')
    button('Elegir nueva contraseña',()=>choose(token,true,raw.includes('.')?raw.split('.')[0].toLowerCase():''),'gold')
   }else status.textContent=data.status==='pending'?'Pendiente de revisión. Caduca el '+format(data.expires)+'. Referencia '+data.ref:data.status==='rejected'?'Solicitud rechazada.':'Solicitud cerrada. La clave ya se cambió.'
  },'gold')
 }
 function recover(){
  screen('Recuperar mi reino')
  add('p','Usa el código o enlace que compartiste con tus amigos. JP tendrá que verificar que eres el dueño.')
  const code=input('Invitación de tu propio reino','WW-…')
  button('Solicitar a JP',async()=>{
   const value=code.value.trim(),invite=(value.match(/[?&]inv=([^&#\s]+)/i)?.[1]||value).toUpperCase()
   if(invite.startsWith('JP-'))throw Error('La cuenta administradora se recupera directamente desde Supabase.')
   if(!/^WW-[A-F0-9]{20}$/.test(invite))throw Error('Pega el código WW- o el enlace de tu propio reino.')
   const token=(await realmID(invite)).toUpperCase()+'.REC-'+id()
   const data=await call('request',invite,{token:await receipt(token)})
   if(!data?.ref)throw Error(data?.error==='limit'?'Límite diario alcanzado. Inténtalo mañana.':'Revisa el código de tu reino.')
   screen('Solicitud enviada a JP')
   add('p','Comunica a JP únicamente esta referencia por un canal donde ya te conozca.')
   add('code',data.ref)
   copy(data.ref,'Copiar referencia para JP')
   add('strong','Comprobante privado · No lo compartas')
   add('output',token).className='private-key'
   add('p','Guárdalo y vuelve a «Olvidé mi clave» para consultar el estado. Caduca el '+format(data.expires)+' o 24 horas después de la aprobación, lo que ocurra antes.')
   button('Descargar comprobante',()=>download(root+'\nReferencia para JP\n'+data.ref+'\nComprobante privado. No compartir.\n'+token,'Recuperacion-privada-'+Date.now()))
   copy(token,'Copiar comprobante privado')
   button('Consultar solicitud',()=>lookup(token),'gold')
  })
  button('Ya tengo un comprobante',()=>lookup(),'link')
 }
 return {owner:(key,slug)=>owner(key,slug).catch(e=>status.textContent=e.message),recover}
}
export const openKeys=(call,key,slug)=>modal(call).owner(key,slug)
export const recoverKeys=call=>modal(call).recover()
