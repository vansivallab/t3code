import type { SVGProps } from "react";

export function T3Mark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 74 78" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
      <path d="M0 0H54V7H7V13H0ZM20.5 36H27.5V58H20.5Z" fillOpacity={0.32} />
      <path d="M10 10H64V17H17V23H10ZM30.5 36H37.5V68H30.5Z" fillOpacity={0.62} />
      <path d="M20 20H74V33H53.5V78H40.5V33H20Z" />
    </svg>
  );
}
