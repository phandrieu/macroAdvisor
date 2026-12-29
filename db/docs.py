"""Génère docs/database/schema.md à partir de la base : tables, colonnes, contraintes, index,
types énumérés, vues, fonctions et diagrammes Mermaid, avec les commentaires SQL.

    python3 -m db docs

La référence reste ainsi alignée sur les migrations : relancez la commande après chaque migration.
"""

from collections import defaultdict

from .connection import ROOT

OUTPUT = ROOT / "docs" / "database" / "schema.md"
SCHEMAS = ("ref", "catalog", "obs", "quant", "review", "agent", "engine", "exam")
SCHEMA_TITLES = {
    "engine": "Moteur de régime",
    "exam": "Date imposée pendant un test",
    "ref": "Référentiels",
    "catalog": "Catalogue des séries",
    "obs": "Valeurs point-in-time",
    "quant": "Résultats d'outlook",
    "review": "Revue quantitative",
    "agent": "Interface agents",
}


def md(text):
    return (text or "").replace("|", "\\|").replace("\n", " ")


def fetch(cur, query, params=()):
    cur.execute(query, params)
    return cur.fetchall()


def generate(conn):
    cur = conn.cursor()
    schema_comments = dict(fetch(cur, """
        SELECT nspname, obj_description(oid, 'pg_namespace') FROM pg_namespace WHERE nspname = ANY(%s)""", (list(SCHEMAS),)))
    relations = fetch(cur, """
        SELECT n.nspname, c.relname, c.relkind, obj_description(c.oid, 'pg_class'), c.oid
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = ANY(%s) AND c.relkind IN ('r', 'v', 'm')
        ORDER BY n.nspname, c.relkind, c.relname""", (list(SCHEMAS),))
    columns = defaultdict(list)
    for oid, name, typ, notnull, default, comment, generated in fetch(cur, """
        SELECT a.attrelid, a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull,
               pg_get_expr(d.adbin, d.adrelid), col_description(a.attrelid, a.attnum), a.attgenerated
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE a.attnum > 0 AND NOT a.attisdropped AND a.attrelid IN (
          SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = ANY(%s))
        ORDER BY a.attrelid, a.attnum""", (list(SCHEMAS),)):
        columns[oid].append((name, typ, notnull, default, comment, generated))
    constraints = defaultdict(list)
    pk_columns = defaultdict(set)
    fk_edges = []
    for oid, contype, definition, conkey, confrelid, ref_name, src_name in fetch(cur, """
        SELECT con.conrelid, con.contype, pg_get_constraintdef(con.oid), con.conkey, con.confrelid,
               CASE WHEN con.confrelid <> 0 THEN con.confrelid::regclass::text END,
               con.conrelid::regclass::text
        FROM pg_constraint con JOIN pg_namespace n ON n.oid = con.connamespace
        WHERE n.nspname = ANY(%s) AND con.conrelid <> 0
        ORDER BY con.conrelid, con.contype, con.conname""", (list(SCHEMAS),)):
        constraints[oid].append((contype, definition))
        names = [c[0] for c in columns[oid]]
        cols = {names[i - 1] for i in conkey or [] if 0 < i <= len(names)}
        if contype == "p":
            pk_columns[oid] |= cols
        if contype == "f":
            fk_edges.append((src_name, ref_name, sorted(cols)))
    fk_columns = defaultdict(set)
    for src, _ref, cols in fk_edges:
        fk_columns[src] |= set(cols)
    indexes = defaultdict(list)
    for oid, definition in fetch(cur, """
        SELECT i.indrelid, pg_get_indexdef(i.indexrelid)
        FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = ANY(%s) AND NOT i.indisprimary
        ORDER BY 1, 2""", (list(SCHEMAS),)):
        indexes[oid].append(definition)
    enums = fetch(cur, """
        SELECT n.nspname || '.' || t.typname, obj_description(t.oid, 'pg_type'),
               array_agg(e.enumlabel ORDER BY e.enumsortorder)
        FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = ANY(%s) GROUP BY 1, 2 ORDER BY 1""", (list(SCHEMAS),))
    functions = fetch(cur, """
        SELECT n.nspname, p.proname, pg_get_function_identity_arguments(p.oid), pg_get_function_result(p.oid),
               obj_description(p.oid, 'pg_proc')
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = ANY(%s) AND p.prokind = 'f'
          AND pg_get_function_result(p.oid) <> 'trigger'
        ORDER BY 1, 2""", (list(SCHEMAS),))

    out = [
        "# Référence du schéma",
        "",
        "> Fichier généré par `python3 -m db docs` à partir des migrations appliquées. Ne pas modifier à la main :",
        "> changez les `COMMENT ON` dans une nouvelle migration, puis régénérez.",
        "",
        "Légende des colonnes : **PK** clé primaire, **FK** clé étrangère, **NN** non nul, **gen** colonne générée.",
        "",
        "## Sommaire",
        "",
    ]
    by_schema = defaultdict(list)
    for row in relations:
        by_schema[row[0]].append(row)
    for schema in SCHEMAS:
        out.append(f"- [`{schema}` — {SCHEMA_TITLES[schema]}](#schéma-{schema})")
        for _, name, kind, _, _ in by_schema[schema]:
            anchor = f"{schema}{name}".replace("_", "_")
            out.append(f"  - [`{schema}.{name}`](#{anchor}){' (vue)' if kind == 'v' else ''}")
    out += ["- [Types énumérés](#types-énumérés)", "- [Fonctions](#fonctions)", ""]

    for schema in SCHEMAS:
        out += [f"## Schéma `{schema}`", "", schema_comments.get(schema) or "", ""]
        tables = [r for r in by_schema[schema] if r[2] == "r"]
        if tables:
            out += ["```mermaid", "erDiagram"]
            names_in_schema = {f"{schema}.{t[1]}" for t in tables}
            for _, name, _, _, oid in tables:
                out.append(f"  {schema}_{name} {{")
                for col, typ, _notnull, _d, _c, _g in columns[oid]:
                    marks = []
                    if col in pk_columns[oid]:
                        marks.append("PK")
                    if col in fk_columns[f"{schema}.{name}"]:
                        marks.append("FK")
                    mermaid_type = typ.split("(")[0].replace(" ", "_").replace("[]", "_array").replace(".", "_")
                    out.append(f"    {mermaid_type} {col}{' ' + ', '.join(marks) if marks else ''}")
                out.append("  }")
            for src, ref, cols in fk_edges:
                if src in names_in_schema:
                    ref_label = ref.replace(".", "_")
                    if ref not in names_in_schema:
                        out.append(f"  {ref_label} {{")
                        out.append("    external see_other_schema")
                        out.append("  }")
                        names_in_schema.add(ref)
                    out.append(f"  {ref_label} ||--o{{ {src.replace('.', '_')} : \"{', '.join(cols)}\"")
            out += ["```", ""]
        for _, name, kind, comment, oid in by_schema[schema]:
            out += [f"### `{schema}.{name}`", "", f"{'Vue. ' if kind == 'v' else ''}{comment or ''}", ""]
            out += ["| Colonne | Type | Contraintes | Description |", "| --- | --- | --- | --- |"]
            for col, typ, notnull, default, comment_col, generated in columns[oid]:
                marks = []
                if col in pk_columns[oid]:
                    marks.append("PK")
                if col in fk_columns[f"{schema}.{name}"]:
                    marks.append("FK")
                if notnull and kind == "r":
                    marks.append("NN")
                if generated:
                    marks.append("gen")
                elif default and kind == "r":
                    marks.append(f"défaut `{md(default)[:60]}`")
                out.append(f"| `{col}` | `{typ}` | {' '.join(marks)} | {md(comment_col)} |")
            out.append("")
            other = [d for t, d in constraints[oid] if t in ("u", "c", "f", "p")]
            if other or indexes[oid]:
                out.append("Contraintes et index :")
                out.append("")
                out += [f"- `{md(d)}`" for d in other]
                out += [f"- `{md(d)}`" for d in indexes[oid]]
                out.append("")

    out += ["## Types énumérés", "", "| Type | Valeurs | Description |", "| --- | --- | --- |"]
    for name, comment, labels in enums:
        out.append(f"| `{name}` | {', '.join(f'`{v}`' for v in labels)} | {md(comment)} |")
    out += ["", "## Fonctions", "", "| Fonction | Retour | Description |", "| --- | --- | --- |"]
    for schema, name, args, result, comment in functions:
        out.append(f"| `{schema}.{name}({md(args)})` | `{md(result)}` | {md(comment)} |")
    out.append("")
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text("\n".join(out), encoding="utf-8")
    return OUTPUT
