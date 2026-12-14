// Onglet « Assistant » : chat OpenUI branché sur /api/chat (server/chat.ts), derrière la même connexion que le dashboard.
// Chargé à la demande depuis main.ts : React et OpenUI ne pèsent que sur cet onglet.

import { useMemo } from "react"
import { AgentInterface, agUIAdapter, fetchLLM, openAIMessageFormat } from "@openuidev/react-ui"
import { openuiChatLibrary } from "@openuidev/react-ui/genui-lib"
import "@openuidev/react-ui/components.css"
import { useAuth } from "../dashboard/api.ts"
import { AuthGate } from "../dashboard/Auth.tsx"

const starters = [
  { displayText: "What is in the database?", prompt: "Give me an overview of the database: series, sources and open questions." },
  { displayText: "US CPI as first published", prompt: "Show US CPI (seasonally adjusted) as first published for the last 12 months, with publication dates." },
  { displayText: "NFP revisions", prompt: "How was the latest US payrolls figure revised between its releases?" },
  { displayText: "BTP–Bund spread", prompt: "Plot the Italy–Germany 10-year spread over the last year and flag any data warnings." },
]

function Chat() {
  const expired = useAuth((s) => s.expired)
  // Le cookie de session part tout seul (même origine) ; un 401 ramène au formulaire de connexion.
  const llm = useMemo(
    () => fetchLLM({
      url: "api/chat",
      streamAdapter: agUIAdapter(),
      messageFormat: openAIMessageFormat,
      fetch: async (input, init) => {
        const res = await fetch(input, init)
        if (res.status === 401) expired()
        return res
      },
    }),
    [expired],
  )
  return (
    <div className="assistant-chat">
      <AgentInterface llm={llm} componentLibrary={openuiChatLibrary} agentName="macroAdvisor" theme={{ mode: "dark" }} starters={starters} />
    </div>
  )
}

export function Assistant() {
  return <AuthGate><Chat /></AuthGate>
}
