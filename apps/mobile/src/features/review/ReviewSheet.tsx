import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { useAtomValue } from "@effect/atom-react";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { formatDiffCount } from "@t3tools/client-runtime/diff-count";
import { orderReviewFilesViewedLast } from "@t3tools/client-runtime/review-viewed-files";
import { LegendList } from "@legendapp/list/react-native";
import { useFocusEffect, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { AppBar } from "../../components/ui/AppBar";
import type { AppBarMenuItem } from "../../components/ui/AppBar.types";
import {
  getReviewFilePreviewState,
  getReviewSectionIdForCheckpoint,
  type ReviewParsedDiff,
  type ReviewSectionItem,
} from "./reviewModel";
import { useReviewHeaderPresentation } from "./useReviewHeaderPresentation";
import { T, useGT, useLocale, useMessages, Var, plural, part as gtPart } from "gt-react-native";
import {
  type Ref,
  type ReactElement,
  use,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { Pressable, ScrollView, type NativeSyntheticEvent, StyleSheet, View } from "react-native";
import { RefreshControl } from "../../components/ui/RefreshControl";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReduceMotionEnabled } from "../../lib/appState";
import { useContentTopInset, useSheetContentBottomInset } from "../../components/ui/useBarInset";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";

import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";
import { Menu } from "../../components/ui/Menu";
import { EmptyState } from "../../components/ui/EmptyState";
import { SymbolView } from "../../components/ui/AppSymbol";
import {
  ContentBand,
  ContentStatus,
  contentStatusContainerStyle,
} from "../../components/ui/ContentBand";
import { PaneListItem } from "../../components/ui/PaneListItem";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SheetPane } from "../../components/ui/SheetPane";
import { Toast } from "../../components/ui/Toast";
import { useEnvironmentPresentation } from "../../state/presentation";
import { useThreadDraftForThread } from "../../state/use-thread-composer-state";
import { EnvironmentConnectionNotice } from "../connection/EnvironmentConnectionNotice";
import { useRetryEnvironment } from "../connection/useRetryEnvironment";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import {
  Inspector,
  useAdaptiveWorkspaceLayout,
  useWorkspacePaneState,
} from "../layout/AdaptiveWorkspaceLayout";
import { useSelectedThreadWorktree } from "../../state/use-selected-thread-worktree";
import { reviewSectionForRepository } from "@t3tools/client-runtime/state/thread-repositories";
import { useReviewCacheForThread, useReviewViewedFiles } from "./reviewState";
import { reviewEnvironment } from "../../state/review";
import { useAtomCommand } from "../../state/use-atom-command";
import { InspectorSheetContext } from "../layout/workspace-inspector-sheet";
import {
  isNativeReviewDiffDrawEvent,
  type NativeReviewDiffViewHandle,
  resolveNativeReviewDiffView,
} from "../diffs/nativeReviewDiffSurface";
import {
  getCachedNativeReviewDiffData,
  NATIVE_REVIEW_DIFF_CONTENT_WIDTH,
} from "./nativeReviewDiffAdapter";
import { useAppearanceCodeSurface } from "../settings/appearance/useAppearanceCodeSurface";
import { useReviewDiffData } from "./useReviewDiffData";
import { useReviewDiffPrewarming } from "./useReviewDiffPrewarming";
import { useDiffColorOverrides } from "../diffs/useDiffColorOverrides";
import { diffFilesCollapsedAtom } from "../../state/diff-preferences";
import { useReviewFileVisibility } from "./reviewFileVisibility";
import { useReviewSections } from "./useReviewSections";
import { useNativeReviewDiffBridge } from "./useNativeReviewDiffBridge";
import {
  type ReviewSelectionActionState,
  useReviewCommentSelectionController,
} from "./useReviewCommentSelectionController";
import { resolveReviewAvailability } from "./reviewAvailability";
import { resolveSelectedReviewFileId } from "./reviewPaneSelection";
import { buildReviewSectionMenu } from "./review-section-menu";
import { reportShowcaseSceneRendered } from "../showcase/showcaseRenderSignal";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import type { useHideTestFilesPreference } from "../pull-requests/usePullRequestFileFilter";
import { projectEnvironment } from "../../state/projects";
import { ReviewPullRequestBar, useReviewPullRequest } from "./ReviewPullRequestBar";
import { reviewEditScope, useReviewEditHistory, useReviewFileWrites } from "./reviewEditTimeline";
import { useEnvironmentQuery } from "../../state/query";
import { vcsEnvironment } from "../../state/vcs";
import { useReviewFileEdits, type ReviewEditTarget } from "./useReviewFileEdits";

