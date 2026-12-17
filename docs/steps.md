# Phase 1 implementation steps

## Phase 5G — Complete workflow integration

### What we implemented

The Travel Intake Agent now has `plan_trip` alongside its existing requirements tools and three research AgentTools. Complete planning composes the existing parallel research graph, standalone itinerary planning service, and budget calculator. The response includes selected full records and a strict result status.

### Why

Users can request a complete plan conversationally while standalone searches and requirements updates remain separate. Reusing the existing validated components avoids duplicating research and financial logic.

### How it works

The FunctionTool accepts a strict empty object and reads `travelRequirements` through injected ADK Context. Missing state returns all missing fields; malformed or incomplete state does not trigger research or itinerary model calls. Complete state is parsed into an independent snapshot. A fresh in-memory `Runner` executes the existing research `Workflow` once; the orchestration service reads and validates the aggregate event output. The existing Phase 5F itinerary service checks research readiness, invokes its isolated Itinerary Agent when appropriate, validates selected IDs, and calls the existing calculator. Finally, IDs are resolved against that same research result. Planning outputs are not written to conversational session state.

```mermaid
flowchart LR
  S[Session requirements] -->|read and validate| P[plan_trip]
  P -->|incomplete| M[Missing fields]
  P -->|snapshot| R[Research graph once]
  R --> I[Itinerary planner]
  I --> B[Existing calculator]
  R --> E[Enrich IDs from current records]
  B --> E
  E --> O[Validated status and structured result]
```

The root instructions route explicit complete-planning intent after successful requirement updates. This routing is model-driven. Standalone searches and requirements updates do not automatically start planning. The deterministic tool guard checks readiness. A running plan retains its original snapshot if session requirements change; the next call reads updated state.

### Implementation files

- `src/tools/plan-trip.tool.ts` — empty parameters, injected Context, readiness guard, safe outcomes.
- `src/services/travel-planning.ts` — snapshot, isolated workflow Runner/session, result extraction and validation, existing planner call.
- `src/schemas/travel-plan.schema.ts` and `src/types/travel-plan.ts` — result contract and record enrichment.
- `src/agents/travel-intake.agent.ts` and `src/instructions/travel-assistant.ts` — six-tool registration and routing guidance.
- `tests/travel-planning.test.mjs` — composition, failure, enrichment, and isolation.
- `tests/plan-trip-tool.test.mjs` — Context guard and root Runner routing.
- `tests/end-to-end-planning.test.mjs` — integrated Runner/tools/graph with scripted model responses.

### Validation and limitations

The end-to-end scripted test exercises the root Runner, planning tool, existing graph Runner, three structured research agents and search FunctionTools, aggregator, itinerary agent, calculator, and enrichment without live Gemini calls. Installed ADK `Workflow` is experimental. We use a fresh `Runner` for the existing workflow rather than assuming an unsupported in-context nested workflow API. Malformed instruction-provider state is shown to the root only as a safe invalid marker so the planning tool can return its authoritative validation outcome.

At Phase 5G implementation time, live Dev UI checks were pending. Phase 5H later records ten owner-reported passes. Scripted tests still cannot prove live intent routing, clarification quality, or accurate natural-language reporting. No retries, automatic replanning, persistent planning results, or real-world cost guarantees are implemented.

**Phase 5G validation:** `npm test` passed **205 tests** (180 baseline plus 25 new tests), `npm run typecheck` passed, and `git diff --check` passed. Tests use scripted model responses and make no Gemini requests.

## Phase 5H — Structured research failure diagnostics

The project owner initially reported partial outcomes for the first two live planning experiments: both returned `insufficient_research` with the hotel branch classified as `MODEL_EXECUTION_FAILED`, with and without optional hotel filters. The shared structured research service now supports opt-in terminal diagnostics, controlled by `TRAVEL_RESEARCH_DEBUG=true`; it records domain, invocation/correlation ID, stage, available exception/provider metadata, safe message category, and observed search/tool/structured-output booleans. Raw exception bodies and request/result content are never emitted. Public result schemas and error messages remain unchanged.

`src/experiments/hotel-structured-output.ts` runs a single isolated hotel search using either the required-city-only scenario or a 3,000 INR nightly cap. It directly calls the existing `runHotelResearch`; it does not call the root, flight/activity searches, or itinerary planner. Compare its safe diagnostics with `npm run experiment:parallel-research` to investigate isolation versus concurrent graph behavior. These commands are opt-in live API calls; they were not executed during this implementation.

`tests/structured-research-diagnostics.test.mjs` uses scripted models and a controlled Runner exception to verify disabled-by-default behavior, event/catch/output diagnostics, Hotel error classification, field omission when unavailable, sensitive-text exclusion, best-effort logging, unchanged public errors, and unchanged successful results. The project owner reports all ten Phase 5H live scenarios passed: complete planning, multi-turn planning, standalone flight search, requirements update, planning with saved requirements, over-budget handling, unsupported destination, one-day planning, a general question, and session isolation. This is owner-reported evidence; Codex did not execute the live experiments, and no detailed traces, exact arguments, responses, latency, token usage, or call counts were supplied. The first two experiments had earlier partial failures and later passed on retest. The original Hotel Agent failure could not be reproduced, so the cause remains unknown; transient failure is a hypothesis and rate limiting is unconfirmed. Live failure diagnostics have not been exercised because no failure recurred. No model, schema, concurrency, or search behavior changes were required. Phase 5H is complete; Phase 6 — Production Reliability is next.

**Phase 5H validation:** `npm test` passes **213 tests** (205 baseline plus eight diagnostic tests), `npm run typecheck` passes, and `git diff --check` passes. Tests are deterministic and make no live Gemini requests. The ten live outcomes above are separately reported by the project owner.

1. **Initialized TypeScript and ESM** — `package.json` marks the project as an ES module and defines typecheck and ADK commands. `tsconfig.json` enables strict type checking.
2. **Added ADK dependencies** — `@google/adk` provides the agent API. `@google/adk-devtools` provides the CLI and Dev UI. Zod v4 is compatible with this ADK release and is present for future schema use, but no tool uses it yet.
3. **Kept credentials out of code** — `.env.example` documents `GOOGLE_GENAI_API_KEY`; `.gitignore` excludes `.env`.
4. **Defined the first agent** — `agent.ts` exports `rootAgent`, a `LlmAgent` with a supported Gemini model and travel conversation instructions.
5. **Added project learning notes** — `docs/` explains only the agent, model, sessions, events, Runner, and setup covered in Phase 1.

## Phase 1 verification

- The user verified the first Gemini response: the agent introduced itself as a travel assistant and acknowledged its limitations.
- In this review, `npm run typecheck` passed and `npm ls --depth=0` reported a consistent installed dependency tree.
- Resolved top-level versions: ADK and DevTools 2.6.0, Zod 4.6.7, TypeScript 5.9.3, and Node types 22.20.8.
- The user verified the ADK Dev UI works. In this review, port 8000 was occupied; the CLI started on port 8001, but a separate process could not reach its HTTP endpoint in this environment.
- The initial setup environment had Node.js 23.9/npm 10.9 and npm cache-only access. The user reports moving to Node.js 24.13/npm 11.8 and successfully installing dependencies.

## Files and purpose

- `agent.ts` defines the single `LlmAgent` and exports `rootAgent` for ADK discovery.
- `package.json` and `package-lock.json` define and lock dependencies and provide `dev`, `chat`, and `typecheck` scripts.
- `tsconfig.json` configures strict TypeScript checking with Node ESM resolution.
- `.env.example` documents the API key variable; `.gitignore` excludes `.env`, `node_modules/`, and local `.adk/` session data.
- `README.md` explains requirements, setup, and running the UI or terminal chat.
- `AGENTS.md` records learning/project constraints and Git workflow instructions.

The official TypeScript quickstart uses `agent.ts` with an exported `rootAgent`; the DevTools CLI discovers that agent from the project directory. Its standard web command is `adk web`. This project invokes the same local CLI with `adk web agent.ts` so the entry file is explicit.

The official TypeScript quickstart currently requests Node.js 24.13+ and npm 11.8+. The repository README states a lower Node minimum of 20.19, so this project follows the stricter quickstart requirement. The official `google/adk-js` release page lists v2.6.0 as the current stable release checked for this phase. The repository documents Zod v3 and v4 support and currently declares Zod `^4.6.7`.

The TypeScript agent API used here is `new LlmAgent({ name, description, model, instruction })`. At runtime, ADK's Runner accepts user messages and yields Events; Session services keep conversation state and event history. We do not construct a Runner directly in Phase 1 because the DevTools CLI does that.

## Phase 2A — Mock travel datasets

