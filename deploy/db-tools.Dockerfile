# Outils Python de la base (python -m db …) et moteur de régime (python -m engine …) :
# migrations, chargement, ingestion, calcul du régime. Contexte : racine du dépôt.
FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY db/requirements.txt db/requirements.txt
RUN pip install --no-cache-dir -r db/requirements.txt
COPY db/ db/
COPY engine/ engine/
USER nobody
CMD ["python", "-m", "db", "ingest", "--every", "6"]
