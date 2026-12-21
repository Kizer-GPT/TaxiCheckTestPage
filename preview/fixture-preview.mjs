// The sandbox smoke test is intentionally not configured until the exact deployment is verified.
import {sandboxSession} from "./sandbox-session.mjs";
import {sandboxEndpoint} from "./sandbox-endpoint.mjs";
const endpoint=await sandboxEndpoint(location.href).catch(()=>null);
const client_id="830659768118-55t2rmo25sd4dhp0u79au6c8jpmimc90.apps.googleusercontent.com";
const u=new URL(location.href);
if(u.origin==="https://kizer-gpt.github.io" && /^\/TaxiCheckTestPage\/preview\/(?:index\.html)?$/.test(u.pathname) &&
   u.searchParams.get("fixture-test")==="1") mount();
function mount(){
  const by=(id="")=>document.getElementById("tc-google-preview"+(id?"-"+id:""));
  const panel=by(), status=by("status"), enable=by("enable"), slot=by("slot"), close=by("signout"), title=by("label");
  if(![panel,status,enable,slot,close,title].every(Boolean))return;
  panel.hidden=false;title.textContent="Проверка доступа к тестовой сводке";
  if(!endpoint){enable.hidden=true;status.textContent="Серверная проверка ещё не опубликована.";return;}
  const session=sandboxSession(endpoint);
  let run=0,expiry=0,loginApi=null;
  function reset(message){
    ++run;clearTimeout(expiry);session.signOut();slot.replaceChildren();
    slot.hidden=true;close.hidden=true;enable.hidden=false;enable.disabled=false;status.textContent=message;
  }
  function loadGoogle(){
    if(window.google?.accounts?.id)return Promise.resolve(window.google.accounts.id);
    if(loginApi)return loginApi;
    loginApi=new Promise((resolve,reject)=>{
      const s=document.createElement("script");let done=false;
      const end=()=>{
        if(done)return;done=true;clearTimeout(timer);
        const api=window.google?.accounts?.id;
        if(api)resolve(api);else{s.remove();reject(Error("unavailable"));}
      };
      const timer=setTimeout(end,10000);
      s.src="https://accounts.google.com/gsi/client";s.async=true;
      s.referrerPolicy="strict-origin-when-cross-origin";
      s.addEventListener("load",end,{once:true});s.addEventListener("error",end,{once:true});
      document.head.append(s);
    }).catch(e=>{loginApi=null;throw e;});
    return loginApi;
  }
  close.addEventListener("click",()=>{
    try{window.google?.accounts?.id?.disableAutoSelect();}catch(_){}
    reset("Тестовый сеанс завершён. Сводка скрыта.");
  });
  window.addEventListener("pagehide",()=>reset("Тестовый сеанс завершён."));
  enable.addEventListener("click",async()=>{
    if(enable.disabled||enable.hidden)return;
    const epoch=++run;
    enable.disabled=true;close.hidden=false;status.textContent="Готовлю проверку входа…";
    try{
      const api=await loadGoogle();if(epoch!==run)return;
      const ch=await session.prepare();if(epoch!==run)return;
      if(ch.status!=="challenge")throw Error("unavailable");
      expiry=setTimeout(()=>{if(epoch===run)reset("Время для тестового входа вышло.");},120000);
      let accepted=false;
      api.initialize({client_id,nonce:ch.nonce,ux_mode:"popup",auto_select:false,
        callback:async(message)=>{
          if(epoch!==run||accepted||typeof message?.credential!=="string")return;
          accepted=true;clearTimeout(expiry);slot.hidden=true;status.textContent="Проверяю доступ на сервере…";
          const d=await session.accept(message.credential);
          if(epoch!==run)return;
          if(d.status!=="owner"){reset("Сервер не выдал доступ. Сводка скрыта.");return;}
          const report=await session.summary();if(epoch!==run)return;
          if(report.status!=="summary"){reset("Не удалось прочитать тестовую сводку.");return;}
          const rub=new Intl.NumberFormat("ru",{style:"currency",currency:"RUB"});
          status.textContent="Доступ подтверждён сервером. Вымышленная сводка: выручка "+rub.format(report.value.grossMinor/100)+
            ", расходы "+rub.format(report.value.expensesMinor/100)+", остаток "+rub.format(report.value.netMinor/100)+".";
          expiry=setTimeout(()=>{if(epoch===run)reset("Тестовый сеанс завершён.");},60000);
        }
      });
      slot.hidden=false;enable.hidden=true;
      api.renderButton(slot,{theme:"outline",size:"medium",text:"signin_with",width:Math.max(200,Math.min(300,panel.clientWidth-32)),locale:"ru"});
      status.textContent="Выбери тестовый аккаунт в окне Google.";
    }catch(_){if(epoch===run)reset("Серверная проверка недоступна. Данные не показаны.");}
  });
}
