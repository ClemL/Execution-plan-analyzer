import { useEffect, useRef } from "react";
import { listenForHotkeys, type Binding } from "./lib/hotkeys";

/**
 * Runs the page's shortcuts while mounted. The bindings and the runner are read on every press, so
 * they may change with the page's state without re-subscribing. `run` returns false when the
 * action had nothing to act on; the key then keeps its default.
 */
export function useHotkeys<A extends string>(bindings: readonly Binding<A>[], run: (action: A, event: KeyboardEvent) => boolean | void): void {
  const latest = useRef({ bindings, run });
  latest.current = { bindings, run };
  useEffect(() => listenForHotkeys(() => latest.current.bindings, (action, event) => latest.current.run(action, event)), []);
}
