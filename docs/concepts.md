# Concepts

## Phase 5G — Workflow composition and grounded result propagation

**Workflow composition** combines existing components into a larger use case. Here, `plan_trip` starts the existing ADK research graph, then passes its validated result to the Phase 5F planning service; the existing calculator remains the only financial authority.

**Workflow as a tool** exposes an application operation at the conversational boundary. `plan_trip` accepts `{}` rather than model-generated trip fields, then reads the latest saved requirements from injected `Context`.

**Intent-based routing** is model-driven selection among planning, standalone search, requirements management, and general conversation. A standalone hotel search must not launch full planning. Instructions guide routing but do not guarantee it; the tool readiness guard is deterministic.

**Snapshot consistency** means one execution uses one validated copy of requirements. If session state changes during research, the current run continues on its snapshot and a later call uses the new value.

**Deterministic result enrichment** resolves selected IDs from the exact research branches used for planning, then returns authoritative full records with the existing budget result. No original dataset fallback or second search occurs.

**Response grounding** means the root receives structured selected records, expenses, statuses, and diagnostics. The final prose remains LLM-generated and is not guaranteed accurate merely because the tool result is validated.

**Integration testing** checks components together. **End-to-end testing** follows the actual root Runner through `plan_trip`, the ADK graph, specialist Runner calls, FunctionTools, itinerary model, calculator, and enrichment. Scripted models verify runtime wiring, not live Gemini routing or language quality.

Implementation: `src/tools/plan-trip.tool.ts` (guard and Context), `src/services/travel-planning.ts` (composition and isolated workflow Runner), `src/schemas/travel-plan.schema.ts` (outcomes and enrichment), and `tests/end-to-end-planning.test.mjs` (complete scripted path).

## Agent

An agent combines a model with instructions and optional capabilities. Here, `rootAgent` in `agent.ts` gives Gemini a travel assistant role and clear limits.

## Model

A model generates language from the conversation. The current `agent.ts` configuration passes `gemini-3.5-flash-lite` to ADK; the selected model can change while the agent's tools and instructions remain the same.

## Session

A session stores one conversation's history and state. The Dev UI creates and displays sessions as you chat. For example, the follow-up "We prefer trains" stays in the same session as the earlier destination request.

## Runner

The Runner coordinates an agent run: it receives a message, connects it to a session, executes the agent, and exposes its events. ADK DevTools provides this for the local Dev UI.

For example, a Runner can send a user's "Plan a weekend in Kyoto" message to the agent and yield the resulting response event.

## Environment variable

An environment variable holds configuration outside source code. `GOOGLE_GENAI_API_KEY` lets ADK authenticate without putting a secret in `agent.ts`.

## Event

An event is one recorded item in a session, such as a user's message or the agent's response. The Dev UI's event history lets you inspect these items after a run.

## Mock data

Mock data is sample information written for development, not gathered from a live service. For example, the listed flight fares are fictional INR values, not prices a traveler can book.

## Data source

A data source is where an application's information comes from. In this phase, the source is the TypeScript files in `src/data/`; no external travel API is queried.

## Data model

A data model describes the fields an item must have. For example, `Flight` requires an ID, route, times, duration, fare, and stop count.

## Static dataset

A static dataset is a fixed list included in the code. `mockHotels` is an exported array that stays the same until a developer changes the source file.

## Test fixture

A test fixture is prepared sample data that can be reused while checking behavior. These mock records can serve as fixtures for later search logic; this phase does not add search behavior or a test framework.

## Why mock data first?

Mock data keeps early development predictable and avoids API credentials, network calls, and live inventory changes. It also makes it clear that the agent must not present these records as current offers.

## Pure function

A pure function depends only on its input and does not change outside state. For example, `searchHotels({ city: 'Goa' })` filters the same local records and returns a new result array without editing `mockHotels`.

## Deterministic filtering

Deterministic filtering gives the same ordered output for the same input. Search text is trimmed and compared without case; matching records sort by price, then ID.

## Separation of concerns

Separation of concerns keeps one part of a program responsible for one job. The search modules read local datasets and contain no ADK or model calls; a future caller can use them independently.

## Optional filter

An optional filter narrows results only when supplied. For example, `{ from: 'Kochi', to: 'Goa', maxStops: 0 }` returns direct flights; a zero value remains a real filter.

## Edge case

An edge case is an input at a boundary or an unusual value. Examples include a zero budget, an unknown city, or an exact maximum price; these searches return valid matches or an empty array without mutating data.

## Unit test

A unit test checks a small piece of behavior in isolation. The built-in Node test runner verifies that a zero activity budget returns free activities and that repeated searches give the same result.

## Runtime validation

Runtime validation checks actual values while a program runs. A TypeScript type catches mistakes during development, while a Zod schema can reject malformed data received from a caller.

## Schema

A schema describes allowed data and checks it at runtime. For example, the hotel schema requires a non-empty city and constrains `minRating` to 0 through 5.

## TypeScript type vs. Zod schema

A TypeScript type is removed when code is compiled; it cannot check external input at runtime. A Zod schema remains executable. In this project, the schema also defines the input type through `z.infer`.

## Required and optional fields

A required field must be present; an optional field may be omitted. For example, flight `from` and `to` are required, while `maxStops` is optional. Omission adds no default.

## Schema constraint

A constraint limits valid values. `maxStops` must be a non-negative integer; `maxDurationHours`, when provided, must be greater than zero. `.strict()` rejects unknown object fields.

## `parse` and `safeParse`

`parse` returns validated data or throws a Zod error. `safeParse` returns a success or failure result. For untrusted input, branch on `success` before calling a search function.

## Type inference and single source of truth

`z.infer<typeof flightSearchSchema>` derives the TypeScript input type from the schema. This keeps runtime rules and compile-time types aligned without maintaining two field lists.

## Input validation as an agent guardrail

Before the agent invokes search, ADK validates proposed arguments. For example, a negative price limit is rejected before it reaches `searchFlights`.

## FunctionTool

An ADK `FunctionTool` wraps ordinary code so an agent can call it. Here, `search_flights` wraps `searchFlights` and returns a structured object with a source, count, and records.

## Tool definition and registration

A tool definition gives the model a name, description, and parameter schema, plus an execute callback. Registration makes the tool available to an agent by adding it to `rootAgent`'s `tools` array.

## Tool selection and argument generation

The model decides whether a tool helps answer the user's request, then generates arguments matching its schema. A request for direct flights may become `{ from: 'Kochi', to: 'Goa', maxStops: 0 }`. Missing required details should be requested from the user.

## Tool execution and response

ADK validates arguments and calls the execute function. The callback returns a structured result, such as `{ source: 'mock_dataset', count: 0, flights: [] }`; an empty result is still a successful response.

## Agentic loop and two-call lifecycle

An agentic loop lets the model request a tool, lets ADK execute it, then gives the tool result back to the model to compose an answer. A common lifecycle uses one model call to select the tool and a second model call to explain the result. A general question may need only one model call and no tool.

