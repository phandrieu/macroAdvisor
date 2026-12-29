# Architecture agentique

État décrit : branche `main` au 15/12/2026 (commit `d37ff4e`).

## En bref

MacroAdvisor sépare **le calcul** de **l'interprétation**. Du code à règles fixes calcule le régime macro et les vues obligataires. Un LLM (Claude) lit ces résultats, les explique et les discute, sans pouvoir les modifier.

Le système compte trois composants que l'on peut appeler « agents » :

| Composant | Ce qu'il fait | Utilise un LLM ? | État |
|---|---|---|---|
| **Agent macro** (moteur de régime) | Classe les États-Unis et la zone euro dans un régime et en déduit une vue de −4 à +4 par segment obligataire | Non, règles fixes | En production, toutes les 6 h |
| **Assistant** | Répond aux questions en langage courant en interrogeant la base | Oui, Claude Opus 5.5 | En production |
| **Agent de surprise** | Estime la réaction des taux et du change à une communication de la BCE ou de la Fed | Oui, pour la lecture du texte seulement | Prototype (notebook), non relié au reste |

Il n'y a pas d'orchestrateur : les composants ne se parlent pas directement. L'agent macro écrit son résultat dans la base et l'Assistant l'y lit.

## Vue d'ensemble

```mermaid
flowchart LR
  API["API publiques<br/>FRED, Eurostat, BCE…"] -->|"ingestion, 6 h"| DB[("PostgreSQL<br/>valeurs datées")]
  DB -->|"données connues à la date"| Macro["Agent macro<br/>règles fixes"]
  Macro -->|"régime, vues, back-test"| DB
  DB -->|"lecture seule"| Tools["13 outils de lecture"]
  Tools <--> Chat["Assistant<br/>Claude"]
  Tools <--> MCP["Clients MCP<br/>Claude Code, Claude Desktop"]
  Chat <--> User(("Utilisateur"))
  MCP <--> User
  Surprise["Agent de surprise<br/>(prototype)"] -. "pas encore relié" .-> DB
```

## Déroulé d'une question

Exemple : « Pourquoi le moteur est-il prudent sur la duration US ? »

1. L'utilisateur pose la question dans le site. Le serveur l'envoie à Claude avec la liste des outils.
2. Claude choisit ses outils, ici `get_regime`, et peut en enchaîner plusieurs (10 tours au plus).
3. Le serveur exécute chaque outil en lecture seule et renvoie le résultat à Claude, avec les unités, les dates et les avertissements.
4. Claude rédige la réponse : règles appliquées, signaux datés, arguments contraires.

Le moteur n'est pas relancé : Claude lit le dernier calcul enregistré.

## Les outils

Le chat et le serveur MCP partagent les mêmes 13 outils, définis une seule fois dans `mcp/tools.ts`.

| Besoin | Outils |
|---|---|
| Découvrir la base | `overview`, `search`, `list_series`, `describe_series` |
| Lire des valeurs | `get_observations`, `get_change`, `get_revisions`, `get_surprises` |
| Lire l'agent macro | `get_regime`, `get_backtest` |
| Consulter la revue quantitative | `get_review_item` |
| Requête libre | `describe_schema`, `run_sql` |

## Garde-fous

- **Lecture seule.** L'Assistant se connecte avec un rôle PostgreSQL sans droit d'écriture. C'est la base qui bloque, pas seulement la consigne donnée au modèle.
- **Pas d'information future.** Chaque valeur porte sa date de disponibilité. Une question posée « à une date » ne voit que ce qui était connu ce jour-là.
- **Abstention.** Si une donnée manque ou est périmée, le moteur s'abstient. L'Assistant a pour consigne de le dire et de ne rien estimer à la place.
- **Traçabilité.** Les outils renvoient source, unité, date et avertissements (substitut, licence), que l'Assistant a pour consigne de citer.

La lecture seule est imposée techniquement. Les consignes données à Claude (ne pas inventer, citer les sources) réduisent le risque d'erreur sans l'éliminer.

## Limites actuelles

- **Agent de surprise non intégré.** Le notebook `agent_surprise_V0.ipynb` importe un paquet `surprise` absent du dépôt : on ne peut pas le relancer depuis un clone.
- **Deux sens du mot « surprise ».** L'outil `get_surprises` mesure un chiffre publié moins le consensus. L'agent de surprise estime une réaction de marché en points de base.
- **Pas de consensus chargé.** Le code ne contient aucun chargement du consensus, attendu d'Amundi. Sans lui, `get_surprises` n'a rien à comparer.

## Pour aller plus loin

- [engine.md](https://github.com/phandrieu/macroAdvisor/blob/main/docs/engine.md) : référence technique du moteur
- [chatbot.md](https://github.com/phandrieu/macroAdvisor/blob/main/docs/chatbot.md) : Assistant
- [agents.md](https://github.com/phandrieu/macroAdvisor/blob/main/docs/agents.md) : outils MCP et sécurité
