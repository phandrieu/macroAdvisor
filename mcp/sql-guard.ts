// Garde-fou de l'outil run_sql : une seule requête de lecture, sans commande de session.
// Ce contrôle s'ajoute aux protections de la base (rôle macro_agent_ro, transaction READ ONLY,
// statement_timeout) : il donne un message clair à l'agent avant d'envoyer la requête.

// Dans une requête qui commence par SELECT/WITH, seuls les CTE qui modifient des données écrivent.
const WRITE_KEYWORDS = ['insert', 'update', 'delete', 'merge'];

const DANGEROUS_FUNCTIONS = [
  'pg_read_file', 'pg_read_binary_file', 'pg_ls_dir', 'pg_sleep', 'pg_terminate_backend',
  'pg_cancel_backend', 'lo_import', 'lo_export', 'dblink', 'set_config', 'pg_reload_conf',
];

export type GuardResult = { ok: true; sql: string } | { ok: false; reason: string };

/** Retire commentaires et littéraux pour analyser la structure de la requête. */
export function stripLiterals(sql: string): string {
  return sql
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\$([A-Za-z_]*)\$[\s\S]*?\$\1\$/g, "''")
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/"(?:[^"]|"")*"/g, '"x"');
}

export function guardSql(input: string): GuardResult {
  const sql = input.trim().replace(/;\s*$/, '');
  if (!sql) return { ok: false, reason: 'Requête vide.' };
  if (sql.length > 20_000) return { ok: false, reason: 'Requête trop longue (20 000 caractères au plus).' };
  const bare = stripLiterals(sql).toLowerCase();
  if (bare.includes(';')) return { ok: false, reason: 'Une seule requête à la fois.' };
  if (!/^\s*(select|with|values|table|explain)\b/.test(bare)) {
    return { ok: false, reason: 'Seules les requêtes de lecture sont acceptées (SELECT, WITH, VALUES, TABLE, EXPLAIN).' };
  }
  if (/^\s*explain\b[^;]*\banalyze\b/.test(bare)) {
    return { ok: false, reason: 'EXPLAIN ANALYZE exécute la requête : utilisez EXPLAIN seul.' };
  }
  for (const word of WRITE_KEYWORDS) {
    if (new RegExp(`\\b${word}\\b`).test(bare)) {
      return { ok: false, reason: `Mot-clé d'écriture interdit : ${word.toUpperCase()}.` };
    }
  }
  if (/\bfor\s+(update|share|no\s+key\s+update|key\s+share)\b/.test(bare)) {
    return { ok: false, reason: 'Les verrous (FOR UPDATE / FOR SHARE) sont interdits.' };
  }
  for (const fn of DANGEROUS_FUNCTIONS) {
    if (new RegExp(`\\b${fn}\\s*\\(`).test(bare)) return { ok: false, reason: `Fonction interdite : ${fn}.` };
  }
  return { ok: true, sql };
}
