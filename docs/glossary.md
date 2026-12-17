# Glossary

## Phase 5G terms

- **Workflow composition:** Combining existing workflows and services for a larger use case; Phase 5G combines research and itinerary planning.
- **Planning tool (`plan_trip`):** A strict no-argument FunctionTool that reads validated session requirements and returns one structured outcome.
- **Requirements snapshot:** An independent validated copy used through one planning run; later session changes do not alter it.
- **Deterministic enrichment:** Resolving selected IDs only against the matching current research branch and attaching full authoritative records.
- **Result propagation:** Returning the application result through a FunctionTool response for the root to present; final prose is still model generated.
- **Planning outcome:** `success`, `over_budget`, `insufficient_research`, `incomplete_requirements`, or controlled `error`.
- **Workflow-as-tool boundary:** Invocation choice is probabilistic; empty input and readiness validation are enforced by application code.

## Phase 2F terms

- **Observability** — Using available execution records and measurements to understand system behavior.
- **Log** — A recorded message or event about something that happened.
- **Metric** — A numeric measurement, such as response duration.
- **Trace** — Connected, ordered events for one execution.
- **Tool selection accuracy** — Whether the agent chose the tool suited to the request.
- **Argument accuracy** — Whether generated tool inputs match the details requested by the user.
- **Grounding** — Keeping an answer supported by available evidence, such as tool results.
- **Hallucination** — An unsupported claim, such as presenting invented records as search results.
- **Agent latency** — Elapsed time for an agent response or execution stage.
- **Context retention** — Using earlier turns from the same conversation.
- **Session isolation** — Keeping a fresh conversation separate from another session's history.
- **Deterministic test** — A repeatable check with stable expected outputs for fixed inputs.
- **Behavioral test** — A check of an agent's response to a user-like scenario.
- **Adversarial test** — A scenario designed to pressure the system to violate an instruction.

## Phase 3 terms

- **Context engineering** — Selecting and organizing useful information for a model request.
- **Prompt engineering** — Writing instructions and request wording for a model.
- **Token / context window** — A model text unit / the per-request capacity for supplied content.
- **Conversation history** — Earlier messages provided again as context for a later model call.
- **Application state** — Structured information the application stores separately from the model.
- **Context rot** — Irrelevant or stale context reducing answer quality.
- **Session identifier** — A key that distinguishes one conversation session.
- **Session service (`BaseSessionService`)** — ADK's abstraction for creating, retrieving, listing, and updating session records.
- **InMemorySessionService** — ADK session storage held in process memory; not retained after process restart.
- **Invocation** — One coordinated run of an agent.
- **State scope** — The sharing boundary for stored values: session, user, application, or temporary.
- **ADK Context** — Mutable run context available to eligible ADK callbacks and tools.
- **ReadonlyContext** — Read-only invocation context, including for instruction providers.
- **State delta** — Pending state changes associated with an execution event.
- **InstructionProvider** — ADK type for a function that supplies instructions from `ReadonlyContext`.
- **Output key** — `LlmAgent` option for storing its generated reply under a state key.
- **Race condition** — Incorrect result from overlapping operations acting on stale shared state.
- **Information extraction** — Turning user language into candidate structured values.
- **Slot filling** — Collecting required fields that are still missing.
- **Partial requirements** — A valid subset of the fields required for a complete trip.
- **Cross-field validation** — Checking a rule involving multiple fields, such as distinct origin and destination.
- **Preference clearing** — Removing one optional preference by explicitly updating it to `null`.
- **Derived state** — A value computed from source data instead of stored independently.
- **Conditional execution** — Running a task only after required inputs or conditions are satisfied.
- **State invalidation** — Removing derived data when its source requirements change.
- **Context injection** — Runtime passing Context to a tool callback separately from model arguments.
- **State-aware tool** — A tool that reads or writes managed state through ADK Context.
- **Read-only tool** — A tool whose execution does not create a state update.
- **Atomic validation** — Validating the whole update before writing its result to state.
- **Idempotency** — Repeating an operation leaves the same final state as doing it once.
- **Business/runtime separation** — Keeping deterministic domain logic separate from ADK-specific tool and state handling.
- **Intent detection** — Identifying whether the user asks a general question, independent search, or trip-planning update.
- **Conversational slot filling** — Collecting required trip fields across multiple turns.
- **Dynamic instruction provider** — An `LlmAgent` callback that builds instructions from `ReadonlyContext`.
- **State injection** — Making validated application state available in a model request.
- **State freshness** — How current the requirements snapshot is relative to recent successful tool updates.
- **Context prioritization** — Choosing an explicit current search value over a conflicting saved trip value.
- **Scripted model response** — A deterministic test model output, such as a fixed tool call or final text.
- **Runner integration test** — A test of ADK invocation, tool execution, events, and session persistence together.
- **Behavioral test** — A test of a live model's tool choice, argument extraction, and instruction following.

