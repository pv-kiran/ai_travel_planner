# Travel Planner: Google ADK (TypeScript)

Phase 1 is a learning project with one conversational travel assistant.

Phase 2A adds fictional, static flight, hotel, and activity datasets under `src/data/`. These records are for development and learning only; they do not represent current travel prices, availability, or bookings.

Phase 2B adds deterministic TypeScript search functions over those local datasets. Searches are exact for route, city, category, and amenity names after trimming and ignoring letter case. They do not call the agent or an external service.

Phase 2C adds strict Zod schemas to validate search inputs at runtime. Phase 2D connects flight search to the assistant with a Google ADK FunctionTool. Phase 2E adds hotel and activity FunctionTools to the same agent. All three tools search fictional local records only.

Phase 2F documents user-confirmed ADK Dev UI experiments with the existing agent. These observations cover tool selection, result grounding, conversation context, and session isolation; no application code or custom observability/state system was added. See [the experiment record](docs/experiments.md) for the observations and their evidence limits.

Phase 3D adds a deterministic travel-requirements schema and merge service. It validates partial trip details, reports missing mandatory fields, and merges or clears optional preferences independently of ADK runtime state.

Phase 3E adds state-aware `update_travel_requirements` and read-only `get_travel_requirements` FunctionTools using ADK Context and session-scoped state. Phase 3F registers them with the production assistant and uses a dynamic instruction provider to expose a validated snapshot. Deterministic Runner tests exercise requirement updates and session persistence with a scripted model. Phase 3G records the user's high-level report of expected live Dev UI behavior.

Phase 3F Runner integration tests use ADK's `InMemorySessionService`; requirements persist across invocations in the same session while that service process is running. No database-backed persistence is configured. The deterministic Runner tests use a scripted model and do not verify Gemini tool selection or response quality.

Phase 3G records user-reported successful ADK Dev UI experiments for the state-aware assistant. The currently configured model is `gemini-3.5-flash-lite`; it was selected before those experiments after the user's previous model reached its daily quota. The experiment notes are user-reported rather than independently repeated or accompanied by detailed traces.

Phase 4D added three independently runnable specialist agents for fictional flights, hotels, and activities. At the end of that phase, the production root remained unchanged and specialists were not yet composed. Deterministic Runner tests used a scripted model and made no live Gemini requests.

Phase 4E turns the production `travel_assistant` into an intake agent. It keeps the two travel-requirements tools and delegates research through three ADK `AgentTool` wrappers. Each child is run in an ephemeral in-memory session; only the delegated request is sent as child conversation content. Non-internal parent state is copied into the child context, and eligible child state deltas can be merged back. Specialists are not given the root's conversation history or dynamic instruction snapshot automatically. No live model behavior was tested.

Phase 4F records eight user-reported ADK Dev UI experiments for specialist delegation, state-aware and independent searches, clarification, grounding, unnecessary delegation, and observability. The user reported all eight as passing; no exact traces, arguments, transcripts, timing, model-call counts, or evidence of concurrent AgentTool execution were supplied. The deterministic test suite remains separate from these live observations. Phase 4 is complete; graph-based orchestration was implemented in Phase 5.

Phase 5B adds a standalone deterministic ADK `Workflow`: it validates JSON-encoded complete trip requirements, prepares flight, hotel, and activity search inputs, and returns a validated structured result. It runs through ADK `Runner` with in-memory session infrastructure and uses no LLM, search service, specialist, or session-state writes. It is not registered with the production agent. The workflow requires the input message to contain JSON text for a complete requirements object.

```powershell
npm test
npm run typecheck
```

The workflow's deterministic Runner tests are included in `npm test`; they do not make Gemini requests.

Phase 5C adds a separate structured research execution path. It runs one existing domain specialist and its search FunctionTool through ADK Runner, captures the tool response, validates the model's selected record IDs, and constructs the result from complete authoritative mock records. The conversational AgentTool path is unchanged. The owner later reported live flight, hotel, and activity research as part of the Phase 5D and Phase 5H experiments; see the evidence limits in `docs/experiments.md`.

After configuring a valid key in `.env`, the opt-in flight compatibility experiment can be run with:

```powershell
npm run experiment:flight-structured
```

