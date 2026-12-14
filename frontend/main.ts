import type { Issuer, WorkshopSnapshot } from "./types.ts"
import { change, countryName, date, escape, label, quantity, webUrl } from "./format.ts"
import { renderInvestment } from "./investment.ts"
import { renderRegime } from "./regime.ts"
import { connectTable, issuerLink, metric } from "./view.ts"

const content = document.querySelector<HTMLElement>("#content")!
let snapshot: WorkshopSnapshot | undefined

document.querySelector(".skip")?.addEventListener("click", (event) => {
  event.preventDefault()
  content.focus()
})

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("en-GB")

function renderResearch(data: WorkshopSnapshot) {
  const sectors = [...new Set(data.issuers.flatMap((issuer) => issuer.sector ?? []))].sort()
  const countries = [...new Set(data.issuers.flatMap((issuer) => issuer.country ?? []))]
    .sort((a, b) => countryName(a).localeCompare(countryName(b), "en-GB"))
  content.innerHTML = `
    <div class="heading"><div><h1 id="universe-title">Research</h1><p>${data.issuers.length} issuers · Financial Modeling Prep</p></div></div>
    <section aria-labelledby="universe-title">
      <div class="filters">
        <label>Issuer<input id="search" type="search" placeholder="Name, ticker or ISIN" autocomplete="off"></label>
        <label>Sector<select id="sector"><option value="">All sectors</option>${sectors.map((sector) => `<option value="${escape(sector)}">${escape(sector)}</option>`).join("")}</select></label>
        <label>Country<select id="country"><option value="">All countries</option>${countries.map((country) => `<option value="${escape(country)}">${escape(countryName(country))}</option>`).join("")}</select></label>
      </div>
      <div class="table-scroll" tabindex="0" role="region" aria-label="Research universe">
        <table><thead><tr><th scope="col">Issuer</th><th scope="col">Sector</th><th class="number" scope="col">Price</th><th class="number" scope="col">1Y return</th><th class="number" scope="col">vs benchmark</th><th class="number" scope="col">Benchmark weight</th></tr></thead><tbody></tbody></table>
      </div>
      <div class="pagination"></div>
    </section>`
  const search = content.querySelector<HTMLInputElement>("#search")!
  const sectorFilter = content.querySelector<HTMLSelectElement>("#sector")!
  const countryFilter = content.querySelector<HTMLSelectElement>("#country")!
  const update = connectTable(content, () => {
    const query = fold(search.value.trim())
    return data.issuers.filter((issuer) =>
      (!sectorFilter.value || issuer.sector === sectorFilter.value)
      && (!countryFilter.value || issuer.country === countryFilter.value)
      && fold(`${issuer.name} ${issuer.id} ${issuer.isin ?? ""}`).includes(query))
  }, (issuer) => `
    <tr><th scope="row">${issuerLink(issuer.id, issuer.name)}<small class="ticker">${escape(issuer.id)}</small></th>
    <td>${label(issuer.sector)}</td><td class="number">${quantity(issuer.close, issuer.currency ?? "")}</td>
    <td class="number">${change(issuer.return1y)}</td><td class="number">${change(issuer.vsBenchmark, "pts")}</td>
    <td class="number">${quantity(issuer.benchmarkWeight, "%")}</td></tr>`, 6)
  search.addEventListener("input", update)
  sectorFilter.addEventListener("change", update)
  countryFilter.addEventListener("change", update)
}

