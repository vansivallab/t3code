import { View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";

/** A thread label's role chip, such as `PM`, shown before a thread's title. */
export function ThreadLabelBadge(props: { readonly badge: string; readonly className?: string }) {
  return (
    <View
      className={cn("shrink-0 rounded border border-foreground/15 px-1 py-px", props.className)}
    >
      <Text className="text-2xs font-t3-medium text-foreground-muted" numberOfLines={1}>
        {props.badge}
      </Text>
    </View>
  );
}
