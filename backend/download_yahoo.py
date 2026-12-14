import yfinance as yf
from pathlib import Path

# Création du dossier de stockage
Path("data/local").mkdir(parents=True, exist_ok=True)

# Téléchargement des 12 derniers mois
data = yf.download(
    "^TNX",
    period="1y",
    interval="1d",
    auto_adjust=False,
    multi_level_index=False
)

# Sauvegarde au format CSV
if not data.empty:
    data = data[["Adj Close"]]
    data.to_csv("data/local/TN_F.csv")
    print("Téléchargement réussi !")
    print(data.head())
    print(f"Nombre de lignes : {len(data)}")
else:
    print("Erreur : aucune donnée récupérée.")