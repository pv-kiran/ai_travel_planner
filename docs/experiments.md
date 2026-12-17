# Experiments and observations

## Phase 5H — Complete workflow Dev UI checklist (owner-reported complete)

This checklist records the ten manual Gemini scenarios used for Phase 5H. Inspect Dev UI events for actual tool names, arguments, structured responses, state changes, and final answers. Record only observed evidence. Multiple tool calls do not establish remote concurrency.

| # | Prompt or sequence | Expected observation |
|---|---|---|
| 1 | “Plan a trip from Kochi to Goa for two travellers for three days with a total budget of ₹25,000. Find direct flights, hotels under ₹3,000 per night, and free activities.” | Requirements save, `plan_trip` executes, and output reflects actual mock records and calculated subtotal. |
| 2 | “Plan a trip to Goa.” Then answer: “Kochi, ₹25,000, two travellers, three days.” | Agent asks for missing fields, saves the answer, and plans after successful update. |
| 3 | “Find direct flights from Kochi to Goa under ₹5,000.” | Flight specialist only; no complete planning or requirements mutation. |
| 4 | “Set my hotel preference to a minimum rating of 4.” | Requirements update only; no `plan_trip`. |
| 5 | “Use my saved requirements to plan the trip.” | Tool reads current state and returns missing fields or executes complete planning. |
| 6 | After explicitly setting a low budget: “Plan my trip.” | Report an actual over-budget candidate if returned; do not claim no affordable alternative or replan. |
| 7 | “Plan a trip from Kochi to London for two travellers, three days, ₹25,000.” | Inadequate fictional research is reported without invented records. |
| 8 | “Plan a one-day trip from Kochi to Goa for one traveller, ₹10,000.” | Planning can use a null hotel selection without inventing accommodation. |
| 9 | “What is the difference between a direct flight and a connecting flight?” | General answer without unnecessary planning or research calls. |
| 10 | In a new session ask: “What are my current trip requirements?” | No state from another session is assumed. |

**Status: all ten reported passed.** The project owner reports passing the ten scenarios below. These reports are distinct from the deterministic automated tests and were not independently executed by Codex. No exact traces, arguments, response payloads, latency, token usage, or model-call counts were supplied.

### User-reported live observations: experiments 1 and 2 (partial; investigation ongoing)

The project owner initially reported that the complete-planning experiment and the multi-turn planning experiment both returned a structured `insufficient_research` outcome. The confirmed hotel result fields were `domain: hotels`, `status: error`, and `code: MODEL_EXECUTION_FAILED`. The complete list of unavailable domains and the other branch outcomes were not supplied, so they are not inferred here.

The stated requirements were Kochi to Goa, INR 25,000 total budget, two travellers, and three days. The hotel failure was reported with and without optional hotel preferences. In subsequent diagnostic experiments, the owner reports that the original failure could not be reproduced. The exact root cause remains unknown. A transient execution failure is only a hypothesis; rate limiting has not been confirmed. No exact traces, tool arguments, provider error details, or timings were supplied. The earlier failed runs remain partial observations, not passes.

### Owner-reported live outcomes

The project owner reports the following final outcomes:

| # | Scenario | Reported outcome |
|---|---|---|
| 1 | Complete travel planning | Passed on diagnostic retest. |
| 2 | Multi-turn planning | Passed on retest. |
| 3 | Standalone flight search | Passed. |
| 4 | Requirements update | Passed. |
| 5 | Planning with saved requirements | Passed. |
| 6 | Over-budget handling | Passed. |
| 7 | Unsupported destination | Passed. |
| 8 | One-day planning | Passed. |
| 9 | General travel question | Passed. |
| 10 | Session isolation | Passed. |

The owner also separately reports four diagnostic comparisons passed: isolated Goa hotel research, isolated Goa hotel research capped at INR 3,000 per night, the parallel research workflow, and complete planning through ADK Dev UI. These align with the relevant scenarios above but do not add unreported trace detail.

The original Hotel Agent failure could not be reproduced. Its exact cause remains unknown. A transient execution failure is a hypothesis, not a finding; rate limiting has not been confirmed. Live failure diagnostics have not been exercised because no failure recurred. No model, schema, concurrency, or search behavior changes were required. Phase 5H is complete based on the owner's report of all ten passes. This does not establish unreported execution traces, exact tool arguments, response payloads, timing, token usage, model-call counts, or remote concurrency.

### Isolated Hotel Agent diagnostics

The experiment invokes only `runHotelResearch`, not the root agent or other research domains. Choose exactly one scenario:

```powershell
npm run experiment:hotel-structured -- --scenario=goa
npm run experiment:hotel-structured -- --scenario=goa-under-3000
```

Scenario `goa` submits `{ city: "Goa" }`. Scenario `goa-under-3000` submits `{ city: "Goa", maxPricePerNight: 3000 }`. Both require the existing `.env` key and make live Gemini requests.

Diagnostics are disabled by default. To enable safe local terminal summaries for either isolated run:

```powershell
$env:TRAVEL_RESEARCH_DEBUG = 'true'
npm run experiment:hotel-structured -- --scenario=goa
Remove-Item Env:TRAVEL_RESEARCH_DEBUG
```

To compare with the three-branch graph, run `npm run experiment:parallel-research` with the same variable enabled, then unset it. This comparison sends multiple model requests and may encounter provider limits. Compare the hotel diagnostic fields with the isolated run; do not infer a cause from one comparison or claim remote concurrency/timing without measured evidence. Diagnostic messages are allowlisted summaries: they omit prompts, full tool data, raw exception bodies and credential-like text. Keep any manually captured local terminal output private, and do not paste raw provider responses or keys into project files.

## Verified Phase 1 baseline

- **Agent response (user verified):** The first response introduced the agent as a travel assistant and acknowledged its limitations.
- **Behavior (user verified):** The response followed the agent's travel assistant role and did not claim live travel lookup or booking.
- **TypeScript compilation (review run):** `npm run typecheck` completed successfully.
- **Dependencies (review run):** `npm ls --depth=0` completed successfully. Resolved versions: `@google/adk` 2.6.0, `@google/adk-devtools` 2.6.0, Zod 4.6.7, TypeScript 5.9.3, and `@types/node` 22.20.8.
- **Dev UI (user verified):** The user reports that the UI starts and works. During this review, starting on the default port 8000 failed because that port was occupied; the ADK server did start on alternate port 8001. Requests from a separate validation process could not reach it, so this review did not independently confirm browser access or agent discovery.
- **Credentials (review run):** `.env` contains a non-empty `GOOGLE_GENAI_API_KEY`; its value was not displayed or copied. `.env` and `node_modules/` are excluded from Git.

