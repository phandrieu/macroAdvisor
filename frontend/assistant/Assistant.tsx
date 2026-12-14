// Vue « Assistant » : chat OpenUI branché sur /api/chat (server/chat.ts), dans la coque de l'application
// (rail, bandeau, connexion : frontend/app/). Chargée à la demande : OpenUI ne pèse que sur cette vue.
// Les conversations sont les fils du compte (server/threads.ts, adaptateur assistantStorage) : les mêmes que dans
// l'historique du volet agent, retrouvés d'un navigateur à l'autre.

import { useMemo } from "react"
import { AgentInterface, agUIAdapter, fetchLLM, openAIMessageFormat } from "@openuidev/react-ui"
import { openuiChatLibrary } from "@openuidev/react-ui/genui-lib"
import "@openuidev/react-ui/components.css"
import { assistantStorage } from "../agent/api.ts"
import { useAuth } from "../dashboard/api.ts"
import { deskTheme } from "../dashboard/openuiTheme.ts"

const starters = [
  { displayText: "What is in the database?", prompt: "Give me an overview of the database: series, sources and open questions." },
  { displayText: "US CPI as first published", prompt: "Show US CPI (seasonally adjusted) as first published for the last 12 months, with publication dates." },
  { displayText: "NFP revisions", prompt: "How was the latest US payrolls figure revised between its releases?" },
  { displayText: "BTP–Bund spread", prompt: "Plot the Italy–Germany 10-year spread over the last year and flag any data warnings." },
]

export function Assistant() {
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
      <AgentInterface
        llm={llm}
        storage={{ thread: assistantStorage }}
        componentLibrary={openuiChatLibrary}
        agentName="macroAdvisor"
        theme={{ mode: "dark", darkTheme: deskTheme }}
        starters={starters}
      />
    </div>
  )
}