function ReviewHeader(
  props: Parameters<typeof useReviewHeaderPresentation>[0] & {
    readonly sectionMenu: ReturnType<typeof buildReviewSectionMenu>;
    readonly showSectionToolbar: boolean;
    readonly showChangedFilesToggle: boolean;
    readonly gitChoices: ReturnType<typeof useReviewSections>["gitChoices"];
    readonly onSelectGitRepository: (path: string | null) => void;
    readonly selectedRepositoryKey: string | null;
    readonly onSelectRepository: (key: string | null) => void;
    readonly fileFilter: ReturnType<typeof useHideTestFilesPreference>;
    readonly onSelectSection: (sectionId: string) => void;
    readonly onReturnToThread: () => void;
    readonly editHistory: {
      readonly canUndo: boolean;
      readonly canRedo: boolean;
      readonly onStep: (direction: "undo" | "redo") => void;
    } | null;
  },
) {
  const { toggleAuxiliaryPane } = useAdaptiveWorkspaceLayout();
  const { panes } = useWorkspacePaneState();
  const presentation = useReviewHeaderPresentation(props);
  const gt = useGT();
  // Without a column for it, the list opens as a sheet over the diff.
  const changedFilesColumnVisible = panes.supportsAuxiliaryPane && panes.auxiliaryPaneVisible;
  const sectionAction = (section: ReviewSectionItem | null, title: string): AppBarMenuItem => ({
    id: section ? `section:${section.id}` : `unavailable:${title}`,
    title,
    disabled: section === null,
    selected: section !== null && section.id === props.selectedSection?.id,
    onPress: () => {
      if (section) props.onSelectSection(section.id);
    },
  });
  return (
    <AppBar
      title={presentation.title}
      subtitle={presentation.subtitle}
      onBack={props.onReturnToThread}
      hideBottomBorder
      backInSplitView={{ accessibilityLabel: gt`Back to chat`, icon: "chevron.left" }}
      actions={[
        // Edits in this diff step back and forth across its files, as on web.
        ...(props.editHistory && (props.editHistory.canUndo || props.editHistory.canRedo)
          ? [
              {
                accessibilityLabel: gt`Undo`,
                icon: "arrow.uturn.backward" as const,
                disabled: !props.editHistory.canUndo,
                onPress: () => props.editHistory?.onStep("undo"),
              },
              {
                accessibilityLabel: gt`Redo`,
                icon: "arrow.uturn.forward" as const,
                disabled: !props.editHistory.canRedo,
                onPress: () => props.editHistory?.onStep("redo"),
              },
            ]
          : []),
        ...(props.showChangedFilesToggle
          ? [
              {
                accessibilityLabel: changedFilesColumnVisible
                  ? gt`Hide changed files`
                  : gt`Show changed files`,
                icon: "sidebar.right" as const,
                selected: changedFilesColumnVisible,
                onPress: toggleAuxiliaryPane,
              },
            ]
          : []),
      ]}
      menus={[
        ...(presentation.gitMenu && props.selectedThreadCwd !== null ? [presentation.gitMenu] : []),
        ...(props.showSectionToolbar
          ? [
              {
                title: gt`Select diff`,
                icon: presentation.menuIcon,
                items: [
                  {
                    id: "sections",
                    inline: true,
                    items: [
                      sectionAction(
                        props.sectionMenu.branchChanges,
                        gt({ context: "diff section: branch changes" })`Changes`,
                      ),
                      sectionAction(
                        props.sectionMenu.workingTree,
                        gt({ context: "diff section: working tree" })`Uncommitted`,
                      ),
                      sectionAction(props.sectionMenu.latestTurn, gt`Latest turn`),
                    ],
                  },
                  {
                    id: "files",
                    inline: true,
                    items: [
                      {
                        id: "hide-tests",
                        title: gt`Hide test files`,
                        icon: "line.3.horizontal.decrease",
                        selected: props.fileFilter.hideTestFiles,
                        onPress: props.fileFilter.toggle,
                      },
                    ],
                  },
                  ...(props.sectionMenu.turns.length > 0
                    ? [
                        {
                          id: "turns",
                          title: gt({ context: "agent turn, diff section menu" })`Turn`,
                          items: props.sectionMenu.turns.map((section) => ({
                            id: `section:${section.id}`,
                            title: section.title,
                            subtitle: section.subtitle ?? undefined,
                            selected: section.id === props.selectedSection?.id,
                            onPress: () => props.onSelectSection(section.id),
                          })),
                        },
                      ]
                    : []),
                  ...(props.gitChoices.length > 0 && !props.selectedSection?.repositoryGroups
                    ? [
                        {
                          id: "git-repositories",
                          title: gt`Repositories`,
                          items: props.gitChoices.map((choice) => ({
                            id: `git-repository:${choice.repositoryPath ?? ""}`,
                            title: choice.name,
                            selected: choice.selected && props.selectedSection?.kind !== "turn",
                            onPress: () => props.onSelectGitRepository(choice.repositoryPath),
                          })),
                        },
                      ]
                    : []),
                  ...(props.selectedSection?.repositoryGroups
                    ? [
                        {
                          id: "repositories",
                          title: gt`Repository`,
                          items: [
                            {
                              id: "repository:all",
                              title: gt`All repositories`,
                              selected: props.selectedRepositoryKey === null,
                              onPress: () => props.onSelectRepository(null),
                            },
                            ...props.selectedSection.repositoryGroups.map((group) => ({
                              id: `repository:${group.key}`,
                              title: group.name,
                              subtitle: group.relativePath || undefined,
                              selected: group.key === props.selectedRepositoryKey,
                              onPress: () => props.onSelectRepository(group.key),
                            })),
                          ],
                        },
                      ]
                    : []),
                  ...(presentation.refreshAction ? [presentation.refreshAction] : []),
                ],
              },
            ]
          : []),
      ]}
    />
  );
}

const SHOWCASE_ENABLED = process.env.EXPO_PUBLIC_SHOWCASE === "1";

const ReviewNotice = function ReviewNotice(props: { readonly notice: string }) {
  const gt = useGT();
  return (
    <ContentBand tone="warning">
      <Text className="text-xs font-t3-bold text-warning-foreground">
        {gt`Partial diff`.toUpperCase()}
      </Text>
      <Text className="text-xs leading-normal text-warning-foreground">{props.notice}</Text>
    </ContentBand>
  );
};

