import {current,leave} from './directorio.js'
const route=location.hash
const command=location.search
import {realmID,derive} from './password.js'
const $=s=>document.querySelector(s), video=$('video'), msg=$('#msg'), code=$('#code')
const extract=text=>new URLSearchParams(text.split('?')[1]||'').get('inv')||text.trim()
if(location.hash.includes('?inv='))code.value=extract(location.hash)
history.replaceState(null,'',location.pathname)
let running=false,reader
function stop(){
 running=false
 video.srcObject?.getTracks().forEach(t=>t.stop())
 video.srcObject=null
 video.hidden=true
 $('#scan').textContent='📷 Escanear QR'
}
addEventListener('pagehide',stop)
addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
addEventListener('hashchange',()=>location.reload())
try{$('#owner-id').value=(localStorage.getItem('ww.lastOwnerId')||'').toUpperCase()}catch{}
let entering=false
async function enter(owner){
 if(entering)return
 stop()
 msg.textContent=''
 const raw=owner?$('#key').value:extract(code.value)
 const longKey=/^[A-F0-9]{32}$/i.test(raw.trim())
 const submit=$('#admin button')
 entering=true
 submit.disabled=true
 try{
  let key=raw.trim().toUpperCase()
  if(owner&&!longKey){
   const slug=await realmID($('#owner-id').value)
   if(!slug){msg.textContent='Escribe el identificador de tu reino o pega tu propia invitación.';$('#owner-id').focus();return}
   submit.textContent='Entrando…'
   key=await derive(raw,slug)
  }
  const {begin}=await import('./assets/reino-v9.js')
  if(!await begin(key,owner))msg.textContent=owner?'Revisa el reino y la contraseña o clave privada.':'Código incorrecto. Pide una invitación nueva.'
 }catch(err){msg.textContent='No se pudo entrar. Comprueba tu conexión y el almacenamiento del navegador.'}
 finally{entering=false;submit.disabled=false;submit.textContent='Entrar a mi Reino'}
}
$('#join').onsubmit=e=>{e.preventDefault();enter(false)}
$('#admin').onsubmit=e=>{e.preventDefault();enter(true)}
async function decode(source){
 reader??=import('./assets/jsQR.js')
 await reader
 const canvas=document.createElement('canvas'),w=source.videoWidth||source.width,h=source.videoHeight||source.height
 const scale=Math.min(1,1400/Math.max(w,h))
 canvas.width=w*scale;canvas.height=h*scale
 const ctx=canvas.getContext('2d')
 ctx.drawImage(source,0,0,canvas.width,canvas.height)
 const image=ctx.getImageData(0,0,canvas.width,canvas.height)
 const result=window.jsQR(image.data,image.width,image.height)
 if(!result)return false
 code.value=extract(result.data)
 await enter(false)
 return true
}
$('#photo').onchange=async e=>{
 stop()
 const file=e.target.files[0];e.target.value=''
 if(!file)return
 try{const img=await createImageBitmap(file);const ok=await decode(img);img.close();if(ok)return}catch{}
 msg.textContent='No se pudo leer el QR. Prueba otra imagen o escribe el código.'
}
$('#scan').onclick=async()=>{
 if(running)return stop()
 running=true;msg.textContent='';$('#scan').textContent='Cancelar escaneo'
 try{
 const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}}})
 if(!running){stream.getTracks().forEach(t=>t.stop());return}
 video.srcObject=stream;video.hidden=false;await video.play()
 while(running){if(await decode(video))return;await new Promise(r=>setTimeout(r,240))}
 }catch{stop();msg.textContent='No se pudo abrir la cámara. Usa una imagen del QR o escribe el código.'}
}

$('#start-realm').onclick=async e=>{
 stop()
 const invite=extract(code.value).toUpperCase()
 if(!/^(JP-[0-9A-F]{12}|WW-[0-9A-F]{20})$/.test(invite)){
  msg.textContent='Para fundar tu reino, pega la invitación que recibiste o escanea su QR.'
  code.focus()
  return
 }
 const button=e.currentTarget
 button.disabled=true
 msg.textContent=''
 try{const {startRealm}=await import('./assets/reino-v9.js');startRealm(invite)}
 catch{msg.textContent='No se pudo abrir el formulario. Comprueba tu conexión.'}
 finally{button.disabled=false}
}

$('#forgot').onclick=async()=>{
 stop()
 try{const {startRecovery}=await import('./assets/reino-v9.js');startRecovery()}
 catch{msg.textContent='No se pudo abrir la recuperación. Comprueba tu conexión.'}
}

const oneTime=sessionStorage.getItem('ww.enter')
sessionStorage.removeItem('ww.enter')
if(command==='?salir')leave()
const saved=current()
if(!oneTime&&saved&&!route.includes('?inv=')&&(command==='?visita'||command==='?volver'||performance.getEntriesByType('navigation')[0]?.type==='reload')){
 entering=true
 $('#entry').inert=true
 msg.textContent='Recuperando tu sesión…'
 try{
  const {begin}=await import('./assets/reino-v9.js')
  if(!await begin(saved.key,saved.owner)){leave();msg.textContent='Sesión caducada. Vuelve a entrar.'}
 }catch{msg.textContent='No se pudo recuperar tu sesión. Comprueba la conexión y recarga.'}
 finally{entering=false;if($('#entry'))$('#entry').inert=false}
}
if(oneTime){
 document.querySelector('#key').value=oneTime
 enter(true).finally(()=>{const box=document.querySelector('#key');if(box)box.value=''})
}

