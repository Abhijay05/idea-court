# Idea Court

> Six AI agents put your idea on trial. They can argue anything, but they can only win with evidence.

Five department agents (Sales, Finance, Legal, Business, Software) search your company's Jira history and argue against your idea. You argue back by voice or text. A Judge rules. After every agent turn, **the Clerk** (plain code, not AI) checks every number and record the agent cited. If a claim does not match the records, the courtroom shows **"Struck from the record"**.

Built for Codegeist 2026 (Apps for Business Teams), with a Rovo agent and an MCP server.

**Try it:** [install Idea Court on your Jira site](https://developer.atlassian.com/console/install/3afdcd34-0201-4600-908a-508d8637b38c?signature=AYABeBHEIP3jgXWr3vkRTP6KpPgAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB4Fl%2FuNWsf5fq4p7sji2VEgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDGiF9M6Gj7jqZwA2VQIBEIA72FXcDgW1IDgoP9o6MitLTtTDVR1fYRZv0WaPXfVK66mZDS0rmEIzAkNmJy9EgSE63vql1F9CotLNI0UAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHohAk%2B4G%2B365LFqJQE0fHIAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMu82sDrkmcbtuEfZzAgEQgDvwLBMfcghHBTSg41lzIMM%2BUKq4EI%2FYkJflr7rp3mdaVS88Z%2FWOzO2CFFWRiNCEarpNNCGWA%2BEq%2BvflHQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAZdj91CWgf5e%2F8ois08cQ14AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy7GTKKN7K%2Fa%2FjiuQ4CARCAO29MJcO12d6rAVpcK48ZlT9XHkCSlwuBvO%2Bx%2FAk7hOli6fxmxcLKX0BA2F4BJ%2F81nnQLEzNtGtk%2BYTj8AgAAAAAMAAAQAAAAAAAAAAAAAAAAAP9g2Q2Ktx%2FVyRh%2Fvyqk4Xn%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJRJgvrLEohTyml22zR3NxthJYp%2Ba4whj2B7NPfN%2BOcYwT2UmqaIZTcAdCz48VfzbtSsEKMtAMUyM5HfkBrrBtz7Yc%3D&product=jira), then see [JUDGES.md](JUDGES.md).

## How it fits together

```
Courtroom page (static/courtroom, Jira global page) - voices, dictation, captions
   | invoke(): one short step per call, always under Forge's 25-second limit
src/index.js          Forge wiring only (Jira as the user, KVS, keys)
src/app.js            every button and Rovo action
src/trial/court.js    turn order, the 19-call limit, retries, rules-only fallback
src/agents/           personas, prompts, JSON schemas
src/ai/providers.js   Gemini first, Groq as backup, then the rules engine
src/services/         Jira issues -> records, sample company, storage, daily limit
src/engine/           the Clerk, statistics, agent tools, witnesses, rules engine (no Forge, no network)
```

## Commands

    npm test          run the checks (fake AI replies: never uses the free quota)
    npm run demo      run a rules-only trial in the terminal
    npm run build     build the courtroom page into static/courtroom/build (before forge deploy)
    npm run local     the courtroom at http://localhost:5173 with a fake in-memory Jira and the real AI keys from .env
    npm run trial     one full real-AI trial in the terminal (add: -- both alerts | -- both injection)
    npm run check-ai  one tiny call to Gemini and Groq, to check the keys
    node scripts/ui-check.mjs   clicks through a whole trial in an invisible Chrome (needs npm run local running)

`.env` (never committed) holds `GEMINI_API_KEY` and `GROQ_API_KEY` for local runs. `./scripts/set-keys.sh` copies them into encrypted Forge variables.

Needs Node.js 22 or newer. Deploy with the Atlassian Forge CLI (`forge deploy`).

## Permissions, and why each one is needed

| Scope | Why |
|---|---|
| `read:jira-work` | Read issues in the project you pick (as you, so you only see what you may see), list projects, read a project's issue types, and check whether you are a Jira admin. |
| `write:jira-work` | Only when you click and confirm: create the sample company's issues, delete them again, and create "gap" tasks after a verdict. |
| `read:jira-user` | Show your name on the courtroom page. |
| `storage:app` | Save your trials, the admin's AI setting and the daily AI counter inside Forge storage. |

Outside services (server side only, declared in `manifest.yml`):

| Host | Why |
|---|---|
| `generativelanguage.googleapis.com` | Google Gemini API: the AI for the agents. |
| `api.groq.com` | Groq API: backup AI when Gemini is busy or out of free quota. |

No analytics, no remote fonts, no other services. Keys are stored only as encrypted Forge variables (`GEMINI_API_KEY`, `GROQ_API_KEY`) and never reach the browser or the logs.

## Privacy

Free AI tiers may use what is sent to improve the provider's products. So:
- AI is **on for the sample company** and **off for real projects** by default.
- A Jira admin can turn AI on for real projects after reading a plain warning on the page.
- With AI off, real projects use the rules engine, labelled **"Rules-only trial"**. The Rovo agent works either way and stays inside Atlassian.

## Limits that are enforced in code
- At most **19 AI calls per trial** (intake 1, openings 10, retries 2, replies 5, verdict 1).
- At most **5 AI trials per site per day**. After that, and whenever the AI is rate-limited or down, the trial continues with the rules engine and says so.
- A struck claim gets one retry, then it stays struck, visibly.
- The Judge may weigh points, but can only overrule a point the user answered with evidence or a plan change (words alone never win), cannot add numbers, and the verdict's facts are written by code from the final rulings.
- Agents quote only ready-made, labelled figures that the Clerk recomputes, so a number cannot be invented or mislabelled without being struck.

## Rovo and MCP
- Agent **Idea Court Counsel** coaches you before a retrial.
- Actions (all read-only): `check-claim` (the Clerk as a tool any AI can use), `find-witnesses`, `get-trial`.
- The same three actions are exposed through `rovo:mcp` as **Idea Court Clerk**. A site admin must enable external MCP access first.