It builds the project, reads `.env` without printing credentials, searches the fictional Kochi-to-Goa direct-flight dataset, and prints the structured result. The project owner reported three direct flight records from the live run. Automated tests use scripted models and make no Gemini requests. See [experiment evidence and limits](docs/experiments.md#live-flight-structured-output-compatibility--user-reported-pass).

Phase 5D introduced the ADK graph that prepares requirements, fans out to three structured research services, joins outcomes, and returns a validated aggregate. Phase 5G invokes this existing graph for complete planning. The project owner reports a successful live research run with Kochi-to-Goa results; this does not establish remote Gemini concurrency or performance improvements. The experiment may make multiple Gemini requests and encounter rate limits. Research completion does not mean a trip fits its budget. See [Phase 5D experiment evidence](docs/experiments.md#user-reported-live-experiment-result).

At the end of Phase 5D, the suite passed **147 tests**; Phase 5E brought it to **164**, Phase 5F to **180**, Phase 5G to **205**, and Phase 5H diagnostics to **213**. Graph tests establish local ADK overlap and join synchronization with controlled branch gates; remote Gemini concurrency and performance have not been verified.

Phase 5E added a pure budget calculator. It resolves selected IDs only from the current validated research result, then calculates whole-rupee INR expenses using application rules. Phase 5F uses it for itinerary validation and Phase 5G exposes that path through complete planning. The two-person room assumption and excluded expenses mean its result is a subtotal, not a guaranteed complete trip cost.

```powershell
npm run experiment:budget-calculation
```

This local demo needs no API key. For the documented Kochi–Goa selection it calculates ₹12,000 in modelled expenses, leaving ₹13,000 from the ₹25,000 budget. See [Phase 5E notes](docs/steps.md#phase-5e-deterministic-budget-calculator) and [validation experiments](docs/experiments.md#phase-5e-deterministic-budget-calculator).

Phase 5F introduced the Itinerary Agent path, which checks research readiness, supplies validated requirements and available records, asks for record IDs, validates them, and uses the deterministic budget calculator. Phase 5G now invokes that existing service from the complete planning path. Automated tests use scripted models; the project owner reports one successful live Phase 5F experiment, which does not establish consistent selection quality or general live compatibility.

After configuring `.env`, the opt-in live experiment can be run with `npm run experiment:itinerary-planning`. It reuses local fictional research records and invokes only the Itinerary Agent. It may make a Gemini request; do not run it as part of the automated suite.

The Phase 5F baseline was 180 tests. Phase 5G added 25 tests, Phase 5H added eight diagnostic tests, and Phase 6D added eighteen cancellation tests, for **288 current automated tests**. Scripted tests verify local Runner wiring, graph composition, strict result handling, state isolation, diagnostics, sibling isolation under timeout, cancellation cleanup, and cooperative cancellation; they do not establish live Gemini routing or remote cancellation behavior.

## Requirements

- Node.js 24.13 or newer
- npm 11.8 or newer
- A Google AI Studio API key

This project follows the official TypeScript quickstart requirements: Node.js 24.13 or newer and npm 11.8 or newer. Phase 1 was verified with Node.js 24.13.0 and npm 11.8.0. The official repository README lists a lower Node minimum (20.19), but the quickstart requirement is the project target.

## Setup

```powershell
npm install
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Put your Google AI Studio key in `.env` as `GOOGLE_GENAI_API_KEY`. Keep `.env` private; it is ignored by Git.

## Run

```powershell
npm run typecheck
npm test
npm run dev
```

`npm test` builds the TypeScript modules into ignored `dist/` output and runs the tests with Node.js's built-in test runner, including ADK FunctionTool tests that do not call Gemini.

Open `http://localhost:8000`, choose `travel_assistant`, and ask for flights, hotels, activities, or a combination, such as “Find flights from Kochi to Goa and hotels under ₹3,000 per night.” Results come from fictional local data, not live inventory. In the UI, inspect the session event history for selected tools, arguments, tool responses, and final answers. For terminal chat, run `npm run chat`.

For source control, `.adk/` is ignored because the Dev UI stores local session data there.

## Learning notes

See [concepts](docs/concepts.md), [glossary](docs/glossary.md), [steps](docs/steps.md), [architecture](docs/architecture.md), [experiments](docs/experiments.md), and [interview questions](docs/interview-questions.md).

### Complete planning (Phase 5G)

The Travel Intake Agent exposes `plan_trip`. After an explicit complete-planning request, it reads validated requirements from the current session, runs the existing research workflow, asks the Itinerary Agent to select available record IDs, and uses the deterministic calculator. The structured result includes selected authoritative records and distinguishes success, over budget, insufficient research, incomplete requirements, and errors. Planning data is execution-specific and is not saved in session state. Deterministic automated coverage is complete; all ten Phase 5H live scenarios are owner-reported passes.

### Phase 5H research diagnostics

The project owner initially reported hotel `MODEL_EXECUTION_FAILED` outcomes in two planning experiments. The later diagnostic runs and remaining checklist scenarios were reported as passing, for ten owner-reported live passes overall. The original failure could not be reproduced, so its cause remains unknown; transient failure is a hypothesis and rate limiting is unconfirmed. No live failure diagnostics have been captured. Opt-in, sanitized diagnostic summaries are available by setting `$env:TRAVEL_RESEARCH_DEBUG = 'true'`; details and hotel experiment commands are in [docs/experiments.md](docs/experiments.md#isolated-hotel-agent-diagnostics). No model, schema, concurrency, or search behavior changes were required. Phase 5 is complete; Phase 6 — Production Reliability is next.

### Phase 6B error classification

Structured research now has an internal, strict `ClassifiedError` contract for validation, provider, network, structured-output, tool, internal, and unknown failures. It records a conservative retryability label (`retryable`, `non_retryable`, or `conditional`) for future policy use; it does not retry. A per-execution ADK plugin observes original model/tool exceptions and returns `undefined`, preserving ADK's normal error handling. Safe classification fields can be included in existing local diagnostics. Public research result shapes and error codes remain unchanged. Unknown errors default to non-retryable; a generic HTTP 429 is conditional, and `RESOURCE_EXHAUSTED` alone is ambiguous. The historical Hotel Agent cause remains unknown. See [docs/steps.md](docs/steps.md) and [docs/concepts.md](docs/concepts.md).

### Phase 6C research retries

The research graph now retries each flight, hotel, or activity structured execution independently when Phase 6B returns a validated `retryable` classification. Defaults are three total attempts, 1,000 ms initial backoff, multiplier 2, 10,000 ms cap, and full jitter. Conditional failures such as generic HTTP 429 are not retried. Every attempt uses a fresh specialist Runner and session. Public research outcomes remain unchanged; internal wrappers expose retry metadata for observability. The feature does not configure SDK HTTP retries, add an overall deadline, or retry `runner.close()` failures. See [docs/concepts.md](docs/concepts.md) and [docs/steps.md](docs/steps.md).

### Phase 6D cooperative timeouts

Research branches now have a 45,000 ms deadline shared across attempts and backoff, and each attempt has a 20,000 ms timeout capped by remaining branch time. These are initial project settings, not measured production recommendations. AbortSignals flow from `plan_trip` through the nested workflow and research Runner. A timeout requests local cancellation, awaits settlement and cleanup, maps to the existing `MODEL_EXECUTION_FAILED` research result, and is not retried. Parent cancellation remains distinct. These are cooperative limits: non-cooperative local work and cleanup may run beyond the deadline. Local HTTP abort does not prove remote Gemini execution or billing stopped. No live cancellation requests were made. See [docs/concepts.md](docs/concepts.md) and [docs/steps.md](docs/steps.md).

## Official references

- [ADK TypeScript quickstart](https://google.github.io/adk-docs/get-started/typescript/)
- [ADK state guide](https://github.com/google/adk-docs/blob/main/docs/sessions/state.md)
- [ADK context and instruction provider guide](https://github.com/google/adk-docs/blob/main/docs/context/index.md)
- [ADK TypeScript Runner API](https://github.com/google/adk-docs/blob/main/docs/api-reference/typescript/classes/Runner.html)
- [ADK TypeScript `LlmAgent` API](https://github.com/google/adk-docs/blob/main/docs/api-reference/typescript/classes/LlmAgent.html)
- [ADK TypeScript FunctionTool implementation](https://github.com/google/adk-js/blob/main/core/src/tools/function_tool.ts)
- [ADK TypeScript instruction request processor](https://github.com/google/adk-js/blob/main/core/src/agents/processors/instructions_llm_request_processor.ts)
- [Google ADK for TypeScript repository](https://github.com/google/adk-js)
- [ADK sessions](https://google.github.io/adk-docs/sessions/)
- [ADK event loop](https://google.github.io/adk-docs/runtime/event-loop/)
- [ADK multi-tool agent tutorial](https://adk.dev/tutorials/multi-tool-agent/)
- [ADK TypeScript function-call execution source](https://github.com/google/adk-js/blob/main/core/src/agents/functions.ts)
