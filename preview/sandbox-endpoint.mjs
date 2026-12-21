const EXPIRY=Date.parse("2026-12-22T03:30:00Z");
const SHA="0e9344bdc1f8193657cdb19fc38fefe3821a3cf295cd1b4a741bbe5bf63b7e6d";
export async function sandboxEndpoint(location, {crypto=globalThis.crypto, now=Date.now}={}){
  const u=new URL(location);
  if(u.origin!=="https://kizer-gpt.github.io"||!/^\/TaxiCheckTestPage\/preview\/(?:index\.html)?$/.test(u.pathname)||
    u.searchParams.getAll("fixture-test").length!==1||u.searchParams.get("fixture-test")!=="1"||
    now()>=EXPIRY||!crypto?.subtle)return null;
  const ids=u.searchParams.getAll("sandbox");
  if(ids.length!==1||!/^[A-Za-z0-9_-]{20,200}$/.test(ids[0]))return null;
  const url="https://script.google.com/macros/s/"+ids[0]+"/exec";
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(url))),x=>x.toString(16).padStart(2,"0")).join("");
  return digest===SHA?url:null;
}
