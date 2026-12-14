# Travel Planner: Google ADK (TypeScript)

Phase 1 is a learning project with one conversational travel assistant.

Phase 2A adds fictional, static flight, hotel, and activity datasets under `src/data/`. These records are for development and learning only; they do not represent current travel prices, availability, or bookings.

Phase 2B adds deterministic TypeScript search functions over those local datasets. Searches are exact for route, city, category, and amenity names after trimming and ignoring letter case. They do not call the agent or an external service.

Phase 2C adds strict Zod schemas to validate search inputs at runtime. Phase 2D connects flight search to the assistant with a Google ADK FunctionTool. Phase 2E adds hotel and activity FunctionTools to the same agent. All three tools search fictional local records only.

Phase 2F documents user-confirmed ADK Dev UI experiments with the existing agent. These observations cover tool selection, result grounding, conversation context, and session isolation; no application code or custom observability/state system was added. See [the experiment record](docs/experiments.md) for the observations and their evidence limits.

Phase 3D adds a deterministic travel-requirements schema and merge service. It validates partial trip details, reports missing mandatory fields, and merges or clears optional preferences. This layer is independent of the agent and ADK session state; Phase 3E integration is not included.

Phase 3E adds state-aware `update_travel_requirements` and read-only `get_travel_requirements` FunctionTools using ADK Context and session-scoped state. They are tested directly but are not registered with the production agent; that integration remains out of scope.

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

## Official references

- [ADK TypeScript quickstart](https://google.github.io/adk-docs/get-started/typescript/)
- [ADK state guide](https://github.com/google/adk-docs/blob/main/docs/sessions/state.md)
- [ADK TypeScript FunctionTool implementation](https://github.com/google/adk-js/blob/main/core/src/tools/function_tool.ts)
- [Google ADK for TypeScript repository](https://github.com/google/adk-js)
- [ADK sessions](https://google.github.io/adk-docs/sessions/)
- [ADK event loop](https://google.github.io/adk-docs/runtime/event-loop/)
- [ADK multi-tool agent tutorial](https://adk.dev/tutorials/multi-tool-agent/)
- [ADK TypeScript function-call execution source](https://github.com/google/adk-js/blob/main/core/src/agents/functions.ts)