## Phase 4 terms

- **Single-agent system** — One agent handles requests using its model, instructions, and tools.
- **Multi-agent system** — Multiple agents have separate responsibilities and may coordinate.
- **Specialist agent** — An agent limited to a focused task, such as searching fictional hotels.
- **Root agent** — The top-level agent used to start an ADK agent tree.
- **Sub-agent** — An agent attached under a parent in an ADK agent tree.
- **Agent factory** — A function that creates a configured agent instance; these factories create fresh specialists.
- **Agent composition** — Combining agents into a larger system; an ADK instance can have only one parent.
- **Agent communication** — Passing a task or result between agents.
- **Delegation** — Assigning a task to another agent.
- **Handoff** — Transferring control between agents in an agent tree.
- **Agent-as-Tool** — A pattern where one agent invokes another through a tool interface; implemented here with ADK `AgentTool`.
- **Supervisor-worker pattern** — A coordinator assigns work to focused agents and combines results.
- **Agent routing** — Choosing which agent handles a request, using fixed rules or model decisions.
- **Communication contract** — The agreed task input and result shape between components.
- **Context isolation** — Restricting the history or state a component receives; instruction text alone does not guarantee it.
- **Shared state / state ownership** — Data accessible to components / responsibility for changing that data.
- **Sequential execution** — Run a task after a prerequisite completes.
- **Parallel execution** — Run independent tasks concurrently.
- **Least privilege** — Give an agent only the tools needed for its assigned work.
- **Agent-level test** — A configuration or execution test; scripted models test wiring, not live model decisions.

## Phase 4E terms

- **AgentTool** — ADK wrapper that invokes an agent as a tool and returns its final content to a caller.
- **Nested agent invocation** — A parent tool call that starts a child agent Runner.
- **Delegated request** — The task-specific string passed to an AgentTool as its `request` argument.
- **Context propagation** — Deliberate state or data transfer between parent and child execution.
- **Context isolation** — Restricting history or state visible to a child; AgentTool does not forward parent event history, but it copies public parent state.
- **AgentTool response** — The wrapped specialist's final content; without an output schema, this is text.
- **Nested execution trace** — Parent-visible AgentTool call and response; child Runner events are consumed inside AgentTool.
- **Ephemeral child session** — The fresh in-memory session AgentTool creates for a nested invocation.
- **State delta propagation** — Merging qualifying child state changes back into the parent tool context.
- **Multi-agent execution overhead** — Additional model work and Runner/session setup from nested delegation; this project records no timing measurement.

## Phase 4F terms

- **Delegation accuracy** — Whether the intake agent chooses the intended specialist; observed here only in selected user-reported scenarios.
- **Delegation argument accuracy** — Whether the delegated task preserves the user's route, city, and explicit filters.
- **State-aware delegation** — Using relevant saved trip requirements in a specialist request without changing them.
- **State preservation** — Keeping saved requirements unchanged during a search-only request.
- **Clarification behavior** — Asking for required missing information while retaining supplied filters.
- **Behavioral validation** — Checking live model behavior; distinct from scripted deterministic integration tests.
- **Evidence limitation** — A boundary on what an observation establishes; a reported pass without trace data does not establish exact calls, arguments, or timing.
- **Execution overhead** — Extra model and runtime work from nested agent calls; no quantitative Phase 4 measurement was provided.
- **Hallucination resistance** — Avoiding fabricated claims in a tested scenario; one passing prompt is not a general guarantee.
- **Observability** — Inspecting available calls, results, and execution stages; the reported Phase 4 inspection had no supplied trace captures or measurements.
- **Structured output contract** — A validated output shape between components; implemented for research in Phase 5C and itinerary selection in Phase 5F.
- **Graph orchestration** — A graph coordinating research tasks and dependencies; implemented with ADK `Workflow` and `JoinNode` in Phase 5D.
- **Reliability and performance work** — Planned Phase 6 improvements for errors, observability, and efficiency.
- **Systematic agent evaluation** — Planned Phase 7 evaluation of routing, grounding, and overall behavior.

## Phase 5 terms