export function ReviewSelectionActionBar(props: {
  readonly bottomInset: number;
  readonly action: ReviewSelectionActionState | null;
  readonly onClear: () => void;
}) {
  const gt = useGT();
  const action = props.action;
  if (!action) {
    return null;
  }

  if (!action.onOpenComment && !action.onQuote) {
    return (
      <View
        pointerEvents="box-none"
        style={{
          position: "absolute",
          left: 18,
          right: 18,
          bottom: Math.max(props.bottomInset, 10) + 18,
          flexDirection: "row",
          justifyContent: "center",
          gap: 10,
        }}
      >
        <View className="h-12 flex-1 flex-row items-center justify-center gap-2 rounded-full bg-primary px-5">
          <SymbolView
            name="line.3.horizontal.decrease.circle"
            size={16}
            tintColorClassName="accent-primary-foreground"
            type="monochrome"
          />
          <Text className="text-base font-t3-bold text-primary-foreground">{action.title}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Clear line selection`}
          className="h-12 w-12 items-center justify-center rounded-full bg-primary"
          onPress={props.onClear}
        >
          <SymbolView
            name="xmark"
            size={16}
            tintColorClassName="accent-primary-foreground"
            type="monochrome"
          />
        </Pressable>
      </View>
    );
  }

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        left: 16,
        right: 16,
        bottom: Math.max(props.bottomInset, 10) + 14,
      }}
    >
      <View className="gap-2.5 rounded-[22px] border border-border bg-card p-3">
        <View className="flex-row items-center gap-2 pl-1">
          <View className="min-w-0 flex-1 flex-row items-center gap-2">
            <Text className="font-mono text-xs font-t3-bold text-foreground" numberOfLines={1}>
              {action.title}
            </Text>
            {action.subtitle ? (
              <Text className="min-w-0 flex-1 text-xs text-foreground-muted" numberOfLines={1}>
                {action.subtitle}
              </Text>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt`Clear line selection`}
            hitSlop={8}
            className="h-7 w-7 items-center justify-center rounded-full bg-subtle-strong"
            onPress={props.onClear}
          >
            <SymbolView
              name="xmark"
              size={12}
              tintColorClassName="accent-foreground-muted"
              type="monochrome"
            />
          </Pressable>
        </View>

        <View className="flex-row gap-2">
          {action.onQuote ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Quote selection in composer`}
              className="h-11 flex-1 flex-row items-center justify-center gap-2 rounded-full bg-primary px-4"
              onPress={action.onQuote}
            >
              <SymbolView
                name="quote.bubble"
                size={15}
                tintColorClassName="accent-primary-foreground"
                type="monochrome"
              />
              <Text className="text-sm font-t3-bold text-primary-foreground">
                {gt({ context: "verb, quotes selected code into the prompt" })`Quote`}
              </Text>
            </Pressable>
          ) : null}
          {action.onOpenComment ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Comment on selection`}
              className="h-11 flex-1 flex-row items-center justify-center gap-2 rounded-full border border-border bg-sheet px-4"
              onPress={action.onOpenComment}
            >
              <SymbolView
                name="text.bubble"
                size={15}
                tintColorClassName="accent-foreground"
                type="monochrome"
              />
              <Text className="text-sm font-t3-bold text-foreground">
                {gt({ context: "verb, adds a comment on selected code" })`Comment`}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

interface ReviewNavigatorFile {
  readonly id: string;
  readonly path: string;
  readonly additions: number;
  readonly deletions: number;
}

const ReviewFileNavigatorRow = function ReviewFileNavigatorRow(props: {
  readonly file: ReviewNavigatorFile;
  readonly selected: boolean;
  readonly viewed: boolean;
  readonly canDiscard: boolean;
  readonly canEdit: boolean;
  readonly onSelectFile: (fileId: string | null) => void;
  readonly onToggleViewed: (fileId: string) => void;
  readonly onDiscard: (fileId: string) => void;
  readonly onEdit: (fileId: string) => void;
}) {
  const gt = useGT();
  const { file, selected, viewed, onSelectFile, onToggleViewed, onDiscard, onEdit } = props;
  const diffColors = useDiffColorOverrides();
  const handlePress = () => {
    onSelectFile(selected ? null : file.id);
  };
  const toggleViewed = () => onToggleViewed(file.id);

  return (
    <Menu
      shouldOpenOnLongPress
      title={file.path}
      actions={[
        {
          id: "viewed",
          title: viewed ? gt`Mark as not viewed` : gt`Mark as viewed`,
          image: viewed ? "circle" : "checkmark.circle",
        },
        ...(props.canEdit
          ? [{ id: "edit", title: gt`Edit file`, image: "square.and.pencil" }]
          : []),
        ...(props.canDiscard
          ? [
              {
                id: "discard",
                title: gt`Discard changes`,
                image: "arrow.uturn.backward",
                attributes: { destructive: true },
              },
            ]
          : []),
      ]}
      onPressAction={({ nativeEvent }) => {
        if (nativeEvent.event === "viewed") toggleViewed();
        else if (nativeEvent.event === "edit") onEdit(file.id);
        else if (nativeEvent.event === "discard") onDiscard(file.id);
      }}
    >
      <PaneListItem selected={selected} onPress={handlePress}>
        <View className="flex-row items-center gap-2">
          <View className={viewed && !selected ? "min-w-0 flex-1 opacity-60" : "min-w-0 flex-1"}>
            <Text
              className={
                selected
                  ? "text-xs font-t3-bold text-foreground"
                  : "text-xs font-t3-medium text-foreground-secondary"
              }
              numberOfLines={2}
            >
              {file.path}
            </Text>
            {file.additions > 0 || file.deletions > 0 ? (
              <View className="mt-1 flex-row gap-2">
                {file.additions > 0 ? (
                  <Text
                    className="text-2xs font-t3-bold text-adaptive-emerald-700-300"
                    style={diffColors && { color: diffColors.addText }}
                  >
                    +{formatDiffCount(file.additions)}
                  </Text>
                ) : null}
                {file.deletions > 0 ? (
                  <Text
                    className="text-2xs font-t3-bold text-adaptive-rose-700-300"
                    style={diffColors && { color: diffColors.deleteText }}
                  >
                    −{formatDiffCount(file.deletions)}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
          {props.canEdit ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Edit file`}
              hitSlop={10}
              onPress={() => onEdit(file.id)}
            >
              <SymbolView
                name="square.and.pencil"
                size={17}
                tintColorClassName="accent-icon-muted"
                type="monochrome"
              />
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel={gt`Viewed`}
            accessibilityState={{ checked: viewed }}
            hitSlop={10}
            onPress={toggleViewed}
          >
            <SymbolView
              name={viewed ? "checkmark.circle.fill" : "circle"}
              size={18}
              tintColorClassName={viewed ? "accent-primary-text" : "accent-icon-muted"}
              type="monochrome"
            />
          </Pressable>
        </View>
      </PaneListItem>
    </Menu>
  );
};

interface ReviewFileNavigatorHandle {
  readonly setVisibleFile: (fileId: string | null) => void;
}