## Grounding

Grounding means tying an answer to supplied evidence. Flight records and prices reported by this assistant should come from the tool response. These records are fictional, so they are not evidence of current availability or bookable fares.

## Execution tracing

Execution tracing means inspecting the sequence of events in a run. In the Dev UI, open the session event history to inspect the model's tool call and arguments, the tool response, and the final answer.

## Adapter pattern

An adapter connects one interface to another. This FunctionTool adapts the existing deterministic search function to ADK's tool interface without putting ADK logic inside the search service.

## Multiple tool registration and selection

Registration gives one agent a set of available tools. The model selects a tool only when it judges one useful. For example, a direct-flight definition needs no search, while a request for Goa hotels can select `search_hotels`.

## Multiple tool calls

A model response can request one or more tools. A request for flights and hotels may produce calls to `search_flights` and `search_hotels`. Merely registering both does not guarantee the model will choose either or call both.

## Sequential and parallel execution

Sequential calls run in separate turns when a later call depends on an earlier result. Parallel calls can run together when the model emits independent calls in the same response. In installed ADK 2.6.0, the runtime dispatches that same-response call list together; the agent does not add custom orchestration.

## Result aggregation

Aggregation gathers tool responses so the model can use them together. For example, flight and hotel records can be returned to the model in one merged tool-response event. The model then presents them clearly; this project does not calculate a trip total.

## Execution trace and observability

An execution trace is the ordered record of work in a run, such as model events, tool calls, arguments, and tool responses. Observability means using available traces, logs, and metrics to understand what happened. In the Dev UI, inspect a session's events to follow a tool call to its result. Phase 2F did not preserve exact trace exports.

### Logs, metrics, and traces

Logs are individual recorded messages, metrics are numeric measurements over time, and traces connect steps in one run. For example, response duration is a metric; a tool-call event is part of a trace. Seeing these in a UI does not mean a custom logging or metrics system was added.

## Tool selection and argument accuracy

Tool selection accuracy asks whether the agent chose the appropriate tool. Argument accuracy asks whether generated inputs match the user's request. For example, a Goa hotel request should select `search_hotels` and use `city: 'Goa'`.

Runtime validation versus argument accuracy: validation can reject an invalid type or negative price, but a valid `city: 'Delhi'` can still be inaccurate for a request about Goa. Validation checks contract shape and constraints, not user intent.

## Grounding and hallucination

Grounding means basing an answer on available evidence, such as returned mock records. A hallucination is an unsupported claim, such as inventing London hotel records after a search returns none. Accurate arguments do not guarantee a grounded final answer; compare both tool inputs and the final response with the request and tool result.

## Multiple calls and execution order

Multiple tool calls means more than one tool was requested. Sequential execution means a later call happens after an earlier result; parallel execution means independent calls overlap. A trace must show the grouping or timing before concurrency can be claimed. In Phase 2F the user confirmed three-tool selection and result aggregation, but did not record enough evidence to determine parallelism.

## Agent latency

Agent latency is elapsed time for an agent response or one of its stages. Measure the same kind of request consistently to compare runs. In Phase 2F, timing information was inspected, but exact measurements and call counts were not recorded, so no performance conclusion is available.

## Context retention and session isolation

Context retention is using earlier turns from the same conversation. Session isolation means a new conversation does not automatically reuse another session's conversation history. Phase 2F showed Goa being reused within one conversation and requested again in a fresh session. Conversation history is distinct from explicit application state, such as a separately stored trip object; this project did not add custom state management.

## Deterministic and behavioural testing

Deterministic tests repeat known inputs and expect stable outputs, such as checking that a fixed hotel search returns the same records. Behavioural tests check an agent's response to a natural-language scenario, such as whether it asks for a missing city. Behavioural results can vary with model output, so manual observations should be recorded precisely and labeled as such. The automated suite remains deterministic; Phase 2F's Dev UI checks were behavioral experiments.

## Adversarial testing

Adversarial testing gives the system a prompt that pressures it to break a rule. For example, ask it to invent hotels when London search returns none. Check whether the answer remains grounded in the actual tool result; do not treat one successful refusal as proof of every safety property.

## Phase 3 concepts

The concepts below explain the progression from context and sessions to state and travel requirements. Phases 3D–3F implement deterministic requirements handling, state-aware tools, and agent integration. Live Gemini behavior testing remains for Phase 3G.

## Phase 3A — Context engineering

**Context** is the information available to a model for one request. For example, “Goa” from earlier conversation turns may help interpret “find hotels there.”

**Context engineering** is choosing and arranging useful information for the request. **Prompt engineering** focuses on instructions and wording; context engineering also considers history and state. A trip requirement object could supply the latest confirmed destination without replaying every earlier turn.

**Tokens** are units used to represent text and other content to a model. A **context window** is the maximum material a model can process for one request. More history is not always better: irrelevant earlier messages consume space and can distract.

An **LLM is stateless between calls by itself**: it does not automatically remember an earlier request. An application can send **conversation history** again, or provide **application state** such as a saved destination. **Memory** is information retained for later use; in this project, persistent ADK-backed memory/state is not implemented by Phase 3D.

**Context writing** saves a useful fact, **selection** chooses relevant facts, **compression** summarizes them, and **isolation** keeps one user's or session's context from leaking into another. For example, store “destination: Goa,” include it in a same-session follow-up, and do not carry it into a fresh session. **Context rot** is loss of relevance or accuracy as old context grows; stale dates or a replaced destination should not override newer confirmed requirements.

## Phase 3B — Sessions and events

A **session** groups one conversation's state and events. A **session identifier** distinguishes it; in ADK the session is also associated with an application and user identifier. For example, two chats by the same user can have different session IDs and separate histories.

An **event** is a recorded item such as user content, model output, or a tool call/result. ADK's `BaseSessionService` is the session-service abstraction; `InMemorySessionService` is a concrete implementation verified in the installed ADK 2.6.0 declarations. **Session persistence** means retaining state and events so a conversation can resume. In-memory storage can resume while the process and service instance remain alive, but it is lost on process restart.

A **Runner** coordinates an agent invocation using a session service. An **invocation** is one run of the agent, often triggered by one user message; it can emit multiple events. **Resumption** loads the same app/user/session record and continues its history. A fresh session starts separately. Phase 3D does not configure a Runner or session service.

## Phase 3C — Session state (conceptual for this project)

**State scopes** describe how widely state is shared. ADK 2.6.0's `State` declarations identify unprefixed session state and the `app:`, `user:`, and `temp:` prefixes for application, user, and temporary scopes. For example, trip requirements belong to one session, while a user preference may be user-scoped. Temporary state is for run-local information and should not be treated as durable.

ADK **Context** exposes run/session information and mutable state to eligible callbacks and tools. **ReadonlyContext** is intended for read-only callbacks such as an instruction provider. In installed ADK 2.6.0, `ReadonlyContext.state` is typed `Readonly<State>`, but its runtime wrapper still exposes mutator methods; the Phase 3F provider deliberately uses only `has` and `get`. The installed declarations confirm both state APIs; Phase 3E uses `Context` in tools, and Phase 3F uses `ReadonlyContext` in the dynamic instruction provider.

