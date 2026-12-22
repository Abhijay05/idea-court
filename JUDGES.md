# Idea Court: how to try it

## 1. Get a Jira site with Rovo
Free developer sites do not include Rovo. To see the Rovo agent, use a Forge demo site:
1. Install the Forge CLI: `npm install -g @forge/cli`, then `forge login`.
2. `forge site provision` creates a free demo site that includes Rovo.

Any Jira Cloud site works for the courtroom itself.

## 2. Install
Open the **[installation link](https://developer.atlassian.com/console/install/3afdcd34-0201-4600-908a-508d8637b38c?signature=AYABeBHEIP3jgXWr3vkRTP6KpPgAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB4Fl%2FuNWsf5fq4p7sji2VEgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDGiF9M6Gj7jqZwA2VQIBEIA72FXcDgW1IDgoP9o6MitLTtTDVR1fYRZv0WaPXfVK66mZDS0rmEIzAkNmJy9EgSE63vql1F9CotLNI0UAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHohAk%2B4G%2B365LFqJQE0fHIAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMu82sDrkmcbtuEfZzAgEQgDvwLBMfcghHBTSg41lzIMM%2BUKq4EI%2FYkJflr7rp3mdaVS88Z%2FWOzO2CFFWRiNCEarpNNCGWA%2BEq%2BvflHQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAZdj91CWgf5e%2F8ois08cQ14AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy7GTKKN7K%2Fa%2FjiuQ4CARCAO29MJcO12d6rAVpcK48ZlT9XHkCSlwuBvO%2Bx%2FAk7hOli6fxmxcLKX0BA2F4BJ%2F81nnQLEzNtGtk%2BYTj8AgAAAAAMAAAQAAAAAAAAAAAAAAAAAP9g2Q2Ktx%2FVyRh%2Fvyqk4Xn%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJRJgvrLEohTyml22zR3NxthJYp%2Ba4whj2B7NPfN%2BOcYwT2UmqaIZTcAdCz48VfzbtSsEKMtAMUyM5HfkBrrBtz7Yc%3D&product=jira)**, choose your Jira site, and approve the permissions (each is explained in the README).

## 3. Run a trial (about 5 minutes)
1. In Jira, open **Apps → Idea Court**.
2. Pick a project (create an empty one first if you have none) and click **Load sample company**. Confirm the count. It creates 24 issues labelled `idea-court-sample`.
3. Click **New trial**, then **Use the sample pitch** (or speak your own idea), then **Start trial**. Turn your sound on.
4. Watch the five departments search, argue and call past projects to the witness stand. Every number is checked by the Clerk. A wrong one is **struck from the record**.
5. Answer back. Try: link the finished privacy review (the page shows its key) to make Legal withdraw, or change the weeks to 14 and watch Finance react.
6. Click **Rest my case** for the verdict, then **Retrial with changes** to see the score improve.
7. In Rovo chat, choose **Idea Court Counsel** and ask "Why did Finance win that point?"

To clean up: **Remove sample company** deletes only the sample issues.

## When the free AI limit is reached
The app uses free AI tiers. Each site gets 5 AI trials a day. When that runs out, or the AI is busy, the trial carries on with the rules engine and says **"Rules-only trial"**. Every feature still works. Only the agents' wording becomes fixed.