interface ReviewFileNavigatorProps {
  readonly files: ReadonlyArray<ReviewNavigatorFile>;
  readonly sectionId: string | null;
  readonly viewedFileIds: ReadonlyArray<string>;
  readonly viewedCount: number;
  readonly canDiscard: boolean;
  readonly editableFileIds: ReadonlySet<string>;
  readonly onSelectFile: (fileId: string | null) => void;
  readonly onToggleViewed: (fileId: string) => void;
  readonly onDiscard: (fileId: string) => void;
  readonly onEdit: (fileId: string) => void;
  readonly ref?: Ref<ReviewFileNavigatorHandle>;
}

function ReviewFileNavigator({
  files,
  sectionId,
  viewedFileIds,
  viewedCount,
  canDiscard,
  editableFileIds,
  onSelectFile,
  onToggleViewed,
  onDiscard,
  onEdit,
  ref,
}: ReviewFileNavigatorProps) {
  const [fileSelection, setFileSelection] = useState<{
    readonly sectionId: string | null;
    readonly fileId: string | null;
  }>({ sectionId: null, fileId: null });
  const availableFileIds = files.map((file) => file.id);
  const selectedFileId = resolveSelectedReviewFileId({
    selection: fileSelection,
    sectionId,
    availableFileIds,
  });

  useImperativeHandle(
    ref,
    () => ({
      setVisibleFile: (fileId) => {
        if (fileId !== null && !availableFileIds.includes(fileId)) {
          return;
        }
        setFileSelection((current) => {
          if (current.sectionId === sectionId && current.fileId === fileId) {
            return current;
          }
          return { sectionId, fileId };
        });
      },
    }),
    [availableFileIds, sectionId],
  );

  // Where the inspector is a sheet over the diff, it goes away so the chosen file shows.
  const closeInspectorSheet = use(InspectorSheetContext);
  const handleSelectFile = (fileId: string | null) => {
    setFileSelection({ sectionId, fileId });
    onSelectFile(fileId);
    closeInspectorSheet?.();
  };
  // A route opened from the inspector sheet waits for the sheet to go.
  const handleEdit = (fileId: string) => {
    if (closeInspectorSheet) closeInspectorSheet(() => onEdit(fileId));
    else onEdit(fileId);
  };
  const gt = useGT();
  const viewedFileIdSet = new Set(viewedFileIds);

  const renderFile = ({ item }: { readonly item: ReviewNavigatorFile }) => (
    <ReviewFileNavigatorRow
      file={item}
      selected={selectedFileId === item.id}
      viewed={viewedFileIdSet.has(item.id)}
      canDiscard={canDiscard}
      canEdit={editableFileIds.has(item.id)}
      onSelectFile={handleSelectFile}
      onToggleViewed={onToggleViewed}
      onDiscard={onDiscard}
      onEdit={handleEdit}
    />
  );

  return (
    <SheetPane>
      <AppBar
        title={gt`Changed files`}
        subtitle={gt`${{ viewed: viewedCount }} of ${{ total: files.length }} files viewed`}
        hideBottomBorder
      />
      <ScreenContent insetHorizontal>
        <LegendList
          renderScrollComponent={NativeScrollView}
          data={files}
          // Rows keep their callback until extraData changes; it reads collapsed files.
          extraData={[selectedFileId, handleSelectFile, viewedFileIds, canDiscard, editableFileIds]}
          keyExtractor={(file) => file.id}
          estimatedItemSize={64}
          recycleItems
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{ paddingHorizontal: 8, paddingVertical: 8 }}
          renderItem={renderFile}
        />
      </ScreenContent>
    </SheetPane>
  );
}

type ReviewSheetProps = StaticScreenProps<{
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly repositoryPath?: string;
  /** A turn's changed file to open at, from a chat file link's Open diff. */
  readonly turnCount?: number;
  readonly path?: string;
}>;