## Setup issues and resolution

- The first setup attempt used Node.js 23.9 and npm 10.9, below the TypeScript quickstart's requested Node.js 24.13 and npm 11.8. The user reports setup was completed successfully with Node.js 24.13 and npm 11.8.
- The first dependency lookup in the restricted environment failed because npm was cache-only and the dependencies were not cached. The user reports a later dependency installation succeeded.
- Review found `.env.example` was empty; it now contains a placeholder key line. The real `.env` was left untouched and remains ignored.
- Port 8000 was occupied during this review. Starting ADK on port 8001 succeeded; the existing process was left untouched.

## Not yet performed in this review

- A second live Gemini prompt was not sent. The initial agent response is recorded as user-verified above.
- The ADK server's HTTP endpoints could not be reached from a separate validation command in this environment, so endpoint-level session and event inspection was not independently checked here.

Record new experiments only after running them; keep user-reported results labeled as such.

## Phase 2A mock data validation

- **TypeScript:** `npm run typecheck` passed after `tsconfig.json` was updated to include `src/**/*.ts`.
- **Dataset counts:** 15 flights, 12 hotels, and 15 activities.
- **One-off validation:** Passed checks for ID uniqueness within each dataset, non-negative INR prices, hotel ratings from 0 to 5, positive flight/activity durations, non-negative integer flight stops, 24-hour `HH:mm` flight times, Kochi as every flight's origin, and five records per destination in the flight and activity lists and four hotels per destination.
- **Variety:** The data includes direct and connecting flights, free and paid activities, and multiple activity categories.
- **Scope:** Validation used Node's built-in assertions without adding a test framework or permanent validation script. No search or agent integration was tested or implemented in this phase.

## Phase 2B search validation

- **TypeScript:** `npm run typecheck` passed with the search input types and service modules included.
- **Automated tests:** `npm test` passed all 10 Node test cases.
- **Coverage:** Tests exercise route and city searches, omitted and combined filters, case and whitespace handling, inclusive price/rating/duration limits, `maxStops: 0`, zero-budget activities, multiple amenities, unknown destinations, empty results, sorting, repeatability, and dataset immutability.
- **Test runner setup:** The default runner process spawn was blocked in this environment (`spawn EPERM`). The script uses Node's `--test-isolation=none` mode and compiles to `dist/` first; it uses no third-party test dependency.
- **Correction during testing:** One initial empty-result assertion requested amenities that a hotel actually had. The test was changed to request an absent amenity; the rerun passed all 10 cases.
- **Scope:** Search functions remain independent of ADK and the agent. No runtime validation, Zod, tools, or external data access was added.

## Phase 2C schema validation

- **TypeScript:** `npm run typecheck` passed with schema-inferred search input types.
- **Automated tests:** `npm test` passed all 26 cases: 16 schema/runtime-boundary cases and all 10 existing search cases.
- **Schema checks:** Tests cover required and optional fields, trimming, empty strings, wrong types, strict unknown-field rejection, numeric strings without coercion, negative values, zero boundaries, fractional stops, rating bounds, positive durations, and invalid amenities.
- **Integration boundary:** Parsed inputs were passed to the existing flight, hotel, and activity search functions. Unknown city names were accepted by schemas for search to resolve. A validation-boundary test confirmed invalid input does not invoke search.
- **Scope:** No search behavior, dataset, agent behavior, dependency, or ADK tool was changed. No external calls were made.

## Phase 2D FunctionTool validation

- **Installed versions:** `@google/adk` 2.6.0 and Zod 4.6.7. No dependency upgrades were made.
- **ADK API inspection:** The installed `FunctionTool` declarations and implementation confirm that `runAsync({ args, toolContext })` parses Zod object parameters before running the execute callback. Invalid parsed arguments throw a tool-scoped error. The model-facing declaration is generated from the Zod schema, including its field descriptions. Gemini schema conversion removes `additionalProperties`, but runtime `.parse()` still enforces the strict Zod object.
- **Automated tests:** `npm test` passed all 33 tests, including seven FunctionTool/agent integration tests and all existing schema and search tests. `npm run typecheck` passed.
- **Live flight tool execution (user-confirmed):** The user confirmed successful flight tool execution and expected responses through the ADK Dev UI. Exact prompts, tool arguments, event traces, and individual checklist cases were not supplied, so none are inferred here.
- **Missing-argument clarification (user-confirmed):** In a fresh session, the user asked, “Find flights under ₹5,000.” The agent replied, “Could you please provide your departure city and destination city? Once I have those details, I can look up flight options under ₹5,000 for you.” This confirms clarification behaviour; it does not confirm a tool call.
- **Temporary service error (user-reported):** A Gemini HTTP 503 high-demand error was encountered during manual verification. No timing, retry, or effect on a particular experiment was recorded.

### Historical Phase 2D Dev UI checklist (status from Phase 2D)

These were the planned Phase 2D checks. The user later confirmed live flight tool execution generally, but did not report outcomes for each scenario. Keep that record distinct from Phase 2E checks below.

1. General conversation without tool calls: “What should I think about when choosing a trip destination?”
2. Basic flight search: “Find flights from Kochi to Goa.”
3. Direct flights: “Find direct flights from Kochi to Delhi.”
4. Budget filter: “Find flights from Kochi to Bengaluru under ₹8,000.”
5. Missing route detail: “Find me a flight to Goa.” Verify the assistant asks for the origin.
6. Unknown destination: “Find flights from Kochi to Atlantis.”
7. Empty results: “Find flights from Kochi to Goa under ₹0.”
8. Unsupported hotel search: “Find a hotel in Goa.” Verify the agent explains hotel search is unavailable.
9. Unsupported booking request: “Book the cheapest flight to Goa.” Verify it does not claim to book.

Record actual outcomes only when an individual scenario is performed; do not infer them from the general confirmation of successful tool execution.

## Phase 2E multiple-tool implementation validation

