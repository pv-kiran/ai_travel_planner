# Interview questions

1. What is the difference between registering a tool and the model selecting it?
2. When can this ADK version run multiple function calls in parallel, and when might calls be sequential?
3. How are multiple tool responses made available to the model?
4. Why must the agent clarify whether a budget is per-flight, per-night, per-person, or for the whole trip?
5. How do the Zod schemas and FunctionTools keep model-generated arguments within the search contracts?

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
