# App shell and document state review

Scope: `master...6e9c387` and the full shell files at that commit. The branch's idle preloading and clipped dock treatment are worth preserving; the underlying ownership and timing problems are blockers.

## 1. Structural regressions

- **Implement — Scope async work to an open instance, not a font ID.** `src/lib/store.ts:268–307,326–415,437–511` checks IDs in some success paths, omits the check in save errors and load cleanup, and applies some history writes to whatever is open after an await. Even the ID checks accept stale results after A → B → A. A close waiting for A can drop B. Give each open intent its own identity, account, revision and persistence bookkeeping. Batch document installation and reset; require the same live instance before applying any response or follow-up. Make draft reads, writes and removal take the captured account in `src/lib/drafts.ts:3–20`; the storage layer should not ask the session who owns an already-started operation.

## 2. Missed simplifications

- **Implement — Replace the two save flags with one joinable operation.** `src/lib/store.ts:171–180,214–224,268–307` makes explicit save and navigation callers believe a save ended when it has only been queued; a conflict can even be reported as saved. The in-flight promise should be the only owner of the write loop. Drain newer edits against the returned revision, rebase an outstanding draft, preserve the conflict and retry policy, and let every caller await the same outcome. Account for the 300 ms draft debounce when leaving or reloading.
- **Implement — Drive the shell from one loaded font and a document route key.** `src/App.tsx:49–117,151–231` rediscovers the current document for each slot, treats section changes as open requests, and uses optional module reads and assertions to pretend the chrome and document never disagree. Use the font ID to drive open/close, keep view and idle preloading independent, and expose one typed ready-to-render value. A single set of direct component references should render the lazy chrome. Keep route transitions and the dock's reading order.

## 3. Branching and ownership

- **Implement — Unify document changes and conflict resolution.** `src/lib/store.ts:48–93,326–395,417–451` repeats mutation side effects and installs loaded copies through disjoint paths. Centralize document writes/reset, use one conflict transaction for both decisions, preserve the other device's checkpoint before overwriting, and guard against overlapping decisions.
- **Implement — Make Preview's gesture lifetime local and keep the dock's two paint layers in lockstep.** `src/components/TopBar.tsx:101–159,162–204` leaks the hold timer past unmount and independently defines the icon/text layout twice. Clean up the gesture, derive both layers from the same contents, pass a typed active view, and measure the actual targets. Keep the two paint layers: blend modes cannot reproduce the theme tokens and exact moving color boundary, and equal-width CSS tabs change the layout.

## 4. Boundaries and contracts

- **Implement — Let overlays own overlay focus.** `src/components/ui/Menu.tsx:16–40,52–71`, `src/components/AppChrome.tsx:15–42`, `src/components/TopBar.tsx:141–155`, `src/components/ui/Popover.tsx:20–49` make triggers decode a refocus boolean for an operation the overlay can perform. Move focus restoration into the primitives, preserving close policy, action order and click behavior. The popover's asynchronous placement also needs cleanup.
- **Implement — Use the owning module at the library boundary.** `src/views/Library.tsx:21–66` imports the editor store for a serializer it only re-exports, and a delayed list/delete can operate on the next account's drafts. Use the canonical document imports and an explicit account for storage. In `src/lib/router.ts:6–24`, replace the pair of casts with a typed lookup and put hash formatting beside hash parsing.

## 5. File size and decomposition

- **Implement in scope; coordinate the cross-area piece.** `src/lib/store.ts:163–265,454–517` mixes storage serialization, face installation and version I/O with undoable state. Put draft serialization in its existing module; keep the version operations with their document owner, and delete unused state and forwarding exports. The live-face queue belongs beside `src/lib/live-font.ts` in the editor area: move timer, pending build and FontFace registration there as a latest-only scheduler with a dispose/reset operation accepting a captured document. The store should keep only the preview subscription and call scheduling on document change. Defer that move here to avoid a parallel ownership conflict. No scoped file crosses 1,000 lines.

## 6. Modularity

- **Reject — Do not manufacture a generic preference or popup framework.** `src/lib/theme.ts:36–55`, `src/lib/ui-state.ts:12–31`, `src/lib/sound.ts:13–17,74–121`, and `src/components/ui/Popover.tsx:20–49` have materially different lifecycle rules (cross-tab appearance sync, a viewport-clamped dock, audio activation, and repositioning vs. closing). Keep the direct flows. Likewise, keep the native dialog and slider behavior and avoid replacing distinct library/history confirmations with a mode-heavy component.

## 7. Legibility

- **Implement where touched — Remove casts and false optionality where the invariant is expressible.** `src/App.tsx:190–224`, `src/components/TopBar.tsx:163–185`, and `src/components/HistoryPanel.tsx:12–15,85–109`: render from the loaded pair, use typed dock props, and keep row anchors on the row instead of accumulating an ID-indexed ref table. Leave broad icon typing and visual/accessibility redesigns for a coordinated pass across editor consumers.

## Cross-area follow-up

- `src/lib/api.ts:43–59`: tie the hover cache to the authenticated session. The cache currently serves a recently prefetched record by font ID alone across account changes; the new store guard can fence off stale replies only after an open has started. Clear or namespace the cache synchronously on account changes and evict failed entries only if they still refer to the same promise.
- `worker/index.ts:123–139,148–178`: offer an atomic “keep mine” operation that inserts the other device's checkpoint and updates the font in one transaction on the expected revision. The shell's existing two requests preserve data and refuse stale overwrites, but a second conflict can leave an extra checkpoint.
