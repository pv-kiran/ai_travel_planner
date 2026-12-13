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
