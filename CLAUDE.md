# Idea Court

Atlassian Forge app for Codegeist 2026: AI department agents put an idea on trial, and code checks every claim. Read `PLAN.md` before doing anything.

## How to work
- Work on one phase of `PLAN.md` at a time. At the end of a phase, stop and list what the user should click to check it.
- The user is new to development. Before each phase, explain in 3-5 plain sentences what you will build and why. Explain new terms once.
- Write tests first for anything in `src/engine`, and for the Clerk. Run `npm test` after every change. Use fake AI replies in tests so they never use the free quota.
- Forge and Gemini change often. Check the official docs before using a module, scope, model or API. Do not rely on memory.
- If something fails twice, stop, explain the cause and offer two options.

## Limits
- `src/engine` must not import Forge packages or call the network.
- No agent output reaches the screen until the Clerk has checked it.
- Read Jira and Confluence with `asUser()`. Request the fewest scopes possible and explain each one in the README.
- The only outside services are the Gemini API and, as a backup, the Groq API (user decision, 17 Dec 2026), both called from the server. No other services, analytics or remote fonts.
- Never ask for, print, log or save the Gemini or Groq key or the Atlassian token. The user runs `forge login`, `forge register`, `forge install`, `forge site provision` and `forge variables set --encrypt GEMINI_API_KEY` (and `GROQ_API_KEY`) in their own terminal.
- The user manages git: do not run `git init` or commit. `MY-TODO.md` is the user's private checklist (gitignored).
- Send only sample-company data to Gemini unless an admin has turned AI on for a real project.
- Ask before creating or deleting anything in Jira or Confluence, and before adding a dependency.
- Do not add features that are not in `PLAN.md`.

## Commands
- `npm test` runs the tests
- `npm run demo` runs a rules-only trial in the terminal
- `forge lint`, `forge deploy`, `forge logs`
