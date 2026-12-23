// Signing in, or making an account, on the server the app talks to.
import { Image, Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import mascot from "../../assets/icon.png";
import { createAccount, currentServer, signIn, signOutNotice } from "../session";
import { Button } from "../ui/button";
import { Field } from "../ui/field";

type Mode = "sign-in" | "create";

function ModeTab(props: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <BaseButton
      onPress={() => props.onPress()}
      role="tab"
      accessibilityState={{ selected: props.selected }}
      class={`min-h-11 flex-1 items-center justify-center rounded-[10px] focus-visible:ring-2 focus-visible:ring-ring ${
        props.selected ? "bg-background" : "active:bg-border"
      }`}
    >
      <Text class={`text-base ${props.selected ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
        {props.label}
      </Text>
    </BaseButton>
  );
}

export function SignIn() {
  const mode = signal<Mode>("sign-in");
  const name = signal("");
  const email = signal("");
  const password = signal("");
  const server = signal(currentServer());
  const editingServer = signal(false);
  const tried = signal(false);
  const busy = signal(false);
  const failure = signal<string | null>(null);

  const creating = () => mode() === "create";
  const nameError = () => (tried() && creating() && !name().trim() ? "Add your name." : null);
  const emailError = () => (tried() && !/^\S+@\S+\.\S+$/.test(email().trim()) ? "Enter an email, like ada@example.com." : null);
  const passwordError = () => {
    if (!tried()) return null;
    if (!password()) return "Enter your password.";
    return creating() && password().length < 8 ? "Use at least 8 characters." : null;
  };

  const submit = async () => {
    tried.set(true);
    failure.set(null);
    if (nameError() || emailError() || passwordError() || busy()) return;
    busy.set(true);
    try {
      if (creating()) await createAccount(server(), name(), email(), password());
      else await signIn(server(), email(), password());
    } catch (error) {
      failure.set(error instanceof Error ? error.message : "That did not work. Try again.");
      busy.set(false);
    }
  };

  const switchTo = (next: Mode) => {
    mode.set(next);
    tried.set(false);
    failure.set(null);
  };

  return (
    <Scroll class="flex-1 bg-background" keyboardShouldPersistTaps="handled">
      <View class="gap-8 px-6 pb-[calc(env(safe-area-inset-bottom)+24px)] pt-[calc(env(safe-area-inset-top)+40px)]">
        <View class="gap-3">
          <Image src={mascot} accessibilityElementsHidden class="size-20 rounded-3xl" />
          <Text role="header" class="text-4xl font-bold text-foreground">
            Huddle
          </Text>
          <Text class="text-base text-muted-foreground">Talk with your team, one channel at a time.</Text>
        </View>

        <If when={signOutNotice()}>
          <Text role="alert" class="text-base text-foreground">
            {signOutNotice()}
          </Text>
        </If>

        <View role="tablist" class="flex-row gap-1 rounded-(--radius) bg-muted p-1">
          <ModeTab label="Sign in" selected={!creating()} onPress={() => switchTo("sign-in")} />
          <ModeTab label="Create account" selected={creating()} onPress={() => switchTo("create")} />
        </View>

        <View class="gap-4">
          <If when={creating()}>
            <Field
              label="Name"
              value={name()}
              onChange={name.set}
              error={nameError()}
              autoCapitalize="words"
              autoComplete="name"
              returnKeyType="next"
            />
          </If>
          <Field
            label="Email"
            value={email()}
            onChange={email.set}
            error={emailError()}
            keyboardType="email-address"
            autoComplete="email"
            returnKeyType="next"
          />
          <Field
            label="Password"
            value={password()}
            onChange={password.set}
            error={passwordError()}
            help={creating() ? "At least 8 characters." : undefined}
            masked
            autoComplete={creating() ? "new-password" : "current-password"}
            returnKeyType="go"
            onSubmit={submit}
          />
        </View>

        <View class="gap-3">
          <If when={failure()}>
            <Text role="alert" class="text-sm text-destructive">
              {failure()}
            </Text>
          </If>
          <Button onPress={submit} busy={busy()}>
            {creating() ? "Create account" : "Sign in"}
          </Button>
        </View>

        <View class="gap-3 border-t border-border pt-6">
          <If
            when={editingServer()}
            else={
              <View class="flex-row items-center gap-3">
                <View class="flex-1">
                  <Text class="text-sm font-medium text-foreground">Server</Text>
                  <Text class="truncate text-sm text-muted-foreground">{server()}</Text>
                </View>
                <BaseButton
                  onPress={() => editingServer.set(true)}
                  accessibilityLabel="Change server"
                  class="min-h-11 justify-center rounded-(--radius) px-3 active:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Text class="text-base font-medium text-foreground underline">Change</Text>
                </BaseButton>
              </View>
            }
          >
            <Field
              label="Server address"
              value={server()}
              onChange={server.set}
              help="Where the Huddle API runs, like https://huddle.example.com."
              keyboardType="url"
              returnKeyType="done"
            />
          </If>
        </View>
      </View>
    </Scroll>
  );
}