- **Workflow** — Steps plus their execution dependencies.
- **Orchestration** — Choosing and scheduling workflow steps.
- **Agentic orchestration** — LLM-selected actions; not used inside the Phase 5B graph.
- **Deterministic orchestration** — Fixed code-defined execution order, as in Phase 5B.
- **Hybrid orchestration** — A workflow mixing fixed control flow and model decisions.
- **Sequential / parallel execution** — Ordered steps / concurrent independent work.
- **Task dependency** — A later step needs an earlier step's result.
- **Conditional edge** — A graph connection followed only for a matching route.
- **Workflow state** — Data made available during workflow execution; Phase 5B passes node outputs and writes no session state.
- **Fan-out / fan-in** — Starting multiple graph branches / synchronizing and collecting their results; used by the Phase 5D research workflow.
- **Graph** — Nodes joined by directed edges.
- **Node** — One executable workflow operation.
- **Edge** — A directed transition between nodes.
- **START / terminal node** — The graph entry sentinel / a node with no outgoing edge.
- **DAG** — Directed acyclic graph; both the Phase 5B chain and Phase 5D research graph have no cycles.
- **Graph execution engine** — ADK runtime that schedules graph nodes and forwards outputs.
- **JoinNode** — ADK node that waits for all required predecessors and passes their named outputs to aggregation; used in Phase 5D.
- **ADK `Workflow`** — ADK 2.6.0 graph runtime node, runnable as a `Runner` root.
- **`node()`** — ADK helper that wraps a TypeScript function as a workflow node.
- **`NodeContext`** — Node-scoped access to input execution, state, event emission, and child-node execution.
- **Input/output contract** — Zod schema describing node input or result shape.
- **Node schema validation error** — ADK wrapper for a failed Zod node input/output schema parse.
- **Research preparation output** — Validated trip requirements plus flight, hotel, and activity search inputs for one execution.

## Phase 5C structured research terms

- **Structured output** — Data matching an agreed object shape, such as `{ recordIds: [...] }`; contrasted with free-form prose.
- **Unstructured output** — Natural-language response without a machine-checked shape.
- **Input schema / output schema** — Contract for data entering an agent / desired data returned by an agent.
- **Prompt-based JSON** — Instruction that requests JSON without schema enforcement.
- **JSON mode** — Model configuration that requests JSON syntax.
- **Schema-constrained generation** — Providing a schema to guide/constrain model output; application validation is still required.
- **Syntactic / semantic validation** — Shape and type checks / checks that values make sense for the request and source.
- **Communication contract** — Agreed input and output fields between agents or workflow steps.
- **Discriminated union** — Union variants distinguished by a field, here `status: success | no_results | error`.
- **Authoritative result adapter** — Validates a FunctionTool response and converts it without inventing or rerunning data.
- **Output grounding** — Tying an answer to actual source records.
- **Referential integrity** — Ensuring an ID refers to a record in the authoritative result set.
- **Source-data verification** — Comparing model-selected IDs and tool arguments with actual search inputs/results.
- **`LlmAgent.inputSchema`** — ADK schema for input when the agent is used as a tool; not ordinary Runner message validation.
- **`LlmAgent.outputSchema`** — ADK schema for a desired final agent result; may use native response schema or ADK's `set_model_response` tool with tools enabled.
- **`outputKey`** — Optional session-state key for agent output; omitted in structured research to avoid persistence.
- **Agent output versus node output schema** — Agent contracts govern LlmAgent communication; graph node contracts validate graph-edge data at node boundaries.
- **Execution isolation** — Keeping each research run's session, events, tool responses, and result data separate.
- **`set_model_response`** — ADK fallback FunctionTool that validates and accepts structured final output when direct schema-plus-tool support is unavailable.

