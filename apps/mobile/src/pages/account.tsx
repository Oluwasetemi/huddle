// Who is signed in, to which server, and the way out.
import { Text, View } from "nsh";
import { currentServer, currentUser, signOut } from "../session";
import { Button } from "../ui/button";
import { Page } from "../ui/page";

function Detail(props: { label: string; value: string }) {
  return (
    <View selectable class="gap-0.5">
      <Text class="text-sm text-muted-foreground">{props.label}</Text>
      <Text class="text-base text-foreground">
        {props.value}
      </Text>
    </View>
  );
}

export function Account() {
  return (
    <Page title="Account" footer={<Button variant="secondary" onPress={() => signOut()}>Sign out</Button>}>
      <View class="gap-5">
        <Detail label="Name" value={currentUser()?.name ?? ""} />
        <Detail label="Email" value={currentUser()?.email ?? ""} />
        <Detail label="Server" value={currentServer()} />
      </View>
      <Text class="text-sm text-muted-foreground">To use another server, sign out and change it on the sign-in screen.</Text>
    </Page>
  );
}
