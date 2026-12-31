import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import App from "./App.tsx"
import { CfsmGate } from "@/cfsm/Gate"
import { IS_CFSM } from "@/platform"
import "./index.css"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {IS_CFSM ? (
      <CfsmGate>
        <App />
      </CfsmGate>
    ) : (
      <App />
    )}
  </StrictMode>,
)
