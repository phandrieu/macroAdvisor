// Onglet « Regime » : affiche le dernier régime calculé par le moteur (engine/, agent.get_regime).
// Lecture via GET api/chat/regime, avec l'identifiant de l'onglet Assistant (même serveur, même mot de passe).
// Aucun calcul ici : le front montre les scores, les règles appliquées, les abstentions et les avertissements.

import { escape } from "./format.ts"

const STORAGE_KEY = "macroadvisor.chat.auth"
const DIMENSIONS: Record<string, string> = {
  inflation: "Inflation", croissance: "Growth", credibilite_monetaire: "Monetary policy",
  credibilite_fiscale: "Fiscal credibility", liquidite_systeme: "System liquidity", risk_on_risk_off: "Risk on / off",
}
const TRENDS: Record<string, string> = { hausse: "↑ rising", baisse: "↓ falling", stable: "→ stable" }

type Dimension = { state: string | null; trend: string | null; confidence: string; reason: string | null }
type Zone = { label: string; quadrant: string | null; tags: string[]; abstained: string[]; dimensions: Record<string, Dimension> }
type Applied = { rule: string; score: number; chain: string; rationale: string; status: string }
type Segment = {
  segment: string; label: string; zone: string; score: number | null; status: string; applied: Applied[]
  undetermined: { rule: string; unknown: string[] }[]; pending: { rule: string; missing: string[] }[]; missing?: string[]
}
type Comparison = { segment: string; horizon: string; reference_score: string; engine_score: number | null; source: string }
export type Regime = {
  status: string; as_of?: string; computed_at?: string; rules_version?: string; warnings?: string[]; advice?: string
  zones?: Record<string, Zone>; segments?: Segment[]; comparison?: Comparison[] | null; disclaimer?: string
}

export function scoreBar(score: number | null) {
  if (score === null) return '<span class="diverging-track" aria-hidden="true"></span>'
  const size = Math.abs(score) / 4 * 50
  return `<span class="diverging-track" aria-hidden="true"><i style="left:${score < 0 ? 50 - size : 50}%;width:${size}%"></i></span>`
}

const signed = (score: number | null) => score === null ? "—" : `${score > 0 ? "+" : score < 0 ? "−" : ""}${Math.abs(score)}`

function zonePanel(name: string, zone: Zone) {
  const rows = Object.entries(DIMENSIONS).map(([key, title]) => {
    const d = zone.dimensions[key]
    const state = d?.state ? escape(d.state.replaceAll("_", " ")) : `<span class="muted" title="${escape(d?.reason ?? "")}">abstains</span>`
    const detail = d?.state ? (d.confidence === "low" ? '<span class="muted">low confidence</span>' : "") : escape(d?.reason ?? "")
    return `<tr><th scope="row">${title}</th><td>${state}</td><td>${d?.trend ? TRENDS[d.trend] ?? escape(d.trend) : "—"}</td><td class="muted">${detail}</td></tr>`
  }).join("")
  return `
    <section class="panel" aria-labelledby="zone-${name}">
      <header class="panel-header"><h2 id="zone-${name}">${name === "US" ? "United States" : "Euro area"}</h2></header>
      <p class="regime-label">${escape(zone.quadrant ?? "Undetermined")}</p>
      <p class="muted">${escape(zone.label)}</p>
      <div class="table-scroll" tabindex="0" role="region" aria-label="${name} dimensions">
        <table class="country-table"><thead><tr><th scope="col">Dimension</th><th scope="col">State</th><th scope="col">Momentum</th><th scope="col">Note</th></tr></thead>
        <tbody>${rows}</tbody></table>
      </div>
    </section>`
}

function segmentRow(s: Segment) {
  const why = s.status === "blank"
    ? `Data to add: ${escape((s.missing ?? []).join(", "))}`
    : s.applied.map((a) => `<span title="${escape(a.rationale)}">${escape(a.rule)} (${signed(a.score)})</span>`).join(", ")
      || (s.status === "abstain" ? "No rule computable" : "No rule fired")
  const extra = [
    s.undetermined.length ? `undetermined: ${escape(s.undetermined.map((u) => u.rule).join(", "))}` : "",
    s.pending.length ? `pending data: ${escape(s.pending.map((p) => p.rule).join(", "))}` : "",
  ].filter(Boolean).join(" · ")
  return `<li>
    <span>${escape(s.label)}<small class="ticker">${escape(s.status)}</small></span>
    ${scoreBar(s.score)}
    <span class="number ${s.score === null ? "muted" : ""}">${signed(s.score)}</span>
    <small class="regime-why">${why}${extra ? `<br><span class="muted">${extra}</span>` : ""}</small>
  </li>`
}

