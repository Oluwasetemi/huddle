// What can be pressed: a button, an icon alone, and a row that opens something.
import { type JSX, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { Icon, type IconName } from "./icon";

const PRESS = "transition duration-150 active:scale-[0.97] motion-reduce:active:scale-100";

const VARIANTS = {
  primary: { box: "bg-primary active:opacity-90", text: "text-primary-foreground" },
  secondary: { box: "bg-secondary active:opacity-80", text: "text-secondary-foreground" },
  quiet: { box: "active:bg-muted", text: "text-foreground" },
} as const;

export function Button(props: {
  children: string;
  onPress: () => void;
  variant?: keyof typeof VARIANTS;
  busy?: boolean;
  disabled?: boolean;
}) {
  const look = () => VARIANTS[props.variant ?? "primary"];
  return (
    <BaseButton
      onPress={() => props.onPress()}
      busy={props.busy}
      disabled={props.disabled || props.busy}
      class={`min-h-12 flex-row items-center justify-center rounded-(--radius) px-4 py-3 disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-ring ${PRESS} ${look().box}`}
    >
      <Text class={`text-base font-semibold ${look().text}`}>{props.children}</Text>
    </BaseButton>
  );
}

export function IconButton(props: {
  icon: IconName;
  label: string;
  onPress: () => void;
  tint?: string;
  class?: string;
  disabled?: boolean;
}) {
  return (
    <BaseButton
      onPress={() => props.onPress()}
      disabled={props.disabled}
      accessibilityLabel={props.label}
      class={`size-12 items-center justify-center rounded-full disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-ring ${PRESS} ${props.class ?? "active:bg-muted"}`}
    >
      <Icon name={props.icon} class={props.tint} />
    </BaseButton>
  );
}

/** A full-width row that opens something. Its content sits on the screen's inset. */
export function Row(props: { onPress: () => void; label?: string; children?: JSX.Element }) {
  return (
    <BaseButton
      onPress={() => props.onPress()}
      accessibilityLabel={props.label}
      class="min-h-16 flex-row items-center gap-3 px-4 py-3 active:bg-muted focus-visible:bg-muted"
    >
      <View class="flex-1 flex-row items-center gap-3">{props.children}</View>
      <Icon name="next" class="tint-muted-foreground" />
    </BaseButton>
  );
}