- **ADK** — Google Agent Development Kit, a toolkit for defining and running agents.
- **Agent** — Model plus instructions and optional capabilities.
- **LLM** — Large language model; the text generating model used by this agent.
- **Gemini** — Google's family of generative models. The current agent configuration uses `gemini-3.5-flash-lite`.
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
- **Pure function** — A function that returns results from its inputs without changing shared state.
- **Deterministic** — Producing the same output in the same order for the same input.
- **Optional filter** — A criterion applied only when a caller supplies it.
- **Unit test** — A focused, repeatable check of one unit of behavior.
- **Runtime validation** — Checking actual data while the program runs.
- **Zod schema** — A runtime description of valid data that can parse or reject an input.
- **`z.infer`** — A TypeScript utility that derives an input type from a Zod schema.
- **Strict schema** — An object schema that rejects unrecognized fields.
- **FunctionTool** — An ADK wrapper that exposes a code function to an agent.
- **Tool definition** — A tool's model-facing name, description, and parameter schema.
- **Tool registration** — Adding a tool to an agent's available tools.
- **Tool call** — A model request to run a named tool with generated arguments.
- **Tool response** — The structured result returned by a tool.
- **Agentic loop** — The cycle of model response, tool execution, and model follow-up.
- **Grounding** — Basing an answer on supplied data or tool results.
- **Execution trace** — The ordered events from a run, including tool calls and results.
- **Adapter pattern** — A small layer connecting one component to another component's interface.
- **Multiple tool registration** — Making several tools available to one agent.
- **Tool selection** — The model choosing which available tool, if any, helps answer a request.
- **Multiple tool calls** — One model response requesting more than one tool invocation.
- **Sequential execution** — Running a later call after an earlier result is available.
- **Parallel execution** — Running independent calls from the same model response concurrently.
- **Result aggregation** — Combining tool responses for the model's next step.
# Phase 5D terms

- **Fan-out:** One graph step triggers multiple independent branches.
- **Fan-in:** A synchronization step collects the completed branch outputs.
- **Fork-join:** Split independent work, wait at a join barrier, then aggregate.
- **Concurrency:** Tasks overlap in progress; it does not prove simultaneous remote execution.
- **JoinNode:** Installed ADK node that waits for all predecessor nodes and emits outputs keyed by their names.
- **Partial failure:** Overall research completed with one or two branch errors while retaining every branch outcome.
- **Partial-success strategy:** Return completed branch outcomes alongside classified branch errors.
- **Fail-fast strategy:** Stop the graph when an unexpected node or infrastructure exception propagates.
- **No-results outcome:** A successful search with an empty dataset match; it is not an execution error.
- **Critical path:** The longest dependency path that limits workflow completion time; live timings are not measured here.
- **Concurrency limit:** `Workflow.maxConcurrency` caps graph-scheduled nodes; this workflow sets it to three.
- **Race condition:** Incorrect behavior caused by order-dependent shared state. The workflow avoids shared result caches and tests reversed completion order.

## Phase 5E terms

- **Deterministic calculation:** Same validated inputs produce the same arithmetic result; the budget service makes no model call.
- **Pricing semantics:** The unit a price represents, such as INR per person or per room per night.
- **Referential integrity:** A selected ID must resolve to a record in the corresponding current research result.
- **Budget breakdown:** Per-category subtotals that explain a total expense.
- **Budget feasibility:** The comparison `totalCost <= totalBudget`; exceeding the budget is valid output, not an execution error.
- **Safe integer:** An integer in JavaScript's exactly representable integer range, checked with `Number.isSafeInteger`.
- **Partial research:** Some domains can fail while records from successful required domains remain usable.
- **Modelled subtotal:** Included calculator costs; excludes return travel, meals, local transport, taxes/fees, insurance, and other omitted expenses.
- **Authoritative research result:** The current validated records used for ID resolution. This boundary trusts Phase 5C/5D; schema validation alone does not prove external record provenance.

## Phase 5F terms

- **Agentic planning:** Model reasoning that chooses from supplied candidates; the Itinerary Agent selects record IDs from current research.
- **Context assembly:** Deterministically packaging validated requirements, available records, and rules for one model request.
- **Constraint satisfaction:** Checking that a proposed choice obeys hard rules while considering soft preferences.
- **Structured generation:** Asking an LLM for a constrained response shape, followed by application validation.
- **Referential validation:** Checking IDs against their authoritative current result branch.
- **Semantic validation:** Checking that a structurally valid selection makes sense for the trip, such as hotel required only for overnight stays.
- **Feasible candidate:** A selected itinerary whose modelled cost is within budget; this does not include excluded expenses.
- **Mandatory post-validation:** Application checks performed after model generation before its output is trusted.
- **Research readiness:** Checking required domain outcomes before invoking a planning model.
- **Execution isolation:** Giving each planning run fresh agent and in-memory Runner/session resources, with no saved output key.

## Phase 5G–5H terms

