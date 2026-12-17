export const id=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase()
export async function digest(text){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),b=>b.toString(16).padStart(2,'0')).join('')
}
export async function invitation(key,jp=false){
 return (jp?'JP-':'WW-')+(await digest('invite:'+key)).slice(0,jp?12:20).toUpperCase()
}
function download(data,filename){
 const a=document.createElement("a")
 a.href=URL.createObjectURL(data)
 a.download=filename
 document.body.append(a)
 a.click()
 a.remove()
 setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
export function founder(create,qr,card){
 if(document.querySelector("dialog.founder"))return
 const dialog=document.createElement("dialog")
 dialog.className="pixel-frame founder"
 dialog.setAttribute("aria-labelledby","found-title")
 document.body.append(dialog)
 const el=sel=>dialog.querySelector(sel)
 const copy=(button,value,field)=>{
  button.onclick=async()=>{
   try{await navigator.clipboard.writeText(value);el("[role=status]").textContent="Copiado."}
   catch{field.focus();field.select();el("[role=status]").textContent="Seleccionado. Usa Copiar en tu dispositivo."}
  }
 }
 const show=html=>{
  dialog.innerHTML=html
  dialog.scrollTop=0
  el("h2").id="found-title"
  el("h2").tabIndex=-1
  el("h2").focus()
 }
 show(`<form>
  <h2>🏰 Fundar mi reino</h2>
  <p>Tu invitación te permite crear una lista propia. El reino que visitas seguirá igual.</p>
  <label>¿Cómo te llamas?<input required maxlength="40" class="input" placeholder="Tu nombre o apodo" autocomplete="nickname"></label>
  <p>Generaremos una clave privada para ti y una invitación distinta para tus amigos.</p>
  <button class="pixel-btn pixel-btn--gold">Fundar mi reino</button>
  <button type="button" class="link-btn">Cancelar</button>
  <p role="alert"></p></form>`)
 dialog.onclose=()=>dialog.remove()
 el('[type=button]').onclick=()=>dialog.close()
 el('form').onsubmit=async e=>{
  e.preventDefault()
  const name=el('input').value.trim()
  const submit=el('button')
  if(submit.disabled)return
  if(!name){el('[role=alert]').textContent="Escribe un nombre.";return}
  submit.disabled=true
  submit.textContent="Fundando…"
  el('[type=button]').disabled=true
  dialog.oncancel=e=>e.preventDefault()
  const secret=id(),code=await invitation(secret)
  const base=location.origin+location.pathname
  const slug="r-"+(await digest(code)).slice(0,10)
  const link=base+"#/reino/"+slug+"?inv="+code
  const svg=qr(link)
  try{await create({secret,code,name})}
  catch(error){
   submit.disabled=false
   submit.textContent="Fundar mi reino"
   el('[type=button]').disabled=false
   dialog.oncancel=null
   el('[role=alert]').textContent=error.message||"Revisa tu conexión y vuelve a intentarlo."
   return
  }
  show(`<small>1 DE 2 · SOLO PARA TI</small>
   <h2>🔐 Guarda tu clave de dueño</h2>
   <p>Tu reino ya existe. Para editarlo en cualquier dispositivo, abre «Acceso de dueño» y pega esta clave. Se muestra una sola vez.</p>
   <output class="private-key" tabindex="0"></output>
   <button id="save-key" class="pixel-btn pixel-btn--blue">Descargar clave privada</button>
   <button id="copy-key" class="link-btn">Copiar clave privada</button>
   <p role="status"></p>
   <strong>No compartas esta clave ni el archivo.</strong>
   <button id="next" class="pixel-btn pixel-btn--gold">Ya la guardé · Ver mi QR</button>`)
  el('output').textContent=secret
  el('output').select=()=>window.getSelection().selectAllChildren(el('output'))
  copy(el('#copy-key'),secret,el('output'))
  el('#save-key').onclick=()=>{
   download(new Blob(["Whispering Wishes · "+name+"\nAcceso de dueño: "+base+"\nClave privada: "+secret+"\nNo compartas este archivo."],{type:"text/plain;charset=utf-8"}),"Whispering-Wishes-"+slug+"-PRIVADO.txt")
   el('[role=status]').textContent="Comprueba que el archivo está en Descargas."
  }
  el('#next').onclick=()=>{
   show(`<small>2 DE 2 · PARA TUS AMIGOS</small>
    <h2>Invita a tu reino</h2>
    <p>Comparte este QR, el código o el enlace. Tus amigos podrán visitar tu lista y fundar su propio reino.</p>
    <div class="my-qr" role="img" aria-label="QR de invitación"></div>
    <label>Código de invitación<input class="input" id="my-code" readonly></label>
    <button class="link-btn" id="copy-code">Copiar código</button>
    <label>Enlace de invitación<input class="input" id="my-url" readonly></label>
    <button class="link-btn" id="copy-link">Copiar enlace</button>
    <button class="pixel-btn pixel-btn--blue" id="share-invite">Compartir invitación</button>
    <button class="link-btn" id="download-qr">Descargar QR</button>
    <p role="status"></p>
    <button class="pixel-btn pixel-btn--gold" id="open-mine">Entrar como dueño</button>
    <small>Siempre tendrás tu QR en «Invitar».</small>`)
   el('.my-qr').innerHTML=svg
   el('#my-code').value=code
   el('#my-url').value=link
   copy(el('#copy-code'),code,el('#my-code'))
   copy(el('#copy-link'),link,el('#my-url'))
   const message="Te invito al reino de "+name+" en Whispering Wishes. Código: "+code+"\n"+link
   const share=el('#share-invite')
   if(!navigator.share)share.textContent="Copiar invitación"
   share.onclick=async()=>{
    if(navigator.share)try{await navigator.share({text:message});return}catch(err){if(err.name==="AbortError")return}
    try{await navigator.clipboard.writeText(message);el('[role=status]').textContent="Invitación copiada. Pégala en tu chat."}catch{el('#copy-link').click()}
   }
   el('#download-qr').onclick=async()=>{
    let png
    try{png=await card({link,realmName:name,inviteCode:code})}catch{}
    download(png||new Blob([svg],{type:"image/svg+xml"}),"Invitacion-"+slug+(png?".png":".svg"))
   }
   el('#open-mine').onclick=()=>{
    try{sessionStorage.setItem("ww.enter",secret);location.replace(base+"?nuevo")}
    catch{el('[role=status]').textContent="Abre la app y usa tu clave en Acceso de dueño."}
   }
  }
 }
 dialog.showModal()
 el('input').focus()
}