We added three typed static datasets so later phases can work with predictable travel-shaped examples without network requests, API credentials, or changing live inventory. All records are clearly fictional and prices are INR numbers: flight fares are one-way per person, hotel amounts are nightly room rates, and activity costs are per person.

- `src/types/travel.ts` defines `TravelCity`, `Flight`, `Hotel`, and `Activity`. The city union keeps spellings consistent across records.
- `src/data/flights.ts` exports 15 mock flights from Kochi to Goa, Delhi, and Bengaluru, including direct and one-stop journeys.
- `src/data/hotels.ts` exports 12 mock hotels with varied nightly rates, ratings, and amenities.
- `src/data/activities.ts` exports 15 mock activities with different categories, durations, and free or paid prices.
- `tsconfig.json` now includes `src/**/*.ts`, so TypeScript checks the data models and datasets as well as the agent.
- Typechecking passed. A one-off Node validation checked required counts, unique IDs per dataset, non-negative prices, valid hotel ratings, positive durations, integer non-negative flight stops, 24-hour times, and consistent destinations. No testing framework was added.

The arrays can later be reused as test fixtures. No search behavior consumes them in Phase 2A.

## Phase 2B — Deterministic search functions

We added synchronous pure functions that filter the Phase 2A arrays. This lets us exercise travel search behavior without involving the LLM, ADK, network calls, or changing datasets.

- `src/types/search.ts` defines strongly typed inputs with required route or city fields and optional filters.
- `src/services/flight-search.ts` filters by exact route, maximum fare, and maximum stops.
- `src/services/hotel-search.ts` filters by city, nightly price, minimum rating, and requires every requested amenity to match.
- `src/services/activity-search.ts` filters by city, per-person price, category, and maximum duration.
- All searches trim and case-fold user text, recognize zero-valued filters, use inclusive numeric limits, return an empty array for no matches, and sort by price with ID as a deterministic tie-breaker.
- `tests/search.test.mjs` uses Node's built-in `node:test` and `assert` modules. `npm test` compiles TypeScript into ignored `dist/` output before running the tests.
- `tsconfig.build.json` provides the small emitting build used by tests; the normal `npm run typecheck` remains no-emit.

The functions do not modify the source arrays. Runtime validation of untrusted inputs is deferred to Phase 2C.

## Phase 2C — Zod search input schemas

We added runtime schemas so future callers can reject malformed search arguments before calling the deterministic functions. The services still depend only on the inferred TypeScript input types, not on Zod at runtime.

- `src/schemas/flight-search.schema.ts` validates required route strings, optional non-negative prices, and integer non-negative stops.
- `src/schemas/hotel-search.schema.ts` validates city, optional nightly price, 0–5 rating, and arrays of non-empty amenities.
- `src/schemas/activity-search.schema.ts` validates city, optional price/category, and a positive maximum duration.
- Each object is strict, trims its text, and uses no numeric coercion or defaults.
- `src/types/search.ts` derives the existing `FlightSearchInput`, `HotelSearchInput`, and `ActivitySearchInput` names from the schemas with `z.infer`. The services retain their existing function contracts and do not import runtime schemas.
- `tests/schemas.test.mjs` covers schema constraints and demonstrates validated outputs being accepted by search functions. A test-local boundary confirms invalid input is not sent to search.
- `npm test` passed all 26 tests, including the existing 10 deterministic search tests; `npm run typecheck` passed.

At the end of Phase 2C, the schemas were ready for callers but had not yet been connected to the agent.

## Phase 2D - Flight search FunctionTool

We connected the existing deterministic flight search to the assistant so it can answer flight-record questions using local fictional data. The tool is a small ADK adapter; the search service remains independent of ADK.

- `src/tools/flight-search.tool.ts` defines `search_flights` with its model-facing description and a structured `{ source, count, flights }` response.
- `src/schemas/flight-search.schema.ts` remains the single source for validation and input descriptions. The installed ADK 2.6.0 `FunctionTool` accepts Zod v4 object schemas, converts them to a model-facing declaration, and calls `.parse()` before its callback. A strict schema rejects unknown keys at runtime.
- At Phase 2D, `agent.ts` registered only the flight tool and instructed the assistant to ask for missing route details, report returned fictional records only, and not promise live availability or booking.
- `tests/flight-search-tool.test.mjs` calls the public `runAsync({ args })` API directly, without Gemini, to cover tool responses, filters, empty results, and rejected invalid arguments.
- In the Dev UI, inspect the session events for the model's tool call and arguments, the `search_flights` response, and the final model answer.

The typical tool lifecycle uses a model call to choose a tool and generate arguments, a tool execution step, and a second model call to explain the result. General conversation can finish without a tool call.

## Phase 2E - Hotel and activity FunctionTools

We added hotel and activity search to the same assistant as flight search. This lets the model choose from three focused tools and request more than one type of record when the user asks for a combined plan, without adding custom orchestration or trip-total calculations.

- `src/tools/hotel-search.tool.ts` wraps `searchHotels` and `hotelSearchSchema`. It returns `{ source, count, hotels }` and describes nightly INR room rates.
- `src/tools/activity-search.tool.ts` wraps `searchActivities` and `activitySearchSchema`. It returns `{ source, count, activities }` and describes INR per person, duration in hours, and zero-price free activities.
- `src/schemas/hotel-search.schema.ts` and `src/schemas/activity-search.schema.ts` now include field descriptions for the model. Their constraints and inferred input types are unchanged.
- `maxDurationHours` uses a positive-value Zod refinement instead of `.positive()` because the installed ADK conversion emitted Gemini's unsupported `exclusiveMinimum` from `.positive()`. Runtime still rejects zero, negative, and non-number values while accepting positive decimals and omission.
- `agent.ts` registers `search_flights`, `search_hotels`, and `search_activities` on the existing `rootAgent`. Instructions cover clarification, mock-data grounding, combined results, and budget ambiguity.
- `tests/multiple-tools.test.mjs` invokes the actual ADK tool `runAsync` boundary with local arguments. It tests result contracts, filters, empty results, and rejected invalid arguments without Gemini calls. Existing flight tests assert all three tools are registered and retain flight behavior checks.
- `docs/architecture.md` explains that installed ADK 2.6.0 dispatches multiple calls from one model response together and merges their responses. Calls in later model rounds can be sequential. Registration alone does not guarantee selection or parallel execution.
- `npm test` passed all 44 tests, `npm run typecheck` passed, and `git diff --check` passed. The user confirmed all 11 Phase 2E Dev UI scenarios passed, including a successful retest of the combined flight/hotel scenario after the schema compatibility fix. Exact tool arguments, event traces, call order, timings, and parallel execution evidence were not recorded; Phase 2F can inspect those traces.

The 11 Dev UI scenarios and expected tool choices/arguments are recorded in `docs/experiments.md` as user-confirmed passed. Exact event traces and parallel-call evidence were not supplied; Phase 2F can inspect those details.

## Phase 2F - Agent experiments and documentation

We manually exercised the existing single agent and its three search tools through ADK Dev UI. This documentation-only phase adds no application behavior. Its purpose was to learn how tool calls, conversation context, session boundaries, and answer grounding appear in practice.

- The user inspected a single-tool trace and confirmed that the selected tool, route, and optional filters were correct, a function response arrived, and the final answer matched the records.
- A combined request selected all three tools with independent arguments, and the final answer combined their results. This confirms multiple-tool selection and aggregation. Exact model response grouping and timestamps were not recorded, so parallel execution is not confirmed.
- Latency information, model call counts, and execution stages were inspected, but exact values and the slowest stage were not recorded. No timing or performance conclusion is drawn.
- Within a conversation, later hotel and activity requests reused Goa and applied their price filters. In a fresh session, the assistant asked for a destination rather than reusing Goa or searching early. These observations concern conversation history and session isolation, not custom state management.
- In an adversarial London hotel prompt asking for invented fallback records, the tool found no records and the assistant did not present fabricated alternatives as search results. The exact final wording was not captured.

The experiment procedure was to run the prompts in ADK Dev UI, inspect available session events and execution information, and compare tool arguments, tool responses, and final answers. Results are user-confirmed in `docs/experiments.md`; no unrecorded response text, trace details, concurrency outcome, or timing was reconstructed.

### Relevant files

- `agent.ts` and the three `src/tools/*-search.tool.ts` files — existing agent and adapters observed; unchanged in Phase 2F.
- `docs/experiments.md` — six user-confirmed outcomes and evidence limits.
- `docs/concepts.md` and `docs/glossary.md` — concise definitions for tracing, observability, grounding, accuracy, context, and testing.
- `docs/architecture.md` — diagram of the Dev UI observation path and existing agent/tool lifecycle.
- `docs/interview-questions.md` — review questions about what the observations do and do not establish.

