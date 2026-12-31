import { recordDiffEdit } from "@t3tools/client-runtime/diff-edit-timeline";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ReviewDiffPreviewSource } from "@t3tools/contracts/review";
import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppBar } from "../../components/ui/AppBar";
import { AppText as Text, AppTextInput as TextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ContentBand, ContentStatus } from "../../components/ui/ContentBand";
import { scopedThreadKey } from "../../lib/scopedEntities";
import {
  useHardwareKeyboardCommand,
  type HardwareKeyboardCommand,
} from "../keyboard/hardwareKeyboardCommands";
import {
  loadReviewEditTimeline,
  readReviewEditTimeline,
  reviewEditScope,
  useReviewEditHistory,
  writeReviewEditTimeline,
} from "./reviewEditTimeline";
import {
  useReviewFileEdits,
  type ReviewEditTarget,
  type ReviewFileWriteOutcome,
} from "./useReviewFileEdits";

export type ReviewFileEditParams = {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly sectionId: string;
  readonly cwd: string;
  readonly path: string;
  readonly sourceKind: ReviewEditTarget["sourceKind"];
  readonly baseRef: ReviewDiffPreviewSource["baseRef"];
  readonly headRef: ReviewDiffPreviewSource["headRef"];
  readonly repositoryRoot?: string;
};

const SAVE_DELAY_MS = 500;
// A pause this long ends a typing run, so the next keystroke starts a new undo step.
const TYPING_RUN_MS = 1_000;
// A text field this large stalls on a phone; such files are edited elsewhere.
const MAX_EDITABLE_CHARS = 1_000_000;
const HISTORY_COMMANDS: ReadonlyArray<HardwareKeyboardCommand> = ["editUndo", "editRedo"];

type Writer = (contents: string, current: string) => Promise<ReviewFileWriteOutcome>;

/**
 * The editor's text and the file's text on disk, saved one write at a time after typing pauses.
 * A write refused because the file changed on disk stops saving until the person picks a side.
 */
function createSaveSession(view: {
  readonly setSaving: (saving: boolean) => void;
  readonly setChangedOnDisk: (changed: boolean) => void;
  readonly setSaveFailed: (failed: boolean) => void;
}) {
  let disk: string | null = null;
  let text = "";
  let timer: ReturnType<typeof setTimeout> | null = null;
  let saving = false;
  let saveAgain = false;
  let changedOnDisk = false;
  let writer: Writer | null = null;

  const save = async (): Promise<void> => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (disk === null || writer === null || changedOnDisk) return;
    if (saving) {
      saveAgain = true;
      return;
    }
    const contents = text;
    if (contents === disk) return;
    saving = true;
    view.setSaving(true);
    const outcome = await writer(contents, disk);
    saving = false;
    view.setSaving(false);
    if (outcome === "changed") {
      changedOnDisk = true;
      view.setChangedOnDisk(true);
      return;
    }
    if (outcome === "saved") disk = contents;
    view.setSaveFailed(outcome === "failed");
    if (saveAgain) {
      saveAgain = false;
      await save();
    }
  };

  return {
    get text() {
      return text;
    },
    get changedOnDisk() {
      return changedOnDisk;
    },
    get loaded() {
      return disk !== null;
    },
    get busy() {
      return timer !== null || saving;
    },
    /** The file as read from disk; the editor starts from it. */
    load(contents: string) {
      disk = contents;
      text = contents;
    },
    change(next: string, write: Writer) {
      text = next;
      writer = write;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => void save(), SAVE_DELAY_MS);
    },
    save,
    /** Saving resumes from `contents`, now on disk, after a refused write. */
    resume(contents: string) {
      disk = contents;
      changedOnDisk = false;
      view.setChangedOnDisk(false);
      view.setSaveFailed(false);
    },
  };
}

type LoadState = "loading" | "failed" | "ready";

