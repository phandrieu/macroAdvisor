"""Correspondances entre le classeur de revue et la base.

Ce module n'utilise que la bibliothèque standard : il est testé en CI sans PostgreSQL.
Chaque fonction `parse_*` transforme le texte d'une cellule en valeurs typées, sans
inventer d'information : ce qui ne se lit pas avec certitude reste en texte.
"""

import datetime as dt
import re
import unicodedata

TO_VERIFY = "À vérifier"


def normalize(label):
    """Clé de comparaison : minuscules, sans accents, espaces simplifiés."""
    if label is None:
        return ""
    text = unicodedata.normalize("NFKD", str(label))
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return re.sub(r"\s+", " ", text).strip().lower()


def enum_map(pairs):
    return {normalize(label): code for label, code in pairs}


TRI_STATE = enum_map([("Oui", "oui"), ("Non", "non"), (TO_VERIFY, "a_verifier")])
METHODOLOGY = enum_map([("Oui", "oui"), ("Partielle", "partielle"), ("Non", "non"), (TO_VERIFY, "a_verifier")])
STUDENT_ACCESS = enum_map([("Oui", "oui"), ("Partiel", "partiel"), ("Non", "non"), (TO_VERIFY, "a_verifier")])
PRODUCER_TYPE = enum_map([
    ("Institut statistique public", "institut_statistique_public"),
    ("Banque centrale", "banque_centrale"),
    ("Trésor ou agence de dette", "tresor_agence_dette"),
    ("Bourse réglementée", "bourse_reglementee"),
    ("Administrateur d'indice", "administrateur_indice"),
    ("Organisme privé", "organisme_prive"),
    ("Institut de recherche", "institut_recherche"),
    ("Aucun producteur unique", "aucun_producteur_unique"),
    ("Calcul interne", "calcul_interne"),
    (TO_VERIFY, "a_verifier"),
])
LICENCE_TYPE = enum_map([
    ("Domaine public", "domaine_public"),
    ("Licence ouverte avec attribution", "licence_ouverte_attribution"),
    ("Réutilisation libre sous conditions", "reutilisation_libre_conditions"),
    ("Usage personnel non commercial", "usage_personnel_non_commercial"),
    ("Licence commerciale payante", "licence_commerciale_payante"),
    (TO_VERIFY, "a_verifier"),
])
PERMISSION = enum_map([
    ("Oui", "oui"),
    ("Avec accord du fournisseur", "avec_accord"),
    ("Non", "non"),
    ("Non précisé", "non_precise"),
    (TO_VERIFY, "a_verifier"),
])
COST = enum_map([
    ("Gratuit", "gratuit"),
    ("Payant", "payant"),
    ("Gratuit en différé et payant en temps réel", "gratuit_differe_payant_temps_reel"),
    (TO_VERIFY, "a_verifier"),
])
NATURE = enum_map([
    ("Observation", "observation"),
    ("Modèle issu d'observations", "modele_observations"),
    ("Publication officielle", "publication_officielle"),
    ("Enquête", "enquete"),
    ("Prévision économique", "prevision_economique"),
])
EXECUTABILITY = enum_map([
    ("Exécutable", "executable"),
    ("Indicatif", "indicatif"),
    ("Not a price/yield", "not_price_yield"),
])
SEASONAL = enum_map([("Corrigée", "corrigee"), ("Non corrigée", "non_corrigee"), (TO_VERIFY, "a_verifier")])
FREQUENCY = enum_map([
    ("En continu", "continu"), ("Quotidienne", "quotidienne"), ("Hebdomadaire", "hebdomadaire"),
    ("Mensuelle", "mensuelle"), ("Trimestrielle", "trimestrielle"), ("Semestrielle", "semestrielle"),
    ("Annuelle", "annuelle"), ("Irrégulière", "irreguliere"), (TO_VERIFY, "a_verifier"),
])
PUBLICATION_MODE = enum_map([
    ("Programmé", "programme"), ("Événementiel", "evenementiel"),
    ("Sur demande", "sur_demande"), (TO_VERIFY, "a_verifier"),
])
PUBLICATION_STAGE = enum_map([
    ("Préliminaire", "preliminaire"), ("Définitive", "definitive"),
    ("Révision ex post", "revision_ex_post"), ("Ré-estimée", "re_estimee"), (TO_VERIFY, "a_verifier"),
])
MEASUREMENT_MODE = enum_map([
    ("Recensement exhaustif", "recensement_exhaustif"), ("Échantillon", "echantillon"),
    ("Enquête d'opinion", "enquete_opinion"), ("Modèle", "modele"), ("Prix de marché", "prix_marche"),
    ("Décision officielle", "decision_officielle"), (TO_VERIFY, "a_verifier"),
])
PRIORITY = enum_map([
    ("Très élevé", "tres_eleve"), ("Élevé", "eleve"), ("Moyen", "moyen"),
    ("À scorer", "a_scorer"), ("Non scoré", "non_score"),
])
ROW_STATUS = enum_map([("Rempli", "rempli"), ("Partiel", "partiel"), ("Validé", "valide")])
REGIME = enum_map([
    ("Inflation", "inflation"),
    ("Croissance", "croissance"),
    ("Crédibilité monétaire", "credibilite_monetaire"),
    ("Crédibilité fiscale", "credibilite_fiscale"),
    ("Liquidité système", "liquidite_systeme"),
    ("Risk-on / risk-off", "risk_on_risk_off"),
    ("Tous (benchmark de la matrice de surprises)", "tous_benchmark"),
])
TIMEZONE = {
    normalize("Heure de New York (ET)"): "America/New_York",
    normalize("CET"): "Europe/Berlin",
    normalize("Heure de Londres"): "Europe/London",
    normalize("UTC"): "UTC",
    normalize(TO_VERIFY): None,
}

