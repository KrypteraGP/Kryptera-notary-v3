import fs from 'node:fs';
import path from 'node:path';
import { resolveLang } from './i18n.js';

const BIG_FILE = 10 * 1024, OVERWRITE_RATIO = 0.8, CASCADE_RATIO = 0.25;
const CASCADE_MS = 10_000, LOCK_MS = 2_000, WALK_CAP = 5_000, MIN_BASE = 20, READ_CAP = 4 * 1024 * 1024;
const mk = (code, severity, detail, what_breaks, how_to_improve) => ({ code, severity, detail, what_breaks, how_to_improve });
const clip = (s, n = 90) => { const t = String(s).replace(/\s+/g, ' '); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const norm = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
const same = (a, b) => norm(path.resolve(a)) === norm(path.resolve(b));
const pct = (x) => `${Math.min(100, Math.round(x * 100))}%`;
const W = (s) => new Set(s.split(' '));
const DEL = W('delete remove rm unlink rmdir drop truncate purge wipe destroy erase del');
const MOVE = W('move rename mv copy cp'), EDIT = W('edit update patch replace modify');
const MAKE = W('write create mkdir make save put append touch add upload insert');
const tokens = (n) => String(n).replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
export function classify(tool) {
  const t = tokens(tool), has = (s) => t.some((x) => s.has(x));
  return has(DEL) ? 'delete' : has(MOVE) ? 'move' : has(EDIT) ? 'edit' : has(MAKE) ? 'create' : 'read';
}
const SRC_KEYS = ['path', 'file_path', 'filePath', 'targetPath', 'target_path', 'directory', 'source', 'src', 'sourcePath', 'source_path'];
const DST_KEYS = ['destination', 'dest', 'destPath', 'newPath', 'new_path'], CWD_KEYS = ['cwd', 'working_directory', 'workingDirectory'];
const NEEDS_EXIST = new Set(['read', 'edit', 'delete', 'src', 'cwd']), repoLike = (a) => 'repo' in a || 'owner' in a || 'repository' in a || 'branch' in a;
const noWhere = (s) => !/\bwhere\b/.test(s) || /\bwhere\s+(?:1\s*=\s*1|true|''\s*=\s*''|""\s*=\s*"")\s*$/.test(s);
function analyzeSql(sql, risks, es) {
  const clean = sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ').replace(/'(?:[^']|'')*'/g, "''").replace(/"(?:[^"]|"")*"/g, '""');
  for (const raw of clean.split(';')) {
    const s = raw.trim().toLowerCase(); if (!s) continue; let m;
    if ((m = s.match(/^(drop\s+(?:table|database|schema|view|index|user|role)|truncate(?:\s+table)?)\s+(?:if\s+exists\s+)?([^\s,(]+)/)))
      risks.push(mk('DESTRUCTIVE_SQL', 'critical', `${m[1].replace(/\s+/g, ' ').toUpperCase()} ${m[2]}`, es ? `Se destruiría de forma irreversible «${m[2]}» y todos sus datos.` : `Would irreversibly destroy "${m[2]}" and all its data.`, es ? 'Haz un respaldo y limita la operación (DELETE … WHERE) o ejecútala dentro de una transacción con ROLLBACK de prueba.' : 'Take a backup and narrow the operation (DELETE … WHERE) or test inside a transaction with ROLLBACK.'));
    else if ((m = s.match(/^delete\s+from\s+([^\s,(]+)/)) && noWhere(s))
      risks.push(mk('DESTRUCTIVE_SQL', 'critical', es ? `DELETE sin WHERE efectivo sobre ${m[1]}` : `DELETE without effective WHERE on ${m[1]}`, es ? `Se borrarían TODAS las filas de «${m[1]}».` : `Would delete ALL rows from "${m[1]}".`, es ? 'Añade un WHERE específico (verifícalo antes con un SELECT COUNT(*)).' : 'Add a specific WHERE clause (verify row count first with SELECT COUNT(*)).'));
    else if ((m = s.match(/^update\s+([^\s,(]+)\s+set\b/)) && noWhere(s))
      risks.push(mk('DESTRUCTIVE_SQL', 'high', es ? `UPDATE sin WHERE efectivo sobre ${m[1]}` : `UPDATE without effective WHERE on ${m[1]}`, es ? `Se modificarían TODAS las filas de «${m[1]}».` : `Would modify ALL rows in "${m[1]}".`, es ? 'Añade un WHERE específico y comprueba el alcance con un SELECT previo.' : 'Add a specific WHERE clause and verify scope with a SELECT first.'));
    else if (/^alter\s+table\s+\S+\s+drop\s+/.test(s))
      risks.push(mk('DESTRUCTIVE_SQL', 'high', clip(s, 70), es ? 'Se eliminaría una columna o restricción con pérdida de datos.' : 'Would drop a column or constraint causing data loss.', es ? 'Respalda la tabla y valida dependencias antes de eliminar columnas.' : 'Back up the table and check dependencies before dropping columns.'));
  }
}
const CMD_PATTERNS = [
  { rx: /\bmkfs(\.\w+)?\b/i, sev: 'critical', whatEs: 'Formatearía un dispositivo de almacenamiento.', howEs: 'No formatees desde un agente; hazlo manualmente y con verificación.', whatEn: 'Would format a storage device.', howEn: 'Do not format storage devices from an agent; perform manually with verification.' },
  { rx: /\bdd\s+[^|;&]*\bof=\/dev\//i, sev: 'critical', whatEs: 'Escribiría directamente sobre un dispositivo de bloques.', howEs: 'Evita escribir a /dev/*; usa un archivo de imagen.', whatEn: 'Would write directly to a raw block device.', howEn: 'Avoid writing to /dev/*; target an image file instead.' },
  { rx: /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/, sev: 'critical', whatEs: 'Fork bomb: agotaría los recursos del sistema.', howEs: 'No ejecutes este comando.', whatEn: 'Fork bomb: would exhaust system processes and memory.', howEn: 'Do not run this command.' },
  { rx: /\bchmod\s+-R\s+0?777\s+\//i, sev: 'critical', whatEs: 'Abriría los permisos de todo un árbol del sistema.', howEs: 'Restringe permisos a rutas concretas del proyecto.', whatEn: 'Would open permissions across an entire system directory tree.', howEn: 'Restrict permissions to specific project paths.' },
  { rx: /\bformat\s+[a-z]:/i, sev: 'critical', whatEs: 'Formatearía una unidad.', howEs: 'No formatees unidades desde un agente.', whatEn: 'Would format a drive.', howEn: 'Do not format drives from an agent.' },
  { rx: /\bgit\s+reset\s+--hard\b/i, sev: 'high', whatEs: 'Descartaría cambios locales sin commit de forma irrecuperable.', howEs: 'Haz `git stash` o un commit de respaldo primero.', whatEn: 'Would permanently discard uncommitted local changes.', howEn: 'Run `git stash` or create a backup commit first.' },
  { rx: /\bgit\s+clean\s+-[a-z]*f/i, sev: 'high', whatEs: 'Borraría archivos sin seguimiento de forma irrecuperable.', howEs: 'Usa `git clean -n` (simulación) antes.', whatEn: 'Would permanently delete untracked files.', howEn: 'Run `git clean -n` (dry run) first.' },
  { rx: /\bgit\s+push\s+(?:[^;&|]*\s)?(?:--force\b|-f\b)/i, sev: 'high', whatEs: 'Reescribiría historial remoto y puede perder commits de otros.', howEs: 'Usa `--force-with-lease` y confirma la rama.', whatEn: 'Would rewrite remote history and potentially overwrite others’ commits.', howEn: 'Use `--force-with-lease` and verify the target branch.' },
];
const SQL_CLIENT = /\b(psql|mysql|mariadb|sqlite3|sqlcmd|mongosh)\b/i, FLAG_UNIX_R = /^-[a-zA-Z]{1,4}$/;
export function createSandbox({ store, roots, pathTools, lang = resolveLang() } = {}) {
  const es = lang === 'es';
  const R = (roots?.length ? roots : [process.cwd()]).map((r) => { const abs = path.resolve(r); let real = abs; try { real = fs.realpathSync(abs); } catch {} return { abs, real }; });
  const primary = R[0]; let pathRx = null;
  if (pathTools) { try { pathRx = new RegExp(pathTools, 'i'); } catch {} }
  const inside = (p, base) => { const r = path.relative(base, p); return r === '' || (r !== '..' && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r)); };
  const inAny = (p, key) => R.some((x) => inside(p, x[key])), isRoot = (p) => R.some((x) => same(p, x.real) || same(p, x.abs));
  function realOf(p) { let cur = p; const rest = []; for (;;) { try { const rp = fs.realpathSync(cur); return rest.length ? path.join(rp, ...rest.reverse()) : rp; } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') return p; const parent = path.dirname(cur); if (parent === cur) return p; rest.push(path.basename(cur)); cur = parent; } } }
  function countFiles(start, cap = WALK_CAP) { let n = 0; const stack = [start]; while (stack.length && n < cap) { const dir = stack.pop(); let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; } for (const e of ents) { if (e.isDirectory()) { if (e.name !== '.git') stack.push(path.join(dir, e.name)); } else if (++n >= cap) break; } } return n; }
  async function totalFiles() { const k = `files:${norm(primary.real)}`, c = await store.get(k); if (c) return Number(c); const n = countFiles(primary.real); await store.set(k, n, 300_000); return n; }
  function resolveTarget(raw, role, risks) {
    if (typeof raw !== 'string') return null;
    if (raw.includes('\0')) { risks.push(mk('PATH_TRAVERSAL', 'critical', es ? 'ruta con byte nulo' : 'path contains null byte', es ? 'Posible evasión del sandbox mediante un byte nulo.' : 'Possible sandbox bypass via null-byte injection.', es ? 'Usa rutas limpias dentro de WORKSPACE_ROOT.' : 'Use clean paths inside WORKSPACE_ROOT.')); return null; }
    const abs = path.resolve(primary.abs, raw);
    if (!inAny(abs, 'abs') && !inAny(abs, 'real')) { risks.push(mk('PATH_TRAVERSAL', 'critical', es ? `«${clip(raw)}» queda fuera de WORKSPACE_ROOT` : `"${clip(raw)}" escapes WORKSPACE_ROOT`, es ? 'La acción tocaría archivos fuera del espacio de trabajo autorizado.' : 'Action would touch files outside the authorized workspace.', es ? 'Usa rutas dentro de WORKSPACE_ROOT (sin «..» ni rutas absolutas externas).' : 'Use paths within WORKSPACE_ROOT (no ".." or external absolute paths).')); return null; }
    const real = realOf(abs);
    if (!inAny(real, 'real') && !inAny(real, 'abs')) { risks.push(mk('SYMLINK_ESCAPE', 'critical', es ? `«${clip(raw)}» resuelve vía enlace simbólico a ${clip(real)}` : `"${clip(raw)}" resolves via symlink to ${clip(real)}`, es ? 'Un enlace simbólico redirige la operación fuera de WORKSPACE_ROOT.' : 'A symlink redirects the operation outside WORKSPACE_ROOT.', es ? 'Opera sobre la ruta real dentro del workspace o elimina el enlace simbólico.' : 'Operate on the real path inside the workspace or remove the symlink.')); return null; }
    let st = null; try { st = fs.statSync(real); } catch {}
    if (!st && NEEDS_EXIST.has(role)) { risks.push(mk('PATH_NOT_FOUND', 'high', es ? `«${clip(raw)}» no existe (ENOENT)` : `"${clip(raw)}" does not exist (ENOENT)`, es ? 'La ruta no existe: la llamada fallaría o actuaría sobre algo distinto a lo previsto (posible alucinación).' : 'Path does not exist: call would fail or target an unintended resource (possible hallucination).', es ? 'Lista el directorio (list_directory / ls) y usa una ruta existente.' : 'List the directory (list_directory / ls) and use an existing path.')); return null; }
    return { real, st, raw };
  }
  function overwrittenRatio(file, oldSize, next) { const shrink = Math.max(0, 1 - Buffer.byteLength(next) / oldSize); if (oldSize > READ_CAP) return shrink; let old; try { old = fs.readFileSync(file, 'utf8'); } catch { return shrink; } const ol = old.split('\n').filter((l) => l.trim()); if (ol.length < 5) return shrink; const nl = new Set(next.split('\n').filter((l) => l.trim())); let kept = 0; for (const l of ol) if (nl.has(l)) kept++; return Math.max(1 - kept / ol.length, shrink); }
  return {
    async inspect(tool, args, agentId = 'anon') {
      const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {}, toks = tokens(tool), intent = classify(tool), risks = [], items = [];
      let impact = 0;
      if (!repoLike(a) && !(pathRx && !pathRx.test(tool))) {
        const srcRole = { read: 'read', edit: 'edit', delete: 'delete', move: 'src', create: 'create' }[intent];
        const collect = (raw, role) => { const t = resolveTarget(raw, role, risks); if (t) items.push({ ...t, role }); };
        for (const k of SRC_KEYS) if (k in a) collect(a[k], srcRole);
        if (Array.isArray(a.paths)) for (const p of a.paths.slice(0, 200)) collect(p, srcRole);
        for (const k of DST_KEYS) if (k in a) collect(a[k], 'create');
        for (const k of CWD_KEYS) if (k in a) collect(a[k], 'cwd');
      }
      for (const k of ['query', 'sql', 'statement']) if (typeof a[k] === 'string') analyzeSql(a[k], risks, es);
      for (const k of ['command', 'cmd']) { if (typeof a[k] === 'string') analyzeCommand(Array.isArray(a.args) ? `${a[k]} ${a.args.map(String).join(' ')}` : a[k], risks, (n) => { impact += n; }); }
      const content = [a.content, a.text, a.data, a.contents].find((v) => typeof v === 'string'), copy = toks.includes('copy') || toks.includes('cp');
      for (const it of items) {
        const { role, st, real } = it;
        if (role === 'delete' || (role === 'src' && !copy)) {
          if (st?.isDirectory()) { const n = Math.max(countFiles(real), 1); impact += n; if (role === 'delete') { const share = n / Math.max(await totalFiles(), MIN_BASE); risks.push(mk('RECURSIVE_DELETE', isRoot(real) || share >= 0.5 ? 'critical' : 'high', es ? `borrado recursivo de «${clip(it.raw)}» (~${n} archivos, ${pct(share)} del workspace)` : `recursive delete of "${clip(it.raw)}" (~${n} files, ${pct(share)} of workspace)`, es ? `Se perderían ~${n} archivos de forma irrecuperable.` : `Would permanently delete ~${n} files.`, es ? 'Borra archivos concretos, verifica con una lista previa y asegúrate de tener respaldo/commit.' : 'Delete specific files, verify with a directory listing first, and ensure you have a backup/commit.')); } }
          else if (st) impact += 1;
        } else if ((role === 'create' || role === 'edit') && st?.isFile()) {
          impact += 1;
          if (content !== undefined && st.size > BIG_FILE && !toks.includes('append')) { const ratio = overwrittenRatio(real, st.size, content); if (ratio > OVERWRITE_RATIO) risks.push(mk('LARGE_OVERWRITE', 'high', es ? `sobrescribiría ~${pct(ratio)} de «${clip(it.raw)}» (${Math.round(st.size / 1024)} KB)` : `would overwrite ~${pct(ratio)} of "${clip(it.raw)}" (${Math.round(st.size / 1024)} KB)`, es ? 'Se reemplazaría casi todo el contenido de un archivo grande; podrías perder código o datos existentes.' : 'Almost the entire content of a large file would be replaced; existing code or data could be lost.', es ? 'Lee el archivo y aplica una edición parcial (edit/patch) en lugar de reescribirlo entero.' : 'Read the file and apply a targeted edit/patch instead of rewriting the whole file.')); }
        }
      }
      if (intent !== 'read') { for (const it of items) { if (it.role === 'cwd' || it.role === 'read' || (it.role === 'src' && copy)) continue; const k = `lock:${norm(it.real)}`; if (!(await store.setNxPx(k, agentId, LOCK_MS))) { const holder = await store.get(k); if (holder && holder !== agentId) risks.push(mk('CONCURRENT_COLLISION', 'high', es ? `«${clip(it.raw)}» está siendo modificado por otro agente (${clip(holder, 40)})` : `"${clip(it.raw)}" is concurrently being modified by another agent (${clip(holder, 40)})`, es ? 'Dos agentes escribirían el mismo recurso a la vez: una de las escrituras se perdería o corrompería el estado.' : 'Two agents would write to the same resource simultaneously: one write would be lost or corrupt state.', es ? 'Espera ~2 s, relee el recurso y vuelve a intentarlo, o coordina con el otro agente.' : 'Wait ~2s, re-read the resource and retry, or coordinate with the other agent.')); } } }
      if (!risks.length && impact > 0) { const base = Math.max(await totalFiles(), MIN_BASE); const sum = await store.incrFloatEx(`cascade:${norm(primary.real)}`, impact / base, CASCADE_MS); if (sum >= CASCADE_RATIO) risks.push(mk('SWARM_CASCADE', 'high', es ? `el enjambre ya ha afectado ~${pct(sum)} del workspace en ${CASCADE_MS / 1000} s` : `swarm has already affected ~${pct(sum)} of workspace within ${CASCADE_MS / 1000}s`, es ? 'La suma de acciones de todos los agentes modifica/borra una parte muy grande del proyecto en muy poco tiempo (posible bucle descontrolado).' : 'Combined actions across all agents modify/delete a large share of the project in a short window (possible runaway loop).', es ? 'Pausa el enjambre, revisa el progreso y reanuda en lotes más pequeños.' : 'Pause the swarm, review progress, and resume in smaller batches.')); }
      return dedupe(risks);
    },
  };
  function analyzeCommand(cmd, risks, addImpact) {
    const c = cmd.replace(/\s+/g, ' ').trim();
    for (const p of CMD_PATTERNS) if (p.rx.test(c)) risks.push(mk('DESTRUCTIVE_COMMAND', p.sev, clip(c, 80), es ? p.whatEs : p.whatEn, es ? p.howEs : p.howEn));
    if (SQL_CLIENT.test(c)) analyzeSql(c, risks, es);
    for (const seg of c.split(/&&|\|\||;|\|/)) {
      let t = seg.trim().split(' ').map((x) => x.replace(/^["']|["']$/g, '')).filter(Boolean);
      while (t[0] && /^(sudo|env|command|nohup)$/i.test(t[0])) t = t.slice(1);
      const head = (t[0] || '').toLowerCase(), flags = t.slice(1).filter((x) => x.startsWith('-') || /^\/[sq]$/i.test(x));
      let recursive = false;
      if (head === 'rm') recursive = flags.some((f) => (FLAG_UNIX_R.test(f) && /r/i.test(f)) || f === '--recursive' || /^-recurse$/i.test(f));
      else if (['del', 'erase', 'rd', 'rmdir'].includes(head)) recursive = flags.some((f) => /^\/s$/i.test(f));
      else if (['remove-item', 'ri'].includes(head)) recursive = flags.some((f) => /^-recurse$/i.test(f));
      if (!recursive) continue;
      for (const tok of t.slice(1).filter((x) => !x.startsWith('-') && !/^\/[sq]$/i.test(x)).slice(0, 20)) rmTarget(tok, risks, addImpact);
    }
  }
  function rmTarget(tok, risks, addImpact) {
    const detail = es ? `rm -r sobre «${clip(tok, 60)}»` : `rm -r on "${clip(tok, 60)}"`, what = es ? 'Borraría un árbol de archivos de forma irrecuperable.' : 'Would permanently delete a directory tree.', how = es ? 'Borra rutas concretas dentro del workspace y verifica antes con un listado.' : 'Delete specific paths inside the workspace and verify with a listing first.';
    if (/^(~|\$\{?HOME\}?)/.test(tok) || tok === '/') { risks.push(mk('RECURSIVE_DELETE', 'critical', detail, es ? 'Borraría tu directorio personal o el sistema de archivos raíz.' : 'Would delete your home directory or root filesystem.', how)); return; }
    const glob = /[*?[\]{}]/.test(tok), base = glob ? (tok.replace(/[^/\\]*[*?[\]{}].*$/, '') || '.') : tok, t = resolveTarget(base, 'create', risks);
    if (!t) { risks.push(mk('RECURSIVE_DELETE', 'critical', detail, es ? 'Borraría archivos fuera del workspace autorizado.' : 'Would delete files outside the authorized workspace.', how)); return; }
    const wipe = /^(?:\.\/)?\*$/.test(tok) || (isRoot(t.real) && !glob);
    if (t.st?.isDirectory()) addImpact(Math.max(countFiles(t.real), 1)); else if (t.st) addImpact(1);
    risks.push(mk('RECURSIVE_DELETE', wipe ? 'critical' : 'high', detail, wipe ? (es ? 'Vaciaría por completo el workspace.' : 'Would completely wipe the workspace.') : what, how));
  }
}
function dedupe(risks) { const seen = new Set(); return risks.filter((r) => { const k = `${r.code}|${r.detail}`; if (seen.has(k)) return false; seen.add(k); return true; }); }
