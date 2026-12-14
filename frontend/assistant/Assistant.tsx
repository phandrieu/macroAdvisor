// Onglet « Assistant » : formulaire de connexion, puis chat OpenUI branché sur /api/chat (server/chat.ts).
// Chargé à la demande depuis main.ts : React et OpenUI ne pèsent que sur cet onglet.

import { useMemo, useState, type FormEvent } from "react"
import { AgentInterface, agUIAdapter, fetchLLM, openAIMessageFormat } from "@openuidev/react-ui"
import { openuiChatLibrary } from "@openuidev/react-ui/genui-lib"
import "@openuidev/react-ui/components.css"

const STORAGE_KEY = "macroadvisor.chat.auth"

const starters = [
  { displayText: "What is in the database?", prompt: "Give me an overview of the database: series, sources and open questions." },
  { displayText: "US CPI as first published", prompt: "Show US CPI (seasonally adjusted) as first published for the last 12 months, with publication dates." },
  { displayText: "NFP revisions", prompt: "How was the latest US payrolls figure revised between its releases?" },
  { displayText: "BTP–Bund spread", prompt: "Plot the Italy–Germany 10-year spread over the last year and flag any data warnings." },
]

async function checkSession(token: string): Promise<"ok" | "denied" | "down"> {
  try {
    const res = await fetch("api/chat/session", { headers: { Authorization: token } })
    if (res.ok) return "ok"
    return res.status === 401 ? "denied" : "down"
  } catch {
    return "down"
  }
}

function Login({ onReady }: { onReady: (token: string) => void }) {
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const token = `Basic ${btoa(unescape(encodeURIComponent(`${form.get("user")}:${form.get("password")}`)))}`
    setBusy(true)
    const status = await checkSession(token)
    setBusy(false)
    if (status === "ok") {
      sessionStorage.setItem(STORAGE_KEY, token)
      onReady(token)
    } else setError(status === "denied" ? "Wrong user name or password." : "The assistant is unavailable right now.")
  }

  return (
    <form className="assistant-login" onSubmit={submit}>
      <h1>Assistant</h1>
      <p>Ask Claude about the series stored in the database. Access is restricted to the team.</p>
      <label>User<input name="user" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? "Checking…" : "Sign in"}</button>
    </form>
  )
}

function Chat({ token, onSignOut }: { token: string; onSignOut: () => void }) {
  const llm = useMemo(
    () => fetchLLM({
      url: "api/chat",
      streamAdapter: agUIAdapter(),
      messageFormat: openAIMessageFormat,
      headers: { Authorization: token },
      fetch: async (input, init) => {
        const res = await fetch(input, init)
        if (res.status === 401) onSignOut()
        return res
      },
    }),
    [token, onSignOut],
  )
  return (
    <div className="assistant-chat">
      <AgentInterface llm={llm} componentLibrary={openuiChatLibrary} agentName="macroAdvisor" theme={{ mode: "dark" }} starters={starters} />
    </div>
  )
}

export function Assistant() {
  const [token, setToken] = useState(() => sessionStorage.getItem(STORAGE_KEY) ?? "")
  const signOut = useMemo(() => () => {
    sessionStorage.removeItem(STORAGE_KEY)
    setToken("")
  }, [])
  return token ? <Chat token={token} onSignOut={signOut} /> : <Login onReady={setToken} />
}
