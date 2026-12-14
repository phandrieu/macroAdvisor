import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { Assistant } from "./Assistant.tsx"
import "../dashboard/dashboard.css"

/** Monte l'assistant dans `host` et renvoie la fonction de démontage. */
export function mountAssistant(host: HTMLElement): () => void {
  // Le chat est en position fixe juste sous l'en-tête, quelle que soit sa hauteur.
  const masthead = document.querySelector(".masthead")
  if (masthead) document.documentElement.style.setProperty("--masthead-bottom", `${masthead.getBoundingClientRect().bottom}px`)
  const root = createRoot(host)
  root.render(<StrictMode><Assistant /></StrictMode>)
  return () => root.unmount()
}
