# Concepts

## Agent

An agent combines a model with instructions and optional capabilities. Here, `rootAgent` in `agent.ts` gives Gemini a travel assistant role and clear limits.

## Model

A model generates language from the conversation. `gemini-flash-latest` is the model name passed to the ADK agent.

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

Before a future agent caller invokes search, it can validate the proposed arguments. For example, a negative price limit is rejected before it reaches `searchFlights`. Phase 2C prepares this boundary but does not connect it to an agent or tool.
