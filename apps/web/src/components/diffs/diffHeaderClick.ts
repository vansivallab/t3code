import { isElementOfAnyWindow, isShadowRootOfAnyWindow } from "~/lib/ownerWindow";

export function getDiffHeaderClickAction(event: MouseEvent) {
  const path = event.composedPath().filter(isElementOfAnyWindow);
  // Controls own their actions; handling the chevron here too would toggle twice.
  if (path.some((node) => node.matches("button, a"))) return null;
  const filePath = getDiffHeaderTitle(event);
  if (filePath) return { type: "open" as const, filePath };

  const header = path.find((node) => node.hasAttribute("data-diffs-header"));
  const fileKey = header ? getDiffHeaderFileKey(header) : null;
  return fileKey ? { type: "toggle" as const, fileKey } : null;
}

/** The file name under the pointer, or nothing when the event is elsewhere in the diff. */
export function getDiffHeaderTitle(event: MouseEvent) {
  return event
    .composedPath()
    .filter(isElementOfAnyWindow)
    .find((node) => node.hasAttribute("data-title"))?.textContent;
}

export function getDiffHeaderFileKey(header: Element) {
  const root = header.getRootNode();
  // Pierre renders the prefix through a slot; its React controls live on the shadow host.
  return isShadowRootOfAnyWindow(root)
    ? (root.host.querySelector("[data-diff-file-key]")?.getAttribute("data-diff-file-key") ?? null)
    : null;
}

/** The file whose diff an event passed through; Pierre draws each file in its own shadow host. */
export function getDiffFileKeyInPath(path: ReadonlyArray<EventTarget>) {
  for (const node of path) {
    if (node instanceof HTMLElement && node.shadowRoot !== null) {
      const fileKey = node
        .querySelector("[data-diff-file-key]")
        ?.getAttribute("data-diff-file-key");
      if (fileKey) return fileKey;
    }
  }
  return null;
}

/**
 * A plain click on a file's code, and where in the new text it landed: a zero-based line and
 * character, or null on a removed line, which has no place in the new text.
 */
export function getDiffCodeClick(event: MouseEvent) {
  const path = event.composedPath();
  for (const node of path) {
    if (
      node instanceof HTMLButtonElement ||
      node instanceof HTMLAnchorElement ||
      node instanceof HTMLInputElement ||
      node instanceof HTMLTextAreaElement ||
      (node instanceof HTMLElement && node.hasAttribute("data-diffs-header"))
    ) {
      return null;
    }
  }
  const row = path.find(
    (node): node is HTMLElement => node instanceof HTMLElement && node.hasAttribute("data-line"),
  );
  const fileKey = getDiffFileKeyInPath(path);
  if (!row || !fileKey) return null;
  const lineNumber = Number(row.getAttribute("data-line"));
  const removed =
    row.getAttribute("data-line-type") === "change-deletion" ||
    row.closest("[data-deletions]") !== null;
  if (removed || !Number.isInteger(lineNumber) || lineNumber < 1)
    return { fileKey, position: null };
  return { fileKey, position: { line: lineNumber - 1, character: characterAt(row, event) } };
}

function characterAt(row: HTMLElement, event: MouseEvent) {
  const root = row.getRootNode();
  // Chromium finds a caret inside a shadow root only when it is named.
  const document = row.ownerDocument;
  const caret = (
    document as Document & {
      caretPositionFromPoint?: (
        x: number,
        y: number,
        options?: { shadowRoots?: ShadowRoot[] },
      ) => { offsetNode: Node; offset: number } | null;
    }
  ).caretPositionFromPoint?.(event.clientX, event.clientY, {
    shadowRoots: isShadowRootOfAnyWindow(root) ? [root] : [],
  });
  if (!caret || !row.contains(caret.offsetNode)) return 0;
  const range = document.createRange();
  range.setStart(row, 0);
  range.setEnd(caret.offsetNode, caret.offset);
  return range.toString().length;
}
