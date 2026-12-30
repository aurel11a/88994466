# Mnema modules

- `index.js` — composition root: chat lifecycle, feature coordination and event bindings.
- `renderer.js` — all feature rendering and participant visuals.
- `gallery-images.js` — image-provider requests, references, uploads and generation state.
- `template.js` — popup and sendbar menu markup.
- `calendar.js` — story-date parsing, calendar updates and calendar rendering.
- `prompts.js` — sparse model output contract, analysis/arc prompts, enabled-state projection and readable hidden memory.
- `datepin.js` — prepends a `[Story date and time: …]` header to the last three messages in the outgoing prompt only (chat-completion and text-completion events); the chat itself is never modified.
- `state.js` — chat metadata persistence, normalization and sparse section updates.
- `analysis.js` — participant profiles, message selection, manual arc validation and rebuilding helpers.
- `model-api.js` — Connection Manager and manual Extra API transport.
- `debug-log.js` — session debug log: captures Mnema console output, notifications, model requests and uncaught errors from its own files; renders the settings panel and exports a report with the API key removed.
- `config.js` — identifiers, defaults and shared feature metadata.
- `utils.js` — small DOM-safe helpers.

Keep feature-specific parsing, transport and rendering outside `index.js`; it should only coordinate modules and SillyTavern events.

## Memory contract

Analysis instructions are English; natural-language values follow the language of the supplied story messages, not the UI locale. The extension works that language out itself from the message text and names it in the prompt — see `storyLanguage`/`languageRule` in `config.js`; `LANGUAGE_RULE` is the fallback for a history too short or too ambiguous to call. A character's stated nationality or a quoted foreign line never decides it. Nothing written by the extension itself in the UI locale may reach a prompt or a chat message: UI placeholders are stripped from the state projection, and text that lands in the chat (arc summary headings) is localized by the story's own language via `tLang`/`textLanguage`. Requests include character description/personality/scenario and the active persona description. Each automatic interval receives enabled section state and that interval's messages, without earlier interval notes. Notes are retained for final automatic arc summarization only. New chats start before message 0; older skipped greetings remain eligible.

Manual range and whole-chat analysis each send one request with all selected original messages and their existing indices. The model returns chronological arcs with inclusive `start_index`/`end_index`, title and summary. Validation requires complete, non-overlapping coverage. Whole-chat analysis also returns final section updates and `closed` per arc; an open final arc stays visible with a pending summary. Historical range analysis does not overwrite current section state. Replacement is staged until the response passes validation; cancellation, malformed responses or edits made during the request leave existing memory intact. No automatic chunking or follow-up summary request is used.

Updates are patches: missing/null/empty fields preserve known values. The relationship keeps its own ordered ladder per chat: analysis builds `relationship.ladder` (rungs named in the story's language, with a note each) from this story's setting and bond, `phase` points at the rung reached, and `nextStep` names the nearest thing that has to happen before the next one. Rungs up to and including the current one are frozen — a later analysis may refine notes, re-draw what lies ahead, or insert an intermediate rung, but not rename, reorder or drop history. Analysis climbs one rung per interval so none is skipped; the first record may land anywhere, downward moves are unrestricted, and the editor allows any manual change including rewriting the ladder itself. Conditions use stable names and explicit `healed`/`resolved` status for removal; plans use stable titles and `cancelled`/`completed`. A location move clears the previous place's description and indoor flag. Secret disclosure moves the entry between lists.

The extension prompt includes readable current world, health, relationship, calendar, secrets and gallery data, respecting section toggles. It refreshes after analysis, setting changes and before generation. Unknown values are omitted; newer story events take precedence. Existing chronological arc messages remain in place; only legacy arcs without such messages use the fallback injection.

Regression checks (from repository root):

```sh
node --experimental-vm-modules --test public/scripts/extensions/third-party/Mnema/tests/memory.test.mjs public/scripts/extensions/third-party/Mnema/tests/manual.test.mjs
```

## Timeless mode (0.10.0)

Enable the infoblock and select **Timeless**. It uses the chat's current font and SillyTavern colour variables, without its own background. The wax seal is a small neutral WebP asset tinted by CSS; all dates and text stay live. Click the seal to expand the travel journal.

- `timeless.js`: per-chat origin/destination stamps, jump journal in experienced message-index order, version-specific temporal knowledge, and historical context. The current date may legitimately go backwards; a date correction alone never creates a jump. Normalization, snapshot rollback, message index shifts and full-chat rebuilds preserve timeline data.
- `timeless-ui.js`: transparent header and collapsible travel journal, historical guidance, and temporal memory. Historical guidance is generated by the configured model and is not independently verified or automatically known to characters.
- The main model can report explicit arrivals in the live tag; the analysis model fills additional data and recovers jumps from story evidence. No extra API request is required by the mode. Previous records are preserved on theme switch. The standard edit button opens the Timeless editor when enabled; other sections remain available.
- The full journal is stored in chat metadata; only bounded recent entries enter prompts, and per-message headers store only lightweight stamps. The source index, not the civil date, determines recency.

Run the temporal regression tests with `node --test tests/timeless.test.mjs`.
