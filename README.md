# Travel Planner: Google ADK (TypeScript)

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

-tool-agent/)
- [ADK TypeScript function-call execution source](https://github.com/google/adk-js/blob/main/core/src/agents/functions.ts)
