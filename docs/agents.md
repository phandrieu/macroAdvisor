# Interroger la base depuis un agent

Un agent (Claude Code, Claude Desktop ou tout client MCP) lit la base par deux passerelles :

1. **Le serveur MCP `macroadvisor-db`** ([`mcp/server.ts`](../mcp/server.ts)). C'est la voie recommandée : des outils typés, des réponses JSON et des garde-fous. Les outils sont définis une seule fois dans [`mcp/tools.ts`](../mcp/tools.ts), partagés avec le chat de l'application. Le Desk ([dashboard.md](dashboard.md)) lit lui aussi la base par `db.readOnly`, sous le même rôle : `agent.series`, `agent.get_observations` et la vue `agent.series_version` pour le flux live. Il n'a besoin d'aucun droit supplémentaire.
2. **SQL direct** sous le login lecture seule `macro_agent`, par le schéma `agent` (fonctions et vues documentées), pour les clients qui ne parlent pas MCP.

Les deux voies n'ont que des droits de lecture.

## Mise en route

```sh
npm ci
npm run db:up          # PostgreSQL dans Docker (127.0.0.1:5433)
npm run db:install     # .venv et dépendances du chargeur
npm run db:setup       # migrations, chargement, vérification
npm run db:agent-user  # crée le login macro_agent (AGENT_DB_PASSWORD dans .env)
npm run mcp:smoke      # vérifie le serveur MCP de bout en bout
```

Le serveur lit `.env` à la racine. Il utilise `AGENT_DATABASE_URL` (le login lecture seule), à défaut `DATABASE_URL`. Voir `.env.example`.

### Claude Code

Le fichier [`.mcp.json`](../.mcp.json) déclare déjà le serveur pour ce dépôt. Ouvrez Claude Code à la racine, acceptez le serveur `macroadvisor-db`, puis vérifiez avec `/mcp`.

### Claude Desktop ou autre client

```json
{
  "mcpServers": {
    "macroadvisor-db": {
      "command": "node",
      "args": ["/chemin/absolu/vers/macroAdvisor/mcp/server.ts"]
    }
  }
}
```

Node 24 ou plus récent est nécessaire : le serveur est en TypeScript, exécuté directement par Node.

## Outils MCP

