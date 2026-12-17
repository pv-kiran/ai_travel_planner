# Phase 1 architecture

## Phase 5G: integrated conversational planning

The root agent retains its three specialist AgentTools and two requirements FunctionTools, and adds `plan_trip`. Standalone research still routes to a specialist. Complete planning runs only after model-driven intent routing and a deterministic tool readiness guard.

```mermaid
flowchart TD
  U[User] --> R[Travel Intake Agent]
  R -->|requirements update/read| S[(Session: travelRequirements)]
  R -->|standalone search| AT[Flight, hotel, activity AgentTools]
  R -->|explicit complete plan| PT[plan_trip FunctionTool]
  PT --> G[Validate and snapshot requirements]
  G --> W[Existing parallel research Workflow]
  W --> I[Existing Itinerary Agent service]
  I --> B[Existing deterministic budget calculator]
  B --> E[Enrich IDs from current research records]
  E --> R
```

`plan_trip` takes a strict empty object and reads current requirements through injected ADK `Context`. The application validates an independent snapshot and does not write planning data into the conversation session. It runs the existing graph once in a fresh `Runner` with a unique in-memory user/session, reads the `aggregate_travel_research` event output, then calls the existing itinerary planning service. Native nested Workflow composition from a FunctionTool was not assumed; the verified Runner path is a thin orchestrator around existing components.

```mermaid
sequenceDiagram
  participant C as Conversational session
  participant T as plan_trip
  participant W as Isolated workflow Runner
  participant I as Itinerary planning service
  participant B as Budget calculator
  C->>T: injected Context, no business arguments
  T->>T: validate and snapshot travelRequirements
  T->>W: serialized snapshot
  W-->>T: aggregate event with TravelResearchResult
  T->>I: validated research result
  I->>B: selection + current research
  B-->>I: validated budget result
  I-->>T: selection and budget status
  T->>T: enrich IDs from current research records
  T-->>C: structured complete planning result
```

Session state contains only user-managed requirements. Research, selection, budget and enriched records exist only inside that invocation. If requirements change while a plan runs, it keeps its snapshot; a later invocation reads the new value. The LLM chooses whether to call `plan_trip`; this is not a deterministic authorization mechanism. The tool itself enforces complete validated requirements.

Success and over-budget outcomes preserve the calculator result. Insufficient research preserves failed versus no-results diagnostics. Incomplete requirements return the established missing-field order. Expected failures use controlled codes; unexpected infrastructure failures are not silently made successful. No retry or replan occurs.

Implementation: `src/tools/plan-trip.tool.ts`, `src/services/travel-planning.ts`, `src/schemas/travel-plan.schema.ts`, `src/agents/travel-intake.agent.ts`, and `src/instructions/travel-assistant.ts`. Scripted Runner tests cover local composition. The project owner reports all ten Phase 5H live scenarios passed; this is user-reported behavior, not an independently executed trace audit.

