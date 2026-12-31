import { fileBasename } from "@t3tools/shared/path";
import { msg, part, plural } from "gt-i18n";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ListDataSource,
  List,
  type ListItem,
  type ListRenderers,
  Text,
  View,
} from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { ContextMenu, type MenuEntry } from "../../ui/ContextMenu.tsx";
import { fileIconName, Icon } from "../../ui/Icon.tsx";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useListBottomPadding } from "../../ui/bottomInsets.ts";
import { useSafeArea } from "../../ui/safeArea.ts";
import { useDiffCountColors } from "./useDiffColors.ts";
import { useTheme } from "../../ui/theme.ts";

export interface ChangedInspectorFile {
  readonly id: string;
  readonly path: string;
  readonly additions: number;
  readonly deletions: number;
}

type Rows = {
  file: {
    readonly file: ChangedInspectorFile;
    readonly viewed: boolean;
    readonly selected: boolean;
  };
};

interface FileActions {
  readonly select: (fileId: string) => void;
  readonly toggleViewed: (fileId: string) => void;
  /** Null when this diff's files cannot be discarded here. */
  readonly discard: () => ((fileId: string) => void) | null;
  /** Opens the file's editor; null when it can't be edited here. */
  readonly edit: (fileId: string) => (() => void) | null;
}

const FileActionsContext = createContext<FileActions>({
  select: () => {},
  toggleViewed: () => {},
  discard: () => null,
  edit: () => null,
});

function ChangedFileRow(props: Rows["file"]) {
  const theme = useTheme();
  const m = useMessages();
  const actions = useContext(FileActionsContext);
  const diffColors = useDiffCountColors();
  const { file } = props;
  const dir = file.path.includes("/") ? file.path.slice(0, file.path.lastIndexOf("/")) : "";
  const menu = (): ReadonlyArray<MenuEntry> => [
    props.viewed
      ? { id: "unview", title: m(msg("Mark as not viewed")), systemImage: "circle" }
      : { id: "view", title: m(msg("Mark as viewed")), systemImage: "checkmark.circle" },
    ...(actions.edit(file.id) === null
      ? []
      : [{ id: "edit", title: m(msg("Edit file")), systemImage: "pencil" }]),
    ...(actions.discard() === null
      ? []
      : [
          {
            id: "discard",
            title: m(msg("Discard changes")),
            systemImage: "arrow.uturn.backward",
            destructive: true,
          },
        ]),
  ];
  return (
    <ContextMenu
      layout={{ paddingHorizontal: 8, paddingVertical: 1 }}
      title={file.path}
      items={menu}
      onSelect={(id) => {
        if (id === "discard") actions.discard()?.(file.id);
        else if (id === "edit") actions.edit(file.id)?.();
        else actions.toggleViewed(file.id);
      }}
    >
      <Pressable
        onPress={() => actions.select(file.id)}
        layout={{
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          minHeight: 48,
          paddingLeft: 12,
          paddingRight: 12,
          paddingTop: 6,
          paddingBottom: 6,
        }}
        style={{
          background: props.selected ? theme.splitSelection : theme.screenClear,
          cornerRadius: 10,
          cornerCurve: "continuous",
          ...(props.viewed && !props.selected ? { opacity: 0.6 } : {}),
        }}
      >
        <Icon name={fileIconName(file.path)} size={17} color={theme.iconMuted} />
        <View layout={{ flex: 1, gap: 1 }}>
          <Text
            fontSize={15}
            fontWeight="medium"
            color={theme.foreground}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            {fileBasename(file.path)}
          </Text>
          {dir !== "" ? (
            <Text fontSize={12} color={theme.secondary} numberOfLines={1} iosRenderer="core-text">
              {dir}
            </Text>
          ) : null}
        </View>
        <Text
          fontSize={12}
          fontWeight="semibold"
          color={diffColors.added}
        >{`+${file.additions}`}</Text>
        <Text
          fontSize={12}
          fontWeight="semibold"
          color={diffColors.removed}
        >{`−${file.deletions}`}</Text>
        {props.viewed ? <Icon name="checkmark.circle.fill" size={16} color={theme.online} /> : null}
      </Pressable>
    </ContextMenu>
  );
}

const renderers: ListRenderers<Rows> = {
  file: ({ item }) => <ChangedFileRow {...item.data} />,
};

/**
 * Changed-files list shown in the native 3rd Inspector column beside ThreadReviewScreen. Tapping a
 * row expands and scrolls directly to that file in the diff; a long press marks it viewed, opens
 * it in the editor or discards its changes.
 */
export function ChangedFilesInspectorPane(props: {
  readonly files: ReadonlyArray<ChangedInspectorFile>;
  readonly viewedIds: ReadonlySet<string>;
  readonly selectedFileId?: string | null;
  readonly onSelectFile: (fileId: string) => void;
  readonly onToggleViewedFile: (fileId: string) => void;
  readonly onDiscardFile: ((fileId: string) => void) | null;
  readonly editFile: (fileId: string) => (() => void) | null;
}) {
  const theme = useTheme();
  const m = useMessages();
  const insets = useSafeArea("left", "right");
  const listBottomPadding = useListBottomPadding(16);
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  // Stable, so rows do not re-render when the screen's handlers change.
  const [actions] = useState<FileActions>(() => ({
    select: (fileId) => latest.current.onSelectFile(fileId),
    toggleViewed: (fileId) => latest.current.onToggleViewedFile(fileId),
    discard: () => latest.current.onDiscardFile,
    edit: (fileId) => latest.current.editFile(fileId),
  }));
  const [rows] = useState(
    () =>
      new ListDataSource<Rows>({
        isContentEqualByType: {
          file: (left, right) =>
            left.data.file.id === right.data.file.id &&
            left.data.file.path === right.data.file.path &&
            left.data.file.additions === right.data.file.additions &&
            left.data.file.deletions === right.data.file.deletions &&
            left.data.viewed === right.data.viewed &&
            left.data.selected === right.data.selected,
        },
      }),
  );

  useEffect(() => {
    const items: Array<ListItem<Rows>> = props.files.map((file) => ({
      type: "file",
      key: file.id,
      data: {
        file,
        viewed: props.viewedIds.has(file.id),
        selected: props.selectedFileId === file.id,
      },
    }));
    rows.replaceData(items);
  }, [props.files, props.viewedIds, props.selectedFileId, rows]);

  const subtitle = m(
    msg`${plural(
      { count: props.files.length },
      {
        one: part`${{ count: props.files.length }} file`,
        other: part`${{ count: props.files.length }} files`,
      },
    )}`,
  );

  return (
    <FileActionsContext.Provider value={actions}>
      <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
        <NavigationBar title={{ text: m(msg("Changed files")), subtitle }} />
        <List
          dataSource={rows}
          renderers={renderers}
          estimatedItemSize={50}
          contentPadding={{
            left: insets.left,
            right: insets.right,
            top: 6,
            bottom: listBottomPadding,
          }}
          layout={{ flex: 1 }}
        />
      </View>
    </FileActionsContext.Provider>
  );
}
