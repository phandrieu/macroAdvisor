"""Lecture et validation de engine/rules.toml.

validate() renvoie la liste des incohérences (référence à un signal, un paramètre, une dimension ou un
segment inconnus ; transformation inconnue ; statut invalide…). Une liste vide veut dire que le fichier
est utilisable. Le moteur refuse de tourner sur un fichier invalide.
"""

from __future__ import annotations

import tomllib
from pathlib import Path

RULES_PATH = Path(__file__).resolve().parent / "rules.toml"

DIMENSIONS = ("inflation", "croissance", "credibilite_monetaire", "credibilite_fiscale",
              "liquidite_systeme", "risk_on_risk_off")
TRANSFORMS = {"level", "yoy", "ann3m_log", "diff_mean3", "mean3", "change_n", "logchange_n"}
REDUCES = {"last", "pct_rank", "median_abs"}
OPERATORS = {">=", ">", "<=", "<", "=="}
RULE_STATUSES = {"active", "proxy", "pending_data"}


def load_rules(path: Path | str = RULES_PATH) -> dict:
    with open(path, "rb") as handle:
        return tomllib.load(handle)


def neutral_signal_ids(rules: dict) -> set[str]:
    """Signaux produits par les zones neutres : us_neutral_low, us_neutral_high…"""
    ids = set()
    for neutral in rules.get("neutral", []):
        zone = neutral["zone"].lower()
        ids |= {f"{zone}_neutral_low", f"{zone}_neutral_high"}
    return ids


def segment_ids(rules: dict) -> set[str]:
    segments = rules.get("segments", {})
    return {s["id"] for s in segments.get("active", [])} | {s["id"] for s in segments.get("blank", [])}


def _check_transform(spec: dict, where: str, errors: list[str]) -> None:
    transform = spec.get("transform")
    if transform not in TRANSFORMS:
        errors.append(f"{where} : transformation inconnue {transform!r}")
    if transform in ("change_n", "logchange_n") and not isinstance(spec.get("n"), int):
        errors.append(f"{where} : {transform} demande un entier n")


