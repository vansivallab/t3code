import { themeColorWithAlpha } from "@t3tools/shared/mobileTheme";
import { Text, View } from "nitro-ui-renderer";

import { useTheme } from "../../ui/theme.ts";

const BADGE_LAYOUT = {
  flexShrink: 0,
  borderWidth: 1,
  paddingLeft: 4,
  paddingRight: 4,
  paddingTop: 1,
  paddingBottom: 1,
} as const;

/** A thread label's role chip, such as `PM`, shown before a thread's title. */
export function ThreadLabelBadge(props: { readonly badge: string; readonly color?: string }) {
  const theme = useTheme();
  const color = props.color ?? theme.muted;
  return (
    <View
      layout={BADGE_LAYOUT}
      style={{ borderColor: themeColorWithAlpha(color, 0.35), cornerRadius: 4 }}
    >
      <Text fontSize={11} fontWeight="medium" color={color} numberOfLines={1}>
        {props.badge}
      </Text>
    </View>
  );
}
