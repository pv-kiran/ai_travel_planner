# Interview questions

1. What is the difference between registering a tool and the model selecting it?
2. When can this ADK version run multiple function calls in parallel, and when might calls be sequential?
3. How are multiple tool responses made available to the model?
4. Why must the agent clarify whether a budget is per-flight, per-night, per-person, or for the whole trip?
5. How do the Zod schemas and FunctionTools keep model-generated arguments within the search contracts?

## Phase 5G — Complete planning integration

1. **Why does `plan_trip` accept no trip fields?** It reads the latest validated `travelRequirements` through ADK Context, avoiding a stale or competing model-generated copy.
2. **How does the complete path avoid duplicating business logic?** It runs the existing research Workflow, calls the existing itinerary planner (which uses the budget calculator), and enriches IDs from that same research result.
3. **What keeps a plan consistent if session data changes mid-run?** A fresh validated requirements snapshot is passed into the workflow; the run does not keep reading mutable conversation state.
4. **How are selected records authoritative?** Each ID is resolved only in its matching successful branch of the current `TravelResearchResult`; there is no source-dataset fallback.
5. **What does the scripted end-to-end test establish?** Local ADK Runner and tool wiring through the full path, not live Gemini routing, extraction, or response quality.
6. **Can a final answer still be inaccurate if tool data is valid?** Yes. The root generates natural language; structured data grounds it but does not formally validate every sentence.

6. What can a Dev UI execution trace tell you, and what cannot be concluded if timing or event grouping was not recorded?
7. How are runtime argument validation, argument accuracy, and final-answer grounding different?
8. Why do multiple tool calls not automatically prove parallel execution?
9. How does conversation history differ from explicit application-managed session state?
10. How do deterministic tests and behavioral tests complement each other, and what does an adversarial test check?

11. What is the difference between prompt engineering and context engineering?
12. How do session history, application state, and model memory differ?
13. What state scopes does ADK expose, and why does an in-memory session service lose data after restart?
14. What is the difference between `Context` and `ReadonlyContext`, and how does a state delta relate to an event?
15. How should an application collect partial trip requirements and derive completeness without storing duplicate state?
16. Why are business validation and cross-field validation both needed for a travel route?
17. How should omitted preferences, supplied values, and explicit `null` updates behave differently?
18. How can concurrent state updates cause a race condition, and what does the Phase 3D merge service not solve?

19. How does a TypeScript `FunctionTool` receive Context without exposing it as a model argument?
20. What does `Context.state.set()` add to an event, and when does the session service apply it?
21. How do a state-aware update tool and a read-only get tool differ?
22. Why should a tool validate the existing state and full merge before recording a delta?
23. What can direct tool/session-service tests prove, and what still requires a complete Runner lifecycle test?

24. What does the `InstructionProvider` receive in ADK TypeScript 2.6.0, and when is it evaluated?
25. How does the dynamic snapshot keep validated session data separate from authoritative agent instructions?
26. Why should an explicit independent-search city override the saved trip destination without updating it?
27. What does a scripted `BaseLlm` Runner test prove, and what does it not prove about Gemini behavior?
28. Why must a state-dependent search happen after an update result rather than in the same parallel tool batch?

29. What does a user's high-level Dev UI confirmation establish, and what requires an inspected trace or recorded tool arguments?
30. How do scripted Runner integration results differ from live model behavioral observations?
31. Why should a model change made to work around a quota be recorded without treating it as a code-driven behavior change?

32. How does a specialist agent differ from a FunctionTool, and why does each Phase 4D specialist receive only one tool?
33. Why do the specialist factories create fresh `LlmAgent` instances, and what parent ownership rule does ADK 2.6.0 enforce?
34. What do the scripted Runner tests prove about a specialist, and what live-model behavior remains unverified?
35. How does Agent-as-Tool delegation differ from a graph that runs independent research tasks in parallel?
36. Why does narrow tool access support least privilege without guaranteeing context isolation?

37. How does ADK `AgentTool` differ from `FunctionTool`, and how are its name and default `request` parameter determined?
38. What conversation history and session state does ADK 2.6.0 forward into a nested agent execution?
39. Which nested child events are visible to the parent Runner, and what does the AgentTool return?
40. How can child state deltas reach a parent session, and why do the production search specialists leave trip requirements unchanged?
41. How should an intake agent respond when a nested AgentTool returns empty output after a child failure?

