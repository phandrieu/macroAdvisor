"""Export daily TN=F quotes from Yahoo Finance."""
import argparse
import csv
import io
import json
from datetime import datetime
from pathlib import Path
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

PERIODS = ("1mo", "6mo", "1y", "5y", "10y", "max")
URL = "https://query1.finance.yahoo.com/v8/finance/chart/TN%3DF"


def to_csv(data):
    result = data["chart"]["result"][0]
    meta = result["meta"]
    if meta["symbol"] != "TN=F":
        raise ValueError("Unexpected symbol")
    zone = ZoneInfo(meta["exchangeTimezoneName"])
    quotes = result["indicators"]["quote"][0]
    output = io.StringIO()
    writer = csv.writer(output)
    fields = ("open", "high", "low", "close")
    writer.writerow(["date", "symbol", *(f"{key}_points" for key in fields),
                     "volume_contracts", "source"])
    count = 0
    for i, timestamp in enumerate(result["timestamp"]):
        prices = [quotes[key][i] for key in fields]
        if all(value is None for value in prices):
            continue
        day = datetime.fromtimestamp(timestamp, zone).date()
        writer.writerow([day, "TN=F", *prices, quotes["volume"][i], "Yahoo Finance"])
        count += 1
    if not count:
        raise ValueError("No quotes")
    return output.getvalue().encode("utf-8")


def download(period):
    if period not in PERIODS:
        raise ValueError("Invalid period")
    request = Request(f"{URL}?interval=1d&range={period}",
                      headers={"User-Agent": "Mozilla/5.0 (compatible; MacroAdvisor/1.0)"})
    try:
        with urlopen(request, timeout=15) as response:
            return to_csv(json.load(response))
    except (OSError, ValueError, KeyError, IndexError, TypeError, OverflowError, ZoneInfoNotFoundError) as exc:
        raise RuntimeError("Données TN=F indisponibles chez Yahoo Finance.") from exc


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("period", choices=PERIODS, default="1y", nargs="?")
    period = parser.parse_args().period
    path = Path(__file__).resolve().parents[1] / "data" / "local" / f"TN-F-{period}.csv"
    try:
        body = download(period)
    except RuntimeError as error:
        parser.exit(1, f"{error} ({error.__cause__})\n")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(body)
    print(path)