# Unités : on compare le début du libellé, du plus long au plus court.
UNIT_PREFIXES = [
    ("% (variation trimestrielle annualisée du PIB réel)", "pct_qoq_saar"),
    ("% (taux de variation annuel)", "pct_yoy"),
    ("% (rendement)", "pct_yield"),
    ("% du nominal", "pct_of_nominal"),
    ("% par an", "pct_per_year"),
    ("Indice (1982-84 = 100)", "index_1982_84"),
    ("Indice (2025 = 100)", "index_2025"),
    ("Indice de diffusion, en %", "diffusion_index_pct"),
    ("Milliers d'emplois", "thousand_jobs"),
    ("Points de base", "bp"),
    ("Points", "points"),
    ("USD par baril", "usd_per_bbl"),
    ("%", "pct"),
]


class MappingError(ValueError):
    pass


def to_enum(mapping, value, field):
    key = normalize(value)
    if key not in mapping:
        raise MappingError(f"Valeur non prévue pour {field} : {value!r}")
    return mapping[key]


def text(value):
    """Texte nettoyé ; None pour une cellule vide."""
    if value is None:
        return None
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    result = str(value).strip()
    return result or None


def parse_unit(label):
    clean = text(label)
    if clean is None:
        raise MappingError("Unité manquante")
    for prefix, code in UNIT_PREFIXES:
        if clean.startswith(prefix):
            return code
    raise MappingError(f"Unité non prévue : {label!r}")


def parse_release_time(value):
    """Retourne (heure fixe, texte) : l'heure si la cellule est une heure, sinon le texte."""
    if isinstance(value, dt.time):
        return value, None
    if isinstance(value, dt.datetime):
        return value.time(), None
    clean = text(value)
    if clean and re.fullmatch(r"\d{2}:\d{2}(:\d{2})?", clean):
        parts = [int(p) for p in clean.split(":")]
        return dt.time(*parts), None
    return None, clean


def parse_timezone(label):
    key = normalize(label)
    if key not in TIMEZONE:
        raise MappingError(f"Fuseau non prévu : {label!r}")
    return TIMEZONE[key]


def parse_int(value):
    """Entier, ou None pour « À vérifier » et autres textes."""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        if float(value).is_integer():
            return int(value)
        raise MappingError(f"Entier attendu : {value!r}")
    clean = text(value)
    if clean and re.fullmatch(r"-?\d+", clean):
        return int(clean)
    return None


def parse_quote_type(value_retained, nature, producer_type=None):
    if producer_type == "calcul_interne":
        return "computed"
    if nature in ("modele_observations", "prevision_economique"):
        return "model_estimate"
    clean = normalize(value_retained)
    if clean.startswith("valeur publiee"):
        return "published_value"
    if clean.startswith("fixing"):
        return "fixing"
    if clean.startswith("prix de settlement"):
        return "settlement"
    if clean.startswith("derniere valeur"):
        return "close"
    return None


