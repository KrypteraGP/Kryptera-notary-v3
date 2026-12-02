export function resolveLang(env = process.env) {
  const raw = String(env.KRYPTERA_LANG || env.LC_ALL || env.LC_MESSAGES || env.LANG || '').trim().toLowerCase();
  return raw.startsWith('es') ? 'es' : 'en';
}
