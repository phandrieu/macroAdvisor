// Tests de l'onglet Regime (sans navigateur) : le HTML montre les scores, les abstentions et échappe les textes.
import assert from "node:assert/strict"
import { test } from "node:test"
import { regimeHtml, scoreBar, type Regime } from "./regime.ts"

const regime: Regime = {
  status: "ok", as_of: "2026-06-17T23:59:59+00:00", rules_version: "0.2", computed_at: "2026-12-14",
  warnings: ["Substitut <b>test</b>"],
  zones: {
    US: { label: "Stagflation · abstient : risk_on_risk_off", quadrant: "Stagflation", tags: [], abstained: ["risk_on_risk_off"],
      dimensions: {
        inflation: { state: "inflationniste", trend: "hausse", confidence: "normal", reason: null },
        risk_on_risk_off: { state: null, trend: null, confidence: "normal", reason: "aucune série du catalogue pour cette dimension" },
      } },
  },
  segments: [
    { segment: "us_duration", label: "US duration", zone: "US", score: -1, status: "ok", undetermined: [], pending: [],
      applied: [{ rule: "C5-correlation-us", score: -1, chain: "§3.5", rationale: "CPI ≥ 3 %", status: "active" }] },
    { segment: "us_hy", label: "US HY", zone: "US", score: null, status: "blank", applied: [], undetermined: [],
      pending: [{ rule: "C8-fragilite-hy", missing: ["écart HY US"] }], missing: ["écart HY US (BAMLH0A0HYM2)"] },
  ],
  comparison: [{ segment: "us_duration", horizon: "actuelle", reference_score: "0", engine_score: -1, source: "Amundi (test)" }],
  disclaimer: "Hypothèses, pas des relations validées.",
}

test("le régime affiche quadrant, momentum, abstentions et vues", () => {
  const html = regimeHtml(regime)
  assert.match(html, /Stagflation/)
  assert.match(html, /↑ rising/)
  assert.match(html, /abstains/)
  assert.match(html, /C5-correlation-us \(−1\)/)
  assert.match(html, /Data to add: écart HY US \(BAMLH0A0HYM2\)/)
  assert.match(html, /Reference views \(control only\)/)
  assert.match(html, /Substitut &lt;b&gt;test&lt;\/b&gt;/)   // texte échappé
  assert.doesNotMatch(html, /<b>test<\/b>/)
})

test("sans calcul, le front le dit au lieu d'afficher un régime", () => {
  const html = regimeHtml({ status: "no_data", advice: "Lancer python -m engine run" })
  assert.match(html, /No regime computed/)
  assert.doesNotMatch(html, /Fixed income views/)
})

test("barre divergente : demi-largeur proportionnelle au score, rien si abstention", () => {
  assert.match(scoreBar(-2), /left:25%;width:25%/)
  assert.match(scoreBar(4), /left:50%;width:50%/)
  assert.doesNotMatch(scoreBar(null), /<i/)
})
