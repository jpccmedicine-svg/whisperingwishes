export const id=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase()
export async function digest(text){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),b=>b.toString(16).padStart(2,'0')).join('')
}
export async function invitation(key,jp=false){
 return (jp?'JP-':'WW-')+(await digest('invite:'+key)).slice(0,jp?12:20).toUpperCase()
}
export function founder(parent){
 const dialog=document.createElement('dialog')
 dialog.className='pixel-frame founder'
 dialog.innerHTML=`<form>
 <h2>🏰 Crea tu propio reino</h2>
 <p>Tendrás una lista vacía y tu propio QR. Podrás volver al reino que visitas con su invitación.</p>
 <label>Nombre de tu reino<input required maxlength="40" class="input" placeholder="Tu nombre o apodo"></label>
 <button class="pixel-btn pixel-btn--gold">Crear mi reino</button>
 <button type="button" class="link-btn">Cancelar</button>
 <p role="alert"></p></form>`
 document.body.append(dialog)
 dialog.onclose=()=>dialog.remove()
 dialog.querySelector('[type=button]').onclick=()=>dialog.close()
 dialog.querySelector('form').onsubmit=async e=>{
  e.preventDefault()
  const name=dialog.querySelector('input').value.trim()
  if(!name)return
  const secret=id(),code=await invitation(secret)
  const submit=dialog.querySelector('button')
  submit.disabled=true
  try{
   await parent({secret,code,name})
   dialog.innerHTML=`<h2>Tu reino está listo</h2>
    <p>Guarda esta clave privada. La necesitarás en «Acceso de dueño» para volver a entrar desde cualquier dispositivo.</p>
    <input class="input" readonly aria-label="Clave privada">
    <button class="pixel-btn pixel-btn--blue">Copiar clave privada</button>
    <p>Para invitar a otras personas usa «Invitar» dentro de tu reino. Nunca envíes esta clave.</p>
    <button class="pixel-btn pixel-btn--gold">Ya la guardé · Entrar</button>`
   dialog.oncancel=e=>e.preventDefault()
   const field=dialog.querySelector('input')
   field.value=secret
   dialog.querySelector('button').onclick=async e=>{
    const button=e.currentTarget
    try{await navigator.clipboard.writeText(secret);button.textContent='Clave copiada'}catch{field.select()}
   }
   dialog.querySelector('button:last-child').onclick=()=>{sessionStorage.setItem('ww.enter',secret);location.replace(location.pathname+'?nuevo')}
  }catch{submit.disabled=false;dialog.querySelector('[role=alert]').textContent='No se pudo crear el reino. Comprueba tu conexión y vuelve a intentarlo.'}
 }
 dialog.showModal()
}