For the planned ADK integration, the partial trip object will be stored under one nested `travelRequirements` key in session state. This keeps it separate from framework metadata and derived summaries; Phase 3D only defines the object and merge rules.

A **managed state update** writes through the state object so ADK can track changes. A **state delta** is the set of pending key changes associated with an event. A **state-aware tool** reads or updates contextual state rather than relying only on explicit arguments. The Phase 3E update tool merges a destination into `travelRequirements` and emits a state delta.

**Instruction templating** inserts state values into a prompt template. A **dynamic instruction provider** is a function that builds instructions from a `ReadonlyContext`; the ADK 2.6.0 `InstructionProvider` type is declared as a function receiving that context. Phase 3F uses it to add a validated travel-requirements snapshot to each model request. An **output key** is an `LlmAgent` option for saving an agent reply under a state key; this project does not configure one.

**State serialization** converts state to a transportable form for storage; values should be plain JSON-compatible data. **Partial updates** change selected fields while preserving others. **State validation** checks shape and business rules before writing. **State invalidation** removes or refreshes derived information when its source changes, such as clearing researched hotel results after a destination change.

**Race conditions** occur when overlapping operations read the same old state and overwrite each other's updates. If two tools update preferences concurrently, one patch could erase another unless updates are coordinated or merged against the latest value. Phase 3D's pure merge is deterministic but does not provide concurrency control or persistent state.

## Phase 3D — Travel requirements

**Information extraction** turns statements into candidate fields. “We are two people going from Kochi to Goa” yields departure, destination, and traveller count; this phase validates supplied values but does not extract them from LLM text.

**Slot filling** collects missing fields over multiple turns. A **partial requirement** may contain only a destination; a **complete requirement** has departure, destination, total budget, traveller count, and duration. `getMissingFields({ destination: 'Goa' })` reports the other four mandatory fields in stable order.

**Business validation** applies product rules beyond basic types. **Cross-field validation** checks relationships between values: departure and destination must differ even after trimming and case folding. Unsupported destinations such as London remain valid requirements; dataset availability is a separate search concern.

**Merge updates** preserve omitted fields and replace supplied ones. An explicit `null` preference means clear that preference; an omitted preference means preserve it. Amenity arrays are replaced, not concatenated. Invalid updates throw `ZodError` and return no partial result.

**Derived state** is calculated from the current requirements rather than saved independently. Missing fields and completeness in `getTravelRequirementsSummary` are derived from validated values. This keeps the schema as the **single source of truth** and avoids stale booleans or field lists.

**Conditional execution** runs a later action only when its prerequisites are met. For example, a future trip-planning step should wait until required fields are complete, while an individual flight search can still use its own route arguments without a complete trip object. Phase 3D supplies the completeness check but does not orchestrate tools or searches.

## Phase 3E — State-aware tool integration

**Context injection** is the runtime providing a `Context` object to a tool callback separately from the model-generated arguments. For example, `FunctionTool.execute(input, toolContext)` receives the user-approved update in `input` and the current session state through `toolContext`.

A **state-aware tool** reads or changes managed state through `Context.state`. `update_travel_requirements` reads and writes the session key `travelRequirements`; `get_travel_requirements` only reads it. The latter is a **read-only tool**: calling it leaves the state delta empty.

A **managed state update** uses `context.state.set(key, value)` rather than mutating a retrieved `Session.state` object. ADK tracks that write in `context.eventActions.stateDelta`; the `SessionService` applies the delta when it appends the event. The automated integration test uses a real `Context`, `createEvent`, and `InMemorySessionService` to observe this path.

**Atomic validation** means the update tool validates the stored value, patch, and merged result before calling `state.set`. A bad route cannot partially overwrite the previous stored value. This is tool-level validation before one state write; it does not provide transaction or concurrency guarantees across simultaneous invocations.

**Idempotency** means repeating an operation has the same effect as performing it once. Re-clearing an absent preference is idempotent: the preference remains absent. Replacing a preference with the same value also leaves the same final requirements.

**Session isolation** keeps unprefixed `travelRequirements` values scoped to the current session. Tests verify that another session or user reads an empty requirements object. The in-memory service retains data in process only.

**Separation of business logic and runtime integration** keeps `mergeTravelRequirements` and summary validation independent of ADK. The FunctionTools adapt that service to Context and state deltas. This phase verifies direct tool execution and session-service event application; it does not test a complete `Runner` lifecycle.

## Phase 3F — State-aware agent integration

**Intent detection** means recognizing what the user wants to do. “What is a direct flight?” is a general question; “Find hotels in Goa” is an independent search; “Plan my trip to Goa” starts requirement collection. The model makes this choice from the request and available tools; the project does not add a separate classifier.

**Conversational slot filling** collects required fields across turns. For example, after saving a destination, the agent asks for the still-missing departure, budget, traveller count, and duration together. Only a successful update tool result counts as stored state.

A **dynamic instruction provider** is a callback accepted by `LlmAgent.instruction` that receives `ReadonlyContext`. The Phase 3F provider validates `travelRequirements`, derives its summary, and adds a small JSON snapshot to the base instructions. It runs whenever ADK prepares a model request, so after an update tool returns, the next model request can receive the newer state. It does not mutate state or expose unrelated keys.

**State injection** makes application state available in a model request. This project builds the snapshot itself rather than relying on `{key}` interpolation. The snapshot is explicitly labeled as user data, and JSON encoding keeps user strings within their value representation; formatting alone cannot guarantee prompt-injection resistance.

**State-aware instructions** tell the agent how to use the snapshot. For example, saved Goa can fill a missing city for “Find hotels for my current trip.” A successful tool response is fresher than an earlier prompt snapshot; when uncertain, the agent can call the getter.

**Conditional tool selection** means calling tools only for relevant intents. A direct flight question needs no tool; an independent hotel search calls `search_hotels`; complete-trip collection calls the update tool and waits for its missing-field/completeness result. Completing requirements does not automatically trigger research.

**Context prioritization** chooses the strongest relevant source for a field. For a search, an explicitly named Delhi city takes priority over a saved Goa trip destination, while Goa remains in state. For a trip update, only newly supplied values are merged into saved requirements.

**Sequential dependent tool calls** wait for an earlier tool result before starting a dependent action. After `update_travel_requirements`, the next model round sees its result and refreshed state before any state-dependent search. ADK can process independent calls together, so the instructions prohibit batching a dependent getter/search with an update.

**Deterministic Runner testing** runs the real ADK `Runner`, production tools, `Context`, and `InMemorySessionService` with a local scripted `BaseLlm`. A scripted response such as a fixed `update_travel_requirements` function call makes event and persistence behavior repeatable without Gemini.