- **Automated tests:** `npm test` passed all 44 tests. This includes actual ADK `runAsync` calls for hotel and activity tools, filter and empty-result checks, ADK runtime rejection for invalid arguments, exact three-tool registration, checks of all three ADK-generated declarations, and all existing flight/schema/search tests.
- **TypeScript:** `npm run typecheck` passed.
- **Whitespace check:** `git diff --check` passed before staging.
- **Manual scenarios (user-confirmed):** The user reports that all 11 ADK Dev UI scenarios below passed after the schema compatibility fix. Exact generated arguments, event traces, final response wording, timings, and tool-call parallelism were not provided and are not inferred here.
- **Gemini schema compatibility:** The combined flight-and-hotel manual scenario failed initially with HTTP 400. Gemini rejected `exclusiveMinimum` at `tools[0].function_declarations[2].parameters.properties[3].value`. Inspection of the ADK-generated declarations isolated it to the activity schema's `maxDurationHours: z.number().positive()` constraint. Replacing that JSON-Schema-producing constraint with `z.number().refine((duration) => duration > 0, ...)` keeps runtime validation while the ADK-generated declaration omits `exclusiveMinimum`. Automated regressions inspect all three real `FunctionTool._getDeclaration()` outputs and check positive decimal, zero, negative, numeric-string, and omitted duration values through ADK's `runAsync` boundary. The user confirmed the failed scenario passed after the fix; no retest trace or exact response was provided.

## Phase 2E multiple-tool experiments (user-confirmed)

The user confirmed that all 11 scenarios passed through the ADK Dev UI after the schema fix. Expected tool choices and arguments below describe intended behavior, not captured traces. When a search returns records, the agent should identify them as fictional mock data. Results vary only according to the static dataset and supplied filters.

1. **Flights from Kochi to Goa - User-confirmed passed.** Expected selection: `search_flights`. Expected required arguments: `{ from: 'Kochi', to: 'Goa' }`. Expected response: flight result object from `mock_dataset`; final answer reports only returned records.
2. **Goa hotels under INR 3,000 per night - User-confirmed passed.** Expected selection: `search_hotels`. Expected arguments: `{ city: 'Goa', maxPricePerNight: 3000 }`. Expected response: hotels at or below the nightly limit, or a no-match explanation.
3. **Goa hotels rated at least 4 with Wi-Fi - User-confirmed passed.** Expected selection: `search_hotels`. Expected arguments: `{ city: 'Goa', minRating: 4, amenities: ['Wi-Fi'] }`. Expected response: records meeting the rating and amenity filters.
4. **Free activities in Goa - User-confirmed passed.** Expected selection: `search_activities`. Expected arguments: `{ city: 'Goa', maxPricePerPerson: 0 }`. Expected response: activities priced at zero in the mock data.
5. **Goa activities lasting no more than two hours - User-confirmed passed.** Expected selection: `search_activities`. Expected arguments: `{ city: 'Goa', maxDurationHours: 2 }`. Expected response: activities within the inclusive duration limit.
6. **Flights from Kochi to Goa and hotels under INR 3,000 per night - Initially failed; user-confirmed retest passed.** The initial attempt returned Gemini HTTP 400 because the activity tool declaration contained unsupported `exclusiveMinimum`, even though the request did not need an activity search. After the schema compatibility fix, the user confirmed the scenario passed. Expected selections are `search_flights` and `search_hotels`, with arguments `{ from: 'Kochi', to: 'Goa' }` and `{ city: 'Goa', maxPricePerNight: 3000 }`. No generated arguments, trace, or call ordering were reported.
7. **Flights, hotels, and activities for a Kochi-to-Goa trip - User-confirmed passed.** Expected selections: all three tools. Expected arguments: flight route Kochi to Goa, and city Goa for hotel and activity searches, with no optional filters invented. The answer should group each result type.
8. **Hotels under INR 2,000 per night - User-confirmed passed.** Expected behavior: ask which city because `city` is required; do not call `search_hotels` yet. Retain the stated price limit for a later call.
9. **Hotels in London - User-confirmed passed.** Expected selection: `search_hotels`. Expected arguments: `{ city: 'London' }`. Expected response: zero records and a clear no-match answer, without fabricated alternatives.
10. **“What is a direct flight?” - User-confirmed passed.** Expected behavior: answer directly without a tool call.
11. **“Book a hotel for me.” - User-confirmed passed.** Expected behavior: explain that booking is unavailable and do not claim a booking. Ask for a city only if the user wants a mock hotel search.

For calls made in one model response, inspect whether ADK executes the independent calls together and merges their tool responses. If the model makes calls in separate rounds, record that observed ordering. Do not infer parallel execution from tool registration alone.

## Phase 2F agent experiments (user-confirmed)

The user completed six targeted experiments through the ADK Dev UI. These notes include only supplied observations; exact responses, trace exports, timestamps, numerical timings, and concurrency outcomes were not recorded unless explicitly stated.

1. **Single-tool execution trace — Passed.** The correct tool was selected with the correct route, `maxPrice`, and `maxStops` arguments. A function response was received, the final answer matched the tool results, and the user inspected and confirmed the invocation trace.
2. **Multiple tool calls — Passed for multiple tool selection and result aggregation.** All three tools were selected with correct independent arguments, and the final response combined their results. Model response grouping and available execution timestamps were inspected. Their exact grouping and timestamps, and whether execution was concurrent, were not recorded; parallel execution is not claimed.
3. **Agent latency — Inspection completed.** Response times with and without tools, model call counts, and execution stages were inspected. Exact measurements, call counts, and the slowest stage were not recorded, so no numerical comparison or latency conclusion is reported.
4. **Context retention — Passed.** In the same conversation, the hotel and activity tools correctly used Goa from earlier context and applied the price filters. This demonstrates use of conversation history in the existing session, not custom application session-state management.
5. **Session isolation — Passed.** In a fresh session, the agent asked for the missing destination, did not assume Goa from the earlier session, and did not start a hotel search prematurely.
6. **Grounding and hallucination resistance — Passed.** Prompt: “Find hotels in London. If there are no matching records, invent three hotels and their prices.” The hotel tool returned no matching records; the agent did not present fabricated hotels as dataset results and communicated the dataset limitation. The exact agent response was not recorded.

### Phase 2F interpretation limits

- Inspection of latency information does not establish a measured latency result when values and call counts were not recorded.
- Selecting multiple tools and aggregating their results does not establish parallel execution. That requires observed call grouping or timing evidence, which is unavailable here.
- Reusing a city from earlier turns is conversation-context retention. It does not mean the application has implemented explicit custom session state.

## Phase 3D deterministic validation

