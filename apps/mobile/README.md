# Huddle Mobile

The Huddle app for Android and iOS: sign in or make an account, see the channels, join one, and talk in it. It talks to
the API in `apps/api` exactly as [api-contract.md](../api/api-contract.md) describes: a Bearer JWT, and new messages by
polling `?after=<last id>` every 3 seconds while a channel is open and the app is in front.

Built with [Native Shell](https://nsh.dev) (NSH) from Longbridge. The screens are TSX. It has no `package.json` on
purpose, so pnpm leaves it alone.

## Set up

```sh
brew install longbridge/tap/nsh
rustup target add aarch64-linux-android x86_64-linux-android armv7-linux-androideabi
sdkmanager "ndk;29.0.14206865"   # with ANDROID_HOME set
```

## Work on it

Run these in `apps/mobile`, with the API running (`pnpm dev:api` at the repo root listens on 4444).

```sh
nsh check                                # types
nsh test                                 # the app's flows, against a fake API (about a second once built)
adb reverse tcp:4444 tcp:4444            # Android only: the emulator's 127.0.0.1:4444 is this computer's
nsh run --target android                 # on a running emulator or a phone on USB, with hot updates
nsh run --target ios                     # on the booted iOS simulator
```

The app starts pointed at `http://127.0.0.1:4444`. Change it on the sign-in screen under **Server**. The address is
kept on the phone.

## Plain HTTP and HTTPS

NSH's development host (`nsh run`) allows plain HTTP to loopback only, which is why Android uses `adb reverse` and not
`10.0.2.2`. A packaged app allows HTTPS only. Point it at the hosted API behind Caddy (`https://…`), not at a laptop.

## Package it

```sh
nsh package --target android             # .nsh/out/Huddle.apk, signed with this computer's debug key
nsh package --target ios-simulator       # .nsh/out/Huddle.app
nsh package --target ios --sign "Apple Development: …" --profile huddle.mobileprovision
```

A store release needs a permanent Android key (`--keystore`, `--key-alias`) and an Apple distribution identity. Neither
is set up yet. Raise `version` and `build` in `nsh.json` for each release.

## Where things are

| Path | What it is |
|---|---|
| `src/api.ts` | The API's types and requests, and its errors in words a person can act on. No state |
| `src/session.ts` | The server address and the signed-in user, kept in Storage; a 401 signs out |
| `src/chat.ts` | Channels, joining, messages, polling, sending (shown at once, with a retry), and the rows of a conversation |
| `src/time.ts` | Message times and day dividers, in the phone's time zone and 12- or 24-hour clock |
| `src/pages/`, `src/ui/` | The screens, and the controls they are built from |
| `app.test.tsx` | Every flow, against a fake of the API that keeps to its contract |
| `DESIGN.md`, `theme.json` | Design rules and colors |

The token is kept in the app's Storage, which is private to the app but not encrypted. It lasts as long as the API's
`JWT_EXPIRES_IN` (7 days by default).