Version-specific SDK notes were checked against installed `@google/adk` 2.6.0 declarations/source: FunctionTool callbacks receive optional injected `Context`; `Runner` accepts a `Workflow` runnable and `runAsync` yields events; the graph exposes its aggregate result on the `aggregate_travel_research` event output. We use a new `InMemorySessionService`, unique user/session, and fresh Runner for each plan. ADK marks `Workflow` experimental. See the [ADK TypeScript guides](https://github.com/google/adk-js/blob/main/docs/guides/README.md), [FunctionTool source](https://github.com/google/adk-js/blob/main/core/src/tools/function_tool.ts), and [Runner source](https://github.com/google/adk-js/blob/main/core/src/runner/runner.ts); installed 2.6.0 remains the source of exact runtime findings.

```mermaid
flowchart LR
  U[User message] --> UI[ADK Dev UI]
  UI --> R[ADK Runner]
  R --> S[Session service]
  R --> A[travel_assistant agent]
  A --> M[Gemini Flash model]
  M --> A
  A --> E[Response event]
  E --> S
  E --> UI
```

Each message is run for a session. The Runner records the user message, invokes the agent/model, and sends resulting events back to the UI while the session keeps the conversation history.

## Phase 2A data layer

The datasets are currently independent static inputs. The agent does not read them yet.

```mermaid
flowchart LR
  T[Travel TypeScript interfaces] --> F[Mock flights]
  T --> H[Mock hotels]
  T --> A[Mock activities]
```

## Phase 2B search flow

Search is a separate pure data layer. It does not invoke the agent or model.

```mermaid
flowchart LR
  I[Typed search input] --> S[Search function]
  S --> D[Static mock dataset]
  D --> S
  S --> R[Filtered results sorted by price and ID]
  T[Node unit tests] --> S
```

## Phase 2C validation boundary

Phase 2C tests demonstrate validation before search. Phase 2D connects the flight schema to the agent through a FunctionTool.

```mermaid
flowchart LR
  I[Untrusted search input] --> Z[Strict Zod schema]
  Z -->|valid, trimmed data| S[Typed search function]
  Z -->|invalid| E[Validation result or Zod error]
  S --> D[Mock dataset]
  D --> S
```

## Phase 2D flight tool lifecycle

The FunctionTool uses the same strict Zod schema as the existing search contract. ADK parses tool arguments before the callback. It calls the deterministic search function and sends the structured tool response to the model, which produces the user-facing answer.

```mermaid
sequenceDiagram
  participant U as User
  participant A as travel_assistant
  participant M as Gemini
  participant T as search_flights FunctionTool
  participant Z as flightSearchSchema
  participant S as searchFlights
  participant D as mockFlights
  U->>A: Ask for flights
  A->>M: User request and available tool declaration
  M-->>A: Tool call with generated arguments
  A->>T: Execute tool call
  T->>Z: Parse arguments
  Z-->>T: Validated and trimmed input
  T->>S: Search input
  S->>D: Filter local records
  D-->>S: Matching records
  S-->>T: Sorted flights
  T-->>A: source, count, flights
  A->>M: Tool response
  M-->>A: Final answer grounded in result
  A-->>U: Fictional records or no-match explanation
```

The usual tool path takes two model calls: one to select and parameterize a tool, then another to turn its response into an answer. ADK's `FunctionTool` runtime validation rejects invalid arguments before its execute callback runs.

## Phase 2E single agent with three tools

One `LlmAgent` registers all three search tools. Registration makes them available; the model still chooses whether to call one, several, or none. The diagram shows how ADK handles tool calls selected in one model response.

```mermaid
flowchart LR
  U[User request] --> A[travel_assistant]
  A --> M[Gemini selects zero or more tools]
  M --> D[ADK tool dispatcher]
  D --> F[search_flights]
  D --> H[search_hotels]
  D --> X[search_activities]
  F --> R[Tool responses]
  H --> R
  X --> R
  R --> G[ADK merges responses]
  G --> M
  M --> A
  A --> O[Answer based on mock records]
```

In installed ADK 2.6.0, multiple calls emitted in the same model response are dispatched together with `Promise.allSettled`, then their responses are merged for the next model step. If a later tool call depends on an earlier result, the model can request it in a later round, so those calls are sequential. Registering tools alone guarantees neither tool selection nor parallel calls. Phase 2F observations are recorded below; they do not establish parallel execution.

## Phase 2F observation path

Phase 2F used the existing Dev UI and application. It did not add an observability service or state store. The experimenter inspected the session's available events and run information, then compared calls and responses with the final answer.

```mermaid
sequenceDiagram
  participant U as User
  participant UI as ADK Dev UI
  participant A as Existing agent
  participant T as Existing search tools
  participant D as Mock datasets
  U->>UI: Send a travel request
  UI->>A: Run in current session
  A->>T: Select tool and provide arguments
  T->>D: Search local records
  D-->>T: Matching records or no matches
  T-->>A: Structured tool result
  A-->>UI: Final response
  UI-->>U: Display answer and available event history
```

The user confirmed the outcomes documented in `docs/experiments.md`. Execution information was inspected for the multiple-tool experiment, but exact values and grouping were not recorded, so the diagram makes no concurrency claim. Session history may provide context within that session; a new session did not inherit the earlier destination in the reported experiment. Neither behavior implies custom application state management.

## Phase 3A conceptual context assembly

This diagram describes context engineering generally; Phase 3D does not assemble a model request or change `agent.ts`.

```mermaid
flowchart LR
  I[Instructions] --> S[Select useful context]
  H[Conversation history] --> S
  A[Application state] --> S
  S --> C[Compress or isolate as needed]
  C --> W[Request within model context window]
  W --> M[LLM call]
```

## Phase 3B session and event flow

The installed ADK 2.6.0 declarations expose `Runner`, `BaseSessionService`, `InMemorySessionService`, `Session`, and `Event`. Phase 3F uses these APIs in deterministic integration tests; the ADK Dev UI/CLI owns the development runtime.

```mermaid
sequenceDiagram
  participant U as User
  participant R as ADK Runner
  participant SS as Session service
  participant S as Session identified by app/user/session IDs
  participant A as Agent
  U->>R: Start invocation
  R->>SS: Get or create session
  SS-->>R: Session history and state
  R->>A: Run with invocation context
  A-->>R: Response and execution events
  R->>SS: Append events and state changes
  R-->>U: Invocation result
```

An in-memory service retains records only for the lifetime of its process/service instance. A new session ID selects an isolated conversation; reusing the same identifiers resumes that session through a service that still has its data.

## Phase 3C state scopes

ADK 2.6.0's installed `State` declarations define session values as unprefixed keys, and the `app:`, `user:`, and `temp:` prefixes for wider application, user, and temporary scopes. Phase 3E uses the unprefixed `travelRequirements` key.

```mermaid
flowchart TB
  APP[Application scope: app:key]
  USER[User scope: user:key]
  SESSION[Session scope: plain key]
  TEMP[Temporary scope: temp:key]
  RUN[Invocation and tools]
  APP --> RUN
  USER --> RUN
  SESSION --> RUN
  TEMP --> RUN
```

## Phase 3D requirements validation and merge

The implemented service stays outside ADK. Each patch is parsed before merging, explicit nulls remove only matching preference keys, and the complete merged partial state is validated before return. Any validation error throws `ZodError` and returns no partial result.

```mermaid
flowchart TD
  EXISTING[Existing partial requirements] --> V1[Validate existing state]
  UPDATE[Incoming update] --> V2[Validate non-empty update]
  V1 --> MERGE[Merge core fields and preferences]
  V2 --> MERGE
  MERGE --> CLEAR[Apply null preference removals]
  CLEAR --> V3[Validate merged state and route rule]
  V3 -->|valid| OUT[Return independent validated object]
  V1 -->|invalid| ERR[Throw ZodError; return nothing]
  V2 -->|invalid| ERR
  V3 -->|invalid| ERR
```

```mermaid
flowchart LR
  PARTIAL[Validated partial requirements] --> MISSING[Check mandatory fields in fixed order]
  PARTIAL --> COMPLETE[Parse with complete schema]
  MISSING --> SUMMARY[Derived summary]
  COMPLETE --> SUMMARY
  SUMMARY --> RESULT[requirements, missingFields, isComplete]
```

The service does not store `missingFields` or `isComplete`; each is derived from the current requirements. Individual search functions remain independently callable and do not require a complete trip.

## Phase 3E state-aware requirements tools

The tools were first implemented independently in Phase 3E, then registered with the production agent in Phase 3F. This diagram separates model arguments from runtime-injected Context. A successful update writes one state key; ADK's event/session path applies its delta.

```mermaid
sequenceDiagram
  participant Caller as Direct tool caller or future agent
  participant FT as FunctionTool
  participant C as ADK Context
  participant S as Requirements service
  participant SS as InMemorySessionService
  Caller->>FT: update arguments
  FT->>FT: Parse strict Zod update schema
  FT->>C: Inject runtime Context separately
  C-->>FT: Current travelRequirements or absent
  FT->>S: Merge and validate
  S-->>FT: Independent validated requirements
  FT->>S: Derive summary
  S-->>FT: requirements, missingFields, isComplete
  FT->>C: state.set('travelRequirements', requirements)
  C-->>FT: stateDelta recorded
  FT-->>Caller: Structured summary
  Caller->>SS: Append event carrying stateDelta
  SS->>SS: Apply delta to session state
```

`get_travel_requirements` follows the read path only: it validates and summarizes the current value and makes no state write. Phase 3E tests directly invoked FunctionTools with ADK `Context`; Phase 3F tests exercise them through `Runner` and `InMemorySessionService`. Neither test phase makes a Gemini request.

## Phase 3F dynamic instruction and intent flow

The instruction provider receives a read-only context and adds a validated snapshot to the base instructions each time ADK prepares a model request. State values are serialized as data and are not allowed to override authoritative instructions.

```mermaid
sequenceDiagram
  participant U as User message
  participant R as Runner
  participant S as Session state
  participant P as Dynamic instruction provider
  participant M as Model
  U->>R: Start invocation
  R->>S: Load current session
  R->>P: Invoke with ReadonlyContext
  P->>S: Read travelRequirements
  P->>P: Validate and derive summary
  P-->>R: Base instructions + JSON snapshot
  R->>M: Model request with conversation and instructions
```

```mermaid
flowchart TD
  U[User intent] --> I{Intent}
  I -->|General question| G[Answer directly]
  I -->|Independent search| S[Call relevant search tool]
  S --> E[Keep trip state unchanged]
  I -->|Plan or update trip| T[Call update_travel_requirements]
  T --> C{Complete?}
  C -->|No| Q[Ask all missing mandatory fields]
  C -->|Yes| R[Confirm readiness for research]
  R --> N[Do not auto-start research]
```

```mermaid
sequenceDiagram
  participant U as User
  participant A as Travel assistant
  participant T as update_travel_requirements
  participant S as Session state
  U->>A: Plan a trip to Goa
  A->>T: { destination: Goa }
  T->>S: Merge validated destination
  T-->>A: missingFields and isComplete=false
  A-->>U: Ask for departure, budget, travellers, duration
  U->>A: Kochi, INR 25,000, two people, three days
  A->>T: Patch the four supplied fields
  T->>S: Save merged complete requirements
  T-->>A: missingFields=[] and isComplete=true
  A-->>U: Confirm readiness; wait for research request
```

```mermaid
sequenceDiagram
  participant R as Runner
  participant M as Scripted model in tests
  participant A as Production-configured agent
  participant T as FunctionTool
  participant S as InMemorySessionService
  R->>S: Load session and append user message
  R->>A: Start invocation with Context
  A->>M: Request including current dynamic snapshot
  M-->>A: Deterministic function call
  A->>T: Execute with generated args and runtime Context
  T-->>A: Structured result and state delta
  A->>M: Follow-up request with updated snapshot and tool response
  M-->>A: Scripted final answer
  A-->>R: Model, tool and final-response events
  R->>S: Append events and apply state deltas
```

The scripted model verifies Runner/tool/event/session integration and dynamic snapshot refresh on the model request after a tool call. It does not verify live Gemini intent recognition or tool argument quality.

## Phase 3G reported validation boundary

The user reports that live ADK Dev UI experiments showed the expected behavior across tool declarations, requirement collection and updates, preference changes, independent searches, validation errors, session isolation, completion, and grounded responses. This is a high-level report; individual calls and traces were not supplied for this review.

```mermaid
flowchart LR
  A[Scripted Runner tests] --> B[Repeatable runtime and state integration evidence]
  C[User-reported Dev UI experiments] --> D[High-level live behavior evidence]
  B --> E[Phase 3 review]
  D --> E
  F[Unrecorded prompts, arguments, traces, timings] -. remain unknown .-> E
```

The configured model is `gemini-3.5-flash-lite`, selected by the user before the experiments after the prior model reached its daily quota. This review did not execute live model requests.

## Phase 4D: production and specialist boundaries

The production root remains unchanged. The three specialists are independently constructible but are not connected to that root.

```mermaid
flowchart LR
  U[User] --> R[Production travel_assistant]
  R --> M[Gemini 3.5 Flash-Lite]
  R --> F[search_flights]
  R --> H[search_hotels]
  R --> A[search_activities]
  R --> T[Update/get requirements tools]
  F --> DS[Fictional datasets]
  H --> DS
  A --> DS
```

```mermaid
flowchart TB
  FF[createFlightAgent] --> FA[flight_agent]
  HF[createHotelAgent] --> HA[hotel_agent]
  AF[createActivityAgent] --> AA[activity_agent]
  FA -. standalone in Phase 4D .-> R[travel_assistant]
  HA -. standalone in Phase 4D .-> R
  AA -. standalone in Phase 4D .-> R
```

## Phase 4D specialist execution

```mermaid
flowchart LR
  U[Specialist task] --> L[Specialized LlmAgent]
  L -->|search_flights| FT[Existing flight FunctionTool]
  L -->|search_hotels| HT[Existing hotel FunctionTool]
  L -->|search_activities| AT[Existing activity FunctionTool]
  FT --> S[Existing deterministic search service]
  HT --> S
  AT --> S
  S --> D[Fictional static dataset]
  S --> L
```

## Phase 4 architecture decisions recorded during Phase 4D

Agent-as-Tool was selected in Phase 4D and is implemented in Phase 4E above. The diagram records that intended conversational delegation structure.

```mermaid
flowchart LR
  U[User] --> R[Root assistant]
  R -->|Agent-as-Tool delegation| F[Flight specialist]
  R -->|Agent-as-Tool delegation| H[Hotel specialist]
  R -->|Agent-as-Tool delegation| A[Activity specialist]
  F --> R
  H --> R
  A --> R
```

The finalized research workflow uses graph-based parallel orchestration because flight, hotel, and activity lookups can be independent once their inputs are known. Research execution data will remain separate from saved `travelRequirements`. This graph, state separation, and aggregation are future work; Phase 4D does not start parallel tasks.

```mermaid
flowchart LR
  I[Validated research task] --> G[Future research graph]
  G -->|parallel| F[Flight specialist]
  G -->|parallel| H[Hotel specialist]
  G -->|parallel| A[Activity specialist]
  F --> C[Future result aggregation]
  H --> C
  A --> C
```

## Phase 4E: production intake and nested specialists

The former single-agent configuration was the production `travel_assistant` with five directly registered FunctionTools. Its current name remains `travel_assistant`, and the three search tools are now only registered on their corresponding specialists.

```mermaid
flowchart LR
  U[User] --> R[travel_assistant intake]
  R --> M[Gemini 3.5 Flash-Lite]
  R --> UR[update_travel_requirements]
  R --> GR[get_travel_requirements]
  R --> FT[flight_agent AgentTool]
  R --> HT[hotel_agent AgentTool]
  R --> AT[activity_agent AgentTool]
  FT --> FS[search_flights]
  HT --> HS[search_hotels]
  AT --> AS[search_activities]
  FS --> D[Fictional datasets]
  HS --> D
  AS --> D
```

```mermaid
sequenceDiagram
  participant U as User
  participant R as Intake Runner/root
  participant T as AgentTool
  participant C as Child Runner/specialist
  participant F as Search FunctionTool
  U->>R: Search task
  R->>R: Build dynamic root instructions from validated state
  R->>T: function call {request: task-specific text}
  T->>C: Create fresh child session and invoke agent
  C->>F: Search with specialist arguments
  F-->>C: Structured mock dataset result
  C-->>T: Child's final text response
  T-->>R: AgentTool function response
  R-->>U: Root final response
```

```mermaid
flowchart LR
  PS[Parent session state] -->|copy public non-temp state| CS[Ephemeral child session]
  PT[Task-specific AgentTool request] --> CC[Child user message]
  PH[Parent conversation history] -. not forwarded .-> CC
  RI[Root dynamic instructions] -. not forwarded .-> CC
  CS -->|tool Context can read copied state| ST[Specialist tools]
  SD[Child non-internal, non-temp state delta] -->|merge into tool Context| PS
  SS[Search specialists in this phase] -->|no requirements writes| SD
```

Parent requirements remain managed by the two root state tools. The AgentTool implementation copies public parent state to a new child session and merges eligible child deltas back into the parent tool context. Our production search specialists do not write requirements state; tests verify that their search runs leave `travelRequirements` unchanged. Forwarded state does not automatically appear in a specialist's prompt.

```mermaid
flowchart LR
  FT[search FunctionTool response object] -->|child model sees structured result| SM[Specialist model]
  SM -->|final text; no outputSchema| AR[AgentTool result string]
  AR -->|function response| RM[Root model]
  RM --> RF[Final root response]
```

ADK does not yield child Runner events directly as root events; the root receives its AgentTool call and response, with the response based on the child's last content. An empty child result is returned as an empty string. A nested model failure produced an AgentTool response `{result: ""}` in our runtime test, so the root instructions treat empty or unusable output as a failed delegation and must not claim research succeeded.

### Verified SDK and runtime behavior

- ADK 2.6.0 publicly exports `AgentTool`. Its constructor accepts `{ agent, skipSummarization?, includePlugins?, propagateGroundingMetadata? }`.
- The wrapper retains the agent without setting `parentAgent`; it does not add the specialist to the root's `subAgents`. This AgentTool composition does not invoke the BaseAgent single-parent attachment path.
- The tool name and description come from the wrapped agent. Without an agent `inputSchema`, its declaration uses a required string `request`; `runAsync` passes that string as the child user message.
- Source inspection shows a fresh `InMemorySessionService` and child session per tool call, using the parent app name and user ID. Parent conversation events are not copied. Runtime tests confirmed a different child session ID, inherited requirements state, and a child prompt containing only the delegated task.
- Child non-internal, non-`temp:` state deltas are merged into the parent tool context. A test-only state-writing child verified the resulting parent session delta. This is SDK capability; production search specialists do not write state.
- Child events are consumed within `AgentTool`; the root receives the AgentTool response, not the child's individual search tool events.

Official reference: [ADK AgentTool documentation](https://google.github.io/adk-docs/tools-custom/function-tools/) and [TypeScript implementation in google/adk-js](https://github.com/google/adk-js/blob/main/core/src/tools/agent_tool.ts). Installed package declarations and runtime are authoritative for the pinned 2.6.0 behavior in this project.

## Phase 4F: final architecture review

### Specialist responsibility boundaries

```mermaid
flowchart TB
  I[travel_assistant intake: conversation, requirements, delegation, final answer]
  I --> R[update/get travel requirements]
  I --> FT[flight_agent: flight research]
  I --> HT[hotel_agent: hotel research]
  I --> AT[activity_agent: activity research]
  FT --> F[search_flights only]
  HT --> H[search_hotels only]
  AT --> A[search_activities only]
  F --> D[Fictional static datasets]
  H --> D
  A --> D
```

The current production composition contains four agents, six FunctionTools total (three root state/planning tools and one search tool on each specialist), three AgentTools on the root, and 42 fictional dataset records. The root owns user-facing requirements and delegation. Each specialist has only its domain search FunctionTool. Requirements state is process-local through the configured in-memory session service.

### Phase 4 research graph proposal (implemented in Phase 5D)

```mermaid
flowchart LR
  Q[Validated research request] --> G[ADK research graph]
  G -->|independent task| F[Flight research]
  G -->|independent task| H[Hotel research]
  G -->|independent task| A[Activity research]
  F --> C[Structured result contract]
  H --> C
  A --> C
  C --> O[Deterministic aggregation]
```

This diagram records the design proposed at the end of Phase 4. Phase 5D implemented the graph and structured branch aggregation, and Phase 5G integrated it into complete planning. Current runtime details are documented in the Phase 5D and 5G sections below. AgentTool calls alone do not guarantee concurrent execution.

### Phase 4 closure and remaining boundaries

The owner reported all eight Phase 4F Dev UI scenarios as passing. This is user-reported behavioral evidence, not a trace-level audit by Codex. It does not include exact tool calls, arguments, transcripts, timings, call counts, or proof of concurrency. The deterministic suite separately verifies local ADK wiring and behavior with scripted models.

Known AgentTool limitations: conversational specialist results are natural-language text rather than validated output objects, so information may be lost between response layers; AgentTool does not guarantee full context isolation and eligible child state deltas may propagate; child events are not directly emitted in the parent Runner stream; an empty result can ambiguously signal execution failure; nested calls add model work and may add latency/cost; and session persistence remains in-memory. Later Phase 5 adds a separate structured research path and local graph concurrency tests; remote Gemini concurrency remains unverified.

Phase 5 structured contracts, graph orchestration, deterministic budgeting, itinerary planning, complete workflow integration, and failure diagnostics are implemented. Phase 6 — Production Reliability is the next phase; systematic evaluation remains a later learning objective.

## Phase 5A: orchestration concepts

Orchestration defines which steps run, in what order, and how outputs reach dependent steps. Agentic orchestration lets an LLM choose steps; deterministic orchestration follows fixed code and graph edges; hybrid orchestration combines both. The Phase 5B preparation graph is deterministic. It has a dependency chain, no conditional edge, no fan-out/fan-in, and no LLM decision.

## Phase 5B: implemented research preparation graph

The standalone workflow accepts a complete `TravelRequirements` value serialized as JSON text in a Runner user message. The first node decodes the text and validates the decoded object against `travelRequirementsSchema` using its output schema. The second node maps validated values into the three existing search input shapes. The last node applies `researchPreparationOutputSchema`, which reuses all three search schemas, and emits the validated result. The total trip budget is retained in `requirements` and is never mapped to a domain price limit.

```mermaid
flowchart LR
  S[START] --> V[Validate complete requirements]
  V --> P[Prepare flight hotel activity inputs]
  P --> O[Validate and return structured output]
```

```mermaid
flowchart TD
  R[JSON text from Runner message] --> J[JSON decode]
  J -->|travelRequirementsSchema| T[Validated and normalized requirements]
  T --> F[flightSearchSchema: from/to/optional flight preferences]
  T --> H[hotelSearchSchema: city/optional hotel preferences]
  T --> A[activitySearchSchema: city/optional activity preferences]
  T --> O[researchPreparationOutputSchema]
```

```mermaid
flowchart LR
  C[Complete validated travel requirements] --> W[Phase 5B preparation Workflow]
  W -->|prepared flightInput| F[Future flight research]
  W -->|prepared hotelInput| H[Future hotel research]
  W -->|prepared activityInput| A[Future activity research]
  F --> J[Planned graph orchestration and join]
  H --> J
  A --> J
  J --> I[Planned itinerary/research response]
```

The last diagram records the then-future integration design. Phase 5D subsequently implemented the three research nodes and `JoinNode`, and Phase 5G connected the graph to `plan_trip`.

### Installed ADK 2.6.0 API and execution findings

- `Workflow`, `node`, `START`, and `NodeContext` are public exports from `@google/adk`. `WorkflowConfig` takes exactly one of `edges` or `dynamicEntry`; this implementation uses static edges. A chain is expressed as `edges: [[START, validateNode, prepareNode, returnNode]]`.
- `node(handler, options)` wraps a plain TypeScript function. The handler signature is `(context: NodeContext, input)`. `NodeContext` exposes invocation/session information, delta-aware `state`, `emit`, `output`, `route`, and `runNode`; these nodes do not write state or call `runNode`.
- `BaseNode` supports Zod or GenAI schemas for `inputSchema` and `outputSchema`. This workflow uses Zod; in ADK 2.6.0 its node boundary calls Zod `parse`, returns normalized parsed data, and wraps failures as `NodeSchemaValidationError` with the node name and input/output direction.
- The first node's input schema checks that Runner delivered non-empty JSON text. Its output schema reuses `travelRequirementsSchema` to validate and normalize the decoded object. The terminal `researchPreparationOutputSchema` validates the combined output, including its nested flight, hotel, and activity input schemas. The search schemas are applied once at that output boundary rather than parsed again in the preparation node.
- `Runner` accepts a `Workflow` directly as its root. The workflow still uses a session service and a session for invocation/event handling; the tests use `InMemorySessionService`. No LLM is involved because all graph nodes are deterministic function nodes.
- The Runner emits node output events. Tests confirm the event authors appear in validation, preparation, and return order. Invalid requirements reject through Runner as node schema errors; malformed JSON rejects from the decode node; neither produces a terminal success output.

The API was checked against installed declarations and runtime under `node_modules/@google/adk/dist/types/workflow/` and `dist/esm/workflow/`. Official references: [ADK graph workflows](https://google.github.io/adk-docs/graphs/) and [google/adk-js workflow source](https://github.com/google/adk-js/tree/main/core/src/workflow). The installed package is the authority for this project's 2.6.0 behavior; the public docs and repository main branch may evolve.

This workflow produces per-execution outputs only. It does not write `travelRequirements` or any research data to session state, call search services, contact Gemini, run specialist agents, execute branches in parallel, or create an itinerary.

## Phase 5C: structured specialist research path

The existing production conversational agent and AgentTool responses remain natural language. A separate execution service creates a fresh structured version of one existing specialist, uses the same domain FunctionTool, and runs it through a fresh in-memory Runner/session. The validated search input is JSON text in the current user message; `includeContents: 'none'` excludes prior history. No `outputKey` is configured, and each run's session service is discarded.

```mermaid
flowchart LR
  C[Existing conversational AgentTool path] --> S[Specialist natural-language response]
  S --> R[Root conversational response]
```

```mermaid
flowchart TD
  I[Validated domain search input] --> A[Fresh structured specialist]
  A -->|tool call| T[Existing FunctionTool]
  T -->|Runner functionResponse event| V[Application validates source response]
  T -->|authoritative records| M[Model selects record IDs]
  M --> Q[Validate IDs against complete tool result]
  V --> Q
  Q -->|verified| O[Structured ResearchResult with full tool records]
  Q -->|failure| E[Application-controlled error result]
```

```mermaid
flowchart LR
  S[Valid tool call and matching records] --> OK[success: complete authoritative records]
  S0[Valid tool call with empty records] --> NR[no_results]
  I[Invalid input / tool or model failure / invalid output / mismatch] --> ER[error with controlled code]
```

ADK 2.6.0 declares `LlmAgent.inputSchema` for input when an agent is used as a tool; it does not validate ordinary Runner user messages. This path validates inputs with the existing domain search Zod schemas before serializing them as JSON text. `outputSchema` accepts Zod object schemas or Google GenAI `Schema` values and can coexist with tools. `outputKey` is optional and is intentionally absent because research data must not be stored in session state.

In the installed runtime, native response-schema plus tool support is selected for Vertex AI Gemini 2+ models. Otherwise ADK adds a `set_model_response` tool so the specialist can first call its search FunctionTool and then provide schema-constrained output. The local scripted-model request showed both tool declarations, with no `exclusiveMinimum` in the declarations. The fallback tool validates the structured payload with Zod and places it on the response event; application code validates again before use. On the native path, this application validation remains necessary. These are local SDK findings, not proof that Gemini accepts the actual request.

Runner events provide `functionCall` and `functionResponse` parts. The execution service captures the matching search response from those events rather than invoking the search service again. The model emits only `recordIds`; the adapter requires exactly the same unique ID set as the tool response and returns the original complete records in source order. A second search-tool call is treated as ambiguous and rejected, not merged. Tool errors, invalid output, source mismatch, missing tool results, and model failures produce separate controlled error codes; they never become `no_results`.

The application result union is stricter and richer than the model-facing schema. A model response cannot set authoritative status, count, source, error code, or record fields. Complete records are constructed by `src/services/research-result.ts` from validated FunctionTool output. This ID-based communication contract avoids asking the model to copy every field while using referential checks to guard against fabricated, missing, or unexpected IDs.

```mermaid
flowchart TD
  P[Phase 5B preparation output] --> F[Phase 5D flight research node]
  P --> H[Phase 5D hotel research node]
  P --> A[Phase 5D activity research node]
  F --> J[Phase 5D result aggregation]
  H --> J
  A --> J
```

Phase 5C introduced this path independently. Phase 5D consumes it in the graph, and Phase 5G invokes the graph from complete planning. The project owner reports live flight, hotel, and activity research in Phase 5C–5H experiments; evidence details and limits are recorded in `docs/experiments.md`. References: the official [ADK LlmAgent data handling guide](https://google.github.io/adk-docs/agents/llm-agents/#data-handling) and [google/adk-js agent implementation](https://github.com/google/adk-js/tree/main/core/src/agents). The installed 2.6.0 package declarations and runtime were used as the authority for SDK behavior in this project.

## Phase 5D: parallel research workflow

```mermaid
flowchart TD
  S([START]) --> V[Validate complete requirements]
  V --> P[Prepare three search inputs]
  P --> J[JoinNode also receives prepared requirements]
  P --> FI[Select flight input]
  P --> HI[Select hotel input]
  P --> AI[Select activity input]
  FI --> F[Structured flight Runner + FunctionTool]
  HI --> H[Structured hotel Runner + FunctionTool]
  AI --> A[Structured activity Runner + FunctionTool]
  F --> J
  H --> J
  A --> J
  J --> G[Validate and aggregate all outcomes]
```

The `JoinNode` has four required predecessors: the preparation node (to carry validated requirements into per-execution output) and each research node. It waits until all have completed, then supplies an object keyed by predecessor name. Each research input projection keeps unrelated filters out of its specialist invocation. All result data is local to one graph invocation; the workflow does not write session state.

```mermaid
flowchart LR
  R[One requirements object] --> F[Flight branch]
  R --> H[Hotel branch]
  R --> A[Activity branch]
  F --> B{Join barrier}
  H --> B
  A --> B
  B --> G[Aggregate status and preserve each domain outcome]
```

```mermaid
flowchart TD
  I[One workflow invocation] --> F[Flight input only]
  I --> H[Hotel input only]
  I --> A[Activity input only]
  F --> FR[Fresh specialist Runner and session]
  H --> HR[Fresh specialist Runner and session]
  A --> AR[Fresh specialist Runner and session]
  FR --> O[Invocation-local graph outputs]
  HR --> O
  AR --> O
  O -. no shared result cache or session keys .-> X[Other invocations]
```

```mermaid
sequenceDiagram
  participant W as ADK Workflow scheduler
  participant F as Flight branch
  participant H as Hotel branch
  participant A as Activity branch
  participant J as JoinNode
  participant G as Aggregator
  W->>F: schedule branch
  W->>H: schedule branch
  W->>A: schedule branch
  F-->>W: complete output
  W->>J: record arrival (barrier waits)
  A-->>W: complete output
  W->>J: record arrival (barrier waits)
  H-->>W: complete output
  W->>J: final required arrival
  J->>G: predecessor-name/output map
  G-->>W: validated aggregate once
```

```mermaid
flowchart TD
  N[No error branches] --> S[success]
  P[One or two error branches] --> PF[partial_failure]
  E[Three error branches] --> ER[error]
  Z[no_results is a completed search] --> N
```

`success` means all research executions completed, including empty searches. It makes no claim about feasibility, budget sufficiency, or an itinerary. Expected research errors remain domain result values and permit partial results. Unexpected node or graph failures reject the invocation explicitly.

The installed ADK 2.6.0 exports `Workflow`, `node`, `START`, and `JoinNode` from its workflow entry point used by this project. Static edge arrays support fan-out via a nested array. `Workflow` accepts `maxConcurrency`; source schedules ready nodes as asynchronous tasks and processes completions with a race loop. `JoinNode.requiresAllPredecessors` is true; the scheduler buffers arrival names, waits for each predecessor status to become completed, and passes a map of names to outputs. A successful DAG join fires once after its fixed predecessors complete. Node input/output Zod schemas run at node boundaries; thrown node errors shut down siblings and propagate through Runner, while returned domain error values continue normally. The ADK Workflow remains marked experimental.

Tests use promise gates to prove all three branches start before any gate is released; they then release branches in different order and observe the join only after the final completion. This demonstrates asynchronous overlap in the local ADK graph scheduler, not concurrent execution by remote Gemini servers. `maxConcurrency: 3` bounds graph-scheduled nodes but is not a rate limiter for each child Runner's internal calls. The project owner reports a successful `npm run experiment:parallel-research` run; available observations do not establish branch order, every branch event, remote concurrency, or performance. The experiment may consume several model requests or hit rate limits.

```mermaid
flowchart LR
  T[Phase 5D aggregate result] --> B[Phase 5E deterministic budget calculation]
  B --> I[Phase 5G plan_trip integration]
```

The project owner reports a live opt-in experiment returned three direct flights, one hotel, and one free activity with overall `success` and preserved requirements. Later, the owner reported all ten Phase 5H scenarios passed. These reports do not establish remote Gemini parallelism or unreported trace detail. Controlled tests separately verify local asynchronous overlap. The Phase 5D graph is invoked by the production complete-planning path in Phase 5G and reuses the Phase 5B preparation nodes and Phase 5C structured research services. References: [ADK TypeScript guides](https://github.com/google/adk-js/tree/main/docs/guides), [ADK workflow graph implementation](https://github.com/google/adk-js/tree/main/core/src/workflow), and the [ADK graph workflow guide](https://google.github.io/adk-docs/graphs/). Installed package 2.6.0 source was checked for runtime claims.

## Phase 5E: deterministic budget calculator

The calculator is a standalone service. It validates an aggregate and an ID-only selection, resolves those IDs only in the corresponding current research results, and calculates a validated expense breakdown. It does not search again or call an agent.

```mermaid
flowchart LR
  R[Validated TravelResearchResult] --> V[Validate research and selected IDs]
  S[ItinerarySelection: IDs only] --> V
  V --> L[Resolve against current successful branches]
  L --> C[Calculate INR subtotals and quantities]
  C --> O[Validate BudgetCalculationResult]
```

```mermaid
flowchart TD
  F[One outbound fare per person] --> FM[fare × travellers]
  H[Room rate per night] --> HM[rate × rooms × nights]
  A[Sum activity prices per person] --> AM[sum × travellers]
  FM --> T[Total modelled expenses]
  HM --> T
  AM --> T
  B[Total trip budget] --> Q[remaining = budget − total]
  T --> Q
  Q --> X{total ≤ budget?}
```

`src/services/budget-calculator.ts` owns the rules. Strict contracts live in `src/schemas/itinerary-selection.schema.ts` and `src/schemas/budget-calculation.schema.ts`. The calculator trusts the validated current research boundary; schema validation alone cannot prove provenance for arbitrary external records.

For overnight trips, rooms are `ceil(travellers / 2)` and nights are `durationDays - 1`. Two-person room occupancy is a simplified application assumption, not actual hotel capacity or inventory. One-day trips use zero rooms/nights and require `hotelId: null`. The subtotal excludes return flights, meals, local transport, taxes/fees, insurance, and other unmodelled expenses, so it is not a guaranteed complete trip cost. The service was introduced independently in Phase 5E and is reused by Phase 5F and the integrated Phase 5G path.

```mermaid
flowchart LR
  G[Phase 5D research result] --> B[Phase 5E deterministic calculator]
  B --> I[Phase 5G plan_trip integration]
```

## Phase 5F: standalone Itinerary Agent

```mermaid
flowchart TD
  R[TravelResearchResult] --> V[Validate research contract]
  V --> Q{Required research ready?}
  Q -->|No| D[insufficient_research with no-results/error diagnostics]
  Q -->|Yes| C[Assemble deterministic context]
  C --> A[Fresh Itinerary Agent + Runner/session]
  A --> S[Structured ID-only selection]
  S --> Z[Strict application validation]
  Z --> B[Existing deterministic budget calculator]
  B --> O[success or over_budget result]
```

```mermaid
flowchart LR
  RR[Validated requirements] --> CT[Planning context]
  F[Successful flight records] --> CT
  H[Successful hotel records] --> CT
  A[Successful activity records] --> CT
  E[Research outcome statuses] --> CT
  CT --> M[Model returns only IDs]
  M --> X[Resolve against the same research result]
  X --> BC[Calculate and validate expenses]
```

`src/services/itinerary-planning.ts` validates readiness before creating a model run. Flights are always required; hotels are required only for overnight trips. Activity results are optional. Completed no-results searches and failed branches remain distinguishable in insufficient-research diagnostics. A one-day trip supplies `hotelId: null` as the required selection.

`src/services/itinerary-context.ts` builds a new JSON context from successful domain records only. It excludes prior conversation, datasets, credentials, and unrelated state. Research values remain data, even when a record description resembles an instruction; this separation reduces confusion but is not a security guarantee. The model receives rules and selection constraints with the records.

The fresh `itinerary_agent` has no tools and no `outputKey`. In installed ADK 2.6.0, its Zod `outputSchema` is converted to a model response schema; tests inspect the actual scripted model request and confirm `hotelId` is nullable. The project owner later reported a successful live Gemini request and structured selection for an overnight trip. That experiment does not test live `null` hotel handling or establish compatibility for every response. The application still parses the output with `itinerarySelectionSchema`, resolves every ID, then calls `calculateTravelBudget`.

```mermaid
flowchart TD
  S[Validated selection] --> BC[Existing Phase 5E calculator]
  BC -->|within budget| OK[success]
  BC -->|over budget| OVER[over_budget]
  RESEARCH[Missing required research] --> INSUFF[insufficient_research]
  INVALID[Invalid research, output, selection, or calculation] --> ERR[error with controlled code]
```

`success` means this selected combination's modelled subtotal fits the stated budget. It does not show that the trip is completely affordable or that the choice is optimal. The application does not search alternatives, retry, or replan. This was introduced as a standalone path in Phase 5F; Phase 5G now invokes the same service through `plan_trip` without changing its selection or calculator rules.

## Phase 5H: diagnostics and live closure

The shared structured research executor in `src/services/structured-research.ts` emits allowlisted terminal diagnostics only when `TRAVEL_RESEARCH_DEBUG=true`. Fields describe domain, execution stage, available error metadata, correlation/invocation IDs, and whether expected tool/output events were observed. Diagnostic output is best-effort and does not change public result contracts. It does not print prompts, full arguments/results, or raw provider bodies.

The owner reports all ten Phase 5H live scenarios passed. The first complete-planning and multi-turn attempts had partial Hotel Agent failures, then passed on retest. The original failure could not be reproduced; its cause remains unknown, transient failure is only a hypothesis, rate limiting is unconfirmed, and the live failure-diagnostic path has not been exercised. No model, schema, concurrency, or search behavior changes were needed. See `docs/experiments.md` for the user-reported outcome list and evidence limits.

Phases 5A–5H complete the workflow-orchestration learning phase. The automated suite passes 213 tests; they are deterministic local checks, not live behavioral evidence. Known limits remain: ADK `Workflow` is experimental, no automatic retries/fallback/replanning exist, planning results are not persisted, calculator costs cover only modelled expenses, and itinerary selection is not guaranteed globally optimal. Phase 6 — Production Reliability is next.

## Phase 6B: structured research error classification

Classification is an internal layer inside the structured research executor only. `src/services/structured-research.ts` turns known validation/output/tool failures, ADK error events, and caught Runner exceptions into a safe normalized classification. Existing public `ResearchResult` values and error codes do not change. Classification is returned alongside the internal detailed execution outcome for future recovery policy; it does not initiate recovery.

Each research execution creates a new `ResearchErrorCapturePlugin` and registers it with its own Runner. The ADK 2.6.0 `onModelErrorCallback` and `onToolErrorCallback` receive the original `Error`; each callback classifies allowlisted evidence and returns `undefined`, leaving ADK's default model error event or tool error response in place. The plugin stores only normalized classifications scoped to invocation IDs. It does not keep prompts, arguments, results, raw messages, or shared global error state.

```mermaid
flowchart LR
  E[Original model/tool exception] --> P[Execution-scoped plugin]
  A[ADK error event] --> C[Deterministic classifier]
  P --> C
  V[Known application failure] --> C
  C --> N[Strict ClassifiedError]
  N --> I[Internal research outcome]
  I --> R[Existing public ResearchResult mapping]
  I -. optional safe fields .-> D[Opt-in local diagnostics]
```

Evidence precedence is conservative: known application stage determines application-created validation or output failures; for a single error event in one invocation, a captured recognized original exception is preferred; ambiguous or lossy event evidence is classified from allowlisted `errorCode`; message text is never evidence. Unknown and unsupported codes are non-retryable. Generic 429 is conditional. No structured evidence currently distinguishes temporary throttling from exhausted quota, and `RESOURCE_EXHAUSTED` alone is intentionally ambiguous.

The label `retryable` describes a possible future policy decision; it does not authorize an attempt. Phase 6B adds no retry, backoff, timeout, cancellation, concurrency, fallback-model, or replanning behavior. `runner.close()` remains in its existing `finally` path; its rejection is still propagated and is not reclassified as an ordinary research result.

## Phase 6C: bounded retries at the research boundary

The graph's flight, hotel, and activity branch executors now call the retry-enabled research wrappers in `src/services/research-retry.ts`. Each wrapper invokes the existing detailed single-attempt operation. A retryable error may start another isolated specialist execution; success, `no_results`, conditional, non-retryable, or unclassified outcomes end the branch immediately. The join still receives exactly one final domain result from each branch. A hotel retry does not rerun successful flight or activity branches.

```mermaid
flowchart LR
  N[One research graph branch] --> W[Domain retry wrapper]
  W --> A[Attempt 1: fresh agent, Runner, session, plugin]
  A -->|retryable + attempts remain| B[Backoff then jitter]
  B --> C[Next fresh attempt]
  A -->|success, no_results, conditional, non-retryable, unknown, or exhausted| F[Final domain result]
  C --> F
  F --> J[Existing JoinNode and aggregation]
```

The strict policy in `src/schemas/retry-policy.schema.ts` allows at most 10 total attempts and timer values up to 120,000 ms. The immutable default is three total attempts (two additional retries), 1,000 ms initial backoff, multiplier 2, 10,000 ms maximum base backoff, and full jitter. Exponential backoff is capped before jitter. Full jitter requests `floor(cappedBackoff × randomValue)` milliseconds for a random value in `[0, 1)`; no-jitter requests `floor(cappedBackoff)`. The calculated backoff may be fractional when the multiplier is fractional; requested sleep is always an integer. This requested delay is not total execution time: each attempt's model/tool work adds duration, and there is no overall timeout.

```mermaid
sequenceDiagram
  participant G as Research graph branch
  participant X as Retry executor
  participant R as Structured research single attempt
  participant A as Fresh ADK Runner/session/plugin
  G->>X: validated domain input
  loop until terminal result or attempts exhausted
    X->>R: cloned validated input + attempt ID
    R->>A: execute specialist and FunctionTool
    A-->>R: public result + internal Phase 6B classification
    R-->>X: attempt outcome
    alt retryable and attempt remains
      X->>X: capped exponential backoff + configured jitter
    else terminal outcome
      X-->>G: final public domain result
    end
  end
```

`run*ResearchWithRetryDetailed` returns internal attempt metadata; `run*ResearchWithRetry` returns only the unchanged public research result for the graph. The existing single-attempt APIs do not retry. Each attempt gets a cloned snapshot of the same validated search input and a distinct execution ID; counters and metadata are local to one wrapper call.

Only `retryability: retryable` is eligible. Generic HTTP 429 stays conditional. No retry is attempted for missing/invalid classification, tool failures, invalid input, structured-output validation, no-results, or unexpected exceptions. A later attempt is reclassified from its own outcome; an earlier retryable failure does not make a later conditional failure retryable. Exhaustion preserves the last public result and classification. A thrown operation/sleep/random error propagates; `runner.close()` rejection remains outside the structured executor's catch and continues to propagate.

Retry diagnostics are best-effort and remain gated by `TRAVEL_RESEARCH_DEBUG=true`. They associate attempts with a retry correlation ID and distinct attempt execution IDs, and include only allowlisted status, classification, timing request, and termination fields. They do not change retry decisions. ADK/GenAI HTTP retry options remain unconfigured; a research attempt may itself make multiple model requests, so attempt counts are not HTTP request counts. Graph topology and `maxConcurrency` remain unchanged.
## Phase 6D: cooperative research timeouts and cancellation

Each research branch owns a monotonic 45-second deadline shared by its attempts and backoff. Each attempt gets a fresh AbortController and a 20-second timeout, shortened when less branch time remains. The signal flows from `plan_trip` through the nested Runner and workflow node into the branch retry wrapper and structured research Runner.

```mermaid
flowchart TD
  P[plan_trip Context signal] --> R[Nested planning Runner]
  R --> W[Research Workflow]
  W --> N[NodeContext.abortSignal]
  N --> B[Branch deadline and retry executor]
  B --> A[Fresh attempt controller and timeout]
  A --> S[Structured research Runner]
  S --> G[Google GenAI local HTTP transport]
```

Timeouts are cooperative. A timed-out attempt is aborted, then the application waits for its local Runner and cleanup to settle before returning an existing `MODEL_EXECUTION_FAILED` research error. It is never retried. Parent cancellation is propagated as internal `PARENT_CANCELLED` control flow rather than a public research result. Branch timeouts do not abort siblings; parent cancellation does. `Runner.close()` remains cleanup, not cancellation. Arbitrary non-cooperative JavaScript may settle after the deadline; no detached replacement attempt is started.

The 20-second attempt and 45-second branch settings are initial project defaults, not measured production recommendations. Local HTTP cancellation does not guarantee remote Gemini execution or billing has stopped. The standard GoogleLlm path forwards `AbortSignal`; ADK's optional Interactions path does not in the installed adapter and is not used here.

**Implemented in:** `src/schemas/timeout-policy.schema.ts`, `src/constants/timeout-policy.ts`, `src/services/execution-cancellation.ts`, `src/services/retry-executor.ts`, `src/services/research-retry.ts`, `src/services/structured-research.ts`, `src/workflows/travel-research.nodes.ts`, `src/services/travel-planning.ts`, `src/services/itinerary-planning.ts`, and `src/tools/plan-trip.tool.ts`.
