import {digest} from './fundacion.js'
const encoder=new TextEncoder()
export async function realmID(value){
 const raw=value.trim()
 const code=(raw.match(/[?&]inv=([^&#\s]+)/i)?.[1]||raw).toUpperCase()
 if(/^WW-[0-9A-F]{20}$/.test(code))return 'r-'+(await digest(code)).slice(0,10)
 if(/^JP-[0-9A-F]{12}$/.test(code))return 'jp'
 const slug=(raw.match(/#\/reino\/([^/?&#]+)/i)?.[1]||raw).toLowerCase()
 return /^(jp|r-[a-f0-9]{10})$/.test(slug)?slug:''
}
export function remember(slug){try{localStorage.setItem('ww.lastOwnerId',slug)}catch{}}
export async function derive(password,slug){
 if(!/^(jp|r-[a-f0-9]{10})$/.test(slug))throw Error('Indica el identificador de tu reino.')
 const key=await crypto.subtle.importKey('raw',encoder.encode(password.normalize('NFC')),'PBKDF2',false,['deriveBits'])
 const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt:encoder.encode('whisperingwishes:owner:v1:'+slug),iterations:600000,hash:'SHA-256'},key,128)
 return Array.from(new Uint8Array(bits),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase()
}
export async function receipt(value){
 const [slug,nonce]=value.toLowerCase().split('.')
 if(!/^r-[0-9a-f]{10}$/.test(slug)||!/^rec-[a-f0-9]{32}$/.test(nonce))return ''
 return 'REC-'+(await digest('ww-recover-v1:'+value.toUpperCase())).slice(0,32).toUpperCase()
}