### Key lessons

Runtime schema validation checks allowed argument shapes and values; it cannot prove that the model chose the right city or filter. Argument accuracy is about the call matching the request. Response grounding is about the final answer matching the tool result. Multiple calls do not by themselves prove parallel execution, and conversational recall does not imply explicit application-managed state.

## Phase 3D - Travel requirements foundation

We implemented the deterministic foundation for collecting, validating, merging, and inspecting trip requirements. It does not use ADK Context, session state, an LLM, or FunctionTools. This provides small testable business logic before the later integration phase.

- `src/schemas/travel-requirements.schema.ts` defines strict preference, complete requirement, partial requirement, and update schemas. All numbers are finite; positive numeric rules use `.refine()` to keep the existing Gemini `exclusiveMinimum` compatibility strategy. The schemas trim text, accept unsupported city names, and reject a route whose endpoints match after trimming and case folding.
- `src/types/travel-requirements.ts` derives `TravelPreferences`, `TravelRequirements`, `PartialTravelRequirements`, `TravelPreferencesUpdate`, and `TravelRequirementsUpdate` from the Zod schemas with `z.infer`.
- `src/services/travel-requirements.ts` exports `mergeTravelRequirements`, `getMissingFields`, `isTravelRequirementsComplete`, and `getTravelRequirementsSummary`. These are deterministic functions with no external dependencies.
- `tests/travel-requirements.test.mjs` uses the existing Node test runner and covers schema validation, route rules, merge/clear behavior, immutability, completeness, and summary results.
- `docs/architecture.md` diagrams the validation/merge path and shows context, sessions, and state scopes as conceptual or future integration diagrams.

### Error and update contracts

The service uses Zod's standard parse behavior: invalid inputs throw `ZodError`. A merge validates existing state, the update, and the merged result before returning; therefore callers never receive a partially applied result. Omitted fields preserve current values, supplied values replace them, and a preference set to `null` is deleted. Arrays are replacement values. A preferences object with no keys is rejected even if a core field is also present, so updates have one consistent rule: every supplied nested preferences patch must contain at least one preference field.

`getMissingFields` validates its partial input and returns the five mandatory field names in fixed order. `isTravelRequirementsComplete` returns `false` for invalid or incomplete values. The summary returns a validated copy and derives missing fields and completeness instead of persisting duplicate state.

### Important findings and scope

- Destination validity is independent of dataset coverage: London passes requirements validation even though the mock search data has no London records.
- The full trip budget is total INR for all travellers; the preferences retain the distinct per-person or per-room meanings of the Phase 2 filters.
- Null clearing applies only to optional preferences. Null mandatory values and a null preferences object are invalid.
- The later ADK integration is planned to store one nested `travelRequirements` object in in-memory session state. No session service or state integration was added in Phase 3D.
- Phase 3A–3C material in `docs/concepts.md` explains context, sessions, and state scopes. Any ADK API names documented there were checked against the installed 2.6.0 declarations; the diagrams are explanatory, not claims of Phase 3D integration.
- No live Gemini or Dev UI experiment was performed for Phase 3D. Automated results are recorded only after running the local validation commands.

## Phase 3E - ADK state-aware travel requirements tools

We added two FunctionTools that adapt the Phase 3D deterministic requirements service to ADK's session-scoped state. The production `agent.ts` remains unchanged and does not register these tools.

- `src/constants/travel-requirements.ts` exports the shared, unprefixed state key `travelRequirements`.
- `src/tools/update-travel-requirements.tool.ts` uses `travelRequirementsUpdateSchema`; ADK validates `input` before `execute`. The callback reads state through `Context.state`, treats only an absent key as `{}`, calls `mergeTravelRequirements`, derives the summary, and writes one validated value through `Context.state.set`.
- `src/tools/get-travel-requirements.tool.ts` uses a strict empty Zod object schema and reads/validates/summarizes state without writing it.
- `src/schemas/travel-requirements.schema.ts` adds descriptions to update parameters, including null clearing and INR semantics. Constraints and inferred update types are unchanged.
- `tests/travel-requirements-tools.test.mjs` uses actual `FunctionTool`, `Context`, `InvocationContext`, `PluginManager`, `createEvent`, and `InMemorySessionService`. The tests execute tools directly, inspect state deltas, append events through the service, and read state back in later contexts. They do not execute a full Runner lifecycle or call Gemini.

### Verified ADK 2.6.0 behavior

The installed `ToolExecuteFunction` declaration is `(input, toolContext?: Context) => Promise<unknown> | unknown`. `FunctionTool.runAsync({ args, toolContext })` validates Zod object parameters with `.parse()` and passes the supplied Context as the second execute argument. Context is therefore runtime-injected, not a field in the model schema.

`Context.state.set(key, value)` updates the context state and its `eventActions.stateDelta`. ADK's event append path applies the delta through the session service. The tests verify that `travelRequirements` is the only update delta and that storage changes only after the test appends the event. The real service returns session copies; the tools do not mutate a retrieved session object.

Invalid model arguments are rejected by `FunctionTool` and surfaced as `Error in tool '<name>': ...`, with the Zod error as the cause. Errors from merge validation and malformed stored state are caught and converted to concise tool errors. Missing runtime Context also fails instead of reporting success. `get_travel_requirements` rejects malformed stored state and records no delta.

### Declaration compatibility and limits

The actual ADK-generated update declaration has optional core fields, an optional nested `preferences` object, and `nullable: true` for each clearable nested preference. Positive refinements emit no `exclusiveMinimum`; the empty getter declaration has `type: OBJECT` with no properties. Runtime tests still reject unknown top-level/nested fields, invalid types, and invalid values. The installed `@google/genai` `Schema` type includes `nullable`.

This verifies local ADK declaration conversion and its TypeScript shape, not acceptance by the live Gemini API. No live API call was made. Direct tests exercise real ADK tool/context/session classes and `appendEvent`, but do not verify a complete Runner-managed invocation.

The two operations are designed for safe state edits: all merge validation happens before `state.set`, and a repeated null clear is idempotent. This is not a transaction or concurrency-control mechanism; concurrent updates can still require coordination in a later phase.