42. How do AgentTool and FunctionTool differ in what runs after a root tool call?
43. Why does a correct specialist choice not guarantee correct delegated arguments?
44. What can the eight user-reported Phase 4F passes establish, and what remains unknown without traces?
45. Why does invoking all three AgentTools not establish that their executions were concurrent?
46. Which Phase 4 limitations motivate structured contracts and graph orchestration in Phase 5?

47. How does deterministic orchestration differ from agentic orchestration in this project?
48. What does a directed edge mean in the research-preparation graph, and how is the first node triggered?
49. How does ADK 2.6.0 validate a node's input and output schemas, and how does that differ from application parsing?
50. Why does the Runner workflow receive JSON text even though the workflow validates a structured requirements object?
51. What events and output result does the ADK graph runtime expose, and what happens when a node schema fails?
52. Why is this Phase 5B graph neither parallel research nor a complete trip-planning workflow?

53. Why does the structured research path ask the model for record IDs instead of complete travel records?
54. How does ADK 2.6.0 combine an LlmAgent output schema with FunctionTools on different model backends?
55. How are `success`, `no_results`, and `error` kept semantically distinct?
56. How does the application verify that a structured model response is grounded in the FunctionTool result?
57. Why is `outputKey` omitted, and how is each structured execution isolated?
58. What can local scripted Runner tests verify, and what requires the opt-in live Gemini experiment?
59. Why does `inputSchema` not replace validation of a normal Runner user message?
# Phase 5D interview questions

1. **What is fan-out/fan-in?** Start independent work from a common input, then synchronize and aggregate its outputs. We fan out prepared flight, hotel, and activity inputs and join their results.
2. **What does ADK `JoinNode` guarantee here?** It waits for all predecessor nodes to complete and supplies their outputs by node name; it does not itself merge domain semantics.
3. **How is a no-results search different from failure?** No-results means the tool ran successfully and found nothing; an error means research did not complete successfully.
4. **What does the concurrency test prove?** Deferred gates show three graph branches overlap locally and aggregation waits for the last. It does not prove Gemini executes remote requests simultaneously.
5. **How are partial failures represented?** The aggregate retains all three outcomes and derives `partial_failure` when one or two branch statuses are errors.

## Phase 5E interview questions

1. **Why keep budget arithmetic out of an LLM?** Exact pricing rules are easier to validate and repeat in deterministic code.
2. **How does the calculator prevent selecting an unresearched record?** It resolves each ID only in that domain's current successful result; it never falls back to the source dataset.
3. **How are room quantities determined?** This MVP uses `ceil(travellers / 2)` rooms for overnight trips, an application assumption rather than verified hotel capacity.
4. **Why use safe integers for INR?** Only whole rupees are supported; fractional or unsafe values are rejected rather than rounded.
5. **Is an over-budget result an error?** No. It returns a negative balance and `isWithinBudget: false`; invalid selections or unsafe arithmetic are errors.

## Phase 5F interview questions

1. **Why does the planner receive assembled context instead of conversation history?** It needs only validated trip requirements, current research outcomes, and records relevant to this selection.
2. **Why validate model-selected IDs after using `outputSchema`?** Schema shape does not prove that an ID exists in the current domain results or follows the trip's hotel rule.
3. **What happens if flights or an overnight hotel have no results?** Planning stops before the model call and returns `insufficient_research` with a `no_results` or error diagnostic.
4. **Who decides whether the selection fits the budget?** The existing deterministic calculator computes costs; the application sets `success` or `over_budget`.
5. **Does `success` prove optimality or complete affordability?** No. It means this candidate's modelled subtotal fits; excluded expenses and alternative combinations are not evaluated.

## Phase 5G interview questions

1. **Why does `plan_trip` read session state instead of taking requirements as model arguments?** It uses the latest validated requirements and avoids a competing model-generated copy.
2. **What does snapshot consistency mean?** One planning invocation retains the requirements snapshot it validated, even if session state changes while research runs.
3. **How are selected records enriched?** Selected IDs resolve against the same successful research branches; the application does not search datasets again.
4. **What does the end-to-end test establish?** Scripted Runner integration across the application path, not live Gemini routing or language quality.

## Phase 5H interview questions

