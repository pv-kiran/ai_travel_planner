# Travel Planner: Google ADK (TypeScript)

Phase 1 is a learning project with one conversational travel assistant.

Phase 2A adds fictional, static flight, hotel, and activity datasets under `src/data/`. These records are for development and learning only; they do not represent current travel prices, availability, or bookings.

Phase 2B adds deterministic TypeScript search functions over those local datasets. Searches are exact for route, city, category, and amenity names after trimming and ignoring letter case. They do not call the agent or an external service.

Phase 2C adds strict Zod schemas to validate search inputs at runtime. Search input TypeScript types are inferred from those schemas. The schemas are ready for a future caller, but are not wired into the agent or an ADK tool.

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

`npm test` builds the TypeScript search modules into ignored `dist/` output and runs the tests with Node.js's built-in test runner.

Open `http://localhost:8000`, choose `travel_assistant`, and send a trip request. In the UI, use the session controls to select a conversation and inspect its event history to see the user message and agent response. Session state and event history are available in the UI's session inspection area. For terminal chat, run `npm run chat`.

For source control, `.adk/` is ignored because the Dev UI stores local session data there.

## Learning notes

See [concepts](docs/concepts.md), [glossary](docs/glossary.md), [steps](docs/steps.md), [architecture](docs/architecture.md), [experiments](docs/experiments.md), and [interview questions](docs/interview-questions.md).

## Official references

- [ADK TypeScript quickstart](https://google.github.io/adk-docs/get-started/typescript/)
- [Google ADK for TypeScript repository](https://github.com/google/adk-js)
- [ADK sessions](https://google.github.io/adk-docs/sessions/)
- [ADK event loop](https://google.github.io/adk-docs/runtime/event-loop/)