def parse_delay_minutes(value):
    clean = text(value)
    if clean is None:
        return None
    if normalize(clean).startswith("aucun (le fournisseur est le producteur)"):
        return 0
    match = re.match(r"(\d+)\s+minutes", clean)
    return int(match.group(1)) if match else None


def split_lines(value):
    clean = text(value)
    if clean is None:
        return []
    return [line.strip() for line in clean.splitlines() if line.strip()]


URL_RE = re.compile(r"https?://\S+")


def parse_links(value):
    """Liens d'une cellule, un par ligne. Une ligne sans lien sert de libellé au lien suivant."""
    links = []
    pending_label = None
    for line in split_lines(value):
        match = URL_RE.search(line)
        if not match:
            pending_label = line
            continue
        url = match.group(0).rstrip(".,;)")
        label = (line[: match.start()] + line[match.end():]).strip(" :-")
        links.append({"url": url, "label": label or pending_label})
        pending_label = None
    return links


def parse_url_list(value):
    return [link["url"] for link in parse_links(value)]


NO_CODE = {normalize("Aucun code publié"), normalize(TO_VERIFY)}


def parse_official_codes(value):
    """« BLS : CUSR0000SA0. FRED : CPIAUCSL » → [(BLS, CUSR0000SA0, None), (FRED, CPIAUCSL, None)]."""
    clean = text(value)
    if clean is None or normalize(clean) in NO_CODE:
        return []
    match = re.fullmatch(r"Colonne (\S+) du fichier de la (.+)", clean)
    if match:
        return [(match.group(2), match.group(1), "Colonne du fichier téléchargé")]
    codes = []
    for segment in re.split(r"\.\s+(?=[A-ZÉ][^:]*\s:\s)", clean):
        if " : " not in segment:
            continue
        namespace, rest = segment.split(" : ", 1)
        for item in re.split(r",\s+(?![^()]*\))", rest.rstrip(".")):
            item = item.strip()
            if not item or normalize(item) in NO_CODE:
                continue
            note = None
            paren = re.fullmatch(r"(.+?)\s*\((.+)\)", item)
            if paren:
                item, note = paren.group(1).strip(), paren.group(2).strip()
            elif " " in item and not re.fullmatch(r"\d+ \w+", item):
                item, note = item.split(" ", 1)
            codes.append((namespace.strip(), item, note))
    return codes


def parse_regimes(value):
    clean = text(value)
    if clean is None or normalize(clean) == normalize(TO_VERIFY):
        return []
    return [to_enum(REGIME, part, "Régime") for part in clean.split(";") if part.strip()]


SERIES_CODE_RE = re.compile(r"\bD-\d{4}\b")


def parse_relations(own_code, remark, identifier_to_code):
    """Séries citées dans une remarque : (code, kind). « Entrées : D-0361 … et D-0355 » → input."""
    clean = text(remark) or ""
    relations = {}
    for sentence in re.split(r"(?<=[.!?])\s+", clean):
        kind = "input" if normalize(sentence).startswith("entrees") else "mentioned"
        found = set(SERIES_CODE_RE.findall(sentence))
        for identifier, code in identifier_to_code.items():
            if re.search(rf"\b{re.escape(identifier)}\b", sentence):
                found.add(code)
        for code in found:
            if code != own_code and relations.get(code) != "input":
                relations[code] = kind
    return sorted(relations.items())


SHEETS = ("Données", "Variables", "Producteurs", "Fournisseurs")
CELL_REF_RE = re.compile(r"(Données|Variables|Producteurs|Fournisseurs)!((?:[A-Z]{1,3}\d+)(?:\s*,\s*[A-Z]{1,3}\d+)*)")


def parse_cell_refs(value):
    """« Variables!F22;Données!U3,U5 » → [(Variables, F22, F, 22), (Données, U3, U, 3), (Données, U5, U, 5)]."""
    refs = []
    seen = set()
    for sheet, cells in CELL_REF_RE.findall(text(value) or ""):
        for cell in re.split(r"\s*,\s*", cells):
            match = re.fullmatch(r"([A-Z]{1,3})(\d+)", cell)
            if match and (sheet, cell) not in seen:
                seen.add((sheet, cell))
                refs.append((sheet, cell, match.group(1), int(match.group(2))))
    return refs


def parse_finding_codes(value, prefix):
    return sorted(set(re.findall(rf"\b{prefix}\d{{3}}\b", text(value) or "")))


