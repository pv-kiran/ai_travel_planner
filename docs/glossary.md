# Glossary

- **ADK** — Google Agent Development Kit, a toolkit for defining and running agents.
- **Agent** — Model plus instructions and optional capabilities.
- **LLM** — Large language model; the text generating model used by this agent.
- **Gemini** — Google's family of generative models. This phase uses `gemini-flash-latest`.
- **Runner** — ADK component that coordinates an agent invocation and its events.
- **Session** — One conversation record, including its events and state.
- **Event** — A recorded message or other update emitted during a run.
- **Dev UI** — Local development web interface for chatting with and inspecting an agent.
- **ES module (ESM)** — JavaScript module format enabled here with `"type": "module"`.
- **Zod** — TypeScript schema library supported by ADK for describing and validating structured data. It is installed for compatibility with ADK tool schemas; no tools are used in Phase 1.
- **API key** — Secret credential used to authenticate requests to the Gemini API.
- **Mock data** — Fictional sample information used during development; it is not live travel inventory.
- **Data model** — A TypeScript definition of the fields and types an item contains, such as `Flight`.
- **Static dataset** — A fixed, source-controlled collection of records, such as `mockHotels`.
- **Test fixture** — Reusable sample data for checking code behavior.