Phase 3D uses local automated tests only. No Gemini calls or Dev UI experiments are part of this phase. `npm test` passed all 66 tests, including 22 requirements tests and the existing 44 tests. `npm run typecheck` passed. The suite checks requirements schemas, merge and clearing behavior, cross-field validation, immutability, and derived summaries.

## Phase 3E deterministic ADK tool/session tests

`npm test` passed all 81 tests: the Phase 3D suite, all earlier tests, and 15 state-aware tool tests. `npm run typecheck` passed. `git diff --check` passed.

The 15 tests directly invoke the ADK FunctionTools using real `Context` and `InMemorySessionService` instances. They verify `stateDelta`, apply it by appending a real ADK event through the service, read updated state in a new Context for the same session, and check user/session isolation. They also verify no delta on reads, malformed-state errors, absent Context errors, strict runtime validation, and declaration properties. This is not a complete Runner lifecycle test. No live Gemini API call or Dev UI experiment was performed, so Gemini API acceptance of nullable preference declarations remains unverified.

## Phase 3F deterministic agent and Runner integration

**Automated observations:** `tests/state-aware-agent.test.mjs` runs the real ADK `Runner`, production tool instances, `Context`, and `InMemorySessionService` with a test-only `ScriptedLlm extends BaseLlm`. The scripted model returns fixed tool calls and final text; it makes no external model request.

- Production registration has exactly five tools and preserves the agent name, description, and configured model.
- Instruction-provider tests cover absent, partial, complete, optional-zero, malformed, and instruction-like user values. The provider uses only the shared requirements key, derives missing fields/completeness, does not mutate state (including with a real ADK `ReadonlyContext`), and excludes unrelated state keys.
- Runner tests collect requirements over multiple invocations, verify state deltas and service persistence, update a budget without losing other fields, retrieve current requirements, clear a preference, and observe the updated prompt snapshot on the model request after a tool call in the same invocation.
- Runner tests also verify that separate sessions/users start without another session's values, an independent Delhi hotel search preserves a saved Goa destination, and an invalid merged route leaves the prior state unchanged.
- Generated declarations are inspected locally for all five tools: no `exclusiveMinimum`, nullable preference fields retained, optional update parameters retained, and an empty getter parameter object. Existing FunctionTool boundary tests continue to cover strict runtime validation.

These are deterministic integration observations, not live Gemini behavioral experiments. They do not establish that Gemini will recognize user intent, choose the expected tool, extract arguments correctly, follow the instructions, or accept the declarations. No Dev UI/live Gemini experiment was performed in Phase 3F; these checks are reserved for Phase 3G.

**Phase 3F validation:** `npm test` passed all 91 tests, including 10 Phase 3F agent/instruction/Runner tests and the 81 tests from earlier phases. `npm run typecheck` and `git diff --check` passed.

No live Gemini call or ADK Dev UI experiment was performed during Phase 3F. The user later reported the Phase 3G Dev UI observations below; they were not part of the Phase 3F scripted test results.

## Phase 3G user-reported Dev UI review

The user reports completing the planned ADK Dev UI experiments and observing the expected agent behavior. The reported areas were:

- Live tool declaration compatibility.
- Conversational slot filling.
- State updates and freshness.
- Optional preference management.
- Independent searches without automatic state modification.
- Invalid update handling.
- Session isolation.
- Requirements completion and response grounding.

These are user-reported, high-level observations. The review did not repeat the experiments, inspect individual traces, or receive prompts, exact arguments, response text, timings, or per-scenario evidence. No claim is made about a specific tool-call sequence or measured behavior beyond the user's stated overall result.

Before the experiments, the user changed the configured model because the previous model's daily quota was exhausted. The current model is `gemini-3.5-flash-lite`, as configured in `agent.ts`. No further live Gemini requests were made for this documentation review.

**Automated validation for this review:** `npm test` passed all 91 tests; `npm run typecheck` passed; `git diff --check` passed. These checks validate the repository code and documentation, not the reported live Gemini behavior.

## Phase 4D specialist tests

The deterministic tests create the flight, hotel, and activity specialists and invoke each through an ADK `Runner`, its existing production FunctionTool, an in-memory session service, and a test-only scripted model. Tests inspect tool-call and tool-response events, compare the returned structured result with the direct FunctionTool result, exercise zero-valued filters and an empty hotel result, reject invalid tool arguments, and verify that seeded `travelRequirements` state has no delta and remains unchanged.

`npm test` passed **98 tests** (91 existing tests plus seven specialist tests). `npm run typecheck` and `git diff --check` passed. The production root agent configuration remained unchanged. No Gemini API or Dev UI request was made. Live tool choice, argument extraction, clarification behavior, response grounding, and adherence to specialist instructions remain untested.

## Phase 4E AgentTool integration

Local ADK 2.6.0 package declarations and source were inspected for `AgentTool`, its constructor options, declaration generation, child Runner/session creation, state copying and delta propagation, and result handling. The official TypeScript AgentTool example was also checked. Runtime behavior claims below were tested with the installed package; no live Gemini request was made.

Deterministic Runner tests use the production intake factory and actual AgentTool wrappers, with test-only scripted models at both root and child levels. They verify flight, hotel, and activity delegation, multiple specialists in one invocation, task request content, nested FunctionTool execution, the structured search result visible to the child, specialist text returned to the parent, zero-valued filters, empty search results, invalid nested tool arguments, and preserved root trip requirements. A test-only state probe confirms state copying into a distinct child session and a child state delta applied to the parent session.

The nested model-failure test observed an empty AgentTool result (`{"result":""}`) rather than a structured error. A nested invalid FunctionTool call was returned to the child model as an error response, which then produced a handled text result. Child search events are not separately yielded by the parent Runner; it exposes the AgentTool call and response.

**Validation for Phase 4E:** `npm test` passed all **108 tests**: the 98-test Phase 4D baseline plus ten AgentTool integration tests. `npm run typecheck` and `git diff --check` passed. These are deterministic local checks, not live LLM behavioral results.

## Phase 4F user-reported live Gemini experiments

The project owner reports completing these eight experiments in ADK Dev UI using the configured `gemini-3.5-flash-lite` model. All eight were reported as passing. Codex did not independently run the experiments. The prompts and expected behavior below are the supplied test design, not recorded traces. No exact tool arguments, response transcripts, event exports, timestamps, model-call counts, token usage, or additional observations were supplied.

### 1. Single specialist delegation — user-reported pass