def parse_old_priorities(value):
    """« P description:P0; P attribution:P1 » → {"description": "P0", "attribution": "P1"}."""
    result = {}
    for part in (text(value) or "").split(";"):
        match = re.fullmatch(r"\s*P\s+([^:]+):\s*(P\d)\s*", part)
        if match:
            result[match.group(1).strip()] = match.group(2)
    return result or None


OUTLOOK_CODE_RE = re.compile(r"\b([CX]\d{2})\b")


def parse_outlook_codes(value):
    return sorted(set(OUTLOOK_CODE_RE.findall(text(value) or "")))


FRENCH_MONTHS = {
    "janvier": 1, "fevrier": 2, "mars": 3, "avril": 4, "mai": 5, "juin": 6, "juillet": 7,
    "aout": 8, "septembre": 9, "octobre": 10, "novembre": 11, "decembre": 12,
}


def parse_french_date(value):
    match = re.fullmatch(r"(\d{1,2})(?:er)? (\w+) (\d{4})", normalize(value))
    if not match or match.group(2) not in FRENCH_MONTHS:
        return None
    return dt.date(int(match.group(3)), FRENCH_MONTHS[match.group(2)], int(match.group(1)))


def parse_bibliography_line(value):
    """« [5] Fleming & Remolona — What Moves… https://… » → (5, citation, url)."""
    match = re.fullmatch(r"\[(\d+)\]\s+(.+?)(?:\s+(https?://\S+))?", text(value) or "")
    if not match:
        return None
    return int(match.group(1)), match.group(2).strip(), match.group(3)


def parse_note_series_label(value):
    """« 3 • CPI headline SA » → (3, « CPI headline SA »)."""
    match = re.fullmatch(r"(\d+)\s*•\s*(.+)", text(value) or "")
    return (int(match.group(1)), match.group(2).strip()) if match else None


def parse_reference_number(value):
    numbers = re.findall(r"\[(\d+)\]", text(value) or "")
    return int(numbers[-1]) if numbers else None


def contains_to_verify(value):
    return value is not None and TO_VERIFY in str(value)


# Colonnes de la feuille Données → clé interne. Le chargeur lit la ligne d'en-tête :
# l'ordre des colonnes peut changer, pas leurs intitulés.
DATA_COLUMNS = {
    "Code court": "code",
    "Identifiant": "identifier",
    "Donnée": "name",
    "Description": "description",
    "Producteur": "producer",
    "Fournisseur": "supplier",
    "Périmètre géographique": "geo_zone",
    "Périmètre sectoriel": "sector_scope",
    "Nature": "nature",
    "Exécutabilité": "executability",
    "Instrument négociable associé": "tradable_instrument",
    "Unité": "unit",
    "Suivi par le marché": "market_transform",
    "Correction saisonnière": "seasonal_adjustment",
    "Fréquence de la donnée": "frequency",
    "Mode de publication": "publication_mode",
    "Règle de date": "date_rule",
    "Heure de publication": "release_time",
    "Fuseau horaire": "timezone",
    "Délai de publication (jours)": "publication_lag_days",
    "Stade de publication": "declared_stage",
    "Révisée": "is_revised",
    "Règles de révision": "revision_rules",
    "Calendrier des révisions": "revision_schedule",
    "Profondeur des révisions": "revision_depth",
    "Archives disponibles": "archives_available",
    "Emplacement des archives": "archive_location",
    "Historique disponible": "history_available",
    "Début de l'historique": "history_start",
    "Mode de mesure": "measurement_mode",
    "Marge d'erreur publiée": "published_error_margin",
    "Révision moyenne": "mean_revision",
    "Réalité vs donnée": "reality_vs_data",
    "Code officiel": "official_code",
    "Pourquoi la donnée compte": "why_it_matters",
    "Réaction de marché documentée": "documented_market_reaction",
    "Source de l'argumentaire": "argument_source",
    "Lien de la source": "argument_links",
    "Régime(s) candidat(s) (hypothèse à tester)": "regimes",
    "Priorité": "priority",
    "Consensus (à remplir par Amundi)": "consensus_note",
    "Lien méthodologie": "methodology_links",
    "Lien calendrier ou horaires": "calendar_links",
    "Type de producteur": "producer_type",
    "Méthodologie publiée": "methodology_published",
    "Calendrier publié à l'avance": "calendar_published",
    "Cadre de contrôle": "control_framework",
    "Fréquence obtenue": "obtained_frequency",
    "Valeur retenue": "value_retained",
    "Délai chez le fournisseur": "supplier_delay",
    "Historique à la fréquence obtenue": "history_at_frequency",
    "API disponible": "api_available",
    "Accès étudiants": "student_access",
    "Type de licence": "licence_type",
    "Stockage autorisé": "storage_allowed",
    "Redistribution autorisée": "redistribution_allowed",
    "Usage commercial autorisé": "commercial_use_allowed",
    "Usage par une IA autorisé": "ai_use_allowed",
    "Coût": "cost",
    "Remarque": "remark",
    "Statut": "status",
    "Cellules à vérifier": "cells_to_verify",
}