function renderIssuer(issuer: Issuer) {
  const { news } = issuer
  const url = webUrl(news?.url ?? null)
  const metadata = [issuer.id, issuer.isin, issuer.sector, issuer.country && countryName(issuer.country)].filter(Boolean).join(" · ")
  const newsStory = news ? `
    <p class="news-title">${url ? `<a href="${url}" target="_blank" rel="noopener noreferrer">${escape(news.title)} <span aria-hidden="true">↗</span></a>` : escape(news.title)}</p>
    <p class="muted">${[news.publisher, news.date && date(news.date)].filter(Boolean).map((text) => escape(text!)).join(" · ")}</p>`
    : '<p class="muted">No news available.</p>'
  content.innerHTML = `
    <a class="back" href="#research">← Research</a>
    <div class="heading"><div><h1>${escape(issuer.name)}</h1><p>${escape(metadata)}</p></div></div>
    <dl class="metrics">
      ${metric("Last close", quantity(issuer.close, issuer.currency ?? ""), date(issuer.closeDate))}
      ${metric("1M return", change(issuer.return1m))}
      ${metric("1Y return", change(issuer.return1y))}
      ${metric("vs benchmark", change(issuer.vsBenchmark, "pts"), issuer.vsBenchmarkSince ? `Since ${date(issuer.vsBenchmarkSince)}` : "")}
    </dl>
    <div class="issuer-grid">
      <section class="panel" aria-labelledby="fundamentals-title">
        <header class="panel-header"><h2 id="fundamentals-title">Fundamentals</h2></header>
        <dl class="facts">
          ${metric("Market cap", quantity(issuer.marketCap, issuer.currency ?? "", false, true))}
          ${metric("EV / EBITDA", quantity(issuer.evToEbitda, "×"))}
          ${metric("Net debt / EBITDA", quantity(issuer.netDebtToEbitda, "×"))}
          ${metric("Revenue growth", change(issuer.revenueGrowth))}
          ${metric("Operating margin", quantity(issuer.operatingMargin, "%"))}
          ${metric("Benchmark weight", quantity(issuer.benchmarkWeight, "%"))}
          ${metric("Simulated portfolio weight", quantity(issuer.fundWeight ?? "0", "%"))}
        </dl>
      </section>
      <section class="panel news"><h2>Latest news</h2>${newsStory}</section>
    </div>`
}

let unmountAssistant: (() => void) | undefined

function setCurrentView(view: string) {
  document.querySelectorAll<HTMLElement>("nav [data-view]").forEach((item) => {
    if (item.dataset.view === view) item.setAttribute("aria-current", "page")
    else item.removeAttribute("aria-current")
  })
}

// L'assistant (React + OpenUI, lourd) n'est chargé qu'à l'ouverture de son onglet.
async function renderAssistant() {
  document.title = "Workshop · Assistant"
  setCurrentView("assistant")
  if (unmountAssistant) return
  content.innerHTML = '<p role="status">Loading assistant…</p>'
  try {
    const { mountAssistant } = await import("./assistant/mount.tsx")
    if (location.hash !== "#assistant" || unmountAssistant) return
    content.innerHTML = ""
    content.classList.add("assistant")
    unmountAssistant = mountAssistant(content)
  } catch {
    content.innerHTML = '<h1>Assistant unavailable</h1><p role="alert">Could not load the assistant.</p>'
  }
}

function renderRoute() {
  const route = location.hash.slice(1)
  if (route === "assistant") return void renderAssistant()
  if (unmountAssistant) {
    unmountAssistant()
    unmountAssistant = undefined
    content.classList.remove("assistant")
  }
  if (route === "regime" || route.startsWith("regime?")) {
    document.title = "Workshop · Regime"
    setCurrentView("regime")
    return void renderRegime(content)
  }
  if (!snapshot) return void load()
  const research = route === "research" || route.startsWith("research/")
  const view = research ? "research" : "investment"
  const issuer = research && snapshot.issuers.find((item) => route === `research/${encodeURIComponent(item.id)}`)
  const title = research ? "Research" : "Investment"
  document.title = `Workshop · ${issuer ? issuer.name : title}`
  setCurrentView(view)

  if (issuer) renderIssuer(issuer)
  else if (route.startsWith("research/")) {
    content.innerHTML = '<div class="heading"><h1>Issuer not found</h1></div><a class="button" href="#research">Back to research</a>'
  } else if (research) renderResearch(snapshot)
  else renderInvestment(content, snapshot)
}

async function load() {
  if (location.hash === "#assistant" || location.hash.startsWith("#regime")) {
    renderRoute()
    snapshot = await fetch(new URL("api/workshop.json", document.baseURI)).then((r) => r.ok ? r.json() as Promise<WorkshopSnapshot> : undefined).catch(() => undefined)
    return
  }
  content.setAttribute("aria-busy", "true")
  content.innerHTML = '<p role="status">Loading data…</p>'
  try {
    const response = await fetch(new URL("api/workshop.json", document.baseURI))
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    snapshot = await response.json() as WorkshopSnapshot
    renderRoute()
  } catch {
    snapshot = undefined
    content.innerHTML = '<h1>Data unavailable</h1><p role="alert">Could not load the dashboard.</p><button id="retry" type="button">Retry</button>'
    content.querySelector("#retry")?.addEventListener("click", () => void load())
  } finally {
    content.setAttribute("aria-busy", "false")
  }
}

addEventListener("hashchange", () => {
  renderRoute()
  content.focus({ preventScroll: true })
  scrollTo(0, 0)
})
void load()
