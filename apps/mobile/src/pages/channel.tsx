// One channel: its conversation and the box to write in, or what it is about and a way to join.
import { keyboardFrame, List, localeSettings, safeArea, signal, Text, View } from "nsh";
import { Button as BaseButton, Input } from "nsh/base";
import type { Channel as ChannelData } from "../api";
import {
  channelById,
  discard,
  followChannel,
  joinChannel,
  loadOlder,
  MAX_LENGTH,
  type Row,
  retry,
  rowsOf,
  send,
  threadOf,
} from "../chat";
import { currentUser } from "../session";
import { dayLabel, timeOf } from "../time";
import { Button, IconButton } from "../ui/button";
import { Page } from "../ui/page";

const members = (count: number) => (count === 0 ? "No members yet" : count === 1 ? "1 member" : `${count} members`);

function JoinGate(props: { channel: ChannelData }) {
  const busy = signal(false);
  const failure = signal<string | null>(null);
  const join = async () => {
    busy.set(true);
    failure.set(null);
    try {
      await joinChannel(props.channel.id);
    } catch (error) {
      failure.set(error instanceof Error ? error.message : "Could not join. Try again.");
    } finally {
      busy.set(false);
    }
  };
  return (
    <View class="flex-1 justify-center gap-6 px-6">
      <View class="gap-2">
        <Text role="header" class="text-2xl font-bold text-foreground">{`#${props.channel.name}`}</Text>
        <If when={props.channel.description}>
          <Text class="text-base text-foreground">{props.channel.description}</Text>
        </If>
        <Text class="text-sm text-muted-foreground">{members(props.channel.memberCount)}</Text>
      </View>
      <View class="gap-3">
        <Text class="text-base text-muted-foreground">Join to read the conversation and write in it.</Text>
        <If when={failure()}>
          <Text role="alert" class="text-sm text-destructive">
            {failure()}
          </Text>
        </If>
        <Button onPress={join} busy={busy()}>{`Join #${props.channel.name}`}</Button>
      </View>
    </View>
  );
}

function Bubble(props: { row: Exclude<Row, { kind: "day" }>; channelId: number }) {
  const hourCycle = () => localeSettings().hourCycle;
  return (
    <>
      {props.row.kind === "message" ? (
        <View
          class={`px-4 ${props.row.first ? "pt-3" : "pt-1"} ${props.row.mine ? "items-end" : "items-start"}`}
          accessibilityLabel={`${props.row.mine ? "You" : props.row.message.author.name}, ${timeOf(props.row.message.createdAt, hourCycle())}: ${props.row.message.text}`}
        >
          <If when={props.row.first}>
            <View class="mb-1 flex-row items-baseline gap-2 px-1">
              <If when={!props.row.mine}>
                <Text class="text-sm font-semibold text-foreground">{props.row.message.author.name}</Text>
              </If>
              <Text class="text-xs text-muted-foreground">{timeOf(props.row.message.createdAt, hourCycle())}</Text>
            </View>
          </If>
          <View selectable class={`max-w-[85%] rounded-2xl px-3 py-2 ${props.row.mine ? "bg-mine" : "bg-muted"}`}>
            <Text class={`text-base ${props.row.mine ? "text-mine-foreground" : "text-foreground"}`}>
              {props.row.message.text}
            </Text>
          </View>
        </View>
      ) : (
        <View class="items-end gap-1 px-4 pt-1">
          <View class={`max-w-[85%] rounded-2xl bg-mine px-3 py-2 ${props.row.pending.failed ? "" : "opacity-60"}`}>
            <Text class="text-base text-mine-foreground">{props.row.pending.text}</Text>
          </View>
          <If
            when={props.row.pending.failed}
            else={<Text class="px-1 text-xs text-muted-foreground">Sending</Text>}
          >
            <View class="flex-row items-center gap-1">
              <Text class="text-sm text-destructive">Not sent.</Text>
              <BaseButton
                onPress={() => props.row.kind === "pending" && retry(props.channelId, props.row.pending.key)}
                class="min-h-11 justify-center px-2 active:bg-muted rounded-(--radius)"
              >
                <Text class="text-sm font-semibold text-foreground underline">Retry</Text>
              </BaseButton>
              <BaseButton
                onPress={() => props.row.kind === "pending" && discard(props.channelId, props.row.pending.key)}
                class="min-h-11 justify-center px-2 active:bg-muted rounded-(--radius)"
              >
                <Text class="text-sm text-muted-foreground underline">Delete</Text>
              </BaseButton>
            </View>
          </If>
        </View>
      )}
    </>
  );
}