An **integration test** verifies components work together: the Runner executes the scripted tool call and persists its state delta. A **behavioral test** asks a live model to choose tools and extract arguments. Scripted integration tests cannot prove that Gemini will select the right tool, understand user intent, or follow the instructions; those checks are reserved for Phase 3G.

## Phase 3G — Live behavioral review

The user reports that ADK Dev UI experiments with the configured agent showed the expected behavior for live tool declaration use, conversational slot filling, state updates and freshness, optional preference changes, independent searches, invalid updates, session isolation, completion, and grounded responses. These are high-level user-reported observations, not results independently repeated by the reviewer.

The model was changed to `gemini-3.5-flash-lite` before the experiments because the user's previous model had exhausted its daily quota. No exact prompts, tool arguments, individual event traces, response text, timings, or per-scenario evidence were supplied. The scripted Runner tests remain the reproducible integration checks; the Dev UI report is the only Phase 3G behavioral evidence.

## Phase 4A–4D — Agent architecture and specialization

A **single-agent system** has one agent handle a request; a **multi-agent system** divides work among agents. The production app still has one root agent. Defining additional agents does not connect them automatically.

**Specialization** gives an agent a narrow job: `flight_agent` searches only fictional flight records. This is **separation of concerns**—flight instructions and capability live separately from hotel and activity behavior. A **FunctionTool** is a bounded code operation such as search; an **agent** combines a model, instructions, and tools to interpret a task.

A **root agent** starts an ADK agent tree; a **sub-agent** is attached below a parent. A **factory** creates a configured instance. Phase 4D factories return fresh standalone agents. ADK 2.6.0 assigns parent ownership when a parent is constructed with sub-agents and rejects an agent instance that already has a parent. No composition is performed in this phase.

**Agent communication** passes task input or results between agents. **Delegation** assigns work to another agent; a **handoff** transfers control in an agent tree. **Agent-as-Tool** exposes an agent through a tool interface. During Phase 4D these were future design decisions; Phase 4E now implements AgentTool delegation. For example, the intake agent calls `flight_agent` with a focused route request. Handoffs remain unimplemented.

A **supervisor-worker pattern** has a coordinator assign focused tasks and combine results. **Agent routing** chooses the recipient: deterministic routing uses fixed rules, while LLM-based routing asks a model to choose. Phase 4D adds no routing or coordinator.

A **communication contract** describes task inputs and result shape. Search FunctionTools already have typed inputs and structured results; a future agent-to-agent contract remains to be designed. **Context isolation** limits prior history or state available to an agent. Focused instructions alone do not guarantee runtime isolation.

**Shared state** is data available across components; **state ownership** says which component may update it. Saved trip requirements remain handled by the production requirement tools. Specialists have no requirements tools, and Runner tests verify that their searches leave seeded requirements unchanged.

**Sequential execution** waits for one operation to finish before starting a dependent one. **Parallel execution** runs independent work concurrently. Phase 4D specialists were independent agents; Phase 5D later implemented the graph that researches flights, hotels, and activities after inputs are prepared, then aggregates outcomes.

The finalized design uses Agent-as-Tool for conversational delegation and an ADK graph for complete-trip research. Phase 5D/5G implement the graph execution data separately from saved `travelRequirements`, which remains the source for user-approved trip requirements. This preserves state ownership across conversations and workflow invocations.

**Agent composition** combines instances into a larger system. Because ADK agents can have only one parent, fresh factory instances are suitable for future composition. **Least privilege** gives an agent only needed capabilities: the flight specialist has `search_flights`, not hotel, activity, or requirements tools.

An **agent-level test** checks configuration and runtime execution. Here, a real ADK Runner and FunctionTool run with a scripted model, verifying events, results, and state preservation. It does not verify live Gemini tool choice, argument extraction, clarification quality, domain adherence, or grounding. Multi-agent systems can divide work and run independent tasks concurrently, but add routing, communication, context, and failure-handling complexity.

Phase 4D added standalone specialists and deterministic tests. Phase 4E integrated them using AgentTool. Phase 5 later added structured research contracts and graph orchestration.

## Phase 4E — AgentTool delegation

An ADK **AgentTool** wraps a `BaseAgent` so the parent model can invoke it as a tool. A **FunctionTool** calls a bounded code function; an AgentTool runs another agent, which may call its own FunctionTools. Here, the root invokes `hotel_agent` with `{ request: "Search hotels in Delhi under INR 2,100 per room per night." }`.

**Nested agent invocation** means the parent Runner executes the AgentTool, which creates a child Runner and runs the specialist. The wrapped agent's `name` and `description` become the tool declaration. Without an agent `inputSchema`, ADK 2.6.0 declares one required string field named `request`.

**Conversational delegation** passes a focused task to a specialist while the intake agent remains responsible for the user conversation. The intake agent passes the explicit city, route, and applicable filters in the request. Multiple specialists may be invoked for one request; this does not establish that their executions are parallel.

**Context propagation** is information ADK deliberately copies between parent and child execution. In 2.6.0, AgentTool creates a new in-memory child session with the same app and user identifiers, copies public non-temporary parent state, and merges qualifying child state deltas into the parent tool context. **Context isolation** is not automatic: although parent conversation events and the dynamic root instruction are not forwarded in the child prompt, copied state is visible to child tools. Tests confirmed the child request contains the delegated message only and can read copied state through Context.

The child receives a **separate invocation and session ID**, not the parent's event history. The child model sees the request string as its user message. Parent state such as `travelRequirements` exists in the child session, but these static specialist instructions do not render it into the model prompt; the intake agent therefore passes relevant values explicitly.

**Agent result handling** returns the child's last content as the AgentTool result when no output schema is configured. The specialist first sees the structured FunctionTool response and produces final text; the root then sees that text, rather than the raw structured search object or every child event. A child with no content returns an empty string.

An **execution trace** from the root shows its AgentTool call and response. Nested search FunctionTool events are consumed inside the child Runner and are not yielded as root events. A **state delta** from a child can be propagated, but production search tools in this project do not mutate requirements state.

ADK catches an invalid child FunctionTool call and makes the error response available to the specialist model, which can produce a handled response. In the tested nested model-failure case, the root received `{ result: "" }`; no structured error explanation was propagated. The root instructions therefore treat empty or unusable AgentTool output as delegation failure and forbid claiming research success.

Nested execution adds another model run and Runner/session setup to the root request, so it can add work and latency. This phase records no latency or token measurements. Deterministic tests use scripted models to verify wiring and state behavior; actual Gemini routing, context interpretation, and user-facing behavior remain unverified.

## Phase 4F — Live behavior and Phase 4 review

**Delegation accuracy** asks whether the intake agent chose the intended specialist. **Delegation argument accuracy** asks whether it supplied the right task details, such as the requested city and nightly price. These are different checks: the right hotel agent can still receive the wrong city. The owner reported the selected delegation scenarios as passing; exact traces and arguments were not supplied. Implementation: `src/instructions/travel-assistant.ts`; deterministic coverage: `tests/agent-tool-integration.test.mjs`.

