// The navigation stack's state, created once; pages import it to navigate.
import { createNavStack } from "nsh/base";

export type Route = { name: "channels" } | { name: "channel"; id: number } | { name: "account" };

export const nav = createNavStack<Route>([{ name: "channels" }]);