/** A recycled list cell: everything is read through `props`, so it follows the row it is given. */
function ConversationRow(props: { row: Row; channelId: number }) {
  return (
    <>
      {props.row.kind === "day" ? (
        <Text role="header" class="px-4 pb-1 pt-5 text-center text-xs font-medium text-muted-foreground">
          {dayLabel(props.row.iso)}
        </Text>
      ) : (
        <Bubble row={props.row} channelId={props.channelId} />
      )}
    </>
  );
}

function Composer(props: { channel: ChannelData }) {
  const draft = signal("");
  const submit = () => {
    if (!draft().trim()) return;
    send(props.channel.id, draft());
    draft.set("");
  };
  return (
    <View
      class="flex-row items-end gap-2 border-t border-border bg-background px-3 pt-2"
      style={{ paddingBottom: Math.max(safeArea().bottom, keyboardFrame().height) + 8 }}
    >
      <Input
        value={draft()}
        onChange={({ value }) => draft.set(value)}
        placeholder={`Message #${props.channel.name}`}
        multiline
        maxLength={MAX_LENGTH}
        accessibilityLabel={`Message #${props.channel.name}`}
        class="max-h-36 min-h-12 flex-1 rounded-3xl border border-input bg-background px-4 py-3 text-base text-foreground caret-foreground placeholder:text-muted-foreground focus:border-ring"
      />
      <IconButton
        icon="send"
        label="Send"
        onPress={submit}
        disabled={!draft().trim()}
        tint="tint-primary-foreground"
        class="bg-primary active:opacity-90"
      />
    </View>
  );
}

function Conversation(props: { channel: ChannelData }) {
  const id = props.channel.id;
  followChannel(id);
  const thread = () => threadOf(id);
  const rows = () => rowsOf(thread().messages, thread().pending, currentUser()?.id ?? null);
  return (
    <View class="flex-1">
      <If
        when={thread().loaded}
        else={
          <Text class="flex-1 px-4 py-16 text-center text-base text-muted-foreground">
            {thread().error ?? "Loading messages"}
          </Text>
        }
      >
        <List
          each={rows()}
          keyExtractor={(row) => row.key}
          estimatedItemSize={56}
          initialScrollAtEnd
          alignment="bottom"
          maintainVisibleContentPosition={{ autoscrollToBottomThreshold: 120, animated: true }}
          onLoadMoreAtStart={() => void loadOlder(id)}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          testID="conversation"
          header={
            <Text class="px-4 pb-2 pt-6 text-center text-sm text-muted-foreground">
              {thread().loadingOlder
                ? "Loading earlier messages"
                : thread().complete
                  ? thread().messages.length
                    ? `This is the start of #${props.channel.name}.`
                    : `No messages in #${props.channel.name} yet. Say hello.`
                  : ""}
            </Text>
          }
          footer={<View class="h-3" />}
          class="flex-1"
        >
          {(row) => <ConversationRow row={row()} channelId={id} />}
        </List>
      </If>
      <If when={thread().loaded && thread().error}>
        <Text role="alert" class="border-t border-border px-4 py-2 text-sm text-destructive">
          {thread().error}
        </Text>
      </If>
      <Composer channel={props.channel} />
    </View>
  );
}

export function Channel(props: { id: number }) {
  const channel = () => channelById(props.id);
  return (
    <Page title={`#${channel()?.name ?? ""}`} fixed>
      <If when={channel()} else={<Text class="px-4 py-16 text-center text-base text-muted-foreground">This channel is gone.</Text>}>
        {(now) => (
          <If when={now().isMember} else={<JoinGate channel={now()} />}>
            <Conversation channel={now()} />
          </If>
        )}
      </If>
    </Page>
  );
}
