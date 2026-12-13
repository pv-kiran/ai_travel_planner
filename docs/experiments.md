# Experiments and observations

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