- **Workflow composition** — Reusing workflows and services in a larger path; `plan_trip` composes the research graph and itinerary planning service.
- **Snapshot consistency** — One execution uses one validated requirements snapshot even if conversation state changes mid-run.
- **Deterministic result enrichment** — Resolving selected IDs against the same research result and attaching its full authoritative records.
- **Partial failure propagation** — Returning classified domain errors alongside successful branches; `no_results` remains distinct from execution failure.
- **Opt-in diagnostics** — Safe, allowlisted local output enabled by `TRAVEL_RESEARCH_DEBUG=true`; disabled by default.
- **Owner-reported experiment** — A live outcome reported by the project owner, distinct from automated tests or independent execution by Codex.
- **Transient failure hypothesis** — A possible temporary execution fault; the original hotel failure was not reproduced, so this is not a confirmed cause.
- **Phase 5 completion** — Phases 5A–5H, 213 automated tests, and ten owner-reported live passes; Phase 6 — Production Reliability is next.

## Phase 6B terms

- **Error classification** — Deterministic mapping from recognized failure evidence to a safe category and code; implemented in `src/services/research-error-classifier.ts`.
- **Error normalization** — Removing raw details and representing a failure with the strict `ClassifiedError` schema in `src/schemas/classified-error.schema.ts`.
- **Retryability** — `retryable`, `non_retryable`, or `conditional` recovery eligibility label; it does not trigger another attempt.
- **Error boundary** — The structured research executor's mapping between internal classification and unchanged public research results.
- **Execution-scoped plugin** — A fresh ADK `BasePlugin` instance attached to one research Runner to capture that execution's original model/tool exceptions.
- **ADK error event** — A Runner event containing normalized error fields; event code is allowlisted evidence, while arbitrary error message text is not.
- **Evidence precedence** — Rule that prefers recognized original exceptions over lossy events when unambiguous, and known application-stage evidence for locally generated failures.
- **Conservative fallback** — Unsupported or ambiguous evidence maps to a non-retryable unknown classification; generic HTTP 429 remains conditional.

## Phase 6C terms

- **Retry policy** — Validated attempt and delay settings; default total attempts 3, initial backoff 1,000 ms, multiplier 2, cap 10,000 ms, full jitter.
- **Maximum attempts** — Total operation executions including the first; 3 attempts allow at most 2 retries.
- **Backoff** — Requested wait before the next eligible attempt; model execution time is separate.
- **Capped exponential backoff** — A growing delay multiplied by a factor on each retry, stopped at a configured ceiling.
- **Full jitter** — Randomized integer wait `floor(cappedBackoff × random)` for random values in `[0, 1)`.
- **Equal jitter / decorrelated jitter** — Alternative jitter algorithms described as theory only; not implemented here.
- **Thundering herd** — Many clients retrying at nearly the same time; jitter helps spread those attempts.
- **Retry storm** — Retries increase load during a service problem; limits and classification guard against indiscriminate repeats.
- **Retry amplification** — Additional work from repeated attempts; one research attempt can still contain several model requests.
- **Retry budget** — A shared limit on aggregate retries; not implemented in Phase 6C.
- **Retry granularity** — The unit repeated; this project repeats one structured domain research execution within its own graph branch.
- **Retry exhaustion** — The final permitted attempt still failed retryably; the existing public failure result is preserved.
- **Dependency injection** — Supplying fake sleep/random functions to test exact delays without real waits.
- **Fallback / replanning** — Changing a model or creating a new plan, respectively; neither is part of this retry phase.
## Phase 6D terms

- **Timeout** - Limit for one attempt. Example: one structured research execution gets at most 20 seconds. Implemented by `src/services/execution-cancellation.ts`.
- **Deadline / time budget** - Monotonic end point for a branch, including attempts and backoff. The default branch budget is 45 seconds; `src/services/research-retry.ts` establishes it once.
- **Monotonic clock** - Clock that measures elapsed time without following wall-clock corrections; production uses `performance.now()`.
- **AbortController / AbortSignal** - A local cancellation request and its observable signal. ADK Runner accepts the signal; local transport cancellation does not prove remote work stopped.
- **Cooperative cancellation** - An operation observes a signal and settles. Arbitrary synchronous or non-cooperative work cannot be forcibly interrupted.
- **Zombie operation** - Work that continues after a caller stops waiting. This implementation awaits started branch operations rather than deliberately detaching them.
- **Cancellation-aware backoff** - Retry waiting that can be interrupted by parent cancellation or a branch deadline; `src/services/retry-executor.ts`.
- **Soft timeout** - A cancellation request that depends on cooperation; the 20s/45s settings are soft bounds and local settlement/cleanup can extend total duration.
- **Attempt timeout outcome** - Internal terminal metadata mapped to the existing public `MODEL_EXECUTION_FAILED` research result; timed-out attempts are not retried.
