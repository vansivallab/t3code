# Diffs and workspace files

Inspect changes, browse or edit workspace files, and send line-specific feedback directly to your agent without leaving the thread.

## Diff pane

Open the Diff pane in the right panel (web and desktop) and choose a source from the source picker:

- **Turn changes**: Files edited, committed, or conflict-resolved by a specific turn (excludes unrelated files brought in by `git pull`/`merge`/`rebase`).
- **Uncommitted**: Current working-tree changes.
- **Changes**: Full branch comparison against your base branch.
- **Commits**: Inspect up to the newest 100 local commits individually.

In [multi-repo projects](./multi-repo-projects.md), use the repository picker beside the source picker to filter by repository.

- **Find in diff**: Click into a diff and press `mod+f` to search across all loaded files (automatically unfolds matching files; `Enter` / `Shift+Enter` navigates matches).

## Review changes

Press `mod+alt+d` (`diff.review`) to open the Diff pane over the whole window with the changed-files list beside it; press it again to return to the chat. On iPad with a keyboard, `Cmd+Shift+R` opens the review.

- **Viewed**: Mark a file **Viewed** to fold it and count it toward "n of m files viewed". Each diff keeps its own marks: Uncommitted, Changes, each turn and each commit. The mark clears when the file changes again, including when an agent changes it. Marks stay on the device you made them on.
- **A turn's changes**: Under an agent's reply, the file count and lines changed by that turn open the Diff pane on just that turn.
- **Edit in place**: On web and desktop, click into the code of an **Uncommitted** or **Changes** file and type. The diff and its line counts follow as you type, and edits save on their own. Click anywhere else or press `Esc` to stop; while you edit a file, the agent's new changes to it show once you leave it. `mod+z` and `mod+shift+z` step back and forward through your edits in every file in the order you made them, opening each file as they reach it, even after it saved; they keep working after you click away while the Diff pane is open and no text field has focus, and after a reload in the same browser. A step is skipped once its file has changed in another way since. On mobile, choose **Edit file** from a file's menu in the review; **Undo** and **Redo** in the review header step through the same history. Requires `filesystem:write` on remote connections.
- **Discard changes**: Puts one file back the way it was before the changes. **Uncommitted** restores it from your last commit; **Changes** restores it from where your branch split from its base, leaving an uncommitted change. A file that did not exist there is deleted. Turn and commit diffs cannot be discarded. Requires source-control write access on remote connections. On mobile, long-press a file in the changed-files list.

## Workspace files

Open files from agent file links, the file picker, or the Diff pane to read or edit them (editing over a remote connection requires `filesystem:write`).

On web and desktop, a file link in the chat opens in a dialog, so the right panel keeps what it was showing. **Open in panel** moves the file beside the conversation, and folder links always open there. To open files in the panel every time, change **Settings → Chat → Open file links in**.

- Supports syntax-highlighted code/JSON, rendered and raw views for Markdown, HTML, CSV, and TSV, PDF previews, and ZIP browsing. Large files open automatically when the app and environment run on the same machine. If a remote file exceeds the preview download limit, select **Load anyway**.
- Files outside the workspace open read-only.
- Edits save on their own. If an agent changes the same file while you edit it, T3 Code keeps both texts and asks which one to use.

## Inline review comments

Select lines in any diff or workspace file to leave a review comment. Comments attach to your composer as inline context chips so you can collect feedback across multiple files and send it to the agent in one message.

## Diff settings

Configure defaults in **Settings → Diffs & pull requests**:

- **Diff layout**: Unified (stacked) or split (side-by-side).
- **Diff colors**: Standard or colorblind-friendly palettes.
- **Hide whitespace changes**: Ignore whitespace-only edits.
- **Default diff file state**: Expanded or collapsed by default.
- **Open pull requests and changes panels proactively**: Automatically open relevant panels when turns finish.
- **Open pull requests in T3 Code**: Open PR and local commit links inside T3 Code instead of an external browser (`Cmd/Ctrl+Click` always opens in your external browser).
