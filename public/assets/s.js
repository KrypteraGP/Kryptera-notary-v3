if(!document.getElementById("kp-bg")){const d=document.createElement("div");d.id="kp-bg";document.body.prepend(d)}
const API='https://krypteragp.com';
const $=s=>document.querySelector(s),$$=s=>document.querySelectorAll(s);
const P=new URLSearchParams(location.search),H=new URLSearchParams(location.hash.slice(1));
const fromUrl=H.get('k')||P.get('key')||'',upgraded=H.get('upgraded')==='1',advSess=H.get('advisor_session')||P.get('advisor_session')||'';
let key=fromUrl||localStorage.getItem('kp_key')||'';if(key)localStorage.setItem('kp_key',key);
if(fromUrl||advSess)history.replaceState(null,'',location.pathname+(upgraded?'?upgraded=1':''));
let lang=localStorage.getItem('kp_lang')||((navigator.language||'es').startsWith('en')?'en':'es');
document.documentElement.dataset.l=lang;document.documentElement.lang=lang;
const pg=location.pathname.split('/').pop()||'index.html';
const hEl=$('#h'),fEl=$('#f');
if(hEl){
  hEl.innerHTML=`<div class="w nav"><a href="/index.html" class="brand"><img src="/assets/kryptera.png" alt="Kryptera GP"><span>KRYPTERA.<span class="gp">GP</span></span></a><nav class="links"><a href="/index.html" class="${pg===""||pg==="index.html"?"on":""}"><span class="es">Inicio</span><span class="en">Home</span></a><a href="/demo.html" class="${pg==="demo.html"?"on":""}">Demo</a><a href="/planes.html" class="${pg==="planes.html"?"on":""}"><span class="es">Precios</span><span class="en">Pricing</span></a><a href="/docs.html" class="${pg==="docs.html"?"on":""}">Docs</a><a href="/legal.html" class="${pg==="legal.html"?"on":""}">Legal</a><a href="/.well-known/kryptera-jwks.json" target="_blank" rel="noopener" class="pill jwks">JWKS</a><button id="lang" type="button" class="pill">${lang==="es"?"EN":"ES"}</button></nav></div>`;
  $("#lang").onclick=()=>{lang=lang==="es"?"en":"es";localStorage.setItem("kp_lang",lang);document.documentElement.dataset.l=lang;document.documentElement.lang=lang;$("#lang").textContent=lang==="es"?"EN":"ES";if(typeof renderPlans==="function")renderPlans();if(typeof renderTabs==="function")renderTabs()};
}
if(fEl){
  fEl.innerHTML=`<div class="w ft-stack"><div>© Kryptera <span class="grn">GP</span> Cloud · México · <span class="es">Membrana EHRKAN + Núcleo Kernel Akore MG</span><span class="en">EHRKAN Membrane + Akore MG Kernel Core</span></div><div class="links"><a href="/legal.html#aviso"><span class="es">Aviso Legal</span><span class="en">Legal Notice</span></a><a href="/legal.html#privacidad"><span class="es">Privacidad</span><span class="en">Privacy</span></a><a href="/legal.html#terminos"><span class="es">Términos</span><span class="en">Terms</span></a><a href="/legal.html#cfdi">CFDI 4.0</a></div></div>`;
}
const K=()=>key||'kp_live_tu_llave_aqui';
const SNIPPETS={
  "Advisor CLI":()=>`# 1. Ejecutar supervisor local MCP + enlace a Membrana EHRKAN & Akore MG\nnpx -y @krypteragp/advisor --key ${K()}\n\n# 2. Verificar firma offline de licencia Kryptera.lic\nnpx -y @krypteragp/advisor verify --license ./Kryptera.lic`,
  "Akore MG Kernel":()=>`# Enlace interno Fail-Closed (solo grupo akore, sin red IPAddressDeny=any)\n# Socket de agente/motor: /run/akore/mcp.sock (0660)\n# Canal exclusivo operador humano: /run/akore/admin.sock (0600)\n\n# Inspeccionar sesiones congeladas (FROZEN_ALERT):\n/opt/Akoremg/bin/akore-mcp admin alerts\n\n# Liberar o terminar sesión tras revisión humana:\n/opt/Akoremg/bin/akore-mcp admin release <session_id>\n/opt/Akoremg/bin/akore-mcp admin kill <session_id>`,
  "MCP Server":()=>`import { KrypteraPulse } from '@krypteragp/sdk';\nconst pulse = KrypteraPulse('${K()}', { failClosed: true });\n\nserver.setRequestHandler(CallToolRequestSchema, async (req) => {\n  // Capa 1: EHRKAN PQC -> Capa 2: Kryptera -> Capa 3: Akore MG Kernel\n  const v = await pulse({ session: sessionId, action: req.params.name, resource: JSON.stringify(req.params.arguments) });\n  if (v.status !== 'APPROVED') throw new Error('FAIL_CLOSED_BLOCKED: ' + v.status);\n  return runTool(req);\n});`,
  "cURL REST":()=>`curl -X POST ${API}/v1/pulse \\\n  -H "X-API-Key: ${K()}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"sid":"'$(echo -n s1|sha256sum|cut -d" " -f1)'","act":"'$(echo -n tool|sha256sum|cut -d" " -f1)'"}'`,
  "PQC Verify":()=>`const r = await fetch('/.well-known/kryptera-jwks.json');\nconst { keys } = await r.json();\n// Verificación offline ML-DSA-65 (NIST FIPS 204) + Ed25519 (Safe Key Rollover)\nconsole.log('Active & Retiring JWKS keys:', keys.map(k => k.kid));`
};
window.renderTabs=()=>{
  const box=$('#tabs'),code=$('#code');if(!box||!code)return;
  if(!window._tab)window._tab='Advisor CLI';
  box.innerHTML=Object.keys(SNIPPETS).map(t=>`<button type="button" class="tab ${t===window._tab?'on':''}" data-t="${t}">${t}</button>`).join('');
  code.textContent=SNIPPETS[window._tab]();
  $$('#tabs .tab').forEach(b=>b.onclick=()=>{window._tab=b.dataset.t;renderTabs()});
};
renderTabs();
if($('#cp_code'))$('#cp_code').onclick=()=>{navigator.clipboard.writeText($('#code').textContent);const b=$('#cp_code');b.textContent=lang==='es'?'¡Copiado!':'Copied!';setTimeout(()=>b.textContent=lang==='es'?'Copiar código':'Copy code',1500)};
if($('#gen')){
  const showKey=()=>{if(!key)return;$('#out').classList.remove('hide');$('#snip').textContent=`API Key: ${key}\n\n`+SNIPPETS["cURL REST"]();renderTabs()};
  if(key)showKey();
  $('#gen').onclick=async()=>{const r=await(await fetch(API+'/v1/trial-key',{method:'POST'})).json();if(r.api_key){key=r.api_key;localStorage.setItem('kp_key',key);showKey()}else alert(lang==='es'?'Límite alcanzado, intenta más tarde.':'Rate limit reached, try again later.')};
  if($('#cp'))$('#cp').onclick=()=>{navigator.clipboard.writeText($('#snip').textContent);const b=$('#cp');b.textContent=lang==='es'?'¡Copiado!':'Copied!';setTimeout(()=>b.textContent=lang==='es'?'Copiar cURL →':'Copy cURL →',1500)};
}
function animFlow(mode,verdict,lat){
  const nA=$('#sn-agent'),nE=$('#sn-ehrkan'),nP=$('#sn-pulse'),nK=$('#sn-akore'),nV=$('#sn-verdict');if(!nA)return;
  const w1=$('#sw-1'),w2=$('#sw-2'),w3=$('#sw-3'),w4=$('#sw-4');
  const vT=$('#sn-verdict-t'),vS=$('#sn-verdict-sub'),eS=$('#sn-ehrkan-sub'),pS=$('#sn-pulse-sub'),kS=$('#sn-akore-sub');
  const hS=$('#hud-step'),hL=$('#hud-lat');
  [nA,nE,nP,nK,nV].forEach(x=>x.className='snode');nE.classList.add('ehrkan-core');nK.classList.add('ehrkan-core');
  [w1,w2,w3,w4].forEach(x=>x.className='sim-wire');
  if(mode==='reset'){vT.textContent='VERDICT';vS.textContent=lang==='es'?'Esperando pulso...':'Awaiting pulse...';eS.textContent='ML-DSA-65 · RAM';pS.textContent='BLAKE3 · Ed25519';kS.textContent='Landlock · AF_UNIX';hS.textContent=lang==='es'?'ESTADO: LISTO PARA SIMULAR':'STATUS: READY TO SIMULATE';hL.textContent='LATENCIA RAM: -- ms · DISCO: 0 BYTES';return}
  nA.classList.add('active');w1.classList.add('fire');
  hS.textContent=lang==='es'?'ETAPA 1/3: ADUANA POSTCUÁNTICA EHRKAN EN RAM...':'STAGE 1/3: EHRKAN POST-QUANTUM GATE IN RAM...';
  setTimeout(()=>{
    nA.classList.remove('active');
    if(mode==='inj'){nE.classList.add('bl');eS.textContent='BLOCKED · ML-DSA-65';w2.classList.add('blocked');nV.classList.add('bl');vT.textContent='BLOCKED';vS.textContent=lang==='es'?'Cortado en EHRKAN':'Halted at EHRKAN';hS.textContent=lang==='es'?'BLOQUEADO EN CAPA 1: PROMPT INJECTION DETENIDO EN RAM':'BLOCKED AT LAYER 1: PROMPT INJECTION HALTED IN RAM';hL.textContent='LATENCIA RAM: 0.41 ms · DISCO: 0 BYTES';return}
    nE.classList.add('ok');eS.textContent='SEALED · ML-DSA-65';w2.classList.add('fire');
    hS.textContent=lang==='es'?'ETAPA 2/3: RADAR BLAKE3 EN KRYPTERA ENGINE...':'STAGE 2/3: BLAKE3 RADAR IN KRYPTERA ENGINE...';
    setTimeout(()=>{
      const c2=mode==='loop'||mode==='col';
      if(c2){nP.classList.add('bl');pS.textContent='Ed25519 · Cut';w3.classList.add('blocked');nV.classList.add('bl');vT.textContent=verdict;vS.textContent=lang==='es'?'Detenido en Capa 2':'Halted at Layer 2';hS.textContent=lang==='es'?'BLOQUEADO EN CAPA 2: BUCLE / COLISIÓN DETENIDA':'BLOCKED AT LAYER 2: LOOP / COLLISION HALTED';hL.textContent=`LATENCIA RAM: ${lat} ms · DISCO: 0 BYTES`;return}
      nP.classList.add('ok');pS.textContent='Ed25519 · OK';w3.classList.add('fire');
      hS.textContent=lang==='es'?'ETAPA 3/3: CONFINAMIENTO KERNEL AKORE MG...':'STAGE 3/3: AKORE MG KERNEL CONFINEMENT...';
      setTimeout(()=>{
        const isFrozen=mode==='akore';
        nK.classList.add(isFrozen?'rv':'ok');kS.textContent=isFrozen?'FROZEN_ALERT':'Landlock · OK';
        w4.classList.add(isFrozen?'blocked':'fire');
        nV.classList.add(isFrozen?'rv':'ok');vT.textContent=verdict;
        vS.textContent=isFrozen?(lang==='es'?'Requiere admin.sock':'Requires admin.sock'):(lang==='es'?'Aprobado en 3 capas':'Approved across 3 layers');
        hS.textContent=isFrozen?(lang==='es'?'CUARENTENA KERNEL: INTERVENCIÓN HUMANA EN /run/akore/admin.sock':'KERNEL QUARANTINE: HUMAN INTERVENTION ON /run/akore/admin.sock'):(lang==='es'?'COMPLETADO: RECIBO HÍBRIDO VERIFICABLE OFFLINE':'COMPLETED: OFFLINE VERIFIABLE HYBRID RECEIPT');
        hL.textContent=`LATENCIA RAM: ${lat} ms · DISCO: 0 BYTES`;
      },220);
    },220);
  },220);
}
window.runSbx=k=>{
  const out=$('#sbx_out');if(!out)return;
  if(!k||k==='reset'){out.textContent=lang==='es'?'// Selecciona un escenario arriba para ver el flujo en 3 capas...':'// Select a scenario above to inspect the 3-layer flow...';animFlow('reset');return}
  const lat=(1.1+Math.random()*0.5).toFixed(2);
  const map={
    ok:{v:'APPROVED',l:lat,j:{layer_1_ehrkan:{verdict:'SEALED',alg:'ML-DSA-65+Ed25519',ram_bytes:0},layer_2_kryptera:{status:'APPROVED',blake3:'clean'},layer_3_akore_mg:{isolation:'Landlock+UserNS+cgroupsv2',bus:'AF_UNIX',verdict:'APPROVED',latency_ms:Number(lat)}}},
    loop:{v:'LOOP_CUT',l:'1.14',j:{layer_1_ehrkan:{verdict:'SEALED'},layer_2_kryptera:{status:'HALTED_LOOP',repeats:3,action:'FAIL_CLOSED_BLOCK'},layer_3_akore_mg:{reached:false}}},
    col:{v:'A2A_CUT',l:'1.28',j:{layer_1_ehrkan:{verdict:'SEALED'},layer_2_kryptera:{status:'A2A_COLLISION_BLOCKED',winner:'agent-alpha',blocked:'agent-beta'},layer_3_akore_mg:{reached:false}}},
    inj:{v:'BLOCKED',l:'0.41',j:{layer_1_ehrkan:{verdict:'BLOCKED_IN_RAM',reason:'PROMPT_INJECTION_DETECTED',cutoff_ms:0.41,disk_bytes:0},layer_2_kryptera:{reached:false},layer_3_akore_mg:{reached:false}}},
    akore:{v:'FROZEN_ALERT',l:'1.39',j:{layer_1_ehrkan:{verdict:'SEALED'},layer_2_kryptera:{status:'FORWARDED_AF_UNIX'},layer_3_akore_mg:{status:'FROZEN_ALERT',vault:'QuarantineVault',admin_sock:'/run/akore/admin.sock',human_action:'akore-mcp admin release <sid>'}}},
    sov:{v:'PASSPORT_OK',l:'1.42',j:{tier:'SOVEREIGN',layer_1_ehrkan:{alg:'ML-DSA-65-FIPS204'},layer_2_kryptera:{jwks:'/.well-known/kryptera-jwks.json',advisor_lic:'Kryptera.lic ACTIVE'},layer_3_akore_mg:{kernel:'Landlock+UserNS+cgroupsv2',fail_closed:true}}}
  }[k];
  animFlow(k,map.v,map.l);out.textContent=JSON.stringify(map.j,null,2);
};
$$('[data-run]').forEach(b=>b.onclick=()=>runSbx(b.dataset.run));
if($('#rs'))$('#rs').onclick=()=>runSbx('reset');
if($('#sbx_out'))runSbx('reset');
const PL=[
  ["Sandbox",0,0,{es:["15 días · 200,000 pulsos","Membrana Postcuántica EHRKAN (ML-DSA-65)","Núcleo Kernel Akore MG (Landlock + UserNS)","Modo observación (SHADOW) + Advisor gratis"],en:["15 days · 200,000 pulses","EHRKAN Post-Quantum Membrane (ML-DSA-65)","Akore MG Kernel Core (Landlock + UserNS)","Shadow mode + Free Advisor CLI"]},null],
  ["Start",19,190,{es:["15M pulsos / mes · Bloqueo Fail-Closed","Membrana EHRKAN + Núcleo Kernel Akore MG","Radar BLAKE3 de bucles, colisiones y drift MCP","Hasta 3 API Keys simultáneas"],en:["15M pulses / mo · Fail-Closed blocking","EHRKAN Membrane + Akore MG Kernel Core","BLAKE3 loop, collision & MCP drift radar","Up to 3 simultaneous API Keys"]},"start"],
  ["Scale",65,650,{es:["50M pulsos / mes · Todo lo de Start","Membrana EHRKAN + Cuarentena Akore MG","Radar Anti-Secuestro en RAM y Oráculo A2A","Webhooks firmados y alerta FROZEN_ALERT"],en:["50M pulses / mo · Everything in Start","EHRKAN Membrane + Akore MG Quarantine","In-RAM Anti-Hijack & A2A Oracle","Signed webhooks & FROZEN_ALERT"]},"scale"],
  ["Sovereign",336,3360,{es:["200M+ pulsos / mes · Todo lo de Start y Scale","Pasaporte ML-DSA-65 + Ed25519 + JWKS Offline","Aislamiento dedicado Akore MG (cgroups v2)","Licencia Kryptera Advisor (Kryptera.lic) incluida"],en:["200M+ pulses / mo · Everything in Start & Scale","ML-DSA-65 + Ed25519 Passport + Offline JWKS","Dedicated Akore MG isolation (cgroups v2)","Active Kryptera Advisor License (Kryptera.lic)"]},"sovereign"]
];
function validCfdi(){
  const rfc=($('#cfdi_rfc')?.value||'').trim().toUpperCase(),cp=($('#cfdi_cp')?.value||'').trim();
  if(rfc && !/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(rfc)){alert(lang==='es'?'RFC inválido (12 o 13 caracteres).':'Invalid Mexican RFC (12 or 13 chars).');return false}
  if(cp && !/^\d{5}$/.test(cp)){alert(lang==='es'?'Código Postal inválido (5 dígitos).':'Invalid Postal Code (5 digits).');return false}
  if(rfc)localStorage.setItem('kp_cfdi',JSON.stringify({rfc,rs:$('#cfdi_rs')?.value||'',cp,reg:$('#cfdi_reg')?.value||'',uso:$('#cfdi_uso')?.value||'G03'}));
  return true;
}
async function dlSovLic(){
  if(!key)return alert(lang==='en'?'Activate or enter a Sovereign API key first.':'Activa o carga primero tu API Key del plan Sovereign.');
  const r=await fetch(API+'/v1/advisor-license',{method:'POST',headers:{'x-api-key':key}});
  if(!r.ok)return alert(lang==='en'?'Active Sovereign subscription required (or buy the $224 + tax license).':'Requiere suscripción Sovereign activa (o adquiere la licencia independiente de $224 USD + IVA).');
  const a=document.createElement('a');a.href=URL.createObjectURL(await r.blob());a.download='Kryptera.lic';a.click();
}
window.renderPlans=()=>{
  const box=$('#plans');if(!box)return;
  const y=$('#yr')?.checked,unit=y?(lang==='es'?'/año + IVA':'/yr + tax'):(lang==='es'?'/mes + IVA':'/mo + tax'),ov=lang==='es'?'Excedente $9 / 1M pulsos + IVA':'Overage $9 / 1M pulses + tax';
  box.innerHTML=PL.map(p=>`<div class="plan-card"><h3 class="plan-name">${p[0]}</h3><p style="font-size:1.85rem;font-weight:800;margin:.4rem 0">$${(y?p[2]:p[1]).toLocaleString()}<span style="font-size:.8rem;color:var(--mut);font-weight:400">${p[1]?unit:''}</span></p><ul style="list-style:none;font-size:.82rem;color:#d4d4d8;flex:1;margin:.5rem 0;display:grid;gap:.35rem">${p[3][lang].map(i=>`<li>${i}</li>`).join('')}</ul><p style="font-size:.75rem;color:var(--mut);margin-top:.35rem">${p[4]?ov:''}</p>${p[4]==='sovereign'?`<button type="button" id="sov_lic_btn" class="btn btn-eth" style="margin-top:.65rem;font-size:.78rem;padding:.45rem">${lang==='es'?'Descargar Kryptera.lic':'Download Kryptera.lic'}</button>`:''}<button type="button" data-p="${p[4]||''}" class="btn" style="margin-top:.65rem">${p[4]?(key?(lang==='es'?'Actualizar plan':'Upgrade plan'):(lang==='es'?'Seleccionar':'Select')):(lang==='es'?'Generar llave gratis':'Generate free key')}</button></div>`).join('');
  if($('#sov_lic_btn'))$('#sov_lic_btn').onclick=dlSovLic;
  $$('#plans button[data-p]').forEach(b=>b.onclick=async()=>{
    if(!b.dataset.p){if($('#gen'))$('#gen').click();return}
    if(!validCfdi())return;
    if(!key){const r=await(await fetch(API+'/v1/trial-key',{method:'POST'})).json();key=r.api_key;localStorage.setItem('kp_key',key)}
    const r=await(await fetch(API+'/v1/checkout',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({plan:b.dataset.p,billing:y?'annual':'monthly',api_key:key})})).json();
    if(r.url)location.href=r.url;else alert(lang==='es'?'Error iniciando el pago':'Error starting checkout');
  });
};
if($('#plans')){const saved=JSON.parse(localStorage.getItem('kp_cfdi')||'null');if(saved){if($('#cfdi_rfc'))$('#cfdi_rfc').value=saved.rfc||'';if($('#cfdi_rs'))$('#cfdi_rs').value=saved.rs||'';if($('#cfdi_cp'))$('#cfdi_cp').value=saved.cp||'';if($('#cfdi_reg'))$('#cfdi_reg').value=saved.reg||'';if($('#cfdi_uso'))$('#cfdi_uso').value=saved.uso||'G03'}$('#yr').onchange=renderPlans;renderPlans()}
if($('#adv_buy'))$('#adv_buy').onclick=async()=>{if(!validCfdi())return;const r=await(await fetch(API+'/v1/advisor-checkout',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(key?{api_key:key}:{})})).json();if(r.url)location.href=r.url;else alert(lang==='es'?'Error iniciando el pago':'Error starting checkout')};
if(advSess)(async()=>{for(let i=0;i<6;i++){try{const r=await fetch(API+'/v1/advisor-license?session_id='+encodeURIComponent(advSess),{method:'POST'});if(r.ok){const blob=await r.blob();const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='Kryptera.lic';a.click();break}}catch{}await new Promise(r=>setTimeout(r,800))}})();
