"""Moteur de régime macro : données point-in-time → régime par zone → vues par segment obligataire.

Le raisonnement est entièrement décrit dans engine/rules.toml ; ce paquet l'applique de façon
déterministe et testable :

- rules.py     lecture et validation du fichier de règles ;
- signals.py   transformations des séries (glissement annuel, rythme sur 3 mois, percentiles…) ;
- evaluate.py  états des dimensions, étiquette composite, règles d'implication, vues par segment ;
- inputs.py    entrées publiques hors catalogue (taux neutres, croissance potentielle, point mort…) ;
- store.py     lecture point-in-time dans PostgreSQL et écriture des résultats (schéma engine) ;
- compare.py   comparaison avec des vues de référence (Amundi), à titre de contrôle seulement.

Le cœur (rules, signals, evaluate) n'utilise que la bibliothèque standard. Documentation : docs/engine.md.
"""

from .evaluate import compute  # noqa: F401
from .rules import load_rules, validate  # noqa: F401