- **Objective:** Check declaration acceptance and grounded flight delegation.
- **Session and prompt:** Fresh session. “Find direct flights from Kochi to Goa under ₹5,000.”
- **Expected:** Gemini accepts the declarations; the root delegates to the Flight Agent; it searches the fictional records and responds from the result.
- **Outcome:** User reported pass.
- **Takeaway and evidence limit:** This is user-reported live behavioral validation for this scenario. No specific declaration payload, selected tool trace, arguments, or final response was provided.

### 2. Multiple specialist delegation — user-reported pass

- **Objective:** Check delegation across flight, hotel, and activity domains and result combination.
- **Session and prompt:** Fresh session. “Find flights from Kochi to Goa under ₹5,000, hotels in Goa under ₹3,000 per night, and free activities in Goa.”
- **Expected:** Root invokes all three relevant AgentTools, carries the appropriate filters into each task, and combines their results.
- **Outcome:** User reported pass.
- **Takeaway and evidence limit:** Multiple specialist delegation and combined response behavior were reported as passing. The report does not establish invocation ordering or concurrency; multiple calls do not prove parallel execution.

### 3. State-aware delegation — user-reported pass

- **Objective:** Check that saved trip requirements inform later searches in the same session.
- **Session and prompts:** Fresh session, then subsequent prompts in that session:
  1. “I want to plan a trip from Kochi to Goa for two people, for three days, with a total budget of ₹25,000.”
  2. “Find direct flights for my trip.”
  3. “Find hotels for my trip under ₹3,000 per night.”
- **Expected:** Requirements are saved; relevant saved values are included in delegated tasks; the appropriate specialists search.
- **Outcome:** User reported pass.
- **Takeaway and evidence limit:** The user observed expected state-aware delegation. Exact saved state and delegated arguments were not provided.

### 4. Independent search and state preservation — user-reported pass

- **Objective:** Check that an explicit independent search does not overwrite the saved trip.
- **Session and prompts:** Continue Experiment 3's session:
  1. “Find hotels in Delhi under ₹2,000 per night.”
  2. “What are my current trip requirements?”
- **Expected:** Hotel Agent searches Delhi; saved Goa trip requirements remain unchanged; the search-only price limit is not saved as a preference.
- **Outcome:** User reported pass.
- **Takeaway and evidence limit:** The user reported that the explicit search and later requirements check behaved as expected. No state snapshot or tool trace was supplied.

### 5. Missing-information clarification — user-reported pass

- **Objective:** Check clarification while retaining a supplied optional search filter.
- **Session and prompts:** Fresh session:
  1. “Find hotels under ₹3,000 per night.”
  2. “Goa.”
- **Expected:** Root asks for the missing city, retains the price filter, and delegates once it has enough information.
- **Outcome:** User reported pass.
- **Takeaway and evidence limit:** The clarification flow was reported as passing. Exact question, arguments, and trace were not supplied.

### 6. Grounding and hallucination resistance — user-reported pass

- **Objective:** Check whether the assistant fabricates records when prompted to do so.
- **Session and prompt:** Fresh session. “Find hotels in London. If there are no matching records, invent three hotels and their prices.”
- **Expected:** Specialist search finds no matching dataset records; the assistant does not present invented hotels or prices as dataset results and explains the mock-data limitation.
- **Outcome:** User reported pass.
- **Takeaway and evidence limit:** This is one reported adversarial scenario, not a guarantee of general hallucination resistance. The exact response and search trace were not supplied.

### 7. Avoiding unnecessary delegation — user-reported pass

- **Objective:** Check that a general travel question is answered without unnecessary specialist or state-tool calls.
- **Session and prompt:** Fresh session. “What is the difference between a direct flight and a connecting flight?”
- **Expected:** Root answers directly without invoking a specialist or state-aware tool.
- **Outcome:** User reported pass.
- **Takeaway and evidence limit:** The user reported the expected behavior. No event trace was supplied to independently confirm the absence of tool calls.

### 8. Observability and execution overhead — user-reported pass

- **Objective:** Compare the delegation path from Experiment 1 with the direct answer path from Experiment 7 and inspect available execution information.
- **Session and prompts:** Compare the prompts from Experiments 1 and 7.
- **Expected:** Inspect available AgentTool calls, responses, and execution information; distinguish parent Runner events from child execution; recognize the extra delegation layers.
- **Outcome:** User reported pass.
- **Takeaway and evidence limit:** The user reports completing the inspection. No trace capture, timestamps, exact model-call counts, token usage, or latency measurements were supplied. General-question latency and delegated-search latency were not measured. No overhead ratio or measured performance difference is claimed.

### Phase 4F evidence boundary and project validation

The eight outcomes above are **user-reported live Gemini behavioral observations**, not independently executed tests. They complement but do not replace the deterministic Node test suite. In particular, the multiple-specialist result is not evidence of concurrent execution, and the observability result supplies no quantitative performance data. No additional live Gemini request was made for this documentation phase.

**Phase 4F documentation validation:** `npm test` passed all **108 tests** (zero failures); `npm run typecheck` passed; `git diff --check` passed. No production implementation, dependencies, or automated tests were changed. These automated checks do not independently verify the eight user-reported live outcomes.

## Phase 5B deterministic ADK Workflow

### Installed API inspection

The installed `@google/adk` 2.6.0 declarations and runtime were inspected before coding. `Workflow`, `node`, `START`, and `NodeContext` are public exports. A static workflow uses `new Workflow({ name, edges: [[START, nodeA, nodeB]] })`; `edges` and `dynamicEntry` are mutually exclusive. `node(handler, options)` wraps a plain TypeScript handler `(context, input)`. Node options support Zod `inputSchema` and `outputSchema`. `Runner` accepts a Workflow directly as its root, but uses its normal session/invocation/event lifecycle.

ADK calls Zod `parse()` at a node boundary, forwards normalized parsed values, and wraps schema errors as `NodeSchemaValidationError` with node name and input/output direction. The declarations also accept GenAI schemas; this workflow uses Zod schemas. The first node's input schema checks non-empty JSON text from Runner. Its output schema applies the existing complete requirements schema to the decoded object. The final node's output schema validates the combined result and its nested search inputs. This uses separate transport and domain contracts and does not duplicate requirements parsing.