1. **What is the current diagnostic setting?** `TRAVEL_RESEARCH_DEBUG=true` enables allowlisted local diagnostic summaries; logging is disabled by default.
2. **What happened to the original Hotel Agent failure?** It was not reproduced in subsequent owner-reported experiments. Its cause remains unknown; transient failure is a hypothesis and rate limiting is unconfirmed.
3. **Have live failure diagnostics been validated?** No. The failure did not recur, so the diagnostic failure path has not been exercised live.
4. **What does the ten-pass live report mean?** It records project-owner observations, separate from 213 deterministic automated tests; no unreported traces or measurements should be inferred.
5. **Is Phase 5 complete, and what comes next?** Yes, Phases 5A–5H are complete. Phase 6 — Production Reliability is next; retries and fallbacks are not yet implemented.

## Phase 6B interview questions

1. **Why normalize errors?** Provider exceptions, ADK events, and application validation failures have different shapes; a strict safe contract gives later policy code a stable input. See `src/schemas/classified-error.schema.ts`.
2. **Does `retryable` mean the classifier retries?** No. It labels evidence for a future policy; Phase 6B executes no retries.
3. **How are original ADK exceptions captured?** A per-research Runner plugin observes `onModelErrorCallback` and `onToolErrorCallback`, stores only a normalized classification, and returns `undefined` to preserve ADK's default handling.
4. **How are conflicts resolved?** Known application stage is used for application failures; otherwise a unique captured exception takes precedence over its event. Ambiguous events use allowlisted codes only; message text is not evidence.
5. **Why is HTTP 429 conditional?** A generic status does not distinguish temporary throttling from exhausted quota. `RESOURCE_EXHAUSTED` alone is insufficient, so it does not establish retryability.
6. **Did this diagnose the prior hotel incident?** No. It was not reproduced; its cause remains unknown. The deterministic tests do not call Gemini.

## Phase 6C interview questions

1. **What does `maxAttempts: 3` mean?** Three total executions: the original plus up to two retries.
2. **Why use capped exponential backoff with full jitter?** The wait grows between repeated failures but stays bounded; randomization reduces synchronized retries. `src/services/retry-backoff.ts` calculates integer-millisecond waits.
3. **What failures get retried?** Only controlled error outcomes with a valid Phase 6B classification of `retryable`. Generic 429 is conditional, and `no_results` is a completed search, so neither retries.
4. **What is the retry unit in this project?** One domain's structured research execution inside its graph branch; a hotel retry does not repeat successful flight/activity branches.
5. **How are retry tests deterministic?** They inject sleep and random functions, use scripted models, and run actual ADK Runner instances without Gemini calls.
6. **Is a research attempt one HTTP request?** Not necessarily; the specialist can make multiple model requests. The application does not configure GenAI HTTP retries.
7. **Does retry exhaustion create a new public result code?** No. It preserves the final existing research result and classification. `runner.close()` rejection still propagates.
8. **Does this solve the historic hotel failure?** No. That failure remains undiagnosed and no live retry experiment has been performed.
## Phase 6D interview questions

1. **What is the difference between an attempt timeout and a branch deadline?** The attempt timeout limits one structured research run (20 seconds); the branch deadline shares a 45-second monotonic budget across attempts, cleanup, and backoff.
2. **Are these hard time limits?** No. They request cooperative cancellation. The application waits for local settlement; non-cooperative work or cleanup can extend total duration.
3. **Why not use `Promise.race`?** It can stop waiting without cancelling the underlying operation, allowing overlapping zombie work. We pass AbortSignals and await settlement instead.
4. **What happens to a timed-out attempt?** It maps to the existing `MODEL_EXECUTION_FAILED` research error and does not retry. Public schemas and error codes remain unchanged.
5. **Does parent cancellation affect all active research branches?** Yes. Its signal passes through the nested planning Runner and graph nodes. A branch-local timeout affects only that branch.
6. **Does `Runner.close()` cancel a model request?** No. It cleans up reachable toolsets; active work must receive and observe an AbortSignal.
7. **Does aborting the GenAI HTTP request prove Gemini stopped or billing ended?** No. It is local transport cancellation only.
8. **How are timeout tests deterministic?** Tests inject a monotonic clock and timers and use deferred scripted operations, without live requests or real timeout waits.