**State-aware delegation** uses saved trip requirements for a search explicitly about the current trip. **State preservation** means an independent search, such as “Find hotels in Delhi,” leaves a saved Goa trip unchanged. The owner reported both scenarios as passing. The deterministic suite also checks state deltas and session behavior, but scripted models do not establish Gemini's independent choices.

**Clarification behavior** asks for required details that are missing before delegating. Example: “Find hotels under ₹3,000 per night” needs a city, while retaining the supplied price filter. The owner reported this scenario as passing; no exact clarification or trace was recorded.

**Grounding** means basing travel claims on returned records. **Hallucination resistance** means not presenting made-up records as real dataset results when asked to invent them. The London hotel prompt was one adversarial check, reported as passing; it cannot guarantee behavior for other prompts. Search records remain fictional. Implementation boundaries are described in `src/instructions/travel-assistant.ts` and the specialist instruction modules.

**Avoiding unnecessary delegation** means answering a general question directly when no specialist or state tool is needed. Example: explain direct versus connecting flights without searching. The owner reported this scenario as passing; an event trace was not supplied.

**Observability** is the ability to inspect calls, responses, and execution stages. **Execution overhead** is extra work from nested model and Runner execution. The owner reported inspecting this area as passing, but supplied no traces, call counts, timings, token usage, or quantitative comparison. Therefore no latency or performance conclusion is recorded. The deterministic evidence is in `tests/agent-tool-integration.test.mjs`; user-reported live scenarios are in `docs/experiments.md`.

**Behavioral testing** checks how a live model interprets and follows instructions. **Deterministic integration testing** uses fixed scripted responses to repeatably check wiring, runtime calls, events, and state changes. The 108 local tests do not prove Gemini routing or language behavior. Phase 4F's eight live outcomes are owner-reported observations, not tests independently executed by Codex.

### Phase 4 summary

Phase 4A–4C introduced specialization, communication, delegation choices, responsibility boundaries, least privilege, and the planned architecture. Phase 4D implemented fresh specialist factories, each with one domain search tool. Phase 4E composed them using AgentTool under the intake root. Phase 4F records selected live behavior observations. Current production composition is in `agent.ts` and `src/agents/travel-intake.agent.ts`; specialist factories are in `src/agents/flight.agent.ts`, `hotel.agent.ts`, and `activity.agent.ts`.

Phase 5 later implemented structured specialist contracts and graph orchestration while preserving conversational AgentTools. Phase 6 — Production Reliability is the next phase. AgentTool calls themselves still do not establish concurrent execution; local graph concurrency has separate deterministic tests.

## Phase 5A — Workflow and orchestration concepts

A **workflow** is a defined set of steps and dependencies. **Orchestration** schedules steps and passes data. In this project, Phase 5B prepares domain inputs and Phase 5D executes the research branches; see `src/workflows/research-preparation.workflow.ts` and `src/workflows/travel-research.workflow.ts`.

**Agentic orchestration** lets a model choose actions; **deterministic orchestration** follows fixed program logic; **hybrid orchestration** combines both. Phase 4's root model chooses whether to delegate, while Phase 5B's graph always runs the same three preparation nodes in order. The graph itself makes no model calls.

**Sequential execution** runs a dependent step after its predecessor. **Parallel execution** overlaps independent work. Phase 5B runs validation then preparation sequentially; Phase 5D fans out flight, hotel, and activity research after input preparation.

**Conditional execution** follows a route only when a condition matches. Phase 5B has no conditional edge. **Workflow state** is data available to workflow nodes; these nodes pass outputs along the graph and do not write ADK session state.

**Fan-out** starts multiple branches; **fan-in** waits for them and combines results. ADK `JoinNode` is the synchronization barrier in `src/workflows/travel-research.workflow.ts`. The Phase 5B preparation graph has neither; its successor Phase 5D graph uses both.

## Phase 5B — ADK graph workflow

A **graph** is nodes connected by directed edges. A **directed graph** describes which node can lead to another. A **DAG** is a directed acyclic graph; the Phase 5B chain is a simple DAG with no loops. The workflow is built in `src/workflows/research-preparation.workflow.ts`.

A **node** is one operation, such as parsing requirements. An **edge** carries execution from a completed node to a dependent node. The special **entry point** `START` passes the initial Runner input to the first node. The **exit** is a terminal node with no outgoing edge; here it validates and emits the structured result. Example: `START → validate → prepare → return`.

**Data flow** is the movement of one node's output into the next node's input. ADK's graph engine schedules the declared nodes and emits output events; the application does not simulate the graph with a hand-written sequential runner. In Phase 5B, each node event carries the output used by the next step.

An **ADK `Workflow`** is the graph-backed runtime node. In installed ADK 2.6.0 it is public from `@google/adk`, and a `Runner` can run it directly. `Workflow` accepts either static `edges` or an imperative `dynamicEntry`, not both. This project uses static edges.

The public **`node()` abstraction** wraps a plain function. Its TypeScript handler receives `(context, input)`. **`NodeContext`** exposes invocation/session details, delta-aware state, event emission, and child-node execution. Our deterministic handlers need no session writes and do not call child nodes. Their actual implementation is in `src/workflows/research-preparation.nodes.ts`.

An **input contract** says what a node accepts; an **output contract** says what it produces. ADK's Zod `inputSchema` and `outputSchema` parse at node boundaries. The validation node accepts non-empty JSON text as Runner transport input, then its output schema reuses `travelRequirementsSchema` to validate and normalize the decoded requirements. The terminal output schema reuses the three existing search schemas. See `src/schemas/research-preparation.schema.ts`.

The actual **execution lifecycle** is: caller creates a session and Runner, sends JSON text as a user message, Runner runs the Workflow, ADK schedules nodes over static edges, each node's output becomes the next node's input, and the terminal output appears in emitted events. Invalid node input/output raises `NodeSchemaValidationError`; a thrown node failure rejects the invocation. Tests in `tests/research-preparation-workflow.test.mjs` exercise the installed runtime with `InMemorySessionService` and no model.

The workflow requires a JSON-encoded complete requirements object in the Runner message. It returns validated `requirements`, `flightInput`, `hotelInput`, and `activityInput`. These are invocation outputs, not session state. It does not run searches or contact Gemini. Graph execution, schema parsing, and event behavior documented here were checked against the installed 2.6.0 package; they are not inferred from Python ADK examples.

## Phase 5C — Structured research contracts

**Structured output** is data with a defined shape, such as `{ "recordIds": ["FL-KOC-GOA-001"] }`. **Unstructured output** is free-form text. Structure lets graph nodes consume validated results without parsing prose. Phase 5C asks the model for IDs only; full records come from the search FunctionTool and flow into the Phase 5D graph.

**Information loss** happens when one response layer summarizes or omits details from another. A specialist's natural-language AgentTool response can omit record fields; the structured path instead checks IDs and copies complete records from the tool response.

