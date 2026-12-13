# Project rules

- This is a learning project for Google ADK with TypeScript.
- Work phase by phase. Implement only the current phase; do not add tools, multi-agent workflows, RAG, MCP, databases, or future-phase features until requested.
- Keep explanations short and clear. For a new concept, say what it is, why it is used, and give a brief example.
- Prefer the smallest implementation that teaches the idea.
- Consult official Google ADK TypeScript documentation and `google/adk-js` before using ADK APIs. Do not assume Python APIs match TypeScript APIs.
- Keep API keys in `.env`; never commit secrets. `.env.example` must contain placeholders only.
- Keep `docs/` aligned with features actually implemented in this phase.

## Git Workflow and Commit Policy

### Before implementation

- Check the current Git branch and working tree status.
- Review existing changes before modifying files.
- Never overwrite, discard, or revert unrelated user changes.
- Initialize Git if the project is not already a repository.
- Use `main` as the default branch for a newly initialized repository.
- Use descriptive feature branches for new development phases.
- Do not switch branches when doing so could interfere with existing work.

### During implementation

- Keep changes focused on the approved phase or task.
- Avoid unrelated refactoring.
- Preserve unrelated user changes.
- After implementation, review the changes, run relevant tests and type checking, and update the learning documentation.
- Check changed files for secrets or other sensitive information before staging.
- Stage only files relevant to the approved work.
- Review the staged diff and Git status before reporting completion.
- Provide a final review report and suggested commit message, then stop and wait for explicit user approval before committing.

### Commit approval policy

- Never commit without explicit user approval. Approval to implement does not approve a commit.
- Codex handles Git initialization, branch creation, staging, review, and validation.
- After commit approval, verify that staged changes still match the reviewed changes. If they changed, request approval again.
- After committing, report the commit hash, commit message, and working tree status.
- Never push, merge, create a remote repository, run destructive Git operations, or bypass Git hooks without explicit authorization.

### Commit conventions

- Follow Conventional Commits: `feat` for functionality, `fix` for bug fixes, `docs` for documentation, `refactor` for restructuring, `test` for tests, and `chore` for maintenance.
- Prefer small, focused commits.
- Before a commit, review the staged diff, confirm it contains only intended files and no secrets, and run relevant validation commands.

### Security

- Never commit or expose API keys or credentials.
- Exclude `.env` files, `node_modules/`, build output, logs, and local ADK session data.
- Keep `.env.example` with placeholders only and include `package-lock.json`.

### Standard completion report

Every development phase must end with:

1. Implementation summary.
2. Files changed.
3. Review findings.
4. Validation results.
5. Documentation updates.
6. Git branch and staged file summary.
7. Remaining issues or blockers.
8. Suggested commit message.
9. Commit readiness status.
