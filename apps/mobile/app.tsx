// The app shell: sign-in until there is a session, then the navigation stack. No page logic.
import { mount, View } from "nsh";
import { NavStack } from "nsh/base";
import { Window } from "nsh/desktop";
import { nav } from "./src/nav";
import { Account } from "./src/pages/account";
import { Channel } from "./src/pages/channel";
import { ChannelList } from "./src/pages/channel-list";
import { SignIn } from "./src/pages/sign-in";
import { currentUser, onSignOut, refreshUser } from "./src/session";

// The next session starts on the channel list, not on a page of the last one.
onSignOut(() => nav.setRoutes([{ name: "channels" }]));
void refreshUser();

function App() {
  return (
    <View class="flex-1 bg-background">
      <If when={currentUser() !== null} else={<SignIn />}>
        <NavStack state={nav} class="flex-1">
          {(route) => {
            switch (route.name) {
              case "channels":
                return <ChannelList />;
              case "channel":
                return <Channel id={route.id} />;
              case "account":
                return <Account />;
            }
          }}
        </NavStack>
      </If>
    </View>
  );
}

mount(() => <Window id="main">{App}</Window>);