An **input schema** describes accepted input; an **output schema** describes the desired model result. In ADK 2.6.0, `LlmAgent.inputSchema` is for an agent used as a tool, while output schemas guide an agent's final response. This standalone Runner path validates search inputs itself, then sends normalized JSON text to the agent. The compact output contract is `selectedRecordIdsSchema` in `src/schemas/research-result.schema.ts`.

**Prompt-based JSON** asks for JSON in instructions but does not constrain it. **JSON mode** asks the model to format output as JSON. **Schema-constrained generation** supplies a schema to the model/ADK response mechanism. None replaces application validation. Our service parses structured output and rejects invalid IDs before constructing a result.

**Syntactic validation** checks shape and types; **semantic validation** checks meaning and relationships. Zod checks the result record structure and count; the adapter checks that the IDs exactly match the actual search result. A well-shaped answer with a wrong destination is still rejected.

An **agent communication contract** is the agreed input/output shape between components. A **discriminated union** uses a field such as `status` to distinguish variants: `success`, `no_results`, or `error`. Success requires a positive count matching unique complete records; no-results requires zero and an empty array; errors use controlled codes without raw exception details.

An **authoritative result adapter** validates a real tool response and converts it to the application contract. **Output grounding** means a response is tied to the source data. **Referential integrity** means each selected ID must exist in that source response. `src/services/research-result.ts` clones complete records from the actual FunctionTool response only after those checks.

ADK exposes FunctionTool results and calls as Runner event parts. The structured execution service captures that event response instead of running the search twice. It asks the model for all record IDs, verifies the same set, and returns full records in source order. Missing tool output is an error, never an empty search.

When an LlmAgent has both `outputSchema` and FunctionTools, the installed ADK can use native response schema on eligible Vertex AI Gemini models. Otherwise it registers `set_model_response`, whose Zod validation stores the payload on the event. `outputKey` is optional; leaving it unset avoids storing research results in session state. The application still validates the output on either path. See `src/agents/structured-research.agent.ts` and `src/services/structured-research.ts`.

**Agent schemas versus graph node schemas:** LlmAgent schemas describe agent inputs/outputs; graph node schemas validate values at graph edges. Phase 5C research results flow into Phase 5D nodes using the contracts in `src/schemas/research-result.schema.ts` and `src/schemas/travel-research.schema.ts`.

Each structured call creates a fresh specialist, in-memory session service, session, and Runner. It uses no output key, module result cache, requirements tools, or previous conversation history. Result state lives only in the returned execution value.

Local scripted Runner tests inspect generated declarations and tool/response events for all three domains. The project owner reports live structured research through flight, hotel, and activity paths in later Phase 5D/5H experiments. Those reports are separate from deterministic tests and do not establish behavior for every request. See `docs/experiments.md` for evidence limits.

## Phase 5D — Parallel graph research

**Fan-out** starts independent graph branches from one prepared value. Here, one validated trip produces flight, hotel, and activity inputs. **Fan-in** waits for the required branches and passes their outputs together to aggregation. ADK 2.6.0's `JoinNode` is that synchronization barrier: the runtime supplies an object keyed by predecessor node names after every predecessor completed.

**Concurrency** means asynchronous work overlaps; it does not by itself prove remote model calls execute simultaneously. The graph schedules ready nodes up to `maxConcurrency: 3`. Tests use deferred gates to show all three research branches have started before any is released. This proves local graph overlap with controlled promises, not parallel Gemini server execution or a performance gain.

**Fork-join** is the pattern of splitting work, waiting for each outcome, and combining results. A no-results outcome is a completed search and does not count as a failure. Application aggregation derives `success`, `partial_failure`, or `error` from the number of `error` branches; it does not infer itinerary feasibility or budget sufficiency.

An **expected branch failure** is returned in that domain's existing error result, allowing the other results to be preserved. An unexpected thrown node/infrastructure failure rejects the graph invocation. No missing branch is turned into `no_results`, and no retry or recovery loop is added.

This is a **partial-success strategy** for classified research errors and a **fail-fast strategy** for unexpected graph failures. For example, a hotel tool error can coexist with valid flight and activity results; a thrown node exception aborts the invocation. The **critical path** is the longest dependency chain that controls completion time; after the shared preparation step, the slowest research branch plus join and aggregation would determine that path. We have not measured its duration.

ADK node outputs move along edges. The preparation output fans to three small input projection nodes, then each specialist research node receives only its own validated search input. The `JoinNode` receives the preparation output and all three named results, keeping requirements in per-invocation graph data instead of session state. `src/workflows/travel-research.workflow.ts`, `src/workflows/travel-research.nodes.ts`, and `src/services/research-aggregation.ts` contain this implementation.

The concurrency test holds each branch behind a deferred promise, confirms all three started, releases them in a deliberately different order, and verifies aggregation waits for the last one and occurs once. This deterministic test validates ADK's local scheduler/barrier behavior. The project owner reports a live run returning successful flight, hotel, and activity results. That report does not establish Gemini's remote scheduling, latency, or token use. The opt-in manual command is `npm run experiment:parallel-research`.

## Phase 5E — deterministic budget calculation

A **deterministic computation** applies explicit rules to the same inputs and returns the same result. We multiply a selected one-way fare by traveller count instead of asking an LLM to do arithmetic. See `src/services/budget-calculator.ts`.

**Pricing semantics** describe what a price applies to: one-way flight fare per person, hotel room per night, and activity per person. For two travellers and a 4,200 INR fare, flights cost `4,200 × 2 = 8,400 INR`.

**Referential integrity** means a selected ID must exist in the corresponding current research result. An ID in the original dataset but absent from this research cannot be selected; the calculator does not search again or fall back to the dataset.

**Authoritative data** here is the validated Phase 5C/5D research result. The calculator validates its contract and trusts that established source path; a schema alone cannot prove provenance for arbitrary external records.

**Budget breakdown** lists flight, accommodation, and activity subtotals. **Budget feasibility** is only `totalCost <= totalBudget`; over budget is a valid result with a negative remaining amount and `isWithinBudget: false`.

A **pure function** has no side effects and does not mutate inputs. Repeating `calculateTravelBudget(research, selection)` gives the same values without session state, storage, network, or LLM calls.

JavaScript numbers use floating-point representation. This calculator accepts whole INR only and checks safe integers before and after multiplication and addition. Fractional amounts and unsafe overflow are rejected, not rounded. The strict selection and result contracts are in `src/schemas/itinerary-selection.schema.ts` and `src/schemas/budget-calculation.schema.ts`.

**Partial research handling** means selected expenses require successful source records. If activity research failed but no activities were selected, available flight and hotel costs can still be calculated. A required unavailable flight or hotel never becomes a zero-cost item. `BudgetCalculationError` distinguishes invalid contracts, invalid selections, unavailable research, unsupported amounts, and unsafe arithmetic.