| Outil | Rôle | Paramètres principaux |
|---|---|---|
| `overview` | Contenu de la base, mode d'emploi, volumes, erreurs certaines de la revue, questions ouvertes. **À appeler en premier.** | aucun |
| `search` | Recherche plein texte en français (accents ignorés) dans les séries, constats, recommandations, revue et note. Syntaxe web : `"expression"`, `OR`, `-exclu`. Si la recherche en ET ne trouve rien, elle repasse en OU (`match_mode`). | `query`, `limit` |
| `list_series` | Liste filtrable des séries avec unité, fréquence, révisions, droits, nombre de vintages et avertissements | `geo_zone`, `regime`, `priority`, `with_values_only` |
| `describe_series` | Fiche complète d'une série : définition, unité, calendrier, révisions, fournisseur et droits, codes, liens, séries liées, cellules à vérifier, constats, résultats envisagés, route d'ingestion (`source` : direct ou substitut) et valeurs stockées | `series` (code `D-1001`, identifiant ou code officiel) |
| `get_observations` | Valeurs **point-in-time** connues à `as_of`, chacune avec `is_reconstructed` et, pour une série à publications complètes, jour de publication et numéro d'estimation. `status = no_data` si rien n'était connu | `series`, `as_of` (ISO 8601 avec fuseau), `start`, `end`, `limit` (100 par défaut) |
| `get_change` | Variation d'un mois par rapport à `lag` mois avant, en niveau et en %. Les deux niveaux viennent de la **même publication** ; si la source ne garde pas les versions passées, `same_release = false` et un avertissement le disent. Pas de % pour un taux ou un solde. `estimate` (1 à 3) donne la variation telle qu'annoncée à cette estimation, pour les séries stockées par publications complètes. `status = no_result` avec une `reason` si le calcul est impossible | `series`, `month`, `lag` (1 par défaut), `as_of`, `estimate` |
| `get_revisions` | Toutes les publications d'une période de référence, avec le numéro d'estimation et la marque de révision annuelle si la série est stockée par publications complètes | `series`, `period` |
| `get_surprises` | Surprise S = A − C⁻ (première publication moins dernier consensus avant publication) | `series`, `start`, `end` |
| `get_review_item` | Un élément de revue : F001…, Q001…, RR001…, AD01…, SYST-…, V01…, document | `id` |
| `get_regime` | Dernier régime calculé par le moteur ([engine.md](engine.md)) à `as_of` ou avant : étiquette par zone, dimensions et momentum, signaux (valeur, unité, source, disponibilité), règles appliquées ou indéterminées, vue de −4 à +4 par segment, avertissements, comparaison avec les vues de référence du même jour. `status = no_data` sans calcul. L'agent explique le résultat et donne les arguments contraires, sans modifier un score | `as_of`, `detail` (`summary` par défaut, `full`) |
| `get_backtest` | Back-test du moteur ([engine.md](engine.md#back-test)) : les règles rejouées à chaque fin de mois, point-in-time, et les points de base que leurs vues auraient captés le mois suivant. Sur une fenêtre et une région : totaux, statistiques par segment, par quadrant, épisodes de régime, attribution par règle, comparaison avec une vue constante +4, méthode et limites. Avec `month` : une fin de mois en détail (régime complet et issue de chaque vue). L'agent n'en modifie aucun chiffre et ne le présente pas comme une performance d'investissement | `from`, `to`, `zone` (`ALL` par défaut, `US`, `EZ`), `month`, `detail` (`summary` par défaut, `months`, `full`) |
| `describe_schema` | Tables, colonnes, types et commentaires. À consulter avant `run_sql` | `schema` (dont `engine`), `table` |
| `run_sql` | Requête de lecture libre (SELECT, WITH, VALUES, TABLE, EXPLAIN). Les tables brutes des valeurs lui sont fermées : passer par `obs.observations_as_of` | `sql` |

Également disponibles :

- **Ressources** `macroadvisor://series/{code}` : une fiche série JSON par série du catalogue, listables par le client.
- **Prompt** `analyse_point_in_time` : cadre une question sur une série en respectant la disponibilité de l'information (quelle date de décision, quel vintage, quelle unité).

Chaque réponse est un JSON. Les fonctions renvoient un `status` (`ok`, `not_found`, `no_data`, `no_result`, ou `refused` quand une publication de la série n'est pas vérifiée : l'agent s'abstient et donne la `reason`) et, si besoin, des `warnings` calculés par `agent.series_warnings` : droit de stockage ou d'usage par une IA restreint, aucun accès aux valeurs, prix de settlement non exécutable, valeur issue d'un modèle ou d'un nowcast, série révisée (utiliser `as_of`), série non scorée, cellules « À vérifier », valeurs issues d'un substitut, unité stockée différente de celle du catalogue, licence du fournisseur interrogé, dernière ingestion en erreur. L'agent doit les relayer à l'utilisateur.

## Interface SQL (schéma `agent`)

| Objet | Rôle |
|---|---|
| `agent.overview()` | JSON de vue d'ensemble |
| `agent.search(text, limit)` | Recherche plein texte, renvoie `kind`, `key`, `title`, `snippet`, `rank`, `match_mode` |
| `agent.resolve_series(text)` | Code, identifiant ou code officiel → `series_id` |
| `agent.describe_series(text)` | Fiche série JSON |
| `agent.get_observations(text, as_of, start, end, limit)` | Valeurs point-in-time |
| `agent.get_change(text, lag, month, as_of, estimate)` | Variation à publication commune |
| `agent.refusal(series_id, as_of)` | Réponse `refused` si la série est illisible à cette date, `NULL` sinon |
| `agent.series_version` (vue) | Nombre de vintages visibles et dernier vintage de chaque série, pour le flux live du Desk |
| `agent.get_revisions(text, period)` | Publications successives d'une période |
| `agent.get_surprises(text, start, end)` | Surprises |
| `agent.review_item(text)` | Élément de revue |
| `agent.series_warnings(series_id)` | Avertissements d'une série |
| `agent.get_regime(as_of)` | Dernier régime calculé à `as_of` ou avant (JSON complet) |
| `agent.get_backtest(from, to, zone)` | Dernier back-test sur une fenêtre et une région (`ALL`, `US`, `EZ`) |
| `agent.get_backtest_point(as_of)` | Une fin de mois du dernier back-test : résultat complet du moteur et issue des vues |
| `engine.input_as_of(code, as_of)` | Valeurs d'une entrée publique du moteur connues à `as_of` |
| `agent.series` (vue) | Une ligne par série, colonnes à plat |
| `agent.schema_guide` (vue) | Tables et colonnes de tous les schémas, avec leurs commentaires |

Exemple avec `psql` :

```sh
psql "$AGENT_DATABASE_URL" -c "SELECT agent.describe_series('D-1001')"
```

Le login a `search_path = agent, public`, ce qui permet d'écrire `SELECT overview();`.

## Sécurité

Plusieurs couches indépendantes :

1. **Rôle** `macro_agent_ro` (NOLOGIN) : uniquement `USAGE` et `SELECT` sur les schémas `ref`, `catalog`, `obs`, `quant`, `review`, `agent` et `engine` (privilèges par défaut compris pour les futures tables), et `EXECUTE` sur les fonctions `obs.*`, `agent.*` et `engine.input_as_of`. Aucun droit d'écriture : les calculs du moteur sont écrits par `python -m engine`, avec le login d'administration. Le test `test_agent_role_cannot_write` le vérifie. **Exception** : les tables brutes `obs.observation`, `obs.vintage`, `obs.release`, `obs.raw_payload` et la vue `obs.v_active_vintage` lui sont fermées depuis la migration 0014, car elles gardent aussi les copies fausses, annulées ou pas encore vérifiées. L'agent lit toutes les valeurs et toutes les versions valides par les fonctions `agent.*`, `obs.observations_as_of`, `obs.v_latest` et `obs.v_first_release`, qui s'exécutent avec les droits du propriétaire. La table `obs.sovereign_yield` (taux souverains du Desk) est fermée de la même façon ; la vue `agent.sovereign_yields` en donne la dernière valeur reçue. Une nouvelle table de `obs` est lisible par défaut : la fermer explicitement si elle contient des valeurs non vérifiées (`test_strategist_reads_every_version_but_not_the_raw_tables`).
2. **Login** `macro_agent` (créé par `npm run db:agent-user`) : membre de ce rôle, avec `default_transaction_read_only = on`, `statement_timeout = 5s` et `idle_in_transaction_session_timeout = 30s`.
3. **Serveur MCP** : chaque appel s'exécute dans `BEGIN READ ONLY`, avec `SET LOCAL statement_timeout = '5s'` et `SET LOCAL ROLE macro_agent_ro`. Les sorties sont limitées à 500 lignes et 60 000 caractères. Au-delà, le plus grand tableau de la réponse est coupé par lignes entières, et `truncated` indique ce qui reste. Le JSON reste toujours valide (`mcp/tools.test.ts`).
4. **Garde SQL** ([`mcp/sql-guard.ts`](../mcp/sql-guard.ts), testée par `mcp/sql-guard.test.ts`) : `run_sql` n'accepte qu'une seule instruction de lecture. Elle refuse `;`, `INSERT`, `UPDATE`, `DELETE`, `MERGE`, `FOR UPDATE` et `FOR SHARE`, `EXPLAIN ANALYZE` et les fonctions dangereuses (lecture de fichiers, objets larges, `dblink`, `pg_sleep`, `set_config`, arrêt de sessions, rechargement de configuration). La garde est une protection supplémentaire. La vraie barrière reste le rôle en lecture seule.

Les droits d'usage des fournisseurs s'appliquent aussi aux agents. Une série dont le fournisseur n'autorise pas clairement l'usage par une IA (`ai_use_allowed` différent de `oui`) porte un avertissement, et ses valeurs ne doivent pas être transmises à un modèle externe.

## Agent testé à une date imposée (schéma `exam`)

Pour tester l'agent sur le passé, il ne doit pas voir la suite. Le schéma `exam` (migration 0015) lui donne ses propres fonctions de lecture :

- chaque agent testé a son login, membre de `macro_exam_agent`, sans accès aux tables ni aux fonctions `agent.*` ;
- un autre login, membre de `macro_exam_controller`, pose la date avec `exam.set_clock`. L'agent ne peut pas la changer, et toute demande postérieure est refusée ;
- seules les séries stockées par publications complètes sont lisibles.

La migration ne crée aucun login et aucun serveur MCP n'expose encore ces fonctions. Une recherche web ou un document daté d'après la date imposée ne sont pas bloqués par ce schéma.

## Faire évoluer l'interface

- Nouvel outil : l'ajouter dans `mcp/tools.ts` (il sert alors au serveur MCP et au chat), de préférence comme une fonction `agent.*` (nouvelle migration, avec `COMMENT ON` et `GRANT EXECUTE ... TO macro_agent_ro` explicite). Ajouter un test d'intégration et un appel dans `mcp/smoke.ts`, puis mettre à jour ce document.
- Une fonction `agent.*` renvoie toujours un JSON avec `status`. Elle ne lève pas d'erreur pour une référence inconnue.
- Voir [AGENTS.md](../AGENTS.md) pour les tests et la documentation obligatoires.
