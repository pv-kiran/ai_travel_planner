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
