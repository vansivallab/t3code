import { forgetDiffEditFile, recordDiffEdit } from "@t3tools/client-runtime/diff-edit-timeline";
import { fileBasename } from "@t3tools/shared/path";
import { msg } from "gt-i18n";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRoute } from "nitro-ui-navigation";
import { Text, TextInput, type TextInputChange, type TextInputRef, View } from "nitro-ui-renderer";

import { m as mNow, useMessages } from "../../i18n/messages.ts";
import type { DetailRoutes } from "../../routes.ts";
import { Button } from "../../ui/Button.tsx";
import { KeyboardInset } from "../../ui/KeyboardInset.tsx";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { useSafeArea } from "../../ui/safeArea.ts";
import { useTheme } from "../../ui/theme.ts";
import { showAlert } from "../../ui/uikit.ts";
import { ListMessage } from "../forge/ForgeUI.tsx";
import { useHardwareKeyboardCommand } from "../keyboard/hardwareKeyboardCommands.ts";
import {
  type DiffEditTarget,
  diffEditScope,
  readDiffEditTimeline,
  readDiffFileContents,
  refreshDiffEditPreview,
  registerOpenDiffEditor,
  stepDiffEdit,
  useDiffEditHistory,
  workspaceFilePath,
  writeDiffEditTimeline,
  writeDiffFileContents,
} from "./diffFileEdits.ts";

const SAVE_DELAY_MS = 500;
// A pause this long ends a typing run, so the next keystroke starts a new undo step.
const TYPING_RUN_MS = 1_000;
// Each keystroke sends the whole text across the bridge and into the undo history.
const MAX_EDITABLE_CHARS = 1_000_000;

type SaveState = "saved" | "saving" | "changed" | "failed";

/**
 * Edits a working-tree file from the review: saves go to disk shortly after typing pauses, only
 * while the file still holds what was last read or written, and each change joins the diff's
 * undo history.
 */