def validate(rules: dict) -> list[str]:
    errors: list[str] = []
    params = rules.get("params", {})
    signals = rules.get("signal", [])
    ids = [s.get("id") for s in signals]
    duplicates = {i for i in ids if ids.count(i) > 1}
    if duplicates:
        errors.append(f"signaux en double : {sorted(duplicates)}")
    known = set(ids) | neutral_signal_ids(rules)
    zones = set(rules.get("meta", {}).get("zones", [])) | {"GLOBAL"}

    for s in signals:
        where = f"signal {s.get('id')}"
        if s.get("zone") not in zones:
            errors.append(f"{where} : zone inconnue {s.get('zone')!r}")
        kinds = [k for k in ("source", "sources", "combine") if k in s]
        if len(kinds) != 1:
            errors.append(f"{where} : exactement une origine parmi source, sources, combine")
        if "source" in s:
            _check_transform(s, where, errors)
        for sub in s.get("sources", []):
            _check_transform(sub, f"{where} ({sub.get('source')})", errors)
        if "then" in s:
            _check_transform(s["then"], f"{where} (then)", errors)
        if "combine" in s:
            combine = s["combine"]
            if combine.get("op") != "sub" or len(combine.get("of", [])) != 2:
                errors.append(f"{where} : combine = {{ op = \"sub\", of = [a, b] }} attendu")
            for other in combine.get("of", []):
                if other not in known:
                    errors.append(f"{where} : signal combiné inconnu {other!r}")
                if other == s.get("id"):
                    errors.append(f"{where} : se combine avec lui-même")
        if s.get("reduce") not in REDUCES:
            errors.append(f"{where} : reduce inconnu {s.get('reduce')!r}")
        if s.get("reduce") in ("pct_rank", "median_abs"):
            for key in ("window", "min_obs"):
                if key not in s:
                    errors.append(f"{where} : {key} obligatoire avec reduce = {s.get('reduce')}")
                elif isinstance(s[key], str) and s[key] not in params:
                    errors.append(f"{where} : paramètre inconnu {s[key]!r}")
        if not isinstance(s.get("max_age_days"), int):
            errors.append(f"{where} : max_age_days (entier) obligatoire")

    def check_value(value, where):
        if isinstance(value, (int, float)):
            return
        if isinstance(value, str) and value.lstrip("-").startswith("signal:"):
            if value.lstrip("-").removeprefix("signal:") not in known:
                errors.append(f"{where} : signal inconnu dans la valeur {value!r}")
            return
        if isinstance(value, str) and value in params:
            return
        errors.append(f"{where} : valeur inconnue {value!r}")

    dims_with_states = {(s.get("zone"), s.get("dimension")) for s in rules.get("state", [])}

    def check_condition(c, where):
        left = c.get("signal", "")
        if c.get("op") not in OPERATORS:
            errors.append(f"{where} : opérateur inconnu {c.get('op')!r}")
        if left.startswith("dimension:"):
            parts = left.split(":")
            if len(parts) != 3 or (parts[1], parts[2]) not in dims_with_states:
                errors.append(f"{where} : dimension inconnue {left!r}")
            if c.get("op") != "==":
                errors.append(f"{where} : une dimension se compare avec ==")
            return
        if left not in known:
            errors.append(f"{where} : signal inconnu {left!r}")
        if c.get("op") == "==":
            errors.append(f"{where} : == réservé aux dimensions")
        check_value(c.get("value"), where)

    for st in rules.get("state", []):
        where = f"état {st.get('zone')}/{st.get('dimension')}/{st.get('state')}"
        if st.get("dimension") not in DIMENSIONS:
            errors.append(f"{where} : dimension inconnue")
        for c in st.get("when", []):
            check_condition(c, where)
        if st.get("min_true", len(st.get("when", []))) > len(st.get("when", [])):
            errors.append(f"{where} : min_true supérieur au nombre de conditions")

    for t in rules.get("trend", []):
        where = f"tendance {t.get('zone')}/{t.get('dimension')}"
        for key in ("signal", "band"):
            if t.get(key) not in known:
                errors.append(f"{where} : signal inconnu {t.get(key)!r}")

    for n in rules.get("neutral", []):
        for est in n.get("estimates", []):
            if est not in known:
                errors.append(f"zone neutre {n.get('zone')} : signal inconnu {est!r}")
    if "neutral_min_halfwidth_pp" not in params and rules.get("neutral"):
        errors.append("paramètre neutral_min_halfwidth_pp manquant")

    segments = segment_ids(rules)
    rule_ids = [r.get("id") for r in rules.get("rule", [])]
    if len(rule_ids) != len(set(rule_ids)):
        errors.append("identifiants de règle en double")
    for r in rules.get("rule", []):
        where = f"règle {r.get('id')}"
        if r.get("status") not in RULE_STATUSES:
            errors.append(f"{where} : statut inconnu {r.get('status')!r}")
        if r.get("status") == "pending_data" and not r.get("missing"):
            errors.append(f"{where} : une règle pending_data liste ses données manquantes (missing)")
        if r.get("status") != "pending_data" and not r.get("when"):
            errors.append(f"{where} : une règle active a au moins une condition")
        if not r.get("group"):
            errors.append(f"{where} : groupe obligatoire")
        for c in r.get("when", []):
            check_condition(c, where)
        for e in r.get("effects", []):
            if e.get("segment") not in segments:
                errors.append(f"{where} : segment inconnu {e.get('segment')!r}")
            if not isinstance(e.get("score"), int):
                errors.append(f"{where} : score entier attendu")
        if not r.get("rationale"):
            errors.append(f"{where} : justification (rationale) obligatoire")
    return errors