export function ReviewSheet(props: ReviewSheetProps) {
  const gt = useGT();
  const reduceMotion = useReduceMotionEnabled();
  const { nativeReviewDiffStyle } = useAppearanceCodeSurface();
  const navigation = useNavigation();
  const selectDetail = useSelectWorkspaceDetail();
  const insets = useSafeAreaInsets();
  const { themeAppearance: selectedTheme } = useAppearancePreferences();
  const {
    environmentId,
    threadId,
    turnCount: initialTurnCount,
    path: initialPath,
  } = props.route.params;
  const environment = useEnvironmentPresentation(environmentId);
  const retryEnvironment = useRetryEnvironment();
  const isEnvironmentReady = environment.presentation?.connection.phase === "connected";
  const { draftMessage, draftContext } = useThreadDraftForThread({ environmentId, threadId });
  const reviewCache = useReviewCacheForThread({ environmentId, threadId });
  const { selectedThreadCwd } = useSelectedThreadWorktree();
  const [gitRepositoryPath, setGitRepositoryPath] = useState<string | null>(
    props.route.params.repositoryPath ?? null,
  );
  const topContentInset = useContentTopInset();
  const bottomContentInset = useSheetContentBottomInset();

  const {
    error,
    reviewSections,
    gitChoices,
    gitRepository,
    gitCwd,
    selectedSection: activeSection,
    refreshSelectedSection,
    selectSection,
    isSelectedSectionPending,
  } = useReviewSections({
    enabled: isEnvironmentReady,
    environmentId,
    threadId,
    reviewCache,
    repositoryPath: gitRepositoryPath,
  });
  const selectedSection =
    activeSection === null ? null : reviewSectionForRepository(activeSection, gitRepository);
  const gitRepositoryName = activeSection?.kind === "turn" ? null : gitRepository?.name;
  useReviewDiffPrewarming({
    threadKey: reviewCache.threadKey,
    sections: reviewSections.map((section) => reviewSectionForRepository(section, gitRepository)),
    selectedSectionId: selectedSection?.id ?? null,
  });
  const [repositorySelection, setRepositorySelection] = useState<{
    readonly sectionId: string;
    readonly key: string;
  } | null>(null);
  const repositoryGroups = selectedSection?.repositoryGroups;
  const selectedRepository =
    repositorySelection !== null && repositorySelection.sectionId === selectedSection?.id
      ? (repositoryGroups?.find((group) => group.key === repositorySelection.key) ?? null)
      : null;
  // A file link's Open diff names a file of one turn; it stays shown even as a hidden test file.
  const initialFilePath =
    initialTurnCount !== undefined &&
    selectedSection?.id ===
      getReviewSectionIdForCheckpoint({ checkpointTurnCount: initialTurnCount })
      ? initialPath
      : undefined;
  const {
    headerDiffSummary,
    inlineComments,
    parsedDiff: shownDiff,
    allFiles,
    fileFilter,
    pendingReviewCommentCount,
    sectionFiles,
    loadVisibleFile,
    isPending: areFilePatchesPending,
  } = useReviewDiffData({
    threadKey: reviewCache.threadKey,
    environmentId,
    cwd: gitCwd,
    selectedSection,
    draftMessage,
    draftContext,
    includePath: initialFilePath,
    repositoryFilter:
      selectedRepository === null || repositoryGroups === undefined
        ? null
        : {
            folder: selectedRepository.relativePath,
            folders: repositoryGroups.map((group) => group.relativePath).join("\0"),
          },
  });
  // Expo may return null before registration or in older binaries; use the fallback.
  const NativeReviewDiffView = resolveNativeReviewDiffView();
  const nativeReviewDiffViewRef = useRef<NativeReviewDiffViewHandle>(null);
  const showcasedReviewDrawRef = useRef<string | null>(null);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const handlePullToRefresh = async () => {
    setIsPullRefreshing(true);
    await refreshSelectedSection();
    setIsPullRefreshing(false);
  };
  const isRefreshing = isPullRefreshing || isSelectedSectionPending || areFilePatchesPending;
  const isFallbackLoadingStatus =
    selectedSection?.isLoading === true && selectedSection.diff === null && !error;
  // A refresh that starts programmatically adds its height to the native top inset and
  // subtracts it when it ends. If topContentInset changes in between, the inset ends up
  // short and the content sits under the header, so the fallback ScrollView starts over.
  const [fallbackInset, setFallbackInset] = useState(topContentInset);
  const [fallbackScrollViewKey, setFallbackScrollViewKey] = useState(0);
  if (fallbackInset !== topContentInset) {
    setFallbackInset(topContentInset);
    if (isRefreshing) setFallbackScrollViewKey((key) => key + 1);
  }
  const reviewFileNavigatorRef = useRef<ReviewFileNavigatorHandle>(null);
  const { viewedFiles, updateViewedFiles } = useReviewViewedFiles();
  // Hidden files keep their viewed and expanded state for when they are shown again.
  const fileVisibility = useReviewFileVisibility({
    threadKey: reviewCache.threadKey,
    sectionId: selectedSection?.id ?? null,
    files: allFiles,
    sectionFiles,
    cachedExpandedFileIds: selectedSection?.id
      ? reviewCache.expandedFileIdsBySection[selectedSection.id]
      : undefined,
    fileStats: selectedSection?.files,
    viewedFiles,
    updateViewedFiles,
    startsFolded: useAtomValue(diffFilesCollapsedAtom),
    openedPath: initialFilePath,
  });
  const { collapsedFileIds, toggleExpandedFile, toggleViewedFile, viewedFileIds } = fileVisibility;
  // Viewed files go last in both the changed-files list and the diff, so what is left comes first.
  const parsedDiff = useMemo<ReviewParsedDiff>(() => {
    if (shownDiff.kind !== "files") return shownDiff;
    const viewed = new Set(viewedFileIds);
    const files = orderReviewFilesViewedLast(shownDiff.files, (file) => viewed.has(file.id));
    return files === shownDiff.files ? shownDiff : { ...shownDiff, files };
  }, [shownDiff, viewedFileIds]);
  const locale = useLocale();
  const m = useMessages();
  const nativeReviewDiffData = getCachedNativeReviewDiffData({
    parsedDiff,
    comments: inlineComments,
    locale,
    resolve: m,
  });
  const initialFileId =
    initialFilePath === undefined
      ? undefined
      : nativeReviewDiffData.files.find((file) => file.path === initialFilePath)?.id;
  const reviewFiles = parsedDiff.kind === "files" ? parsedDiff.files : [];
  const viewedCount = fileVisibility.countViewedFiles(reviewFiles);
  const viewedProgress =
    reviewFiles.length > 0 && viewedCount > 0
      ? gt`${{ viewed: viewedCount }} of ${{ total: reviewFiles.length }} files viewed`
      : null;
  const canDiscardChanges = useAtomValue(
    reviewEnvironment.discardFileChanges.permissionAtom(environmentId),
  );
  const discardFileChanges = useAtomCommand(reviewEnvironment.discardFileChanges, {
    reportFailure: false,
  });
  const discardSource =
    selectedSection?.kind === "working-tree"
      ? ({ sourceKind: "working-tree" } as const)
      : selectedSection?.kind === "branch-range" && selectedSection.source?.mergeBase
        ? ({ sourceKind: "branch-range", mergeBase: selectedSection.source.mergeBase } as const)
        : null;
  const discardCwd = canDiscardChanges && discardSource !== null ? gitCwd : null;
  const handleDiscardFile = (fileId: string) => {
    const file = reviewFiles.find((candidate) => candidate.id === fileId);
    if (!file || discardCwd === null || discardSource === null) return;
    void Dialog.confirm({
      title: gt`Discard changes to ${{ path: file.path }}?`,
      message: gt`The file goes back to how it was before these changes. This can't be undone.`,
      confirmText: gt`Discard`,
      destructive: true,
      onConfirm: () => {
        void (async () => {
          const result = await discardFileChanges({
            environmentId,
            input: {
              cwd: discardCwd,
              path: file.path,
              previousPath: file.previousPath || null,
              ...discardSource,
            },
          });
          if (result._tag === "Success") {
            await refreshSelectedSection();
          } else if (!isAtomCommandInterrupted(result)) {
            const failure = squashAtomCommandFailure(result);
            Dialog.alert(
              gt`Could not discard changes`,
              errorDisplayMessage(failure, m) ?? String(failure),
            );
          }
        })();
      },
    });
  };
  const canWriteFiles = useAtomValue(projectEnvironment.writeFile.permissionAtom(environmentId));
  const editStatus = useEnvironmentQuery(
    canWriteFiles && gitCwd !== null
      ? vcsEnvironment.status({ environmentId, input: { cwd: gitCwd, includeRemote: false } })
      : null,
  ).data;
  // The same diffs Discard offers: their new side is the working tree, so a save changes them.
  const editTarget: ReviewEditTarget | null =
    canWriteFiles &&
    gitCwd !== null &&
    reviewCache.threadKey !== null &&
    selectedSection?.source !== undefined &&
    discardSource !== null
      ? {
          environmentId,
          cwd: gitCwd,
          sourceKind: discardSource.sourceKind,
          baseRef: selectedSection.source.baseRef,
          headRef: selectedSection.source.headRef,
          repositoryRoot: editStatus?.workingTree.rootPath,
          scope: reviewEditScope({
            threadKey: reviewCache.threadKey,
            sectionId: selectedSection.id,
            cwd: gitCwd,
          }),
        }
      : null;
  const canEditFiles = editTarget !== null;
  // Deleted files have nothing to edit, and binary files are not text to type in.
  const editableFileIds = new Set(
    canEditFiles
      ? reviewFiles
          .filter((file) => {
            if (file.changeType === "deleted") return false;
            const preview = getReviewFilePreviewState(file, m);
            return preview.kind !== "suppressed" || preview.reason !== "non-text";
          })
          .map((file) => file.id)
      : [],
  );
  const fileEdits = useReviewFileEdits(editTarget);
  const editHistory = useReviewEditHistory(editTarget?.scope ?? null);
  const handleEditFile = (fileId: string) => {
    const file = reviewFiles.find((candidate) => candidate.id === fileId);
    if (!file || editTarget === null || selectedSection === null) return;
    navigation.navigate("ThreadReviewFileEdit", {
      environmentId,
      threadId,
      sectionId: selectedSection.id,
      cwd: editTarget.cwd,
      path: file.path,
      sourceKind: editTarget.sourceKind,
      baseRef: editTarget.baseRef,
      headRef: editTarget.headRef,
      ...(editTarget.repositoryRoot === undefined
        ? {}
        : { repositoryRoot: editTarget.repositoryRoot }),
    });
  };
  // Saves from the editor, or Undo and Redo here, change files on disk; the diff follows them.
  const reviewFileWrites = useReviewFileWrites();
  const refreshedFileWritesRef = useRef(reviewFileWrites);
  useFocusEffect(() => {
    if (refreshedFileWritesRef.current === reviewFileWrites) return;
    refreshedFileWritesRef.current = reviewFileWrites;
    void refreshSelectedSection();
  });
  const reviewPullRequest = useReviewPullRequest({
    environmentId,
    threadId,
    cwd: selectedThreadCwd,
  });
  const [quotedToastCount, setQuotedToastCount] = useState(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- auto-dismisses the quote confirmation toast after a short delay
  useEffect(() => {
    if (quotedToastCount === 0) return;
    const timer = setTimeout(() => setQuotedToastCount(0), 2200);
    return () => clearTimeout(timer);
  }, [quotedToastCount]);
  const commentSelection = useReviewCommentSelectionController({
    environmentId,
    threadId,
    selectedSection,
    nativeReviewDiffData,
    onQuoted: () => setQuotedToastCount((count) => count + 1),
  });
  const selectionBottomInset =
    commentSelection.selectionAction === null
      ? 0
      : commentSelection.selectionAction.onQuote || commentSelection.selectionAction.onOpenComment
        ? 128
        : 80;
  const effectiveBottomContentInset = bottomContentInset + selectionBottomInset;
  const reviewContentKey = selectedSection
    ? `${selectedSection.id}:${selectedRepository?.key ?? ""}`
    : null;
  const nativeBridge = useNativeReviewDiffBridge({
    threadKey: reviewCache.threadKey,
    sectionId: reviewContentKey,
    diff: selectedSection?.diff,
    data: nativeReviewDiffData,
    collapsedFileIds,
    viewedFileIds,
    selectedRowIds: commentSelection.selectedRowIds,
    canHighlight: parsedDiff.kind === "files",
  });
  const showcaseReviewKey =
    SHOWCASE_ENABLED && parsedDiff.kind === "files" && selectedSection
      ? `${reviewCache.threadKey}:${selectedSection.id}:${nativeBridge.tokensResetKey}:${nativeBridge.themeId}`
      : null;
  const handleNativeDebug = (event: NativeSyntheticEvent<Record<string, unknown>>) => {
    nativeBridge.onDebug(event);
    if (
      showcaseReviewKey === null ||
      showcasedReviewDrawRef.current === showcaseReviewKey ||
      !isNativeReviewDiffDrawEvent(event.nativeEvent)
    ) {
      return;
    }
    showcasedReviewDrawRef.current = showcaseReviewKey;
    reportShowcaseSceneRendered({ scene: "review", themeId: nativeBridge.themeId });
  };

  const handleSelectRepository = (key: string | null) => {
    commentSelection.clearSelection();
    setRepositorySelection(
      key === null || !selectedSection ? null : { sectionId: selectedSection.id, key },
    );
  };
  const handleSelectFile = async (fileId: string | null) => {
    loadVisibleFile(fileId, true);
    commentSelection.clearSelection();
    if (fileId !== null && collapsedFileIds.includes(fileId)) {
      toggleExpandedFile(fileId);
    }
    const nativeView = nativeReviewDiffViewRef.current;
    if (!nativeView) return;
    const result = await settlePromise(() =>
      fileId === null
        ? nativeView.scrollToTop(!reduceMotion)
        : nativeView.scrollToFile(fileId, !reduceMotion),
    );
    if (AsyncResult.isFailure(result)) {
      console.error("[review] Failed to navigate to diff file", squashAtomCommandFailure(result));
    }
  };
  const handleVisibleFileChange = (
    event: NativeSyntheticEvent<{ readonly fileId?: string | null }>,
  ) => {
    loadVisibleFile(event.nativeEvent.fileId ?? null);
    reviewFileNavigatorRef.current?.setVisibleFile(event.nativeEvent.fileId ?? null);
  };
  const renderInspector = () => (
    <ReviewFileNavigator
      ref={reviewFileNavigatorRef}
      files={nativeReviewDiffData.files}
      sectionId={selectedSection?.id ?? null}
      viewedFileIds={viewedFileIds}
      viewedCount={viewedCount}
      canDiscard={discardCwd !== null}
      editableFileIds={editableFileIds}
      onSelectFile={(fileId) => void handleSelectFile(fileId)}
      onToggleViewed={toggleViewedFile}
      onDiscard={handleDiscardFile}
      onEdit={handleEditFile}
    />
  );

  const handleNativeToggleFile = (event: NativeSyntheticEvent<{ readonly fileId?: string }>) => {
    const { fileId } = event.nativeEvent;
    if (fileId) {
      loadVisibleFile(fileId, true);
      toggleExpandedFile(fileId);
    }
  };

  const handleNativeToggleViewedFile = (
    event: NativeSyntheticEvent<{ readonly fileId?: string }>,
  ) => {
    const { fileId } = event.nativeEvent;
    if (fileId) {
      toggleViewedFile(fileId);
    }
  };

  const parsedDiffNotice =
    parsedDiff.kind === "files" || parsedDiff.kind === "raw" ? parsedDiff.notice : null;
  const hasCachedSelectedDiff = selectedSection?.diff != null;
  const hasAnyCachedDiff = reviewSections.some((section) => section.diff != null);
  const sectionMenu = buildReviewSectionMenu(reviewSections);
  const { showConnectionNotice, showSectionToolbar } = resolveReviewAvailability({
    hasEnvironmentPresentation: environment.isReady,
    isEnvironmentConnected: isEnvironmentReady,
    hasCachedSelectedDiff,
    hasAnyCachedDiff,
  });
  const handleRetryEnvironment = () => {
    void retryEnvironment(environmentId);
  };
  const handleReturnToThread = () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    selectDetail({
      name: "Thread",
      params: { environmentId: String(environmentId), threadId: String(threadId) },
    });
  };
  const androidHeaderSubtitle = [
    activeSection?.title,
    selectedRepository?.name ?? gitRepositoryName,
    headerDiffSummary.additions,
    headerDiffSummary.deletions,
    viewedProgress,
  ]
    .filter((part): part is string => Boolean(part))
    .join(" · ");

  const showChangedFilesPane =
    !showConnectionNotice &&
    selectedSection !== null &&
    parsedDiff.kind === "files" &&
    NativeReviewDiffView !== null;
  const showChangedFilesToggle = showChangedFilesPane;

  const allFilesHidden = reviewFiles.length === 0 && fileFilter.hiddenCount > 0;
  const listHeader = (() => {
    const children: ReactElement[] = [];

    if (reviewPullRequest !== null) {
      children.push(
        <ReviewPullRequestBar
          key="review-pull-request"
          environmentId={environmentId}
          threadId={threadId}
          pullRequest={reviewPullRequest}
        />,
      );
    }

    if (error) {
      children.push(
        <ContentBand key="review-error">
          <Text className="text-sm font-t3-bold text-foreground">
            <T>Review unavailable</T>
          </Text>
          <Text className="text-xs leading-normal text-foreground-muted">{error}</Text>
        </ContentBand>,
      );
    }

    if (parsedDiffNotice) {
      children.push(<ReviewNotice key="review-notice" notice={parsedDiffNotice} />);
    }

    if (selectedSection?.unlistedRepositories) {
      children.push(
        <ContentBand key="review-unlisted-repositories">
          <Text className="text-xs leading-normal text-foreground-muted">
            <T>
              This turn's changes in <Var>{selectedSection.unlistedRepositories.join(", ")}</Var>{" "}
              cannot be listed.
            </T>
          </Text>
        </ContentBand>,
      );
    }

    if (allFilesHidden) {
      children.push(
        <EmptyState
          key="review-tests-hidden"
          title={gt`Only test files changed`}
          detail={gt`Test files are hidden from this review.`}
          action={
            <Button label={gt`Show test files`} tone="contrast" onPress={fileFilter.showAll} />
          }
          variant="plain"
        />,
      );
    }

    if (children.length === 0) {
      return null;
    }

    return <>{children}</>;
  })();
  const headerSubtitle = [
    selectedRepository?.name ?? gitRepositoryName,
    headerDiffSummary.additions,
    headerDiffSummary.deletions,
    viewedProgress,
    pendingReviewCommentCount > 0
      ? gt`${plural(
          { count: pendingReviewCommentCount },
          {
            one: gtPart`${{ count: pendingReviewCommentCount }} comment`,
            other: gtPart`${{ count: pendingReviewCommentCount }} comments`,
          },
        )}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const headerTitleText = activeSection?.title ?? gt`Review changes`;

  return (
    <>
      {showChangedFilesPane ? (
        <Inspector
          revealKey={`${environmentId}:${threadId}`}
          content={{ active: "changes", panes: [{ key: "changes", render: renderInspector }] }}
        />
      ) : null}
      <ReviewHeader
        environmentId={environmentId}
        threadId={threadId}
        title={headerTitleText}
        subtitle={headerSubtitle}
        androidSubtitle={androidHeaderSubtitle}
        selectedThreadCwd={gitRepository === null ? gitCwd : null}
        gitChoices={gitChoices}
        onSelectGitRepository={(path) => {
          commentSelection.clearSelection();
          setGitRepositoryPath(path);
          if (!activeSection || activeSection.kind === "turn") selectSection("git:working-tree");
        }}
        sectionMenu={sectionMenu}
        selectedSection={activeSection}
        showSectionToolbar={showSectionToolbar}
        showChangedFilesToggle={showChangedFilesToggle}
        selectedRepositoryKey={selectedRepository?.key ?? null}
        onSelectRepository={handleSelectRepository}
        fileFilter={fileFilter}
        onRefresh={handlePullToRefresh}
        onSelectSection={selectSection}
        onReturnToThread={handleReturnToThread}
        editHistory={
          editTarget === null
            ? null
            : {
                ...editHistory,
                onStep: (direction) => void fileEdits.step(direction),
              }
        }
      />

      <ScreenContent>
        <View className="flex-1 bg-sheet">
          {showConnectionNotice ? (
            <View className="flex-1" style={{ paddingTop: topContentInset }}>
              <EnvironmentConnectionNotice
                environmentLabel={
                  environment.presentation?.entry.target.label ??
                  gt({ context: "fallback name for a server" })`Environment`
                }
                connection={
                  environment.presentation?.connection ?? {
                    phase: "available",
                    error: null,
                    traceId: null,
                  }
                }
                resource="review"
                onRetry={handleRetryEnvironment}
              />
            </View>
          ) : selectedSection &&
            parsedDiff.kind === "files" &&
            NativeReviewDiffView &&
            !allFilesHidden ? (
            <View
              className="flex-1"
              style={{
                backgroundColor: nativeBridge.theme.background,
              }}
            >
              <View
                className="min-w-0 flex-1"
                style={listHeader ? { paddingTop: topContentInset } : undefined}
              >
                {listHeader}
                <View className="min-w-0 flex-1" collapsable={false}>
                  {/* oxlint-disable-next-line react/static-components -- The resolver returns a cached native component with stable identity. */}
                  <NativeReviewDiffView
                    collapsable={false}
                    testID="review-native-diff-view"
                    loadingFallback={
                      <View style={contentStatusContainerStyle}>
                        <ContentStatus loading detail={gt`Loading diff…`} />
                      </View>
                    }
                    refreshing={
                      isPullRefreshing || isSelectedSectionPending || areFilePatchesPending
                    }
                    onPullToRefresh={() => void handlePullToRefresh()}
                    style={StyleSheet.absoluteFill}
                    appearanceScheme={selectedTheme}
                    collapsedFileIdsJson={nativeBridge.collapsedFileIdsJson}
                    collapsedCommentIdsJson={nativeBridge.collapsedCommentIdsJson}
                    contentResetKey={`${reviewCache.threadKey}:${reviewContentKey}`}
                    initialFileId={initialFileId ?? ""}
                    contentWidth={NATIVE_REVIEW_DIFF_CONTENT_WIDTH}
                    contentInsetTop={listHeader ? 0 : topContentInset}
                    contentInsetBottom={effectiveBottomContentInset}
                    nativeViewRef={nativeReviewDiffViewRef}
                    rowHeight={nativeReviewDiffStyle.rowHeight}
                    rowsJson={nativeBridge.rowsJson}
                    selectedRowIdsJson={nativeBridge.selectedRowIdsJson}
                    styleJson={nativeBridge.styleJson}
                    themeJson={nativeBridge.themeJson}
                    tokensPatchJson={nativeBridge.tokensPatchJson}
                    tokensResetKey={nativeBridge.tokensResetKey}
                    viewedFileIdsJson={nativeBridge.viewedFileIdsJson}
                    onDebug={handleNativeDebug}
                    onPressLine={commentSelection.onPressLine}
                    onVisibleFileChange={handleVisibleFileChange}
                    onToggleComment={nativeBridge.onToggleComment}
                    onToggleFile={handleNativeToggleFile}
                    onToggleViewedFile={handleNativeToggleViewedFile}
                  />
                </View>
              </View>
            </View>
          ) : (
            <ScrollView
              key={fallbackScrollViewKey}
              contentContainerStyle={
                parsedDiff.kind === "empty" || !selectedSection
                  ? contentStatusContainerStyle
                  : undefined
              }
              contentInsetAdjustmentBehavior="never"
              contentInset={{ top: topContentInset, bottom: effectiveBottomContentInset }}
              contentOffset={{ x: 0, y: -topContentInset }}
              automaticallyAdjustsScrollIndicatorInsets={false}
              scrollIndicatorInsets={{ top: topContentInset, bottom: effectiveBottomContentInset }}
              showsVerticalScrollIndicator={false}
              className="flex-1"
              refreshControl={
                // Fallback and empty states need refresh controls; only Android has an explicit refresh menu.
                // While "Loading diff…" shows, a second spinner above it would push it down.
                <RefreshControl
                  refreshing={isPullRefreshing || (isRefreshing && !isFallbackLoadingStatus)}
                  onRefresh={() => void handlePullToRefresh()}
                />
              }
            >
              {listHeader}
              {!selectedSection ? (
                error ? null : (
                  <ContentStatus
                    title={gt`No review diffs`}
                    detail={gt`This thread has no ready turn diffs and the worktree diff is empty.`}
                  />
                )
              ) : error && selectedSection.diff === null ? null : isFallbackLoadingStatus ? (
                <ContentStatus loading detail={gt`Loading diff…`} />
              ) : parsedDiff.kind === "empty" ? (
                <ContentStatus
                  title={gt`No changes`}
                  detail={selectedSection.subtitle ?? gt`This diff is empty.`}
                />
              ) : parsedDiff.kind === "raw" ? (
                <ContentBand spacing="roomy">
                  <Text className="text-xs leading-normal text-foreground-muted">
                    {parsedDiff.reason}
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} bounces={false}>
                    <Text selectable className="font-mono text-xs leading-relaxed text-foreground">
                      {parsedDiff.text}
                    </Text>
                  </ScrollView>
                </ContentBand>
              ) : parsedDiff.kind === "files" && !allFilesHidden ? (
                <ContentBand spacing="roomy">
                  <Text className="text-xs leading-normal text-foreground-muted">
                    <T>Native diff view unavailable. Showing the raw patch.</T>
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} bounces={false}>
                    <Text selectable className="font-mono text-xs leading-relaxed text-foreground">
                      {selectedSection?.diff ?? ""}
                    </Text>
                  </ScrollView>
                </ContentBand>
              ) : null}
            </ScrollView>
          )}
          <ReviewSelectionActionBar
            bottomInset={insets.bottom}
            action={commentSelection.selectionAction}
            onClear={commentSelection.clearSelection}
          />
          {quotedToastCount > 0 ? (
            <View
              pointerEvents="none"
              className="absolute inset-x-6 z-50"
              style={{ bottom: insets.bottom + 12 }}
            >
              <Toast message={gt`Quoted in draft`} singleLine />
            </View>
          ) : null}
        </View>
      </ScreenContent>
    </>
  );
}
