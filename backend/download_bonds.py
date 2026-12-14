"""Clôtures journalières des taux souverains en %, via Bonds API."""
import argparse
import csv
import json
import os
from datetime import date
from getpass import getpass
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


COUNTRIES = ("US", "FR", "DE", "GB", "RU")
MATURITIES = "1M 2M 3M 4M 6M 9M 1Y 2Y 3Y 4Y 5Y 6Y 7Y 8Y 9Y 10Y 12Y 15Y 20Y 25Y 30Y 40Y 50Y".split()


def fetch_many(key, end, maturity, countries):
    try:
        start = end.replace(year=end.year - 1)
    except ValueError:  # 29 février
        start = end.replace(year=end.year - 1, day=28)
    target = "country" if len(countries) == 1 else "countries"
    query = urlencode({target: ",".join(countries), "maturity": maturity, "start": start, "end": end})
    request = Request("https://bonds-api.com/api/v1/timeseries?" + query,
                      headers={"X-API-Key": key, "Accept": "application/json",
                               "User-Agent": "MacroAdvisor/1.0"})
    with urlopen(request, timeout=30) as response:
        data = json.load(response)
    # Une série unique peut être renvoyée directement sous forme de points.
    if not isinstance(data, dict) or data.get("success") is False:
        raise ValueError("Réponse Bonds API invalide")
    series = data.get("series", data.get("timeseries"))
    if not isinstance(series, list):
        raise ValueError("Série absente de la réponse")
    result = {country: [] for country in countries}
    for group in series:
        country = group.get("country", data.get("country"))
        if country is None and len(countries) == 1:
            country = countries[0]
        if country is None:
            raise ValueError("Pays absent")
        if country not in result or group.get("maturity", data.get("maturity", maturity)) != maturity:
            continue
        for point in group.get("timeseries", [group]):
            if point["yield"] is not None and start <= date.fromisoformat(point["date"]) <= end:
                result[country].append((point["date"], point["yield"]))
    return {country: sorted(rows) for country, rows in result.items()}


def fetch(key, end, maturity="10Y"):
    return fetch_many(key, end, maturity, ["FR"])["FR"]


def explain_error(error):
    prefix = f"Bonds API — HTTP {error.code}"
    try:
        body = json.loads(error.read(16384))
    except (ValueError, OSError):
        return prefix + " — réponse non JSON. Vérifie le réseau, le proxy ou le filtrage du site."
    if not isinstance(body, dict):
        return prefix
    detail = body.get("error", body)
    code = detail.get("code") if isinstance(detail, dict) else detail
    messages = {
        "api_key_missing": "Clé absente.",
        "api_key_invalid": "Clé inactive ou inconnue.",
        "subscription_required": "Aucun abonnement ou essai actif pour cette clé.",
        "plan_upgrade_required": "Le forfait ne couvre pas cet appel.",
    }
    if isinstance(code, str) and code in messages:
        return f"{prefix} — {code} — {messages[code]}"
    return prefix + " — consulte le journal des requêtes du compte Bonds API."


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--maturity", nargs="+", choices=MATURITIES, default=["10Y"])
    parser.add_argument("--countries", nargs="+", choices=COUNTRIES, default=["FR"])
    parser.add_argument("--show", action="store_true", help="Afficher les CSV locaux")
    args = parser.parse_args()
    folder = Path(__file__).resolve().parents[1] / "data/local"
    if not args.show:
        key = os.getenv("BONDS_API_KEY") or getpass("Clé Bonds API (saisie masquée) : ")
        if not key.strip():
            raise SystemExit("Clé Bonds API absente.")
        folder.mkdir(parents=True, exist_ok=True)
    failed = False
    for maturity in dict.fromkeys(args.maturity):
        if not args.show:
            try:
                results = fetch_many(key.strip(), date.today(), maturity, args.countries)
            except HTTPError as error:
                raise SystemExit(explain_error(error)) from None
            except (URLError, TimeoutError, ValueError, KeyError, TypeError):
                raise SystemExit(f"{maturity} — connexion impossible ou réponse Bonds API invalide.")
        for country in dict.fromkeys(args.countries):
            path = folder / f"bonds_api_{country}_{maturity}.csv"
            column = f"{country}_{maturity}_yield_pct"
            if args.show:
                if not path.exists():
                    print(f"CSV absent — {path.name}")
                    failed = True
                    continue
                with path.open(encoding="utf-8", newline="") as file:
                    rows = [(row["Date"], row[column]) for row in csv.DictReader(file)]
            else:
                rows = results[country]
                if not rows:
                    print(f"Aucun taux {country} {maturity} reçu. Aucun fichier modifié pour cette série.")
                    failed = True
                    continue
                with path.open("w", newline="", encoding="utf-8") as file:
                    writer = csv.writer(file)
                    writer.writerow(["Date", column])
                    writer.writerows(rows)
            print(f"Bonds API — {country} {maturity} — {len(rows)} taux en % — {path}")
            for day, rate in rows:
                print(f"{day}  {rate} %")
    if failed:
        raise SystemExit(1)