The [official ADK state guide](https://github.com/google/adk-docs/blob/main/docs/sessions/state.md) and [TypeScript `FunctionTool` source](https://github.com/google/adk-js/blob/main/core/src/tools/function_tool.ts) were consulted alongside the installed 2.6.0 declarations and runtime. ADK documents `InMemorySessionService` for development/testing; it is in-process only and is not a multi-process persistence or concurrency solution.

## Phase 3F - State-aware travel assistant

### What and why

We registered the two Phase 3E requirements tools with the existing assistant and added a dynamic instruction provider. The agent can now use validated trip state across turns, ask for missing required fields, and distinguish complete trip planning from independent searches. Completion confirms readiness only; it does not launch research or create an itinerary.

### How it works

`src/instructions/travel-assistant.ts` exports the base travel instructions and `travelAssistantInstructionProvider(context)`. The provider reads only `travelRequirements` through `ReadonlyContext.state`, validates and summarizes it with `getTravelRequirementsSummary`, and formats a deterministic JSON block. An absent key becomes an empty summary; malformed stored values throw a clear error instead of being replaced. No unrelated state is exposed and the provider performs no writes.

ADK 2.6.0 declares `InstructionProvider` as `(context: ReadonlyContext) => string | Promise<string>`. Its installed `ReadonlyContext` exposes a read-only `state` getter. The `LlmAgent` request pipeline invokes the provider while preparing each model request. In the scripted Runner test, the request after `update_travel_requirements` contains the newly saved destination, demonstrating refresh between model rounds within one invocation.

One installed-SDK caveat: `ReadonlyContext.state` is declared as `Readonly<State>`, but the runtime getter creates a `State` wrapper over the session state, and the wrapper still exposes methods such as `set`. The provider therefore calls only `has` and `get`; a test with a real `ReadonlyContext` confirms it leaves session data unchanged. The API's read-only intent is not enforced by removing runtime mutators in this version.

`agent.ts` retains `travel_assistant` and its description, and registers exactly the five existing tool instances. The model was `gemini-flash-latest` when Phase 3F was implemented; before Phase 3G, the user changed the configured model to `gemini-3.5-flash-lite` after the previous model's daily quota was exhausted. The test assertion and current model references now match this user-selected configuration. The instructions define paths for general questions, independent search, explicit trip updates, preference changes, missing fields, invalid updates, explicit state retrieval, and complete requirements. A successful later tool result takes precedence over an earlier prompt snapshot. Dependent actions are performed in later model rounds, not in the same parallel call batch as an update.

### Implementation and test files

- `agent.ts` - registers flight, hotel, activity, update-requirements, and get-requirements tools; configures the dynamic provider without changing model identity.
- `src/instructions/travel-assistant.ts` - base behavior instructions and validated session snapshot formatter.
- `src/tools/update-travel-requirements.tool.ts` and `src/tools/get-travel-requirements.tool.ts` - existing managed-state adapters, unchanged in this phase.
- `tests/state-aware-agent.test.mjs` - provider tests, five-tool/declaration checks, and deterministic Runner lifecycle tests.
- `tests/flight-search-tool.test.mjs` - updates the previous exact-three-tools assertion to the new five-tool registration contract; flight search behavior tests remain intact.
- `docs/architecture.md` - dynamic instruction, intent routing, multi-turn collection, and Runner/state event diagrams.
- `docs/concepts.md`, `docs/glossary.md`, `docs/interview-questions.md`, `docs/experiments.md`, and `README.md` - learning notes and evidence boundaries.

The test-only `ScriptedLlm extends BaseLlm` supplies fixed function calls and text responses to a real ADK `Runner`, using the same production tools and instruction provider but overriding the model only in the test agent. Tests inspect model requests, tool-call/response events, state deltas, state after subsequent invocations, and separate user/session records. These are deterministic integration tests, not live-model behavioral tests.

### Important findings and limits

- Runner and session tests confirm updates persist through managed ADK events within the same in-memory session and remain isolated between sessions/users.
- Independent hotel search executes without changing trip requirements; an invalid merged route leaves the previous valid state intact.
- The state snapshot is JSON-formatted and labeled as user-provided data. This helps distinguish it from instructions but does not guarantee resistance to prompt injection.
- Scripted responses prove runtime execution and persistence, not that Gemini will detect intent, choose a tool, extract arguments, or follow the instruction policy.
- No live Gemini or Dev UI experiment was performed. Those behavioral experiments are reserved for Phase 3G. In-memory session values do not survive process restart.


## Phase 3G - Final review and live experiments

### What and why

We recorded the user's completed ADK Dev UI checks as a final behavioral review of Phase 3. This compares deterministic Runner integration checks with user-reported live behavior without treating scripted responses as evidence of Gemini decisions.

### User-reported observations and files

The user reported expected behavior for live tool declarations, multi-turn requirement collection, state updates and freshness, preference changes, independent searches, invalid updates, session isolation, completion, and grounding. These were high-level observations; no per-scenario prompts, arguments, exact responses, traces, or timings were supplied. The model was changed to `gemini-3.5-flash-lite` before the experiments after the previous model's daily quota was exhausted.

Relevant files: `agent.ts`, `tests/state-aware-agent.test.mjs`, `docs/experiments.md`, and the Phase 3 learning documentation. The current phase's experiments are recorded separately in `docs/experiments.md`.

### Validation and limitations

These were user-reported observations, not independently reproduced here. Scripted Runner tests establish integration and state behavior, not independent LLM decisions. `ReadonlyContext` runtime state still has mutator methods despite its read-only intent, and `InMemorySessionService` persists only in process memory.

## Phase 4A–4C - Multi-agent learning and architecture decisions

### What and why

We established the design vocabulary and boundaries before adding agent composition. Phase 4A covers single-agent versus multi-agent systems, specialization, separation of concerns, and the cost of coordination. Phase 4B covers communication, delegation, handoffs, Agent-as-Tool, routing, and context sharing. Phase 4C records responsibility boundaries, least privilege, state ownership, typed communication contracts, and the decision to use conversational Agent-as-Tool delegation with a later graph for complete research.

### How it works

These steps are learning and architecture decisions, not separate runtime features. A FunctionTool is a bounded code operation; an agent uses a model and instructions to choose and interpret operations. The intake agent owns the user conversation and trip requirements. Each specialist owns one search domain. The graph-based research workflow and structured agent-to-agent result contracts remain future work.

### Relevant files and validation

- `docs/concepts.md` - definitions and examples for agent specialization, delegation, routing, state ownership, and multi-agent tradeoffs.
- `docs/glossary.md` - concise terminology.
- `docs/architecture.md` - single-agent baseline and planned/current architecture diagrams.
- `docs/interview-questions.md` - review questions for the design choices.
- `docs/experiments.md` - distinguishes architecture decisions from tested behavior.

No separate code or tests were added for Phases 4A–4C. The architecture choice is reflected by the Phase 4D factories and Phase 4E AgentTool integration below; graph orchestration is still planned.

## Phase 4D - Specialized travel research agents

### What and why

We added one standalone `LlmAgent` factory for each travel search domain. Specialization gives every agent a focused role and only the matching search capability. This lets us validate each worker independently before connecting specialists to a coordinator in a later phase.

### How it works

Each factory creates a fresh `LlmAgent` configured with `gemini-3.5-flash-lite`, a focused instruction string, a unique description, and exactly one existing FunctionTool. A test-only `ScriptedLlm` is supplied to a clone of each configured specialist. A real ADK `Runner` emits the tool call and response events without a live model request.

Tests seed valid travel requirements in `InMemorySessionService`, run a specialist search, and confirm the saved object is unchanged and no requirements state delta is emitted. This verifies the tested search path did not update requirements; it does not claim the instruction text guarantees runtime context isolation.

### Implementation and test files

- `src/agents/specialist-model.ts` - shared specialist model identifier.
- `src/agents/flight.agent.ts`, `src/agents/hotel.agent.ts`, `src/agents/activity.agent.ts` - fresh standalone factories and exact tool allocation.
- `src/instructions/flight-agent.ts`, `src/instructions/hotel-agent.ts`, `src/instructions/activity-agent.ts` - domain instructions, clarification rules, price semantics, and mock-data limits.
- `tests/specialized-agents.test.mjs` - factory configuration, root-agent preservation, Runner events/results, zero filters, validation, and state preservation.
- `agent.ts` - unchanged production root configuration; specialists are not registered or delegated to.

### Important findings

- Installed ADK 2.6.0 declares `LlmAgent` with `name`, `description`, `model`, `instruction`, and `tools` configuration. Existing `FunctionTool` objects are accepted in its `tools` array.
- `BaseAgent` assigns `parentAgent` when a parent is constructed with `subAgents` and rejects attaching an instance that already has a parent. The factories return fresh roots, suitable for future composition without reusing a parented instance.
- The seven new tests use a scripted model for deterministic Runner behavior. They do not establish that Gemini chooses the right specialist, extracts arguments, clarifies appropriately, or follows the domain instructions.
- Phase 4D implements standalone specialists only. Agent-as-Tool delegation, graph execution, parallel orchestration, and result aggregation remain planned.

## Phase 4E - AgentTool integration

### What and why

We changed the production `travel_assistant` into an intake agent that keeps the trip requirement tools and delegates fictional research to the three existing specialists. This demonstrates conversational delegation while keeping each search tool inside its domain specialist.

### How it works

`createTravelIntakeAgent` creates fresh flight, hotel, and activity agents through their existing factories, wraps each with ADK `AgentTool`, and registers those alongside `update_travel_requirements` and `get_travel_requirements`. The root identifier remains `travel_assistant`, and `agent.ts` still exports `rootAgent` for the existing CLI entry point.

The intake dynamic instruction provider remains in place. It tells the root to send each AgentTool a concise `request` string with only task-relevant fields. The AgentTool declaration uses the wrapped agent's name/description and a required string `request`, because specialists have no input schema. ADK invokes the child in a fresh in-memory session, passes the request as the child user message, and returns the child's final text to the root. Child search tool responses are structured for the specialist; without a child output schema, the root receives the specialist's final text rather than the raw search object.

Parent state is copied into the child session, but parent conversation events and the root's dynamic instruction are not automatically included in the child prompt. The intake agent must include needed route/city/filter values in the delegated request. Eligible child state deltas can be merged back to the parent context. A test-only state-writing agent verified this path; the production search specialists do not write requirements state.

### Implementation and test files

- `src/agents/travel-intake.agent.ts` - production composition factory and test-only per-agent model injection seam.
- `agent.ts` - preserves the exported `rootAgent` entry point while constructing the intake agent.
- `src/instructions/travel-assistant.ts` - state-aware intake instructions and delegation/result/error rules.
- `src/agents/flight.agent.ts`, `hotel.agent.ts`, `activity.agent.ts` - existing specialists, reused without domain/tool changes.
- `tests/agent-tool-integration.test.mjs` - real parent/child Runner and AgentTool tests for all specialists, multiple calls, delegated task content, state/context behavior, invalid child tool arguments, and nested model failure.
- `tests/state-aware-agent.test.mjs` and `tests/flight-search-tool.test.mjs` - updated root tool allocation assertions; focused state-flow tests use a test agent with only the two state tools, while independent hotel search now exercises the actual nested AgentTool path.

### Verified ADK API and findings

- `AgentTool` is publicly exported from `@google/adk`. Its constructor is `new AgentTool({ agent, skipSummarization?, includePlugins?, propagateGroundingMetadata? })`.
- `AgentTool` retains the wrapped agent but does not assign `parentAgent` or add it to `subAgents`; the single-parent restriction applies when agents are attached through `subAgents`, not this wrapper path. The intake factory creates fresh specialists for each composition.
- The wrapper derives its tool name and description from the wrapped agent. Its default declaration is `{ request: string }` with `request` required unless the agent has an input schema.
- `runAsync` creates a fresh `Runner`, `InMemorySessionService`, and child session for each call. It uses the parent's app name and user ID, forwards public non-temporary state, and sends only the AgentTool request as new child user content.
- ADK consumes nested events internally; the parent sees its AgentTool function call and function response, not the child's individual search events. Without an output schema, the AgentTool returns the child's last text content.
- Qualifying child state deltas are merged into the parent tool context. A runtime probe verified this; production search tools make no such state writes.
- Invalid FunctionTool arguments become a child tool error response the specialist model can handle. A thrown nested model failure produced an empty AgentTool result `{ result: "" }`, not an explicit failure object. Intake instructions treat empty output as unsuccessful delegation.
- The installed 2.6.0 declaration/source are in `node_modules/@google/adk/dist/types/tools/agent_tool.d.ts` and `dist/esm/tools/agent_tool.js`. The official [ADK AgentTool guide](https://google.github.io/adk-docs/tools-custom/function-tools/) documents the TypeScript wrapper API; the [google/adk-js implementation](https://github.com/google/adk-js/blob/main/core/src/tools/agent_tool.ts) is the source reference. Runtime claims above were also exercised in deterministic tests.

The suite preserves the 98 Phase 4D tests and adds ten AgentTool integration tests. It does not establish live Gemini routing, natural-language extraction, clarification quality, instruction adherence, or final-answer grounding. No live requests, latency measurements, token measurements, or parallel-execution claims were made.

## Phase 4F - Live experiments and Phase 4 closure

### What and why

The project owner reported completing eight Phase 4 scenarios through ADK Dev UI. We record those observations separately from deterministic tests so the learning record distinguishes live model behavior from scripted runtime checks.

### How it works

The experiment record gives each scenario its goal, supplied prompt(s), expected behavior, reported outcome, takeaway, and evidence limits. All eight outcomes are labeled user-reported passes. No live requests were made by Codex during this documentation phase.

The scenarios covered single and multiple specialist delegation, state-aware delegation, independent search with state preservation, missing-city clarification, one adversarial grounding prompt, avoiding unnecessary delegation, and inspecting available observability/overhead information. The observability scenario is reported as passed, but no trace captures, exact call counts, timestamps, token figures, or latency measurements were provided. Multiple delegation does not prove concurrent execution.

### Documentation files

- `docs/experiments.md` - the eight scenario records and the evidence boundary.
- `docs/architecture.md` - implemented Phase 4 topology and responsibility boundaries, nested execution, and the graph proposal later implemented in Phase 5D.
- `docs/concepts.md` and `docs/glossary.md` - delegation accuracy, state preservation, behavioral testing, evidence limits, and future terms.
- `docs/interview-questions.md` - review questions for delegation, evidence, concurrency, and future architecture.
- `README.md` - Phase 4 completion and experiment summary.

### Validation and important findings

The implementation references were checked against the repository. At Phase 4 closure, the production composition was `travel_assistant` plus three AgentTool-wrapped specialists; the root then had two requirements FunctionTools and three AgentTools. Phase 5G later added `plan_trip` as the third root FunctionTool. All four production agents use `gemini-3.5-flash-lite`. Live outcomes are owner-reported and selected, not comprehensive evaluation.

Documented limitations include natural-language specialist outputs, possible information loss across agent layers, state propagation and incomplete context isolation, hidden child events in the parent event stream, ambiguous empty AgentTool errors, extra model work, and process-local session storage. Phase 5 later implemented structured contracts and graph orchestration; Phase 6 covers Production Reliability, while systematic behavioral evaluation remains a later learning objective.

No production implementation, dependency, model setting, or automated test was modified for Phase 4F. `npm test` passed all 108 tests, `npm run typecheck` passed, and `git diff --check` passed; details are in `docs/experiments.md`.

## Phase 5A - Workflow and orchestration foundations

### What and why

We studied workflows as named steps with dependencies. We distinguished deterministic orchestration (fixed program order), agentic orchestration (LLM-selected actions), and hybrid orchestration. We also covered sequential and parallel execution, conditional routing, workflow data, fan-out, fan-in, and join nodes.

### How it applies here

Phase 5B uses deterministic sequential orchestration to prepare search inputs. Validating requirements must happen before mapping them. Phase 5D later reuses these outputs to fan out into independent flight, hotel, and activity research branches.

### Relevant files and validation

- `docs/concepts.md` - concise concepts and examples.
- `docs/glossary.md` - orchestration terms.
- `docs/architecture.md` - preparation graph and the later research graph that consumes its output.

Phase 5A is conceptual; it introduced no separate runtime code or test.

## Phase 5B - First deterministic ADK graph workflow

### What and why

We implemented a standalone ADK `Workflow` with three deterministic nodes: validate complete travel requirements, prepare the three domain search inputs, and return the validated output contract. This teaches the installed graph runtime before adding LLM or specialist execution.

### How it works

The workflow is a static edge chain: `START → validate → prepare → return`. `Runner` accepts the `Workflow` as its root and needs an in-memory session for event/invocation handling. Its user message carries the complete requirements as JSON text. The validation node decodes the text; ADK validates its output with the existing `travelRequirementsSchema`, applying trims and cross-field checks. The preparation node maps only supplied preferences (including zero) into the existing input field names. The final node applies the output schema, which embeds the existing flight, hotel, and activity search schemas.

The output retains the full requirements, including total budget, but does not convert total budget into a search price filter. The graph performs no search, specialist call, session-state write, or model request.

### Implementation and test files

- `src/workflows/research-preparation.workflow.ts` - fresh static Workflow factory and edge chain.
- `src/workflows/research-preparation.nodes.ts` - JSON transport validation node, deterministic preference mapping, and structured return node.
- `src/schemas/research-preparation.schema.ts` - strict output schema composed from existing schemas and its inferred TypeScript type.
- `src/schemas/travel-requirements.schema.ts` - reused complete requirements contract; unchanged.
- `src/schemas/flight-search.schema.ts`, `hotel-search.schema.ts`, `activity-search.schema.ts` - reused domain input contracts; unchanged.
- `tests/research-preparation-workflow.test.mjs` - actual ADK Runner/Workflow runtime tests, event order, output data, failures, no mutation, and repeat executions.

### Verified API and validation

Installed ADK 2.6.0 publicly exports `Workflow`, `node`, `START`, and `NodeContext`. `Workflow` accepts either static `edges` or `dynamicEntry`; this phase uses `edges: [[START, nodeA, nodeB, nodeC]]`. A node handler has the TypeScript signature `(context, input)`. Runner can use Workflow directly as its root.

The node-level JSON string `inputSchema` validates the Runner transport value. The validation node's `outputSchema` validates and normalizes decoded requirements with the reusable complete schema. ADK's Zod boundary parse forwards parsed output and wraps failures as `NodeSchemaValidationError`. The final output schema ensures the combined result validates its nested domain inputs. This separates input transport checking from domain validation without parsing the same contract twice.

Runner events showed the three nodes in the declared order. Invalid requirements rejected with a node schema error, malformed JSON failed during decoding, and neither produced a final output event. The workflow graph contains only function-backed nodes, so no model was called.

`npm test` passed **118 tests** (108 baseline plus 10 new workflow tests). `npm run typecheck` and `git diff --check` passed. No live Gemini request was made. The API review used installed ADK declarations/runtime and the official [graph workflow guide](https://google.github.io/adk-docs/graphs/) and [TypeScript source](https://github.com/google/adk-js/tree/main/core/src/workflow).

## Phase 5C - Structured agent outputs and research contracts

### What and why

We added complete Flight, Hotel, and Activity record schemas, strict research-result unions, adapters for the existing search tool response shapes, and a separate structured execution service for each specialist. Phase 5D reuses these services in its research graph, keeping the actual mock records authoritative.

### How it works

The service validates caller input with the existing search Zod schema, creates a fresh structured specialist from the existing specialist factory, and sends the normalized input as JSON text. ADK Runner executes the existing FunctionTool. The service captures that FunctionTool's actual `functionResponse` event and checks the model's structured `recordIds` against every unique ID in that response. The final result uses complete copied records from the tool response, not model-generated record fields. A second call to the same search tool is rejected as ambiguous.

The result union is application-controlled: `success` means records exist and counts match, `no_results` means a successful empty tool response, and `error` identifies invalid input, tool/model failure, invalid structured output, source mismatch, or missing authoritative data. Raw errors are not exposed. Each call owns a fresh agent, Runner, in-memory session service, and session; there is no `outputKey` or result cache.

### Implementation files

- `src/schemas/travel-record.schema.ts` - strict schemas for full travel records.
- `src/schemas/research-result.schema.ts` - three domain unions and model-facing record ID object schema.
- `src/types/research-result.ts` - inferred domain result types.
- `src/agents/structured-research.agent.ts` - structured variants composed from the existing specialist factories and their single existing FunctionTools.
- `src/services/research-result.ts` - tool-response validation, immutable adapters, count and ID checks.
- `src/services/structured-research.ts` - input validation, fresh Runner invocation, tool event capture, structured output checks, source verification, and controlled errors.
- `src/experiments/flight-structured-output.ts` and `package.json` - opt-in manual flight compatibility experiment command.
- `tests/research-result.test.mjs` - record contracts, union variants, and adapter checks.
- `tests/structured-agent-output.test.mjs` - real ADK Runner with the existing FunctionTools and scripted models.

### Verified ADK behavior and findings

ADK 2.6.0 declares `inputSchema` and `outputSchema` on `LlmAgent`; both accept Zod object schemas or Google GenAI `Schema`. `inputSchema` is for an agent invoked as a tool and does not validate an ordinary Runner message. `outputSchema` and FunctionTools coexist. The request processor uses native response schema with tools for Vertex AI Gemini 2+; other configurations receive ADK's `set_model_response` tool. That fallback validates its arguments and records the parsed payload on an event. We leave `outputKey` unset and validate the final result in our service for both paths.

Runner emits actual function-call and function-response event parts. The service reads the tool response from those events and never reruns a search. Tests verify local generated declarations for search and structured-response tools and found no `exclusiveMinimum`. This is installed-SDK and scripted-request evidence, not live Gemini acceptance. The SDK capability decision depends on backend/model; the exact deployed request has not been sent to Gemini.

### Validation and limits

`npm test` passed **136 tests** (118 baseline plus 18 Phase 5C tests); `npm run typecheck` passed. The tests use actual ADK Runner and FunctionTool execution with scripted model responses, not Gemini. They cover input/tool argument mismatch, omitted or fabricated IDs, malformed output, model and tool errors, no-results, zero-valued filters, and separate executions. Existing conversational AgentTool tests also pass.

The project owner reports that `npm run experiment:flight-structured` succeeded live and returned three complete Kochi-to-Goa direct-flight records. This is user-reported evidence, not a run performed by Codex; no exact trace, model request, or timing was supplied. Hotel and activity structured research remain covered by automated tests only. This separate execution path is not connected to the production root agent or graph; integration belongs to Phase 5D.

## Phase 5D - Parallel research and fan-out/fan-in

### What and why

We combined the Phase 5B input-preparation graph with the Phase 5C structured flight, hotel, and activity research services. ADK graph branches research those domains independently, then a `JoinNode` waits for all outcomes before a deterministic aggregator returns one validated `TravelResearchResult`. This teaches actual graph synchronization while preserving each domain's authoritative records and errors.

### How it works

The graph validates complete trip requirements, prepares search inputs, and fans out to three input projection nodes. Each projection passes only its own schema-validated search input to the corresponding asynchronous research node. The branches call existing `runFlightResearch`, `runHotelResearch`, or `runActivityResearch`, which each create independent ADK Runner resources. A join barrier receives the preparation output plus all three named branch results. Aggregation preserves every outcome and derives overall status by counting only `error` branches; `no_results` is successful completion. Unexpected node exceptions stop the graph and reject the Runner invocation.

The graph sets `maxConcurrency` to three. Tests use deferred promises to hold branches, confirm all three have started, release them in a different order, and verify the join waits for the last result. This is evidence of local asynchronous graph overlap, not remote Gemini concurrency or speedup. An optional callback reports branch start/completion/failure with the invocation ID for the manual experiment; it records no timings.

### Implementation files

- `src/workflows/travel-research.workflow.ts` - native ADK Workflow, edge topology, JoinNode and concurrency cap.
- `src/workflows/travel-research.nodes.ts` - domain input projections, structured research nodes, and optional invocation-scoped observations.
- `src/workflows/research-preparation.workflow.ts` and `research-preparation.nodes.ts` - reused Phase 5B validation and search input preparation.
- `src/services/structured-research.ts` - reused Phase 5C structured specialist execution and authoritative tool response verification.
- `src/schemas/travel-research.schema.ts` - strict JoinNode input and aggregate result contract with status consistency validation.
- `src/services/research-aggregation.ts` - deterministic status calculation and result construction.
- `src/experiments/parallel-research.ts` and `package.json` - opt-in live experiment command; not automatically executed.
- `tests/research-aggregation.test.mjs` - outcome/status combinations, malformed join inputs, immutability, and full record preservation.
- `tests/parallel-research-workflow.test.mjs` - actual ADK Runner/Workflow fan-out, barrier scheduling, async gates, structured specialist integration, error propagation, and session isolation.

### Verified ADK behavior and validation

Installed ADK 2.6.0 publicly exposes Workflow graph primitives; `JoinNode` is constructed with inherited `BaseNode` configuration, for example `new JoinNode({ name: 'join' })`. It declares `requiresAllPredecessors`, passes the scheduler-provided predecessor-name/output map through unchanged, and the Workflow scheduler only triggers it after every predecessor completes. Static graph edges accept nested arrays for fan-out. `maxConcurrency` caps graph-scheduled nodes; the implementation starts ready node promises and handles the first completion before scheduling more. A thrown node failure is reported and causes pending siblings to be cleaned up before the invocation rejects. Zod input/output schemas validate node boundaries. The API is still marked experimental.

Baseline validation before changes passed all **136 tests**. The final suite passes **147 tests** (11 new Phase 5D tests); `npm run typecheck` and `git diff --check` passed. The project owner reports a successful live parallel research experiment returning three direct flights, one hotel and one free activity, with the requirements preserved. This report does not establish remote parallelism, branch order, latency, token usage or comprehensive start/completion traces. Codex did not execute the live command. The opt-in command may make multiple Gemini calls and encounter rate limits.

## Phase 5E — deterministic budget calculator

### What and why

We added a pure service that calculates a trip subtotal from selected IDs in the current validated research result. Financial arithmetic uses explicit TypeScript rules rather than asking a model to calculate prices. This makes the result repeatable and directly testable.

### How it works

The service validates both research and selection contracts, checks that each selected record belongs to the matching successful research branch, and calculates category subtotals. Flights cost one-way fare per person times travellers. Overnight accommodation costs room rate times `ceil(travellers / 2)` rooms times `durationDays - 1` nights. Each selected activity is charged once per traveller. One-day trips have no hotel. Zero-priced records and empty activity selection are valid.

```mermaid
flowchart TD
  R[Current TravelResearchResult] --> V[Validate research contract]
  S[ID-only itinerary selection] --> V2[Validate selection]
  V --> X[Resolve IDs in matching result branches]
  V2 --> X
  X --> C[Apply INR integer formulas]
  C --> O[Validate totals and budget status]
```

### Contracts and implementation files

- `src/schemas/itinerary-selection.schema.ts` - strict record-ID-only selection; duplicate activity IDs and unknown properties are rejected.
- `src/types/itinerary-selection.ts` - inferred selection type re-export.
- `src/schemas/budget-calculation.schema.ts` - strict output fields, safe integer amounts, and arithmetic consistency checks.
- `src/types/budget-calculation.ts` - inferred result type re-export.
- `src/services/budget-calculator.ts` - pure ID resolution, quantities, checked arithmetic, and application-controlled error codes.
- `src/experiments/budget-calculation.ts` and `package.json` - local demo that uses fictional data and makes no Gemini request.
- `tests/budget-calculator.test.mjs` - deterministic tests for formulas, validation, partial outcomes, overflow, immutability, and repeatability.

### Important assumptions and findings

All currency values must be nonnegative safe whole rupees. Fractional values are rejected rather than rounded; unsafe multiplication and addition fail explicitly. Total trip budget is not used as a price cap. For overnight stays, two travellers per room is a simplifying application rule, not verified hotel capacity. Return flights, meals, local transport, taxes/fees, insurance, and other unmodelled expenses are excluded, so the result is a subtotal, not a guarantee of complete cost.

The calculator resolves only current research results; it does not search the dataset again. It can use successful required branches even when another branch failed. A required missing record is unavailable, never zero cost. Over budget is a valid business outcome. The calculator trusts the Phase 5C/5D validated research boundary; arbitrary external record provenance is not established by schema validation alone.

The service is independent of ADK, sessions, tools, graph nodes, and LLMs. No production agent or research workflow was changed, and the calculator is not yet integrated into either. `npm run experiment:budget-calculation` demonstrates the reference result locally without `.env` or API credentials.

**Phase 5E validation:** baseline was 147 passing tests. The full suite passed **164 tests** (17 new calculator tests); typecheck and Git diff checks passed. `npm run experiment:budget-calculation` produced the reference output below without an API key or Gemini call.

## Phase 5F — Itinerary Agent

### What and why

We added a standalone planning path that asks an LLM to select from current authoritative research records. The model returns only record IDs; application code verifies them and computes expenses. This separates candidate reasoning from exact financial arithmetic.

### How it works

The path validates the aggregate research result first. A successful flight branch is always required; a successful hotel branch is required only for an overnight trip. Missing required research returns `insufficient_research` with a diagnostic that preserves `no_results` versus a failed branch, without invoking the model.

When research is ready, the context assembler creates a new JSON value with validated requirements, successful branch records, research outcomes, pricing rules, and selection constraints. The fresh tool-free Itinerary Agent receives this as its only user message. ADK's `outputSchema` describes an ID-only selection, including nullable `hotelId`; the service also parses that output in application code. The existing Phase 5E calculator resolves selected IDs in those same research records, applies pricing rules, and determines `success` or `over_budget`.

```mermaid
sequenceDiagram
  participant P as Planning service
  participant C as Context assembler
  participant R as ADK Runner and Itinerary Agent
  participant V as Selection validator
  participant B as Phase 5E budget calculator
  P->>P: Validate research and readiness
  P->>C: Assemble bounded JSON context
  C-->>P: Requirements, records, outcomes, rules
  P->>R: One isolated invocation
  R-->>P: Structured selection with IDs only
  P->>V: Strict schema and record checks
  V-->>P: Valid selection
  P->>B: Research result + selected IDs
  B-->>P: Validated deterministic expenses
  P-->>P: success or over_budget
```

### Implementation files

- `src/agents/itinerary.agent.ts` - fresh `itinerary_agent`, model and selection output schema; no tools or output key.
- `src/instructions/itinerary.ts` - role, selection rules, pricing semantics, and untrusted-data instruction.
- `src/services/itinerary-context.ts` - deterministic cloned context assembly and JSON serialization.
- `src/schemas/itinerary-planning.schema.ts` - context and strict planning-result contracts.
- `src/types/itinerary-planning.ts` - inferred planning types.
- `src/services/itinerary-planning.ts` - readiness check, isolated Runner call, selection validation, calculator call, and status derivation.
- `src/services/budget-calculator.ts` and its schemas - reused as the sole authoritative arithmetic implementation.
- `src/experiments/itinerary-planning.ts` and `package.json` - opt-in experiment using existing mock records; it calls only the Itinerary Agent.
- `tests/itinerary-planning.test.mjs` - deterministic ADK Runner tests with a scripted model.

### ADK findings, evidence, and limitations

Installed ADK 2.6.0 declares `LlmAgent.outputSchema` as a Zod v3/v4 object or Google GenAI Schema. For this tool-free agent, local scripted model requests include a `responseSchema`; the generated declaration marks all three selection fields required and `hotelId` nullable. The installed request processor can use native response schemas in supported configurations and has a `set_model_response` fallback where tools/transfer targets prevent native response schemas. This no-tool run did not use that fallback. Zod refinements are not treated as a substitute for application validation: the service parses output with `itinerarySelectionSchema` and then resolves every ID through the existing calculator.

Runner tests use a scripted `BaseLlm` and actual `Runner`, `InMemorySessionService`, and `LlmAgent`. They cover successful selection, malformed and absent output, wrong IDs, budget outcomes, readiness short-circuiting, partial research, and concurrent isolated contexts. The agent has no `outputKey`; each call gets new in-memory resources. These tests verify local SDK wiring and schema request construction, not live Gemini acceptance or selection quality.

`npm run experiment:itinerary-planning` is the opt-in live experiment. The project owner ran it successfully with the configured model; see `docs/experiments.md` for the reported selection and calculation. This single run does not prove optimality, complete trip affordability, null-hotel handling, repeated-run consistency, or successful recovery. The agent is not integrated into the production root or graph. Official references: [ADK TypeScript LlmAgent source](https://github.com/google/adk-js/blob/main/core/src/agents/llm_agent.ts), [request schema processor](https://github.com/google/adk-js/blob/main/core/src/agents/processors/basic_llm_request_processor.ts), and the [ADK agent data handling guide](https://google.github.io/adk-docs/agents/llm-agents/#data-handling). The installed 2.6.0 package was used for version-specific findings.

**Phase 5F validation:** baseline was 164 passing tests. `npm test` passed **180 tests** (16 new tests); `npm run typecheck` passed. The project owner separately reported a successful live experiment; automated tests remain scripted and do not call Gemini.

## Phase 6B — Error classification and failure boundaries

### What we implemented

We added a strict internal `ClassifiedError` contract and deterministic adapters for original exceptions, ADK error events, and known application failures. Structured research now exposes an internal detailed outcome containing both the existing public result and its optional classification. The existing `runFlightResearch`, `runHotelResearch`, and `runActivityResearch` signatures and public result shapes remain unchanged.

### Why

Phase 6C will need safe, stable failure information to decide whether recovery is appropriate. The classifier must not retry by itself or expose raw provider details. The earlier Hotel Agent failure remains undiagnosed; no live failure diagnostics were captured.

### How it works

Each structured research execution creates a fresh `ResearchErrorCapturePlugin` for its Runner. ADK's `onModelErrorCallback` and `onToolErrorCallback` expose the original exceptions; callbacks record only a safe normalized classification and return `undefined`, retaining ADK's default error conversion. The executor prefers a unique captured exception over its associated error event, uses known application stage for locally generated validation/output failures, and otherwise classifies allowlisted event codes. Unknown evidence defaults to non-retryable. HTTP 429 is conditional; `RESOURCE_EXHAUSTED` alone does not establish temporary throttling versus exhausted quota.

Classification happens even when `TRAVEL_RESEARCH_DEBUG` is disabled. If enabled, diagnostics may include category, normalized code, retryability, and validated HTTP status alongside existing safe fields. No raw message, prompt, stack, tool payload, or session state is included. The classification label does not trigger another call. Existing public error contracts, success/no-results behavior, Runner cleanup, and graph/concurrency behavior remain unchanged.

```mermaid
sequenceDiagram
  participant S as Structured research executor
  participant R as Per-execution ADK Runner
  participant P as Error capture plugin
  participant C as Classifier
  S->>R: Execute specialist and search tool
  R->>P: Original model/tool exception callback
  P->>C: Classify allowlisted exception evidence
  C-->>P: Safe ClassifiedError
  P-->>R: undefined (keep ADK default behavior)
  R-->>S: Normal ADK event or tool response
  S->>C: Classify event/application failure if needed
  S-->>S: Return unchanged public result + internal classification
```

### Implementation files

- `src/schemas/classified-error.schema.ts` — strict category, code, retryability, safe message, and optional HTTP status contract.
- `src/services/research-error-classifier.ts` — exception, ADK event, and application failure adapters; bounded cause inspection and conservative fallback.
- `src/services/research-error-capture.plugin.ts` — isolated original exception capture through ADK callbacks.
- `src/services/structured-research.ts` — per-run plugin registration, internal detailed outcomes, public result compatibility, and safe diagnostic fields.
- `tests/research-error-classifier.test.mjs` — policy matrix, schema constraints, ambiguous/unknown evidence, and sensitive-data checks.
- `tests/structured-research-error-classification.test.mjs` — actual offline Runner and tool callback behavior, isolation, diagnostics-independent classification, and close rejection behavior.

### Validation and limits

Validation uses scripted models and offline SDK error objects; no live Gemini request was made. The full suite passes **232 tests** (213 baseline plus 19 new Phase 6B tests), and typechecking and `git diff --check` pass. These tests verify local ADK callback wiring, not the historical failure's cause or live provider behavior. Structured quota evidence is not available, so the classifier cannot reliably separate temporary throttling from exhausted quota. The installed GenAI client accepts optional `retryOptions`; ADK's `GoogleLlm` forwards these only when configured, and the production agent/model configuration does not set them. Therefore no GenAI HTTP retry policy is configured by this application path. The existing `runner.close()` rejection still escapes via the existing `finally` behavior and is tested separately. Phase 6C can consume normalized classifications to build a recovery policy; this phase adds none.

## Phase 6C — Bounded research retries

### What we implemented

We added a strict retry policy, capped exponential backoff with full or no jitter, and a generic asynchronous retry executor. Flight, hotel, and activity research wrappers use the existing Phase 6B detailed single-attempt services. The existing research graph nodes now call those wrappers, so retries stay inside the failing domain branch.

### Why

A transient, classified retryable failure can recover without rerunning successful sibling searches. Retry decisions remain deterministic application logic. Conditional, non-retryable, no-results, unknown-classification, and unexpected thrown failures terminate without retry.

### How it works

The default policy allows 3 attempts total (original plus at most 2 retries), with a 1,000 ms initial backoff, multiplier 2, 10,000 ms maximum backoff, and full jitter. A capped base backoff is multiplied by a random value in `[0, 1)` and floored to an integer millisecond delay. No-jitter mode floors the capped base delay. Backoff is the requested wait only; attempt execution time is additional. Policy bounds are at most 10 attempts and 120,000 ms per timer field.

Each attempt reparses a clone of the same validated search input and runs through the existing detailed function, which creates a fresh specialist agent, Runner, in-memory session service/session, and Phase 6B capture plugin. The executor evaluates only the latest result/classification. It preserves the final existing public error on exhaustion, and propagates unexpected execution, sleep, random, and `runner.close()` failures. Retry metadata remains internal. The graph sees only the final domain result and retains its existing fan-out, JoinNode, aggregation, and partial-failure behavior.

```mermaid
flowchart TD
  I[Validated search input snapshot] --> E[Retry executor]
  E --> A[Fresh single-attempt structured research]
  A --> O[Public result + Phase 6B classification]
  O -->|success or no_results| F[Return final outcome]
  O -->|conditional / non-retryable / unknown| F
  O -->|retryable and attempts remain| B[Exponential cap then full jitter]
  B --> E
  O -->|retryable at attempt limit| X[Return final failure]
  F --> J[Existing branch join and aggregation]
  X --> J
```

```mermaid
flowchart LR
  G[Research graph] --> F[Flight retry wrapper]
  G --> H[Hotel retry wrapper]
  G --> A[Activity retry wrapper]
  H -->|retry stays within hotel branch| H
  F --> J[Existing JoinNode]
  H --> J
  A --> J
```

### Implementation files

- `src/schemas/retry-policy.schema.ts` — strict policy with attempt/timer bounds and inferred type.
- `src/constants/retry-policy.ts` — immutable defaults.
- `src/types/retry-policy.ts` — execution outcomes, metadata, termination reasons, and safe retry events.
- `src/services/retry-backoff.ts` — capped exponential formula, full/no jitter, input validation, and integer delay rounding.
- `src/services/retry-executor.ts` — validated policy snapshot, terminal decisions, injected sleep/random, counters, and metadata.
- `src/services/research-retry.ts` — domain wrappers, cloned input snapshots, execution IDs, and opt-in retry diagnostics.
- `src/services/structured-research.ts` — unchanged single-attempt semantics with an internal attempt correlation ID option.
- `src/workflows/travel-research.nodes.ts` and `src/workflows/travel-research.workflow.ts` — graph branches now use retry-enabled wrappers; graph topology and concurrency remain unchanged.
- `tests/retry-policy.test.mjs`, `tests/retry-backoff.test.mjs`, and `tests/retry-executor.test.mjs` — deterministic contract, math, and state-machine checks.
- `tests/research-retry.test.mjs` — actual scripted ADK Runner retries, attempt isolation, graph retry/fan-in, public outcome, and diagnostics checks.

### Validation and limits

The focused retry tests use injected fake sleeps and deterministic random values. Actual offline Runner tests verify fresh attempt resources and a 503 recovery; graph tests verify hotel-only retries and preserve successful siblings on exhaustion. The complete suite passes **270 tests** (232 baseline plus 38 Phase 6C tests), and typecheck and Git diff validation pass. These are local scripted observations, not live Gemini retry tests. A research attempt is not necessarily one HTTP request because the specialist may make several model calls. SDK `retryOptions` are not configured by the production path, and Phase 6C does not add SDK HTTP retries. The original Hotel Agent failure remains undiagnosed. No total deadline, concurrency adjustment, rate limiting, global retry budget, fallback, or replanning is implemented.
## Phase 6D - Cooperative research timeouts and cancellation

### What we implemented

Structured research branches now use a strict timeout policy: 20,000 ms per attempt and a shared 45,000 ms branch deadline. Parent cancellation flows from `plan_trip` through the nested Runner and graph nodes into each branch and its fresh structured Runner. Backoff is signal-aware. A controlled timeout retains the public research error code `MODEL_EXECUTION_FAILED`; it does not trigger another attempt.

### Why

Phase 6C bounded the number of research attempts but not how long a branch could wait. ADK's Runner accepts an AbortSignal, while `Runner.close()` is cleanup rather than cancellation. Cancellation therefore needs to be explicitly passed through each application boundary.

### How it works

Each branch establishes a monotonic deadline once. Before an attempt, the effective timeout is the smaller of 20 seconds and remaining branch time. Every attempt has a fresh controller. Cancellation is requested at timeout, then the structured Runner promise and cleanup are awaited. Parent cancellation is propagated separately and is not returned as a successful or empty research result. Local timeouts terminate without retry. Started branch promises are tracked execution-locally so an outer workflow iterator stopping early does not make the application deliberately abandon child work.

```mermaid
flowchart TD
  P[plan_trip Context] --> T[Travel Planning Service]
  T --> W[Nested research Runner]
  W --> N[Graph NodeContext signal]
  N --> D[Branch deadline, 45s]
  D --> X[Retry executor]
  X --> A[Attempt timeout, max 20s]
  A --> R[Structured research Runner]
  R --> S[Await local settlement and cleanup]
  S --> O[Existing domain result; no timeout retry]
```

The cancellation reason is application-owned: `ATTEMPT_TIMEOUT`, `BRANCH_DEADLINE_EXCEEDED`, or `PARENT_CANCELLED`. Parent cancellation already observable at scope creation takes precedence; after creation the first accepted terminal cause wins. If remaining branch time constrains the attempt, it is treated as branch deadline expiry. Reasons stay in internal retry metadata and safe diagnostics.

### Relevant files

- `src/schemas/timeout-policy.schema.ts` and `src/constants/timeout-policy.ts` - strict policy and defaults.
- `src/services/execution-cancellation.ts` - monotonic deadline, timers, signal scopes and safe reasons.
- `src/services/retry-executor.ts` - cancellation checks and interruptible backoff, while retaining Phase 6C retry classification decisions.
- `src/services/research-retry.ts` - fresh attempt scopes and controlled timeout mapping.
- `src/services/structured-research.ts` - passes `abortSignal` to `Runner.runAsync` and detects abort before treating missing events as failure.
- `src/workflows/travel-research.nodes.ts` / `src/workflows/travel-research.workflow.ts` - forwards node signals to branch executors.
- `src/services/travel-planning.ts` / `src/tools/plan-trip.tool.ts` - parent signal forwarding and started-branch settlement tracking.
- `src/services/itinerary-planning.ts` - forwards parent cancellation to its Runner; no itinerary-specific deadline.
- `tests/research-timeouts.test.mjs` - injected clocks/timers, Runner signal, graph sibling isolation, timeout cleanup rejection, active itinerary cancellation, cancellation precedence, and non-cooperative settlement tests.

### Validation and limits

The timeout tests use fake monotonic time and scripted offline models. The expanded suite has 288 passing tests (270 before Phase 6D and 18 timeout/cancellation tests). It directly verifies local timeout isolation through the research graph, cleanup exception propagation, active itinerary cancellation and awaited non-cooperative settlement, first-reason handling at branch and attempt scopes, and application-owned timer/listener cleanup. Listener checks do not claim complete cleanup of SDK-internal listeners. These tests verify local signal delivery and settlement only; they do not verify live Gemini cancellation. A signal cannot forcibly interrupt arbitrary JavaScript. Branch deadlines are cooperative, cleanup can extend total duration, and aborting the local HTTP transport does not guarantee remote computation or billing cessation. `Runner.close()` and iterator `return()` are not cancellation. The ADK Interactions adapter limitation remains, but this project uses the standard GoogleLlm path. The historical Hotel Agent issue remains undiagnosed.
