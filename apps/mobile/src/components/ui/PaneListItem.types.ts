import type { ReactNode } from "react";
import type { PressableProps } from "react-native";

/** The press props a long-press `Menu` installs on its trigger pass through. */
export interface PaneListItemProps extends Pick<
  PressableProps,
  "onTouchStart" | "onLongPress" | "android_disableSound"
> {
  readonly selected: boolean;
  readonly onPress: () => void;
  readonly children: ReactNode;
}
