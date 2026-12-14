# Phase 1 architecture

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

## Planned Phase 4 architecture (not implemented)

Agent-as-Tool is the planned conversational delegation boundary: the root may later invoke a specialist as a bounded tool. The exact communication contract and runtime context behavior will need testing when integrated.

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
