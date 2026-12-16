const API="https://krypteragp.com",$=s=>document.querySelector(s),$$=s=>document.querySelectorAll(s);
const P=new URLSearchParams(location.search),H=new URLSearchParams(location.hash.slice(1));
const fromUrl=H.get('k')||P.get('key')||'',upgraded=H.get('upgraded')==='1',advSess=H.get('advisor_session')||'';
let key=fromUrl||localStorage.getItem('kp_key')||'';if(key)localStorage.setItem('kp_key',key);
if(fromUrl||advSess)history.replaceState(null,'',location.pathname+(advSess?'#planes':''));
let lang=localStorage.getItem('kp_lang')||((navigator.language||'es').startsWith('en')?'en':'es');
const VIEWS=['inicio','demo','planes','legal'];
function setView(v){const target=VIEWS.includes(v)?v:'inicio';$$('[data-view]').forEach(el=>el.classList.toggle('hidden',el.dataset.view!==target));$$('[data-nav]').forEach(a=>{const on=a.dataset.nav===target;a.classList.toggle('text-emerald-300',on);a.classList.toggle('underline',on);a.classList.toggle('underline-offset-8',on)});if(location.hash!=='#'+target)history.replaceState(null,'','#'+target);window.scrollTo({top:0,behavior:'smooth'})}
$$('[data-nav]').forEach(a=>a.onclick=e=>{e.preventDefault();setView(a.dataset.nav)});
window.addEventListener('hashchange',()=>setView(location.hash.replace('#','')));
const T = {
  es: {
    nav_home: 'Inicio',
    nav_demo: 'Demo',
    nav_plans: 'Planes',
    nav_legal: 'Legal',
    hero_k: 'Membrana Postcuántica EHRKAN · ML-DSA-65 + Ed25519 · Zero-Retention',
    hero_t: 'Detén bucles y colisiones en tus agentes de IA en <span class="text-emerald-400">&lt; 2ms</span>.<br><span class="text-amber-200">Sin leer tus prompts.</span>',
    hero_s: 'Seguridad criptográfica en RAM con firmas híbridas postcuánticas (NIST FIPS 204 + Ed25519), radar BLAKE3 y cuarentena anti-inyección.',
    btn_gen: 'Generar API Key Gratis',
    btn_demo: 'Probar Demo en Vivo →',
    btn_cp: 'Copiar comando cURL →',
    copied: '¡Copiado!'
  },
  en: {
    nav_home: 'Home',
    nav_demo: 'Demo',
    nav_plans: 'Pricing',
    nav_legal: 'Legal',
    hero_k: 'EHRKAN Post-Quantum Membrane · ML-DSA-65 + Ed25519 · Zero-Retention',
    hero_t: 'Stop loops and collisions in your AI agents in <span class="text-emerald-400">&lt; 2ms</span>.<br><span class="text-amber-200">Without reading your prompts.</span>',
    hero_s: 'In-RAM cryptographic security with hybrid post-quantum signatures (NIST FIPS 204 + Ed25519), BLAKE3 radar, and anti-injection quarantine.',
    btn_gen: 'Generate Free API Key',
    btn_demo: 'Try Live Demo →',
    btn_cp: 'Copy cURL command →',
    copied: 'Copied!'
  }
};
Object.assign(T.es, {
  m1_s: 'Firma híbrida postcuántica verificable offline.',
  m2_s: 'Radar BLAKE3 sin guardar prompts ni PII.',
  m3_s: 'Cuarentena activa y evidencia auditable.',
  pr_k: 'Escalabilidad Determinista',
  pr_t: 'Planes y Licencias',
  yr_lbl: 'Anual <span class="text-emerald-400 font-mono text-xs">(2 meses gratis)</span>',
  yr: '/año + IVA',
  mo: '/mes + IVA',
  ov: 'Excedente $9 / 1M pulsos + IVA',
  b_up: 'Mejorar mi llave',
  b_st: 'Empezar',
  b_gn: 'Generar llave',
  adv_badge: 'Kryptera Advisor · Modo Sombra Gratis · Incluido en Sovereign',
  adv_btn: 'Licencia Activa ($224 USD + IVA)',
  f_priv: 'Privacidad',
  f_tos: 'Términos y SLA',
  f_cfdi: 'CFDI 4.0 y PQC',
  f_id: 'Contacto legal',
  err_lim: 'Límite alcanzado, intenta más tarde.',
  err_pay: 'Error iniciando el pago'
});
Object.assign(T.en, {
  m1_s: 'Offline-verifiable hybrid post-quantum signature.',
  m2_s: 'BLAKE3 radar without storing prompts or PII.',
  m3_s: 'Active quarantine and auditable evidence.',
  pr_k: 'Deterministic Scaling',
  pr_t: 'Plans & Licenses',
  yr_lbl: 'Annual <span class="text-emerald-400 font-mono text-xs">(2 months free)</span>',
  yr: '/yr + tax',
  mo: '/mo + tax',
  ov: 'Overage $9 / 1M pulses + tax',
  b_up: 'Upgrade my key',
  b_st: 'Get started',
  b_gn: 'Generate key',
  adv_badge: 'Kryptera Advisor · Free Shadow Mode · Included in Sovereign',
  adv_btn: 'Active License ($224 USD + tax)',
  f_priv: 'Privacy',
  f_tos: 'Terms & SLA',
  f_cfdi: 'CFDI 4.0 & PQC',
  f_id: 'Legal contact',
  err_lim: 'Rate limit reached, please try again later.',
  err_pay: 'Error starting checkout'
});
const K = () => key || (lang === 'en' ? 'YOUR_API_KEY' : 'TU_API_KEY');
const S = {
  "MCP Server": () => `import { KrypteraPulse } from './kryptera-pulse';
const pulse = KrypteraPulse('${K()}');
server.setRequestHandler(CallToolRequestSchema, async (req) => {
  await pulse({ session: sessionId, action: req.params.name,
    resource: JSON.stringify(req.params.arguments) });
  return runTool(req);
});`,
  "LangGraph": () => `const pulse = KrypteraPulse('${K()}');
async function guard(state, node) {
  const r = await pulse({ session: state.thread_id, action: node,
    resource: state.target, intent: state.goal });
  if (r.loop || r.collision) return { next: 'END' };
  return state;
}`,
  "PQC Verify": () => `const r = await fetch('/.well-known/agent-trust.json');
const { keys } = await r.json();
// Verifica sello hibrido ML-DSA-65 (FIPS 204) + Ed25519 offline
console.log('JWKS keys loaded:', keys.length);`
};
let tab = "MCP Server";
function drawTabs() {
  $('#tabs').innerHTML = Object.keys(S).map(t =>
    `<button data-t="${t}" class="px-3 py-1 rounded cursor-pointer ${
      t === tab
        ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-300'
        : 'bg-zinc-900/80 border border-zinc-800 text-zinc-400'
    }">${t}</button>`
  ).join('');
  $('#code').textContent = S[tab]();
  $$('#tabs button').forEach(b => b.onclick = () => { tab = b.dataset.t; drawTabs(); });
}
let sbxStep = 0;
function runSbx(mode) {
  const out = $('#sbx_out');
  if (!out) return;
  if (mode === 'reset') {
    sbxStep = 0;
    out.textContent = lang === 'en'
      ? '// Click a step above to inspect EHRKAN Membrane + Pulse Protocol telemetry...'
      : '// Haz clic en un paso arriba para inspeccionar la telemetria en RAM...';
    return;
  }
  sbxStep++;
  const ts = new Date().toISOString();
  const res = mode === 'ok'
    ? { ok: true, seq: sbxStep, latency_ms: 1.42, membrane: 'EHRKAN_CLEAN', loop: false, pqc: 'ML-DSA-65+Ed25519', ts }
    : mode === 'loop'
    ? { ok: true, seq: sbxStep + 2, latency_ms: 1.18, loop: true, repeats: 3, action: 'HALT_AGENT_LOOP', ts }
    : { ok: false, status: 403, membrane: 'QUARANTINE_BLOCKED', reason: 'PROMPT_INJECTION_DETECTED', ram_retained_bytes: 0, ts };
  out.textContent = JSON.stringify(res, null, 2);
}
$$('[data-sbx]').forEach(b => b.onclick = () => runSbx(b.dataset.sbx));
if ($('#sbx_rs')) $('#sbx_rs').onclick = () => runSbx('reset');
function snippet() {
  return `curl -X POST ${API}/v1/pulse -H "x-api-key: ${key}" -H "content-type: application/json" \\\n  -d '{"sid":"'$(echo -n s1|sha256sum|cut -d" " -f1)'","act":"'$(echo -n tool|sha256sum|cut -d" " -f1)'"}'`;
}
$('#gen').onclick = async () => {
  const r = await (await fetch(API + '/v1/trial-key', { method: 'POST' })).json();
  if (r.api_key) { key = r.api_key; localStorage.setItem('kp_key', key); show(); }
  else alert(T[lang].err_lim);
};
$('#cp').onclick = () => {
  navigator.clipboard.writeText($('#snip').textContent);
  $('#cp').textContent = T[lang].copied;
  setTimeout(() => $('#cp').textContent = T[lang].btn_cp, 1500);
};
const PL = [
  ["Sandbox", 0, 0, { es: "15 días · 200k pulsos · modo SHADOW", en: "15 days · 200k pulses · SHADOW mode" }, null],
  ["Start", 19, 190, { es: "15M pulsos · ACTIVE · bucles, colisiones, drift MCP · 3 llaves", en: "15M pulses · ACTIVE · loops, collisions, MCP drift · 3 keys" }, "start"],
  ["Scale", 65, 650, { es: "50M pulsos · Todo lo de Start + Radar Anti-Secuestro · Oráculo A2A", en: "50M pulses · Everything in Start + Anti-Hijack Radar · A2A Oracle" }, "scale"],
  ["Sovereign", 336, 3360, { es: "200M+ pulsos · Pasaporte ML-DSA-65 + Ed25519 + Advisor incluido", en: "200M+ pulses · ML-DSA-65 + Ed25519 Passport + Advisor included" }, "sovereign"]
];
function plans() {
  const y = $('#yr').checked, d = T[lang];
  $('#plans').innerHTML = PL.map(p => `<div class="c p-5 flex flex-col"><h3 class="font-bold">${p[0]}</h3>
<p class="text-3xl my-2">$${(y ? p[2] : p[1]).toLocaleString()}<span class="text-sm text-zinc-400">${p[1] ? (y ? d.yr : d.mo) : ''}</span></p>
<p class="text-sm text-zinc-300 flex-1">${p[3][lang]}</p><p class="text-xs text-zinc-500 mt-2">${p[4] ? d.ov : ''}</p>
<button data-p="${p[4] || ''}" class="mt-4 bg-zinc-800 hover:bg-emerald-500 hover:text-black py-2 rounded cursor-pointer">${p[4] ? (key ? d.b_up : d.b_st) : d.b_gn}</button></div>`).join('');
  $$('#plans button').forEach(b => b.onclick = async () => {
    if (!b.dataset.p) return $('#gen').click();
    if (!key) { const r = await (await fetch(API + '/v1/trial-key', { method: 'POST' })).json(); key = r.api_key; localStorage.setItem('kp_key', key); }
    const r = await (await fetch(API + '/v1/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ plan: b.dataset.p, billing: $('#yr').checked ? 'annual' : 'monthly', api_key: key }) })).json();
    if (r.url) location.href = r.url; else alert(T[lang].err_pay);
  });
}
$('#yr').onchange = plans;
if ($('#adv_buy')) $('#adv_buy').onclick = async () => {
  const r = await (await fetch(API + '/v1/advisor-checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(key ? { api_key: key } : {}) })).json();
  if (r.url) location.href = r.url; else alert(T[lang].err_pay);
};
const LEG = {
  es: [
    ["1. Aviso de Privacidad (LFPDPPP · Zero-Retention)", "Responsable: Esther Gama Gallegos (Persona Física con Actividad Empresarial, Kryptera GP Cloud, México). Nunca almacenamos prompts, payloads ni PII: la Membrana EHRKAN procesa hashes BLAKE3/SHA-256 efímeros solo en RAM. Derechos ARCO: contacto@krypteragp.com."],
    ["2. Términos de Servicio, Fail-Open y Licencias", "Infraestructura API bajo garantía Fail-Open (HTTP 200 sin bloquear tu flujo ante degradación, SLA 99.9%). Kryptera Advisor tiene licencia anual opcional de $224.00 USD + IVA (incluida sin costo en Sovereign)."],
    ["3. Criptografía Postcuántica y CFDI 4.0", "Firmas híbridas ML-DSA-65 (NIST FIPS 204) + Ed25519 verificables offline contra nuestro JWKS público para cumplimiento EU AI Act, ISO 42001 y SOC 2. Facturación electrónica CFDI 4.0 (+16% IVA en México) vía Stripe."],
    ["4. Identidad Corporativa y Contacto Legal", "Titular: Esther Gama Gallegos · Marca: Kryptera GP Cloud (krypteragp.com) · Sede: México · Contacto legal y seguridad: contacto@krypteragp.com · JWKS: /.well-known/agent-trust.json"]
  ],
  en: [
    ["1. Privacy Notice (LFPDPPP · Zero-Retention)", "Controller: Esther Gama Gallegos (Sole Proprietor, Kryptera GP Cloud, Mexico). We never store prompts, payloads, or PII: EHRKAN Membrane processes ephemeral BLAKE3/SHA-256 hashes in RAM only. ARCO rights: contacto@krypteragp.com."],
    ["2. Terms of Service, Fail-Open & Licenses", "API infrastructure under explicit Fail-Open guarantee (99.9% SLA). Standalone annual Kryptera Advisor license is $224.00 USD + tax (included free in Sovereign)."],
    ["3. Post-Quantum Cryptography & Tax Compliance", "Hybrid ML-DSA-65 (NIST FIPS 204) + Ed25519 signatures verifiable offline against our public JWKS for EU AI Act, ISO 42001, and SOC 2 evidence. Automated Stripe billing & Mexican CFDI 4.0."],
    ["4. Corporate Identity & Legal Contact", "Legal Holder: Esther Gama Gallegos · Brand: Kryptera GP Cloud (krypteragp.com) · Jurisdiction: Mexico · Legal & security contact: contacto@krypteragp.com · JWKS: /.well-known/agent-trust.json"]
  ]
};
function drawLegal() {
  if ($('#legal_cards')) $('#legal_cards').innerHTML = LEG[lang].map(x => `<div class="c p-5"><h3 class="font-bold text-amber-300 text-sm mb-2">${x[0]}</h3><p class="text-xs md:text-sm text-zinc-200 leading-relaxed">${x[1]}</p></div>`).join('');
}
function show() {
  const d = T[lang]; document.documentElement.lang = lang; $('#lang').textContent = lang === 'es' ? 'EN' : 'ES';
  $$('[data-i18n]').forEach(el => { const k = el.dataset.i18n; if (d[k]) el.innerHTML = d[k]; });
  if (key) { $('#out').classList.remove('hidden'); $('#snip').textContent = `API Key: ${key}\n\n` + snippet(); }
  drawTabs(); plans(); drawLegal(); runSbx('reset');
}
$('#lang').onclick = () => { lang = lang === 'es' ? 'en' : 'es'; localStorage.setItem('kp_lang', lang); show(); };
show();
setView(location.hash.replace('#', '') || 'inicio');
if (advSess) { location.href = `${API}/v1/advisor-license?session_id=${encodeURIComponent(advSess)}`; }