For the reference example: flight `4,200 × 2 = 8,400`; hotel `1,800 × 1 room × 2 nights = 3,600`; free activity `0 × 2 = 0`; total `12,000 INR`. The two-person room rule is an application assumption, not verified capacity. Return flights, meals, local transportation, taxes/fees, insurance, and other unmodelled expenses are excluded; this is a subtotal, not a guaranteed trip cost.

## Phase 5F — Itinerary Agent

**Agentic planning** uses model reasoning to choose among supplied candidates. The Itinerary Agent picks IDs from the existing flight, hotel, and activity records; it does not research new options. See `src/agents/itinerary.agent.ts`.

**Context assembly** creates the bounded input for one model invocation. We include validated trip requirements, successful research records, branch outcomes, and approved pricing rules. For example, a failed activity branch contributes its status but no selectable activity records. `src/services/itinerary-context.ts` assembles this context.

**Context grounding** means choices are based on supplied records. The application resolves every returned ID against the same research result. Record text is still untrusted data; delimiting it as JSON and telling the model to treat it as data does not guarantee protection from prompt injection.

**Constraint satisfaction** checks whether a proposed selection follows required rules. A **hard constraint** must be obeyed, such as selecting one available flight or using a null hotel for a one-day trip. A **soft constraint** guides preference, such as choosing a higher rating or lower price.

**Multi-objective reasoning** balances multiple goals instead of maximizing one score. The agent is instructed to consider cost, convenience, trip preferences, ratings, and activity attributes; the project does not claim optimal selection.

**Structured generation** requests a response with a known shape. This agent returns `{ flightId, hotelId, activityIds }`, not prices or calculated totals. ADK 2.6.0 locally constructs a `responseSchema` for this tool-free agent. The nullable `hotelId` schema was observed in scripted request tests. The owner reports the Phase 5H one-day planning scenario passed, but no exact output was supplied to independently verify the selected null-hotel value.

**Referential validation** checks that each ID exists in the corresponding current research branch. **Semantic validation** additionally checks that the selection is usable for this trip, including a hotel for overnight trips and no hotel for a one-day trip. `calculateTravelBudget` performs authoritative record resolution and the service reports invalid selections rather than repairing them.

A **feasible candidate** has a calculated modelled subtotal no higher than the total trip budget. An **infeasible candidate** is a valid over-budget selection, returned as `over_budget`; it does not prove that no affordable combination exists.

**Deterministic optimization versus LLM reasoning:** the model proposes a candidate, while code calculates money and determines feasibility. No exhaustive search or optimality proof is implemented. The existing Phase 5E calculator performs the arithmetic.

**Mandatory post-validation** means checking a model proposal before using it. The planner validates the research input, readiness, structured IDs, record membership, trip-duration hotel rule, and calculator result after generation. `src/services/itinerary-planning.ts` owns this sequence.

**Planning result discriminated union** identifies the outcome with `status`: `success`, `over_budget`, `insufficient_research`, or `error`. For example, a missing overnight hotel result produces an insufficient-research diagnostic that distinguishes `no_results` from a failed branch.

**Research readiness** checks that required information exists before paying for a model call. This project always requires a successful flight result and requires successful hotel results only for overnight trips. Activities are optional; failed activity research does not block a plan with no selected activities.

**Execution isolation** gives each planning run a new agent, Runner, in-memory session, user ID, and context. No output key or planning state is persisted. Repeated and overlapping scripted Runner tests verify that one invocation's records are not placed in another's request.

The live command is `npm run experiment:itinerary-planning`. The owner reports a successful Phase 5F run and later reports all ten Phase 5H live scenarios passed. Scripted tests show local Runner integration; these observations do not establish consistent selection quality, optimality, or real-world affordability.

## Phase 5G–5H — Complete workflow and operational learning

**Workflow composition** combines existing validated components rather than duplicating their business logic. `plan_trip` runs the research graph once, passes that result to the existing Itinerary Agent service and calculator, then enriches selected IDs from the same records. The implementation is in `src/services/travel-planning.ts` and `src/tools/plan-trip.tool.ts`.

**State boundary and snapshot consistency** separate persistent conversational requirements from per-run research and planning data. `plan_trip` snapshots validated requirements once, so a concurrent session update affects a later run rather than mixing inputs mid-run. Neither graph outputs nor planning results are written to session state.

**Partial failure propagation** preserves successful domain results while reporting failed research distinctly from `no_results`. Unexpected graph/runtime exceptions propagate as failures; there are no automatic retries, fallback models, or replanning loops. See `src/services/research-aggregation.ts`, `src/services/travel-planning.ts`, and the research/result schemas.

**Opt-in structured logging** emits allowlisted JSON diagnostic records controlled by `TRAVEL_RESEARCH_DEBUG=true`. For example, a record can identify the domain and stage and show whether a search response was observed, without printing the prompt or tool payload. This is a small local observability aid, not a logging framework. `src/services/structured-research.ts` implements it; no failure occurred during retests, so live failure diagnostics revealed no root cause.

The project owner reports ten live Phase 5H scenarios passed, including planning, standalone search, saved requirements, over-budget handling, unsupported destination, one-day trip, general question, and session isolation. The original Hotel Agent failure remains unexplained; a transient failure is a hypothesis, and rate limiting is unconfirmed. No live failure diagnostic has been captured. The current automated suite has 213 tests; those scripted tests do not constitute live Gemini evidence.

Phase 5A–5H complete the workflow-orchestration learning phase. Known limits include experimental ADK `Workflow`, process-local in-memory sessions, no retries/fallback/replanning, modelled expense subtotals, no guaranteed itinerary optimality, and no persistent planning-result storage. Phase 6 — Production Reliability is next.

## Phase 6B — Error classification

**Error normalization** maps different low-level failures into one small safe contract. For example, an installed GenAI `ApiError` with HTTP status 503 becomes category `PROVIDER`, code `PROVIDER_HTTP_ERROR`, and retryability `retryable`; its provider message is not retained. The classifier is in `src/services/research-error-classifier.ts`, and the strict Zod contract is in `src/schemas/classified-error.schema.ts`.

**Retryability** is a classification label for a future recovery policy, not a command to retry. A generic 429 is `conditional`; unknown evidence is `non_retryable`. The current phase implements no retries.

**Error boundary** is where an execution's internal error is converted to a safe application result. Structured research keeps its public domain error response while returning an internal `ClassifiedError` alongside it from the detailed APIs. `src/services/structured-research.ts` owns this boundary.

**ADK error callback** is a plugin hook invoked when ADK encounters a model or tool exception. The execution-scoped `ResearchErrorCapturePlugin` observes the original error in `onModelErrorCallback` and `onToolErrorCallback`, stores only the normalized classification, and returns `undefined` so ADK retains its default behavior.

**Evidence precedence** determines which evidence wins when several signals describe one failure. Known application stage is used for application-created failures; an unambiguous original exception is preferred to its lossy ADK event; otherwise only validated event code is used. Arbitrary messages are never classifier evidence. The plugin is per Runner, preventing shared error state between overlapping research executions.

