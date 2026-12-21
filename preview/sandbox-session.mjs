// Offline candidate. Do not bundle on Pages until the exact Sandbox endpoint is verified.
const ALLOWED_START = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,200}\/exec$/;
const FINAL_ORIGIN = "https://script.googleusercontent.com";
const bytes = (str) => {
  if (typeof str!=="string" || !/^[A-Za-z_0-9-]+$/.test(str) || str.length%4===1) throw Error("encoding");
  const raw=atob(str.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(str.length/4)*4,"="));
  return Uint8Array.from(raw,c=>c.charCodeAt(0));
};
const b64 = input => btoa(String.fromCharCode(...input)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const denied=()=>({status:"closed"});
const checkedSummary = (data) => {
  if(!data || data.source!=="synthetic" || data.day!=="2000-01-01" || data.currency!=="RUB") throw Error("fixture");
  const {grossMinor,expensesMinor,netMinor}=data;
  if(![grossMinor,expensesMinor,netMinor].every(Number.isSafeInteger)||grossMinor<0||expensesMinor<0||grossMinor-expensesMinor!==netMinor) throw Error("fixture");
  return {source:"synthetic",day:data.day,currency:"RUB",grossMinor,expensesMinor,netMinor};
};
export function sandboxSession(endpoint, {send=fetch, crypto=globalThis.crypto, now=()=>performance.now()}={}) {
  if (!ALLOWED_START.test(endpoint)||!crypto?.subtle) throw Error("configuration");
  let live=null, serial=0;
  const random=n=>crypto.getRandomValues(new Uint8Array(n));
  async function call(msg) {
    const ctl=new AbortController(), timeout=setTimeout(()=>ctl.abort(),12000);
    try{
      const r=await send(endpoint,{method:"POST",mode:"cors",credentials:"omit",cache:"no-store",redirect:"follow",referrerPolicy:"no-referrer",
        headers:{"Content-Type":"text/plain;charset=UTF-8"},body:JSON.stringify(msg),signal:ctl.signal});
      if(!r?.ok||!r.url) throw Error("transport");
      const final=new URL(r.url);
      if(r.url!==endpoint&&(final.origin!==FINAL_ORIGIN||final.pathname!=="/macros/echo")) throw Error("destination");
      const kind=r.headers.get("content-type")||"";
      if(!/^application\/json(?:;|$)/i.test(kind)) throw Error("transport");
      const stream=r.body?.getReader();
      if(!stream)throw Error("transport");
      const decoder=new TextDecoder("utf-8",{fatal:true});let size=0,text="";
      try{
       for(;;){
         const chunk=await stream.read();if(chunk.done)break;
         size+=chunk.value.byteLength;
         if(size>8192){void stream.cancel().catch(()=>{});throw Error("response");}
         text+=decoder.decode(chunk.value,{stream:true});
       }
       text+=decoder.decode();
      }finally{stream.releaseLock();}
      return JSON.parse(text);
    }finally{clearTimeout(timeout);}
  }
  function clear(s) {
    if(live!==s)return;
    ++serial;live=null;
    void call({op:"close",handle:s.handle}).catch(()=>{});
  }
  const current=s=>s===live&&s?.generation===serial&&now()<s.deadline;
  async function prepare(){
    if(live)return denied();
    const started=now(),s={generation:++serial,handle:b64(random(32)),deadline:started+120000,state:"preparing",seq:0,busy:false};
    live=s;
    try{
      const msg=await call({op:"challenge",handle:s.handle});
      if(!current(s)||msg?.status!=="challenge"||typeof msg.nonce!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(msg.nonce)
         ||!Number.isSafeInteger(msg.validForMs)||msg.validForMs<1||msg.validForMs>120000)throw Error("challenge");
      s.deadline=started+msg.validForMs;
      if(!current(s))throw Error("expired");
      s.state="challenge";
      return {status:"challenge",nonce:msg.nonce};
    }catch(_){clear(s);return denied();}
  }
  async function accept(credential){
    const s=live;
    if(!current(s)||s.state!=="challenge"||typeof credential!=="string"||credential.length>=8192||
      !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential))return denied();
    s.state="opening";const started=now();let pending;
    try{
      pending=call({op:"open",handle:s.handle,credential});
      credential=null;
      const msg=await pending;
      if(!current(s)||msg?.status!=="owner"||!Number.isSafeInteger(msg.validForMs)||msg.validForMs<1||msg.validForMs>600000)throw Error("authorization");
      s.deadline=started+msg.validForMs;
      if(!current(s))throw Error("expired");
      s.state="owner";
      return {status:"owner"};
    }catch(_){clear(s);return denied();}
  }
  async function summary(){
    const s=live;
    if(!current(s)||s.state!=="owner"||s.busy)return denied();
    s.busy=true;
    const seq=++s.seq,keyBytes=random(32),ivBytes=random(12),iv=b64(ivBytes);
    try{
      const msg=await call({op:"summary",handle:s.handle,day:null,seq,responseKey:b64(keyBytes),iv});
      if(!current(s)||msg?.status!=="sealed"||typeof msg.box!=="string"||msg.box.length>4096)throw Error("summary");
      const key=await crypto.subtle.importKey("raw",keyBytes,{name:"AES-GCM"},false,["decrypt"]);
      const aad=new TextEncoder().encode("tc-response-v1:summary:"+seq+":"+iv);
      const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:ivBytes,additionalData:aad,tagLength:128},key,bytes(msg.box));
      if(!current(s))return denied();
      return {status:"summary",value:checkedSummary(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(plain)))};
    }catch(_){clear(s);return denied();}
    finally{keyBytes.fill(0);s.busy=false;}
  }
  return Object.freeze({prepare,accept,summary,signOut:()=>{if(live)clear(live);}});
}
