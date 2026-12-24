# Handoff: My Coins

## Conversation summary (24 Dec 2026)
1. User asked if their English is understood and whether Pro covers: an expense app like Keep Coins, help with tasks and reminders, and 3D printing. Answer: yes; can start on Free.
2. User has Android and asked for a website with their data. Version 1 was built (expenses, income, monthly balance, category totals, CSV download).
3. User said they want a "real financial tool" and want to subscribe to Pro. Asked for: sources, accounts, categories; spending limits; charts; yearly reports; Keep Coins import. Version 2 was built.
4. By voice, user asked to move development to a new chat with full code, markdowns and this summary.

## Needs
- Three item types: sources, accounts, categories
- Spending limits on expense categories
- Charts and yearly reports
- Import of existing Keep Coins data
- A website usable on an Android phone
- Also wanted: help arranging tasks and reminders; help with 3D printing (not started)

## Preferences and context
- English is not their first language: use simple, clear English (suggestion from the chat, not a stated rule)
- Timezone Europe/Sofia; the app uses euros
- Interested in subscribing to Claude Pro

## Current state
- Live page (private to the owner): https://claude.ai/artifact/VS8okC79sCLgkj6SbHycsE
- Code: src/index.html (one file, no build step)
- Home: add expense/income/transfer, monthly balance, limits (warning at 80% and over), records, delete
- Lists: add sources, accounts (start balance), categories (monthly limit)
- Year: chart, monthly table, totals by category and source, CSV download
- Import: CSV with column mapping, preview, BGN to EUR (1.95583), date order option, duplicate skip

## Data model (artifact database, private per user)
- data/users/<id>/<doc>: record {type, cents, from, to, date, note} (old v1 records use {cat})
- data/users/<id>/lists/items/<doc>: {kind: source|account|category, name, limit?, start?}
- data/users/<id>/lists/imports/<doc>: {rows: [up to 200 records]}
- Capabilities: db, user, downloads

## Open points
- Import tested only with a made-up sample, never a real Keep Coins file; its real column format is unconfirmed
- User has not yet reported testing the app
- No item rename, record editing or Bulgarian language yet (Bulgarian was offered, not requested)
- Your records are NOT in this export. Back them up from Year > Download all records

## Notes for the next chat
- To update the same page, give the new chat the link above. It runs on claude.ai; opened elsewhere, src/index.html cannot save data.