# Champ du dictionnaire (feuille, intitulé) → (table, colonne) qui le stocke.
FIELD_TARGETS = {
    ("Données", "Code court"): ("catalog.series", "code"),
    ("Données", "Identifiant"): ("catalog.series", "identifier"),
    ("Données", "Donnée"): ("catalog.series", "name"),
    ("Données", "Description"): ("catalog.series", "description"),
    ("Données", "Producteur"): ("catalog.series", "producer_id"),
    ("Données", "Fournisseur"): ("catalog.series_supply", "supplier_id"),
    ("Données", "Périmètre géographique"): ("catalog.series", "geo_zone"),
    ("Données", "Périmètre sectoriel"): ("catalog.series", "sector_scope"),
    ("Données", "Nature"): ("catalog.series", "nature"),
    ("Données", "Exécutabilité"): ("catalog.series", "executability"),
    ("Données", "Instrument négociable associé"): ("catalog.series", "tradable_instrument"),
    ("Données", "Unité"): ("catalog.series", "unit_code, unit_label"),
    ("Données", "Suivi par le marché"): ("catalog.series", "market_transform"),
    ("Données", "Correction saisonnière"): ("catalog.series", "seasonal_adjustment"),
    ("Données", "Fréquence de la donnée"): ("catalog.series", "frequency"),
    ("Données", "Mode de publication"): ("catalog.series", "publication_mode"),
    ("Données", "Règle de date"): ("catalog.series", "date_rule"),
    ("Données", "Heure de publication"): ("catalog.series", "release_time, release_time_text"),
    ("Données", "Fuseau horaire"): ("catalog.series", "release_timezone, release_timezone_label"),
    ("Données", "Délai de publication (jours)"): ("catalog.series", "publication_lag_days"),
    ("Données", "Stade de publication"): ("catalog.series_revision_policy", "declared_stage"),
    ("Données", "Révisée"): ("catalog.series_revision_policy", "is_revised"),
    ("Données", "Règles de révision"): ("catalog.series_revision_policy", "revision_rules"),
    ("Données", "Calendrier des révisions"): ("catalog.series_revision_policy", "revision_schedule"),
    ("Données", "Profondeur des révisions"): ("catalog.series_revision_policy", "revision_depth"),
    ("Données", "Archives disponibles"): ("catalog.series_revision_policy", "archives_available"),
    ("Données", "Emplacement des archives"): ("catalog.series_revision_policy", "archive_location"),
    ("Données", "Historique disponible"): ("catalog.series", "history_available"),
    ("Données", "Début de l'historique"): ("catalog.series", "history_start_text"),
    ("Données", "Mode de mesure"): ("catalog.series", "measurement_mode"),
    ("Données", "Marge d'erreur publiée"): ("catalog.series", "published_error_margin"),
    ("Données", "Révision moyenne"): ("catalog.series_revision_policy", "mean_revision"),
    ("Données", "Réalité vs donnée"): ("catalog.series", "reality_vs_data"),
    ("Données", "Code officiel"): ("catalog.series_official_code", "namespace, code, note"),
    ("Données", "Pourquoi la donnée compte"): ("catalog.series", "why_it_matters"),
    ("Données", "Réaction de marché documentée"): ("catalog.series", "documented_market_reaction"),
    ("Données", "Source de l'argumentaire"): ("catalog.series", "argument_source"),
    ("Données", "Lien de la source"): ("catalog.series_link", "url (kind = argument_source)"),
    ("Données", "Régime(s) candidat(s) (hypothèse à tester)"): ("catalog.series_regime", "regime_code"),
    ("Données", "Priorité"): ("catalog.series", "priority"),
    ("Données", "Consensus (à remplir par Amundi)"): ("catalog.series", "consensus_note"),
    ("Données", "Lien méthodologie"): ("catalog.series_link", "url (kind = methodology)"),
    ("Données", "Lien calendrier ou horaires"): ("catalog.series_link", "url (kind = calendar)"),
    ("Données", "Type de producteur"): ("ref.producer", "producer_type"),
    ("Données", "Méthodologie publiée"): ("ref.producer", "methodology_published"),
    ("Données", "Calendrier publié à l'avance"): ("ref.producer", "calendar_published"),
    ("Données", "Cadre de contrôle"): ("ref.producer", "control_framework (+ catalog.series.control_framework_override)"),
    ("Données", "Fréquence obtenue"): ("catalog.series_supply", "obtained_frequency_text"),
    ("Données", "Valeur retenue"): ("catalog.series_supply", "value_retained, quote_type"),
    ("Données", "Délai chez le fournisseur"): ("catalog.series_supply", "supplier_delay_text, supplier_delay_minutes"),
    ("Données", "Historique à la fréquence obtenue"): ("catalog.series_supply", "history_at_frequency"),
    ("Données", "API disponible"): ("ref.supplier", "api_available"),
    ("Données", "Accès étudiants"): ("ref.supplier", "student_access"),
    ("Données", "Type de licence"): ("ref.supplier", "licence_type"),
    ("Données", "Stockage autorisé"): ("ref.supplier", "storage_allowed"),
    ("Données", "Redistribution autorisée"): ("ref.supplier", "redistribution_allowed"),
    ("Données", "Usage commercial autorisé"): ("ref.supplier", "commercial_use_allowed"),
    ("Données", "Usage par une IA autorisé"): ("ref.supplier", "ai_use_allowed"),
    ("Données", "Coût"): ("ref.supplier", "cost"),
    ("Données", "Remarque"): ("catalog.series", "remark"),
    ("Données", "Statut"): ("catalog.series", "status"),
    ("Données", "Cellules à vérifier"): ("catalog.series_cell_to_verify", "(une ligne par cellule)"),
    ("Producteurs", "Producteur"): ("ref.producer", "name"),
    ("Producteurs", "Type de producteur"): ("ref.producer", "producer_type"),
    ("Producteurs", "Méthodologie publiée"): ("ref.producer", "methodology_published"),
    ("Producteurs", "Calendrier publié à l'avance"): ("ref.producer", "calendar_published"),
    ("Producteurs", "Cadre de contrôle"): ("ref.producer", "control_framework"),
    ("Producteurs", "Lien cadre de contrôle"): ("ref.producer", "control_framework_urls"),
    ("Producteurs", "Nb de données concernées"): (None, None),
    ("Producteurs", "Remarque"): ("ref.producer", "remark"),
    ("Fournisseurs", "Fournisseur"): ("ref.supplier", "name"),
    ("Fournisseurs", "API disponible"): ("ref.supplier", "api_available"),
    ("Fournisseurs", "Nom de l'API"): ("ref.supplier", "api_name"),
    ("Fournisseurs", "Limites de l'API"): ("ref.supplier", "api_limits"),
    ("Fournisseurs", "Accès étudiants"): ("ref.supplier", "student_access"),
    ("Fournisseurs", "Restriction d'accès"): ("ref.supplier", "access_restriction"),
    ("Fournisseurs", "Type de licence"): ("ref.supplier", "licence_type"),
    ("Fournisseurs", "Stockage autorisé"): ("ref.supplier", "storage_allowed"),
    ("Fournisseurs", "Redistribution autorisée"): ("ref.supplier", "redistribution_allowed"),
    ("Fournisseurs", "Usage commercial autorisé"): ("ref.supplier", "commercial_use_allowed"),
    ("Fournisseurs", "Usage par une IA autorisé"): ("ref.supplier", "ai_use_allowed"),
    ("Fournisseurs", "Coût"): ("ref.supplier", "cost"),
    ("Fournisseurs", "Tarif"): ("ref.supplier", "pricing"),
    ("Fournisseurs", "Lien conditions d'utilisation"): ("ref.supplier", "terms_urls"),
    ("Fournisseurs", "Nb de données concernées"): (None, None),
    ("Fournisseurs", "Remarque"): ("ref.supplier", "remark"),
}
