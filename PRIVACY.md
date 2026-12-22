# Idea Court — Privacy Policy

_Last updated: 22 December 2026_

Idea Court is an Atlassian Forge app for Jira. AI department agents challenge an idea using records from your Jira site, and code checks every claim they make. This policy explains what data the app uses, where it goes, and how long it is kept.

## Who is responsible
Idea Court is built and maintained by an independent developer (the app owner shown on the installation page). Contact: see the "Customer support contact" on the app's installation page.

## What the app reads
- **Jira issues** in the project you choose for a trial, and issues you link as evidence. The app always reads Jira **as you** (the signed-in user), so it can only see what you are allowed to see. It reads issue titles, descriptions, status, labels, dates, and Idea Court's own issue property (`idea-court.record`) holding planned and actual figures.
- **Your Atlassian account ID and display name**, to greet you and keep your trials separate from other people's.
- **What you type or say** in the courtroom: your pitch and your defence.

## What the app stores, and where
All storage uses **Atlassian Forge storage**, which is hosted by Atlassian. The app runs no servers or databases of its own.
- **Your trials:** pitch, transcript, the Clerk's checks, rulings and verdict, keyed by your Atlassian account ID, so you can resume a trial, compare a retrial, and ask the Rovo agent about it.
- **A copy of the Jira records used in a trial:** title, first 500 characters of the description, status and Idea Court figures, so the trial can be checked consistently.
- **App settings:** the admin's AI setting, which project holds the sample company, and a daily count of AI trials.

Data stays in Forge storage while the app is installed. When the app is uninstalled from a site, Forge storage for that installation is removed by Atlassian under its standard data-retention rules.

## What leaves Atlassian (AI providers)
To run the AI agents, the app's server sends text to:
- **Google Gemini API** (`generativelanguage.googleapis.com`), and
- **Groq API** (`api.groq.com`) as a backup when Gemini is unavailable.

What is sent: the pitch and defence you typed or spoke, and the titles, short descriptions (up to 500 characters), statuses and Idea Court figures of the relevant Jira records. Your account ID, display name and email are not sent.

**By default, AI is used only for the invented sample company.** For real projects, AI stays off and the app uses its built-in rules engine, unless a Jira site admin turns AI on after reading a warning in the app.

The app uses these providers' **free tiers**. Under their terms, providers may use submitted content to improve their products. See Google's Gemini API terms and Groq's terms for details. Don't enable AI for real projects if that is not acceptable for your data.

## Voice features
Spoken output uses your **browser's** built-in speech synthesis. Dictation uses your **browser's** speech recognition, which may send audio to the browser vendor's speech service (for example Google, in Chrome). Idea Court itself does not receive or store audio.

## What the app does not do
- No analytics, tracking, advertising, or remote fonts.
- No selling or sharing of data with anyone other than the AI providers above.
- It does not create, change or delete anything in Jira unless you click and confirm: loading or removing the sample company, or creating gap tasks.

## Your choices
- Use the app with AI off (the rules engine) on real projects.
- Remove the sample company's issues with "Remove sample company".
- Ask your Jira admin to uninstall the app, which removes its Forge storage for your site.
- Contact the app owner (support contact on the installation page) to ask for your trials to be deleted.

## Changes
If this policy changes, the date at the top is updated.