export function DiffFileEditScreen() {
  const m = useMessages();
  const theme = useTheme();
  const insets = useSafeArea("top");
  const params = useRoute().params as DetailRoutes["ThreadReviewEdit"];
  const [target] = useState<DiffEditTarget>(() => ({
    environmentId: params.environmentId,
    threadId: params.threadId,
    sectionId: params.sectionId,
    cwd: params.cwd,
    sourceKind: params.sourceKind,
    baseRef: params.baseRef,
    headRef: params.headRef,
    ...(params.rootPath === undefined ? {} : { rootPath: params.rootPath }),
  }));
  const scope = diffEditScope(target);
  const fileKey = params.path;
  const relativePath = workspaceFilePath(target, params.path);
  const history = useDiffEditHistory(scope);
  const [loaded, setLoaded] = useState<
    | { readonly phase: "loading" }
    | { readonly phase: "failed" }
    | { readonly phase: "ready"; readonly text: string }
  >({ phase: "loading" });
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const input = useRef<TextInputRef | null>(null);
  // What the file holds on disk as last read or written, and what the editor holds now.
  const session = useRef({
    disk: "",
    text: "",
    lastEditAt: 0,
    saving: false,
    saveAgain: false,
    changedOnDisk: false,
    wrote: false,
    timer: null as ReturnType<typeof setTimeout> | null,
    mounted: true,
  });

  const report = (next: SaveState) => {
    if (session.current.mounted) setSaveState(next);
  };

  const save = async (): Promise<void> => {
    const s = session.current;
    s.timer = null;
    if (s.changedOnDisk || relativePath === null) return;
    if (s.saving) {
      s.saveAgain = true;
      return;
    }
    const contents = s.text;
    if (contents === s.disk) {
      report("saved");
      return;
    }
    s.saving = true;
    report("saving");
    const result = await writeDiffFileContents(target, relativePath, contents, s.disk);
    s.saving = false;
    if (result.kind === "saved") {
      s.disk = contents;
      s.wrote = true;
      if (s.saveAgain || s.text !== contents) {
        s.saveAgain = false;
        return save();
      }
      report("saved");
      // The last save after leaving: the diff behind now shows what was written.
      if (!s.mounted) refreshDiffEditPreview(target);
      return;
    }
    s.saveAgain = false;
    if (result.kind === "changed") {
      s.changedOnDisk = true;
      report("changed");
      if (s.mounted) void resolveChangedOnDisk();
      return;
    }
    report("failed");
    if (s.mounted) {
      void showAlert(mNow(msg`Couldn't save ${{ path: params.path }}`), result.message);
    }
  };

  const scheduleSave = (delay: number) => {
    const s = session.current;
    if (s.timer !== null) clearTimeout(s.timer);
    s.timer = setTimeout(() => void save(), delay);
  };

  const replaceText = (text: string) => {
    session.current.text = text;
    session.current.lastEditAt = 0;
    input.current?.setText(text);
  };

  const reloadFromDisk = async () => {
    const text = await readDiffFileContents(target, {
      path: params.path,
      previousPath: null,
      changeType: "new",
    });
    if (typeof text !== "string") {
      void showAlert(mNow(msg("This file can't be edited here.")), "");
      return;
    }
    const s = session.current;
    s.disk = text;
    s.changedOnDisk = false;
    replaceText(text);
    // The steps recorded here no longer describe the file.
    writeDiffEditTimeline(scope, forgetDiffEditFile(readDiffEditTimeline(scope), fileKey));
    report("saved");
  };

  const overwrite = async () => {
    const text = await readDiffFileContents(target, {
      path: params.path,
      previousPath: null,
      changeType: "new",
    });
    if (typeof text !== "string") {
      void showAlert(mNow(msg("This file can't be edited here.")), "");
      return;
    }
    session.current.disk = text;
    session.current.changedOnDisk = false;
    scheduleSave(0);
  };

  const resolveChangedOnDisk = async () => {
    const choice = await showAlert(
      mNow(msg`${{ path: params.path }} changed on disk while you were editing.`),
      mNow(msg("Reload it and drop your unsaved edits, or overwrite it with your version?")),
      [
        { title: mNow(msg("Reload from disk")), style: "destructive" },
        { title: mNow(msg({ context: "verb, replaces the file on disk" })`Overwrite`) },
        { title: mNow(msg("Cancel")), style: "cancel" },
      ],
    );
    if (choice === 0) await reloadFromDisk();
    else if (choice === 1) await overwrite();
  };

  useEffect(() => {
    let cancelled = false;
    void readDiffFileContents(target, params).then((text) => {
      if (cancelled) return;
      if (typeof text !== "string" || relativePath === null || text.length > MAX_EDITABLE_CHARS) {
        setLoaded({ phase: "failed" });
        return;
      }
      session.current.disk = text;
      session.current.text = text;
      setLoaded({ phase: "ready", text });
    });
    return () => {
      cancelled = true;
    };
  }, [params, relativePath, target]);

  const ready = loaded.phase === "ready";
  const handlers = useRef({ replaceText, scheduleSave, save });
  useLayoutEffect(() => {
    handlers.current = { replaceText, scheduleSave, save };
  });
  useEffect(() => {
    if (!ready) return;
    return registerOpenDiffEditor({
      scope,
      fileKey,
      text: () => session.current.text,
      replace: (text) => {
        handlers.current.replaceText(text);
        handlers.current.scheduleSave(0);
      },
    });
  }, [fileKey, ready, scope]);
  useEffect(
    () => () => {
      const s = session.current;
      s.mounted = false;
      if (s.timer !== null) clearTimeout(s.timer);
      if (!s.changedOnDisk && (s.saving || s.text !== s.disk)) void handlers.current.save();
      else if (s.wrote) refreshDiffEditPreview(target);
    },
    [target],
  );

  const onTextChanged = (change: TextInputChange) => {
    // Keyboard composition reports provisional text; the confirmed text follows.
    if (change.markedTextRange !== undefined) return;
    const s = session.current;
    const before = s.text;
    if (change.text === before) return;
    s.text = change.text;
    const now = Date.now();
    const extendsRun = now - s.lastEditAt < TYPING_RUN_MS;
    s.lastEditAt = now;
    writeDiffEditTimeline(
      scope,
      recordDiffEdit(
        readDiffEditTimeline(scope),
        { fileKey, filePath: params.path, before, after: change.text },
        extendsRun,
      ),
    );
    scheduleSave(SAVE_DELAY_MS);
  };

  const step = (direction: "undo" | "redo") => stepDiffEdit(target, direction);
  useHardwareKeyboardCommand(["editUndo", "editRedo"], (command) =>
    step(command === "editRedo" ? "redo" : "undo"),
  );

  const subtitle =
    saveState === "saving"
      ? m(msg("Saving…"))
      : saveState === "changed" || saveState === "failed"
        ? m(msg("Not saved"))
        : params.path;

  return (
    <View layout={{ flex: 1 }} style={{ background: theme.codeBackground }}>
      <NavigationBar
        title={{ text: fileBasename(params.path), subtitle }}
        actions={{
          items: [
            ...(history.canUndo
              ? [{ id: "undo", title: m(msg("Undo")), systemImage: "arrow.uturn.backward" }]
              : []),
            ...(history.canRedo
              ? [{ id: "redo", title: m(msg("Redo")), systemImage: "arrow.uturn.forward" }]
              : []),
          ],
          onSelect: (id) => step(id === "redo" ? "redo" : "undo"),
        }}
      />
      {loaded.phase === "loading" ? (
        <ListMessage icon="ellipsis" title={m(msg("Loading file"))} />
      ) : loaded.phase === "failed" ? (
        <ListMessage
          icon="exclamationmark.triangle"
          title={m(msg("This file can't be edited here."))}
        />
      ) : (
        <KeyboardInset layout={{ flex: 1, paddingTop: insets.top }}>
          <View layout={{ flex: 1 }}>
            {saveState === "changed" ? (
              <View
                layout={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  paddingLeft: 16,
                  paddingRight: 12,
                  paddingTop: 8,
                  paddingBottom: 8,
                }}
                style={{ background: theme.groupedCard }}
              >
                <Text
                  fontSize={14}
                  color={theme.warningForeground}
                  numberOfLines={2}
                  layout={{ flex: 1 }}
                >
                  {m(msg`${{ path: params.path }} changed on disk while you were editing.`)}
                </Text>
                <Button
                  label={m(
                    msg({ context: "verb, decides between two versions of a file" })`Resolve`,
                  )}
                  tone="secondary"
                  compact
                  onPress={() => void resolveChangedOnDisk()}
                />
              </View>
            ) : null}
            <TextInput
              ref={input}
              multiline
              verbatim
              defaultValue={loaded.text}
              onTextChanged={onTextChanged}
              layout={{ flex: 1, height: undefined, marginLeft: 8, marginRight: 8 }}
            />
          </View>
          {/* KeyboardInset rides its last child on the keyboard; an empty one leaves only the inset. */}
          <View layout={{ height: 0 }} />
        </KeyboardInset>
      )}
    </View>
  );
}
