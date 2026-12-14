// Point d'entrée du front : polices, styles de base, puis l'application React (connexion, Desk, Assistant).
// Les vues, le rail, le bandeau et la palette ⌘K sont dans frontend/app/.
import "@fontsource-variable/geist"
import "@fontsource-variable/geist-mono"
import "./style.css"
import { mountApp } from "./app/mount.tsx"

mountApp(document.getElementById("app")!)
