// One icon family (Lucide, ISC license), drawn in the color of a theme token.
import { Image } from "nsh";

const PATHS = {
  send: '<path d="M14.54 21.69a.5.5 0 0 0 .94-.03l6.5-19a.5.5 0 0 0-.64-.63l-19 6.5a.5.5 0 0 0-.02.93l7.93 3.18a2 2 0 0 1 1.11 1.11z"/><path d="m21.85 2.15-10.94 10.93"/>',
  account: '<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>',
  next: '<path d="m9 18 6-6-6-6"/>',
  previous: '<path d="m15 18-6-6 6-6"/>',
  retry: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
} as const;

export type IconName = keyof typeof PATHS;

const uri = (name: IconName) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>`,
  )}`;

/** `class` gives the color: `tint-primary`. The control around it carries the name for screen readers. */
export function Icon(props: { name: IconName; class?: string }) {
  return <Image src={uri(props.name)} class={`size-5 ${props.class ?? "tint-foreground"}`} />;
}
