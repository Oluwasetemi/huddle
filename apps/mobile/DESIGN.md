# Huddle Mobile: design

**Who and what.** People on a small remote team, checking in between other things: read what the channel said since
last time, answer in a line, put the phone away. The app has one job: make a channel's conversation easy to catch up
on and easy to answer.

## Foundations

Tokens live in `theme.json`; screens use them by name and never write a color. The palette comes from Huddle's mascot
(`assets/icon.png`): the lemon, its leaf, the ink of its face.

| Token | Light | Use |
|---|---|---|
| `primary`, `mine` | `#f9d45c`, the mascot's lemon | The one main action of a screen, and the user's own messages |
| `leaf` / `ring` | `#5b7f45`, the leaf | "Joined", and focus |
| `foreground` / `muted-foreground` | `#1e1b12` / `#6b6450` | Text |
| `background`, `muted`, `border` | `#fffdf6`, `#f5efdc`, `#ece5cf` | The page, other people's messages, hairlines |

Dark mode follows the desktop app's Groknight (`#141414`, `#e1e1e1`). Lemon stays the main action. The user's own
messages become a dark lemon (`#3a3220`) so a screen of them does not glare.

- **Type:** the phone's own font, which follows the user's text size. `text-4xl` bold for the name on the sign-in
  screen only, `text-base` for messages and content, `text-sm` for names and secondary text, `text-xs` for times.
- **Space:** a 16pt inset on lists and conversations, 24pt on the sign-in screen. Channels are separated by hairlines,
  not cards.
- **Shape:** 12pt controls, fully round bubbles and composer.
- **Targets:** at least 44pt. The main action sits at the bottom, under the thumb.

## The one bold thing: whose words are whose

The user's own messages sit on lemon, on the right. Everyone else's are on paper, on the left, under their name.
Messages from one person within 5 minutes share that name, and a divider names the day where it changes ("Today",
"Yesterday", "Tuesday", "Dec 14"). Catching up is reading down the left side.

## Wording

Sentence case, and one word for each thing: "Sign in", "Create account", "Join #random", "Send", "Sign out". Errors say
what to do: "Use at least 8 characters.", "Can't reach http://… Check the server address and your connection." The
API's own messages ("Invalid email or password") are shown as they are.

## Motion

| Change | Motion |
|---|---|
| A button is pressed | Scales to 0.97, 150ms; none with reduced motion |
| A row is pressed | Its background deepens; rows do not scale |
| A page opens or closes | The platform's own transition and back gesture |
| A message arrives while at the bottom | The conversation follows it, animated |
| A message arrives while scrolled up | Nothing moves: the reader keeps their place |
| A message is sent | It shows at once, faded, saying "Sending", then turns solid |
