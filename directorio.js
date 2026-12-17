const store=sessionStorage
export function current(){
 try{const item=JSON.parse(store.getItem('ww.active'));return item?.until>Date.now()?item:null}catch{return null}
}
export function keep(key,owner){
 const old=current()
 const item=old?.key===key?old:{key,owner,until:Date.now()+43200000}
 if(owner)store.removeItem('ww.back')
 store.setItem('ww.active',JSON.stringify(item))
}
export function leave(){
 const item=current()
 store.removeItem('ww.active')
 store.removeItem('ww.back')
 return item
}
export function back(){
 const item=store.getItem('ww.back')
 if(item)store.setItem('ww.active',item)
 store.removeItem('ww.back')
 location.replace(location.pathname+'?volver')
}
function visit(code){
 store.setItem('ww.back',store.getItem('ww.active'))
 keep(code,false)
 location.replace(location.pathname+'?visita')
}
export function directory(call){
 const box=document.createElement('dialog')
 box.className='founder pixel-frame key-dialog places'
 box.setAttribute('aria-label','Mis reinos')
 document.body.append(box)
 const add=(parent,tag,text='')=>{
  const e=document.createElement(tag);e.textContent=text;parent.append(e);return e
 }
 function btn(el,label,run,style='blue'){
  const b=add(el,'button',label)
  b.className=style==='link'?'link-btn':'pixel-btn pixel-btn--'+style
  b.onclick=run
  return b
 }
 add(box,'h2','🧭 Mis reinos')
 btn(box,'Cerrar',()=>box.close(),'link')
 box.onclose=()=>box.remove()
 const query=add(box,'input')
 query.type='search';query.placeholder='Buscar nombre o identificador';query.className='input'
 query.setAttribute('aria-label',query.placeholder)
 const filter=add(box,'select')
 filter.className='input'
 filter.setAttribute('aria-label','Filtrar reinos')
 for(const [id,title] of [['all','Todos los reinos visibles'],['invited','Mis invitados'],['incoming','Solicitudes recibidas'],['code','Puedo visitar']])add(filter,'option',title).value=id
 const status=add(box,'p');status.setAttribute('role','status')
 const result=add(box,'section')
 const extra=add(box,'details')
 add(extra,'summary','Añadir invitación y ajustar visibilidad')
 const code=add(extra,'input');code.placeholder='Pega un enlace o código';code.className='input'
 btn(extra,'Guardar invitación',()=>{
  const text=code.value.trim(),invite=(text.match(/[?&]inv=([^&#\s]+)/i)?.[1]||text).toUpperCase()
  if(!/^(JP-[0-9A-F]{12}|WW-[0-9A-F]{20})$/.test(invite)){status.textContent='Revisa el código de invitación.';return}
  update('remember',{code:invite})
 })
 const opt=add(add(extra,'label','Mostrar mi nombre e identificador en el directorio '),'input')
 opt.type='checkbox'
 opt.onchange=()=>update('visibility',{listed:opt.checked})
 add(extra,'small','Tu lista sigue necesitando invitación. El reino que te invitó y los que fundaron su reino desde tu enlace aparecen automáticamente.')
 btn(box,'Actualizar lista',()=>update(),'link')
 let list=[]
 function draw(){
  const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  const items=list.filter(r=>(filter.value==='all'||r[filter.value])&&norm(r.name+' '+r.id).includes(norm(query.value.trim())))
  result.replaceChildren()
  status.textContent=items.length?items.length+' resultado(s)':'No hay coincidencias. Puedes añadir una invitación abajo.'
  items.sort((a,b)=>Number(b.incoming)-Number(a.incoming)||Number(b.invited)-Number(a.invited))
  for(const item of items){
   const row=add(result,'article')
   add(row,'strong',item.name)
   add(row,'small',item.id.toUpperCase()+(item.invited?' · Invitado por ti':item.parent?' · Te invitó':''))
   if(item.incoming){
    add(row,'p','Solicita tu invitación. Al aceptar podrá visitar tu lista y compartir el código.')
    btn(row,'Compartir mi invitación',()=>update('allow',{id:item.id}),'gold')
    btn(row,'Rechazar',()=>update('decline',{id:item.id}),'link')
   }
   if(item.code)btn(row,'Visitar reino',()=>visit(item.code))
   else if(item.access)add(row,'small',item.access==='pending'?'Solicitud enviada':item.access==='denied'?'Solicitud rechazada':'El dueño aún no ha activado su lista.')
   else btn(row,'Pedir invitación',()=>update('ask',{id:item.id}))
  }
 }
 query.oninput=filter.onchange=draw
 async function update(action='list',payload={}){
  box.inert=true
  status.textContent='Actualizando…'
  try{
   const data=await call(action,payload)
   if(!data)throw Error('Revisa la invitación o vuelve a entrar.')
   list=data.realms;opt.checked=data.listed
   if(action==='remember'){query.value='';filter.value='code';code.value='';extra.open=false}
   draw()
  }catch(e){status.textContent=e.message}
  finally{box.inert=false}
 }
 box.showModal()
 update()
}