export function regimeHtml(data: Regime) {
  if (data.status !== "ok") {
    return `<div class="heading"><div><h1>Macro regime</h1></div></div>
      <p role="status">No regime computed at this date.</p><p class="muted">${escape(data.advice ?? "")}</p>`
  }
  const zones = Object.entries(data.zones ?? {}).map(([name, zone]) => zonePanel(name, zone)).join("")
  const comparison = data.comparison?.length ? `
    <section class="panel" aria-labelledby="comparison-title">
      <header class="panel-header"><h2 id="comparison-title">Reference views (control only)</h2></header>
      <table class="country-table"><thead><tr><th scope="col">Segment</th><th scope="col">Horizon</th><th scope="col" class="number">Reference</th><th scope="col" class="number">Engine</th></tr></thead>
      <tbody>${data.comparison.map((c) => `<tr><th scope="row">${escape(c.segment)}</th><td>${escape(c.horizon)}</td>
        <td class="number">${signed(Number(c.reference_score))}</td><td class="number">${signed(c.engine_score)}</td></tr>`).join("")}</tbody></table>
      <p class="muted">${escape(data.comparison[0].source)}</p>
    </section>` : ""
  return `
    <div class="heading"><div><h1>Macro regime</h1>
      <p>As of ${escape(data.as_of ?? "")} · rules v${escape(data.rules_version ?? "")} · computed ${escape(data.computed_at ?? "")}</p></div></div>
    <div class="regime-grid">${zones}</div>
    <section class="panel" aria-labelledby="segments-title">
      <header class="panel-header panel-heading"><h2 id="segments-title">Fixed income views</h2><span class="unit">−4 … +4</span></header>
      <ul class="exposure-list regime-segments">${(data.segments ?? []).map(segmentRow).join("")}</ul>
    </section>
    ${comparison}
    ${data.warnings?.length ? `<section class="panel" aria-labelledby="warnings-title"><header class="panel-header"><h2 id="warnings-title">Warnings</h2></header>
      <ul>${data.warnings.map((w) => `<li>${escape(w)}</li>`).join("")}</ul></section>` : ""}
    <p class="muted">${escape(data.disclaimer ?? "")}</p>`
}

export async function renderRegime(content: HTMLElement) {
  const token = sessionStorage.getItem(STORAGE_KEY)
  if (!token) {
    content.innerHTML = '<div class="heading"><h1>Macro regime</h1></div><p>Sign in from the <a href="#assistant">Assistant</a> tab first: the regime is served by the same protected server.</p>'
    return
  }
  const params = new URLSearchParams(location.hash.split("?")[1] ?? "")
  const asOf = params.get("as_of") ?? ""
  content.setAttribute("aria-busy", "true")
  content.innerHTML = '<p role="status">Loading regime…</p>'
  try {
    const url = new URL("api/chat/regime", document.baseURI)
    if (asOf) url.searchParams.set("as_of", asOf)
    const res = await fetch(url, { headers: { Authorization: token } })
    if (res.status === 401) {
      sessionStorage.removeItem(STORAGE_KEY)
      content.innerHTML = '<h1>Macro regime</h1><p role="alert">Session expired: sign in again from the <a href="#assistant">Assistant</a> tab.</p>'
      return
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    content.innerHTML = `
      <form class="filters" id="regime-date"><label>As of<input type="date" name="as_of" value="${escape(asOf)}"></label><button type="submit">Show</button></form>
      ${regimeHtml(await res.json() as Regime)}`
    content.querySelector<HTMLFormElement>("#regime-date")?.addEventListener("submit", (event) => {
      event.preventDefault()
      const value = new FormData(event.target as HTMLFormElement).get("as_of")
      location.hash = value ? `regime?as_of=${value}` : "regime"
    })
  } catch {
    content.innerHTML = '<h1>Regime unavailable</h1><p role="alert">Could not load the regime.</p>'
  } finally {
    content.setAttribute("aria-busy", "false")
  }
}