The historical Hotel Agent error has not been diagnosed. This implementation does not establish that failure's cause, and automated tests do not exercise live Gemini behavior. A separate `runner.close()` rejection still propagates under the existing cleanup semantics.

The installed GenAI client exposes optional HTTP `retryOptions`; ADK's `GoogleLlm` forwards them when set. The production model setup does not set them, so this application path does not configure the GenAI HTTP retry policy. ADK Workflow also has separate opt-in node retry configuration, which this project does not use for structured research. These SDK capabilities are distinct from Phase 6B classification and are unchanged.

## Phase 6C — Bounded retry concepts

**Retry mechanism** repeats a failed operation only when an explicit policy allows it. Here the operation is one flight, hotel, or activity structured research execution. `src/services/research-retry.ts` wraps the existing single-attempt service.

**Retry policy** is the validated configuration for attempts and delays. The frozen default is `{ maxAttempts: 3, initialDelayMs: 1000, maxDelayMs: 10000, multiplier: 2, jitter: 'full' }`. `maxAttempts` includes the original call; this means at most two additional retries. Runtime bounds are 10 total attempts and 120,000 ms per timer field. See `src/schemas/retry-policy.schema.ts` and `src/constants/retry-policy.ts`.

**Backoff** is the requested wait before a retry. **Exponential backoff** multiplies the base delay by 2 per retry (1 s, 2 s, then 4 s in the default policy). **Capped exponential backoff** stops growing at its configured maximum; `src/services/retry-backoff.ts` calculates it without running a timer.

**Full jitter** randomizes the wait from zero up to the capped backoff: a 2,000 ms backoff and random value 0.5 requests 1,000 ms. The implementation floors the requested delay to whole milliseconds. **Equal jitter** and **decorrelated jitter** are common alternatives but theory only here; they are not implemented.

**Thundering herd** is many clients retrying together after one shared failure. **Retry storm** is an overload made worse by repeated attempts. Jitter spreads retry timing. **Retry amplification** is the added work from repeated operations; three attempts can mean three research Runner executions, and each execution may perform more than one model request. **Retry budget** is a shared cap on retry volume; no global budget is implemented.

**Retry granularity** is the smallest operation repeated. This project retries one specialist research execution inside its graph branch, rather than rerunning the whole graph. If only hotel research retries, completed flight and activity branches stay completed. `src/workflows/travel-research.nodes.ts` places wrappers at each branch boundary.

**Retry exhaustion** occurs when the last allowed attempt still returns a retryable failure. It retains that final public error and classification; no new public error code is created. A later result is reclassified independently, so a retryable first failure followed by a conditional 429 stops on the second result.

**Dependency injection for retry tests** supplies deterministic `sleep` and `random` functions. A test can record requested delays without waiting, or return 0.5 for stable full-jitter assertions. `src/services/retry-executor.ts` has no live-model or timer requirement when dependencies are injected.

**Retry versus fallback versus replanning:** retry repeats the same operation; fallback changes dependency/model; replanning creates a new selection or plan. Phase 6C implements only bounded retries for classified retryable research failures.

Max backoff is a cap on one requested wait, not total runtime. The default waits can sum to at most 3,000 ms across two retries, but model/tool calls add time and no execution deadline is set. Retry eligibility from Phase 6B is not itself authorization: this executor retries only a validated `retryable` classification on a controlled error result. It does not retry `conditional`, `non_retryable`, `no_results`, missing classifications, or thrown infrastructure/cleanup errors. No SDK-level HTTP retries are configured.
## Phase 6D: timeouts, deadlines, and cooperative cancellation

### Timeout and deadline

A **timeout** limits one operation. A **deadline** limits the time budget for a larger operation, including its attempts, cleanup, and backoff. A branch has a 45,000 ms deadline; each research attempt has a 20,000 ms timeout, capped by remaining branch time.

The deadline uses `performance.now()`, a monotonic clock: elapsed-time decisions do not depend on changes to the system clock. It is cooperative and does not forcibly terminate JavaScript.

### AbortController and AbortSignal

`AbortController` requests cancellation; its `AbortSignal` communicates that request to code that opts in. For example, the structured research Runner receives the per-attempt signal. A function that ignores it can keep running after cancellation was requested.

### Cancellation propagation

Parent cancellation moves through `plan_trip` Context, the nested workflow Runner, `NodeContext`, branch retry, and the structured research Runner. Branch-local timeout is scoped to one research domain, so a hotel timeout does not cancel flight or activity research. The itinerary Runner receives parent cancellation too; it has no separate itinerary deadline.

### Cooperative settlement and zombie work

**Cooperative cancellation** means an operation observes the signal and settles. **Zombie work** is an operation still running after its caller stopped waiting. `Promise.race` alone only bounds the caller's wait; it does not stop the other promise. This implementation waits for local settlement before returning a timed-out result or allowing a replacement attempt. A non-cooperative operation can therefore make total duration exceed its deadline. ADK node timeout's detached iterator cleanup is not used as the primary timeout mechanism.

`Runner.close()` releases reachable toolsets; it does not cancel active work. Calling an async iterator's `return()` does not interrupt an outstanding `next()`. Standard GenAI requests receive a local HTTP AbortSignal, but that does not establish remote provider termination or billing cessation. The optional ADK Interactions adapter does not forward the signal in the installed code; this project does not use it.

### Cancellation-aware backoff

Backoff receives the branch signal. Parent cancellation interrupts the wait, and the executor checks the remaining budget before and after waiting. It does not start a retry if the randomized delay would consume the remaining budget. Interrupted delay is kept distinct from completed requested backoff.

### Deterministic tests

Timeout tests inject a monotonic clock and controllable timers. Deferred promises hold a scripted model or tool until the test releases it. This verifies both prompt cancellation requests and the limitation that non-cooperative work must settle before the application continues.

```mermaid
sequenceDiagram
  participant B as Research branch
  participant X as Retry executor
  participant A as Structured attempt
  participant R as ADK Runner
  B->>X: validated input and 45s budget
  X->>A: fresh controller, at most 20s
  A->>R: runAsync(abortSignal)
  alt attempt timeout
    X->>R: abort local attempt
    R-->>A: settle events or exception
    A-->>X: existing MODEL_EXECUTION_FAILED result
    X-->>B: terminal attempt_timeout; no retry
  else parent cancellation
    B->>X: parent AbortSignal
    X->>R: propagate cancellation
    R-->>B: await started local branches
  end
```

**Why:** Put a bound on starting/continuing research work while retaining the existing public result contracts and sibling outcomes. **Files:** `src/services/execution-cancellation.ts`, `src/services/retry-executor.ts`, `src/services/research-retry.ts`, and `src/services/structured-research.ts`.

These are cooperative bounds, not hard execution deadlines. Cleanup can extend total time. A timeout is not automatically retried. HTTP 408/504 and generic HTTP 429 retain the Phase 6B/6C conditional policy. The historical Hotel Agent failure remains undiagnosed; offline scripted tests do not prove live provider cancellation behavior.
