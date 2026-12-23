// A text field with a visible label, which names it too, and the message under it.
import { Text, View } from "nsh";
import { Input } from "nsh/base";

type InputProps = Parameters<typeof Input>[0];

export function Field(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  help?: string;
  error?: string | null;
  masked?: boolean;
  keyboardType?: InputProps["keyboardType"];
  autoCapitalize?: InputProps["autoCapitalize"];
  autoComplete?: InputProps["autoComplete"];
  returnKeyType?: InputProps["returnKeyType"];
  onSubmit?: () => void;
}) {
  const message = () => props.error ?? props.help;
  return (
    <View class="gap-1.5">
      <Text class="text-sm font-medium text-foreground">{props.label}</Text>
      <Input
        value={props.value}
        onChange={({ value }) => props.onChange(value)}
        onSubmit={() => props.onSubmit?.()}
        placeholder={props.placeholder}
        masked={props.masked}
        keyboardType={props.keyboardType}
        autoCapitalize={props.autoCapitalize ?? "none"}
        autoCorrect={false}
        autoComplete={props.autoComplete}
        returnKeyType={props.returnKeyType}
        accessibilityLabel={props.label}
        accessibilityState={{ invalid: !!props.error }}
        class={`min-h-12 rounded-(--radius) border bg-background px-3 py-3 text-base text-foreground caret-foreground placeholder:text-muted-foreground ${
          props.error ? "border-destructive" : "border-input focus:border-ring"
        }`}
      />
      <If when={message()}>
        <Text class={`text-sm ${props.error ? "text-destructive" : "text-muted-foreground"}`}>{message()}</Text>
      </If>
    </View>
  );
}
