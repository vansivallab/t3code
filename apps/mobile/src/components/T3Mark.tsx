import type { ColorValue } from "react-native";
import Svg, { Path } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);

export function T3Mark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  return (
    <Svg
      accessibilityLabel="T3"
      height={props.height}
      width={(props.height * 74) / 78}
      viewBox="0 0 74 78"
    >
      <ThemedPath
        d="M0 0H54V7H7V13H0ZM20.5 36H27.5V58H20.5Z"
        fillOpacity={0.32}
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
      <ThemedPath
        d="M10 10H64V17H17V23H10ZM30.5 36H37.5V68H30.5Z"
        fillOpacity={0.62}
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
      <ThemedPath
        d="M20 20H74V33H53.5V78H40.5V33H20Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
    </Svg>
  );
}
