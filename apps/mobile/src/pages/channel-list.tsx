// Every channel on the server, the ones the user is in marked.
import { effect, lifecycle, List, Text, View } from "nsh";
import { allChannels, channelsProblem, channelsRefreshing, loadChannels } from "../chat";
import { nav } from "../nav";
import { Button, IconButton, Row } from "../ui/button";
import { Page } from "../ui/page";

function Problem(props: { message: string }) {
  return (
    <View class="items-center gap-4 px-8 py-16">
      <Text role="alert" class="text-center text-base text-foreground">
        {props.message}
      </Text>
      <Button variant="secondary" onPress={() => void loadChannels()} busy={channelsRefreshing()}>
        Try again
      </Button>
    </View>
  );
}

export function ChannelList() {
  // Again each time the app comes back to the front: someone may have made or joined one.
  effect(() => {
    if (lifecycle() === "active") void loadChannels();
  });
  return (
    <Page
      title="Channels"
      fixed
      action={<IconButton icon="account" label="Account" onPress={() => nav.push({ name: "account" })} />}
    >
      <If when={allChannels() !== null || channelsProblem()} else={<Text class="px-4 py-16 text-center text-base text-muted-foreground">Loading channels</Text>}>
        <If when={allChannels() === null && channelsProblem()}>
          <Problem message={channelsProblem()!} />
        </If>
        <If when={allChannels() !== null}>
          <List
            each={allChannels() ?? []}
            keyExtractor={(channel) => String(channel.id)}
            estimatedItemSize={72}
            refreshing={channelsRefreshing()}
            onRefresh={() => void loadChannels()}
            empty={<Text class="px-8 py-16 text-center text-base text-muted-foreground">No channels on this server yet.</Text>}
            separator={<View class="ml-4 h-px bg-border" />}
            class="flex-1"
          >
            {(channel) => (
              <Row onPress={() => nav.push({ name: "channel", id: channel().id })} label={`#${channel().name}`}>
                <View class="flex-1">
                  <Text class="truncate text-base font-semibold text-foreground">{`#${channel().name}`}</Text>
                  <If when={channel().description}>
                    <Text class="line-clamp-2 text-sm text-muted-foreground">{channel().description}</Text>
                  </If>
                </View>
                <If when={channel().isMember}>
                  <Text class="text-sm font-medium text-leaf">Joined</Text>
                </If>
              </Row>
            )}
          </List>
        </If>
      </If>
    </Page>
  );
}