export function ReviewFileEditScreen({ route }: StaticScreenProps<ReviewFileEditParams>) {
  const params = route.params;
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const path = params.path;
  const scope = reviewEditScope({
    threadKey: scopedThreadKey(params.environmentId, params.threadId),
    sectionId: params.sectionId,
    cwd: params.cwd,
  });
  const edits = useReviewFileEdits({
    environmentId: params.environmentId,
    cwd: params.cwd,
    sourceKind: params.sourceKind,
    baseRef: params.baseRef,
    headRef: params.headRef,
    repositoryRoot: params.repositoryRoot,
    scope,
  });
  const { readText } = edits;
  const history = useReviewEditHistory(scope);

  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [changedOnDisk, setChangedOnDisk] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [session] = useState(() =>
    createSaveSession({ setSaving, setChangedOnDisk, setSaveFailed }),
  );
  // The text the history last saw here, and when, so a typing run is one step.
  const typing = useRef({ recorded: "", at: 0 });

  const showText = (next: string) => {
    typing.current = { recorded: next, at: 0 };
    setText(next);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the file from the environment once, as the editor opens
  useEffect(() => {
    if (session.loaded) return;
    let cancelled = false;
    void Promise.all([readText(path), loadReviewEditTimeline(scope)]).then(([contents]) => {
      if (cancelled || session.loaded) return;
      // A NUL marks a binary file, which a text field would corrupt on save.
      if (
        typeof contents !== "string" ||
        contents.length > MAX_EDITABLE_CHARS ||
        contents.includes("\0")
      ) {
        setLoadState("failed");
        return;
      }
      session.load(contents);
      typing.current = { recorded: contents, at: 0 };
      setText(contents);
      setLoadState("ready");
    });
    return () => {
      cancelled = true;
    };
  }, [readText, path, scope, session]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- saves typing still waiting to be written when the editor goes away
  useEffect(() => () => void session.save(), [session]);

  const write: Writer = (contents, current) => edits.writeText(path, contents, current);

  const handleChangeText = (next: string) => {
    const now = Date.now();
    writeReviewEditTimeline(
      scope,
      recordDiffEdit(
        readReviewEditTimeline(scope),
        { fileKey: path, filePath: path, before: typing.current.recorded, after: next },
        now - typing.current.at < TYPING_RUN_MS,
      ),
    );
    typing.current = { recorded: next, at: now };
    setText(next);
    session.change(next, write);
  };

  const stepHistory = (direction: "undo" | "redo") => {
    if (loadState !== "ready") return;
    void edits.step(direction, {
      fileKey: path,
      apply: (change) => {
        if (session.text !== change.expected) {
          edits.forgetChangedFile(change.step);
          return;
        }
        showText(change.target);
        edits.moveStep(direction, change.step);
        session.change(change.target, write);
      },
    });
  };
  useHardwareKeyboardCommand(HISTORY_COMMANDS, (command) => {
    stepHistory(command === "editRedo" ? "redo" : "undo");
  });

  const reloadFromDisk = async () => {
    const contents = await readText(path);
    if (typeof contents !== "string") return;
    session.resume(contents);
    session.change(contents, write);
    showText(contents);
  };
  const overwrite = async () => {
    const current = await readText(path);
    if (current === undefined) return;
    const outcome = current === null ? "failed" : await write(session.text, current);
    if (outcome === "saved") session.resume(session.text);
    else setSaveFailed(outcome === "failed");
  };

  const close = async () => {
    if (session.busy) await session.save();
    if (!session.changedOnDisk && navigation.isFocused()) navigation.goBack();
  };

  const name = path.split("/").at(-1) ?? path;
  return (
    <View className="flex-1 bg-screen">
      <AppBar
        title={name}
        subtitle={saving ? gt`Saving…` : path}
        onClose={() => void close()}
        actions={[
          {
            accessibilityLabel: gt`Undo`,
            icon: "arrow.uturn.backward",
            disabled: !history.canUndo || loadState !== "ready",
            onPress: () => stepHistory("undo"),
          },
          {
            accessibilityLabel: gt`Redo`,
            icon: "arrow.uturn.forward",
            disabled: !history.canRedo || loadState !== "ready",
            onPress: () => stepHistory("redo"),
          },
        ]}
      />
      {changedOnDisk ? (
        <ContentBand tone="warning">
          <Text className="text-sm font-t3-bold text-warning-foreground">
            {gt`${{ path }} changed on disk while you were editing.`}
          </Text>
          <Text className="text-xs leading-normal text-warning-foreground">
            {gt`Saving is paused. Reload the file from disk to drop your edits, or overwrite it with them.`}
          </Text>
          <View className="mt-2 flex-row gap-2">
            <Button
              size="compact"
              label={gt`Reload from disk`}
              onPress={() => void reloadFromDisk()}
            />
            <Button
              size="compact"
              tone="danger"
              label={gt`Overwrite`}
              onPress={() => void overwrite()}
            />
          </View>
        </ContentBand>
      ) : saveFailed ? (
        <ContentBand tone="warning">
          <Text className="text-xs leading-normal text-warning-foreground">
            {gt`Couldn't save your edits. They are saved again with your next change.`}
          </Text>
        </ContentBand>
      ) : null}
      {loadState === "loading" ? (
        <ContentStatus loading detail={gt`Loading…`} />
      ) : loadState === "failed" ? (
        <ContentStatus detail={gt`This file can't be edited here.`} />
      ) : (
        <KeyboardAvoidingView automaticOffset behavior="padding" className="flex-1">
          <TextInput
            multiline
            autoFocus
            scrollEnabled
            accessibilityLabel={path}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
            smartInsertDelete={false}
            textAlignVertical="top"
            value={text}
            onChangeText={handleChangeText}
            className="min-h-0 flex-1 rounded-none border-0 bg-screen px-4 pt-3 font-mono text-sm leading-relaxed"
            style={{ paddingBottom: Math.max(insets.bottom, 12) }}
          />
        </KeyboardAvoidingView>
      )}
    </View>
  );
}
