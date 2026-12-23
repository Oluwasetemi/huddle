// A page: its title and one action in the header, its content, and what sits under the thumb.
import { type JSX, Scroll, Text, View } from "nsh";
import { NavPage } from "nsh/base";
import { nav } from "../nav";
import { IconButton } from "./button";

export function Page(props: {
  title: string;
  action?: JSX.Element;
  footer?: JSX.Element;
  /** The page scrolls itself: it holds a list. */
  fixed?: boolean;
  children?: JSX.Element;
}) {
  return (
    <NavPage
      title={props.title}
      headerClass="bg-background text-foreground tint-foreground"
      headerRight={props.action}
      header={
        // Desktops and the web only; phones show the system's header.
        <View class="h-14 flex-row items-center gap-1 border-b border-border px-2">
          <If when={nav.routes().length > 1}>
            <IconButton icon="previous" label="Back" onPress={() => nav.pop()} />
          </If>
          <Text class="flex-1 px-2 text-lg font-semibold text-foreground">{props.title}</Text>
        </View>
      }
      class="flex-1 bg-background"
    >
      {props.fixed ? (
        <View class="flex-1">{props.children}</View>
      ) : (
        <Scroll class="flex-1" keyboardShouldPersistTaps="handled">
          <View class="gap-8 px-4 pb-8 pt-4">{props.children}</View>
        </Scroll>
      )}
      <If when={props.footer}>
        <View class="border-t border-border bg-background px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+12px)]">
          {props.footer}
        </View>
      </If>
    </NavPage>
  );
}