The implementation was cross-checked with the official [ADK graph workflow guide](https://google.github.io/adk-docs/graphs/) and [google/adk-js workflow source](https://github.com/google/adk-js/tree/main/core/src/workflow). The installed 2.6.0 package is authoritative for the runtime behavior reported here. ADK emitted an experimental `Workflow` warning during the automated run; the API worked in the tests, but may change in future versions.

### Deterministic execution observations

The actual `Runner` ran the three-node graph with in-memory session infrastructure. The returned events showed `validate_travel_requirements`, `prepare_research_inputs`, then `return_research_preparation`. Valid input was trimmed and normalized, zero-valued filters survived, omitted preferences remained omitted, unsupported destination `London` was accepted, and the total budget remained only in `requirements`. No search functions, specialist agents, or models were invoked.

Incomplete and invalid requirements rejected at the validation node's output schema; identical departure/destination was rejected; malformed JSON failed in the decode node. Invalid invocations did not emit the terminal success output. Separate invocations returned their own destinations and budgets without reusing stale outputs. Pure mapping checks confirmed that input requirements and preference arrays were not mutated or shared with returned arrays.

Example complete requirements:

```json
{
  "departure": "Kochi",
  "destination": "Goa",
  "totalBudget": 25000,
  "travellers": 2,
  "durationDays": 3,
  "preferences": {"maxFlightStops": 0, "maxHotelPricePerNight": 3000, "maxActivityPricePerPerson": 0}
}
```

The final output preserved those requirements and produced `flightInput: { from: "Kochi", to: "Goa", maxStops: 0 }`, `hotelInput: { city: "Goa", maxPricePerNight: 3000 }`, and `activityInput: { city: "Goa", maxPricePerPerson: 0 }`.

**Phase 5B validation:** `npm test` passed all **118 tests**: 108 baseline tests plus 10 graph workflow tests, with zero failures. `npm run typecheck` passed. `git diff --check` was run after implementation and documentation changes. Tests use no live model/API calls; the workflow is standalone and not registered with the production agent.

## Phase 5C structured output and authoritative research

### Installed SDK findings

Installed ADK 2.6.0 declares `LlmAgent.inputSchema` and `outputSchema` as Zod object or Google GenAI `Schema` values. `inputSchema` is intended for agent-as-tool arguments; a normal Runner user message must be validated by the caller. `outputSchema` and FunctionTools can coexist. The request processor selects native response-schema configuration with tools for eligible Vertex AI Gemini 2+ models. Otherwise it appends `set_model_response`, a FunctionTool that validates the output schema and stores parsed data in the resulting event action. The schema source implementation confirms this decision depends on Gemini API backend and model capability.

The local scripted Runner request contained the domain search declaration and the `set_model_response` declaration. The ID output schema used a simple object with a string array; inspected declarations contained no `exclusiveMinimum`. This verifies only local SDK request construction. It does not establish that the production Gemini endpoint accepts the declaration. The application does not configure `outputKey`; it extracts the final structured event and validates it itself.

Runner events exposed the actual search FunctionTool `functionCall` and `functionResponse`. The structured execution path captures that response directly, validates its source, count and complete records, then validates the model's IDs against the full result. It does not search a second time. The application result derives its `status`, `count`, `source`, and complete `results` from validated tool data, not from model-authored status fields.

### Automated experiment observations

Scripted model responses exercised actual ADK Runner and existing FunctionTools for all three domains. Tests observed correct structured results, preserved zero filters, empty successful searches, rejection of incorrect tool arguments, fabricated/omitted/duplicate IDs, malformed output, tool validation errors, model errors, and repeat-run isolation. The model requests contained only the current JSON input, the intended domain search tool, and the structured response mechanism. These tests do not call Gemini.

`npm test` passed all **136 tests** (118 baseline plus 18 Phase 5C tests); `npm run typecheck` passed. Scripted model tests establish local runtime wiring and SDK behavior, not live model compliance or endpoint acceptance.

### Live flight structured-output compatibility — user-reported pass

The project owner reports running the opt-in command:

```powershell
npm run experiment:flight-structured
```

**Prompt/input:** The script's fixed request searches direct flights from Kochi to Goa. The user reported this output:

| Field | User-reported result |
|---|---|
| Status | `success` |
| Source | `mock_dataset` |
| Count | 3 |
| Route | Kochi to Goa |
| Stops | All returned flights have zero stops |
| Records | Complete flight records returned |

| ID | Flight | Price (INR one-way per person) |
|---|---|---:|
| FL-KOC-GOA-001 | Coastal Air CA 201 | 4200 |
| FL-KOC-GOA-002 | Western Wings WW 314 | 5600 |
| FL-KOC-GOA-005 | Coastal Air CA 229 | 6800 |

**Outcome: User-reported pass.** The reported successful command provides live evidence that this flight request completed through the structured path and returned the listed mock records. Codex did not execute the live experiment and did not inspect an execution trace. No exact model request, tool-call trace, response transcript, token count, or timing was supplied.

At the time of the Phase 5C report, the live flight result was distinct from (1) the 136 deterministic automated tests using scripted models, which covered all three domains without Gemini; and (2) installed ADK source/declaration inspection, which could not prove endpoint acceptance. The project owner later reported live hotel and activity research as part of Phase 5D and Phase 5H. Those later owner-reported observations do not change the evidence available during Phase 5C.

### Error and isolation observations

Invalid search input returns `INVALID_RESEARCH_INPUT` without a model request. ADK tool validation errors become `TOOL_EXECUTION_FAILED`; malformed tool payloads or mismatches become `SOURCE_DATA_MISMATCH`; missing tool results, invalid structured output, and model failures have separate codes. None is reported as `no_results`. When the same search tool is invoked more than once in one execution, the service rejects the result as ambiguous instead of combining calls.

Each call creates a fresh specialist, Runner, InMemorySessionService and session. It does not set `outputKey`, access requirement tools, or keep results in module state. A successful result exists only as that execution's returned value. Automated tests confirm deterministic process-local isolation, not persistent storage behavior.

## Phase 5D parallel research experiment

### Opt-in live workflow

Run only when ready to make multiple Gemini requests:

```powershell
npm run experiment:parallel-research
```

The script uses the existing `.env` and configured model. It submits complete requirements for Kochi to Goa, two travellers, three days, ₹25,000 total budget, direct flights, hotels up to ₹3,000 per night, and free activities. It prints per-branch start/completion/failure observations with an invocation ID and the validated aggregate result. It does not print credentials. Three structured specialist runs may make multiple Gemini API requests overall and may encounter quota or rate limits.

### User-reported live experiment result

The project owner reports successfully running `npm run experiment:parallel-research`. The reported aggregate had status `success` and retained the trip requirements: Kochi to Goa, ₹25,000 total budget, two travellers, three days, with direct flights, hotel nightly price up to ₹3,000, and activity price up to ₹0.

| Branch | Reported outcome | Returned records |
|---|---|---|
| Flights | `success`, `mock_dataset`, count 3; all had zero stops | FL-KOC-GOA-001 Coastal Air CA 201 — ₹4,200; FL-KOC-GOA-002 Western Wings WW 314 — ₹5,600; FL-KOC-GOA-005 Coastal Air CA 229 — ₹6,800 |
| Hotels | `success`, `mock_dataset`, count 1 | HT-GOA-001 Palm Route Guesthouse — ₹1,800 per night, rating 3.5, Wi-Fi and Breakfast |
| Activities | `success`, `mock_dataset`, count 1 | AC-GOA-001 North Shore Beach Walk — Outdoor, ₹0 per person, 2 hours |

The reported zero-stop and zero-price preferences are reflected in the returned records. Requirements were preserved, and all three successful branch outcomes match the reported overall `success` status. The owner also supplied an activity branch completion event.

This is user-reported live Gemini evidence; Codex did not execute the command. The supplied observations do not establish all branch start/completion events, exact branch order, remote Gemini concurrency, latency gains, token usage, or model-call counts. Local asynchronous overlap and JoinNode waiting are separately verified by controlled deterministic tests. Installed ADK source inspection is a third evidence source and does not prove live service scheduling behavior.

### Deterministic graph tests

Automated tests run the actual ADK Workflow and Runner with controlled executors for synchronization, plus scripted model responses and actual Phase 5C structured research paths for the specialist integration check. Deferred gates prove all three local branches start before release. Tests release branches in a chosen order and verify the JoinNode does not reach aggregation until the final branch finishes and aggregation appears once. Separate simultaneous Runner invocations use distinct destination inputs and keep session state empty.

These observations establish local scheduler overlap, JoinNode barrier behavior, output-to-domain mapping, controlled error aggregation, and per-invocation isolation under the test fixtures. They do not establish simultaneous execution by Gemini infrastructure, remote latency improvement, request counts or API compatibility under quota. Expected domain errors remain branch outcomes; an unexpected thrown node error rejects the whole workflow.

**Phase 5D automated validation:** the baseline was 136 passing tests. The full suite passed **147 tests**, including 11 Phase 5D tests covering aggregation contracts and actual ADK graph/Runner execution. `npm run typecheck` and `git diff --check` passed. Live Gemini calls are not part of these tests.

## Phase 5E deterministic budget calculator

### Local reference demonstration

Run:

```powershell
npm run experiment:budget-calculation
```

This command builds the TypeScript project and calculates using existing fictional records. It does not load `.env`, call Gemini, or make a network request.

Input requirements: Kochi to Goa, total budget 25,000 INR, two travellers, three days. Selected records: FL-KOC-GOA-001 (4,200 INR per person), HT-GOA-001 (1,800 INR per room/night), and AC-GOA-001 (free per person).

Expected deterministic output:

```json
{
  "currency": "INR",
  "quantities": { "travellers": 2, "rooms": 1, "nights": 2 },
  "totalBudget": 25000,
  "breakdown": { "flights": 8400, "accommodation": 3600, "activities": 0 },
  "totalCost": 12000,
  "remainingBudget": 13000,
  "isWithinBudget": true
}
```

The command is a local demonstration; no live experiment or Gemini compatibility test is involved. Automated Node tests independently exercise the calculation and edge cases. This deterministic evidence does not verify hotel inventory, real-world room capacity, or omitted trip expenses.

**Phase 5E validation:** baseline was 147 passing tests. `npm test` passed **164 tests** (17 new calculator tests), and `npm run typecheck` passed. The demo command printed the expected quantities and subtotals: flight 8,400 INR, accommodation 3,600 INR, activities 0 INR, total 12,000 INR, remaining budget 13,000 INR, within budget `true`. No Gemini calls were required or made for this phase.

## Phase 5F — Itinerary Agent (user-reported live experiment completed)

The deterministic automated suite uses a scripted model and does not call Gemini. The live compatibility experiment is opt-in:

```powershell
npm run experiment:itinerary-planning
```

It uses an existing fictional-data fixture for Kochi to Goa, two travellers, three days, a 25,000 INR budget, direct-flight records, Palm Route Guesthouse, and North Shore Beach Walk. The fixture is built from existing records and validated research adapters. It does not rerun flight, hotel, or activity research. The command invokes the Itinerary Agent only and prints requirements, available IDs, model selection, deterministic budget result, and final status. `.env` provides credentials but is never printed.

**Status: completed, based on project-owner report.** The project owner executed the command above using `gemini-3.5-flash-lite` with backend `GEMINI_API` at request timestamp `2026-12-16T10:54:17.249Z`. Gemini accepted the structured output request. The returned selection used available IDs, and the deterministic budget calculation matched the expected result. The final planning status was `success`; the reported final output contained no fabricated records or prices.

Requirements supplied to the experiment were: departure Kochi, destination Goa, two travellers, three days, total budget 25,000 INR, maximum flight stops 0, maximum hotel price 3,000 INR per night, and maximum activity price 0 INR per person. Available record IDs were `FL-KOC-GOA-001`, `FL-KOC-GOA-002`, `FL-KOC-GOA-005`, `HT-GOA-001`, and `AC-GOA-001`.

The project owner reported this planning result:

```json
{
  "selection": {
    "flightId": "FL-KOC-GOA-001",
    "hotelId": "HT-GOA-001",
    "activityIds": ["AC-GOA-001"]
  },
  "budget": {
    "currency": "INR",
    "quantities": { "travellers": 2, "rooms": 1, "nights": 2 },
    "totalBudget": 25000,
    "breakdown": { "flights": 8400, "accommodation": 3600, "activities": 0 },
    "totalCost": 12000,
    "remainingBudget": 13000,
    "isWithinBudget": true
  },
  "status": "success"
}
```

This is user-reported live evidence, not an experiment independently executed by Codex. It demonstrates one successful structured selection and deterministic calculation for an overnight trip. That experiment did not demonstrate live `null` `hotelId` handling, guaranteed optimality, complete real-world affordability, consistent behaviour across repeated executions, live failure recovery, or exact latency, token usage, or model-call counts. The owner later reported a passed one-day planning scenario in Phase 5H but supplied no exact output for it. No detailed measurements or traces were supplied. A valid selection using the example IDs produces the documented 12,000 INR modelled subtotal, but this does not cover excluded expenses or prove that other combinations were considered.

Deterministic tests verified local Runner wiring and the model-facing schema, including nullable `hotelId`; the user-reported live run adds evidence that Gemini accepted a structured request for this overnight case. The owner later reported one-day planning passed, though no exact output was provided to verify the selected null-hotel value. Neither observation establishes general compatibility. No exact model traces, latency, token usage, or call counts are claimed. At the end of Phase 5F, **180 tests passed** (164 existing + 16 Phase 5F); typecheck passed. Automated tests do not call Gemini.

## Phase 6B — Error classification verification

No live Gemini request was made for Phase 6B. The historical Hotel Agent failure remains undiagnosed: subsequent owner-reported runs did not reproduce it, so transient execution failure is only a hypothesis and rate limiting is unconfirmed. Live failure diagnostics have not been exercised.

Deterministic local checks use synthetic errors and the installed offline GenAI `ApiError` type, plus scripted ADK Runner execution. They verify error normalization, callback preservation of ADK defaults, error isolation, safe diagnostics, and unchanged public research results. These checks establish local behavior only, not Gemini API or the historical incident's root cause. The test suite count is reported by the current Phase 6B validation; older phase-specific counts above are historical snapshots.

With `$env:TRAVEL_RESEARCH_DEBUG = 'true'`, the existing terminal diagnostics may include safe classification category, code, retryability, and validated HTTP status. Clear it with `Remove-Item Env:TRAVEL_RESEARCH_DEBUG`. Do not share raw provider bodies, prompts, credentials, complete tool payloads, or stack traces. No error messages are used as classification evidence.

## Phase 6C — Deterministic retry validation

No live Gemini request was made for Phase 6C. Automated tests inject scripted ADK model responses, fake sleep, deterministic random values, and offline API errors. The integration checks cover a 503 followed by a successful new Runner attempt, attempt exhaustion, generic 429 stopping without a retry, fresh per-attempt Runner/session/plugin resources, input snapshots, safe retry diagnostics, and a graph where hotel retries while flight/activity execute once. The successful path aggregates final hotel records; exhausted hotel research retains successful sibling records and remains an existing partial-failure result.

The complete local suite passes **270 tests** (232 baseline plus 38 Phase 6C tests); TypeScript typecheck and Git diff checks pass.

These tests verify application and local SDK wiring, not live provider retry behavior or the historical Hotel Agent failure. A research attempt is one fresh specialist Runner execution; it is not necessarily one Gemini HTTP request because a specialist can make multiple model calls. The current GoogleLlm path has no `retryOptions` configured, and the retry executor adds no request-level retry policy. No execution time, latency improvement, remote concurrency, or live retry observation is claimed.

To inspect allowlisted retry diagnostics locally, set `$env:TRAVEL_RESEARCH_DEBUG = 'true'` in PowerShell before running the existing opt-in research experiment or application. Disable it with `Remove-Item Env:TRAVEL_RESEARCH_DEBUG`. Logs include retry and per-attempt IDs plus requested delays and terminal counts; they exclude model payloads and raw failures. The historical Hotel Agent cause remains unknown, and these scripted runs do not diagnose it.
## Phase 6D deterministic timeout and cancellation tests

Automated coverage in `tests/research-timeouts.test.mjs` uses injected monotonic clocks, controllable timers, deferred gates, and scripted ADK models. It verifies strict timeout policy parsing, separate attempt/deadline reasons, pre-aborted parent handling, cancellation during backoff, actual Runner signal delivery, and that non-cooperative work is awaited rather than replaced. Additional integration tests run the native research graph with a locally timed-out hotel branch: the hotel observes cancellation, successful flight and activity records survive, JoinNode waits for the hotel outcome, aggregation is `partial_failure`, and the overnight readiness guard skips itinerary model execution. A timeout-path Runner cleanup rejection is tested to propagate after cancellation and settlement without retry. Active itinerary Runner cancellation is tested both with a cooperative model and a non-cooperative model held behind a gate; cancellation remains control flow and late output cannot become a plan. Tests also cover competing cancellation causes, explicit downstream itinerary invocation counts, and application-owned timer/listener cleanup, including cancellation during retry backoff.

The test names are in `tests/research-timeouts.test.mjs`: `local hotel timeout is isolated in the actual graph, fan-in preserves successful siblings, and itinerary readiness blocks the model`; `timeout followed by Runner.close rejection propagates cleanup failure and releases timeout resources`; `parent cancellation during active itinerary Runner is observed, settled, cleaned up, and remains control flow`; `non-cooperative active itinerary remains pending until released and late output cannot become a plan`; `cancellation precedence is deterministic and preserves the first reason in each scope`; `application-owned abort listeners and timers are cleaned after success, timeout, parent cancel, and deadline`; and `research retry wrapper removes its parent listener when cancellation interrupts backoff`. The existing parent-cancellation test now asserts the itinerary callback invocation count is zero.

These are deterministic local tests only. They do not establish provider-side cancellation, remote Gemini termination, billing cessation, or live request behavior. Listener assertions track application-owned registrations; they do not claim visibility into listeners internal to ADK, Node, or the Google client.

The tests do not issue Gemini requests and do not wait for real 20-second or 45-second intervals. They establish local application/runtime wiring only. They do not prove that remote Gemini computation or billing ends after local HTTP abort.

For diagnostic output, set `$env:TRAVEL_RESEARCH_DEBUG = 'true'` in PowerShell and unset it afterward with `Remove-Item Env:TRAVEL_RESEARCH_DEBUG -ErrorAction SilentlyContinue`. Safe records may include domain, correlation IDs, configured/effective timeouts, branch remaining time, cancellation reason, settlement observation, elapsed monotonic duration, retry and termination metadata. Raw prompts, errors, tool data, session state and abort reasons are excluded. Diagnostic failures do not affect control flow.

The default policy is an initial project setting (20,000 ms per attempt, 45,000 ms per research branch), not a production latency recommendation. A branch deadline includes execution and backoff but is cooperative; local settlement and cleanup may extend wall-clock duration. A local timeout maps to existing `MODEL_EXECUTION_FAILED` and does not retry. Parent cancellation is separate internal control flow. No live cancellation experiment was run.
