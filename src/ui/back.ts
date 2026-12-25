import { type RefObject, useEffect } from "react";

/**
 * Lets the phone's Back button close whatever is open on top, instead of changing the page behind it.
 *
 * Opening something adds one entry to the history with the same address. Going back removes that
 * entry, which closes it. When it is closed in another way the entry stays, to be used by the next
 * one, because removing it takes a moment and could undo a tap made meanwhile. Back skips it then.
 */
const open: (() => void)[] = [];
let isOurs = false;
let address = "";

const look = () => {
  isOurs = (history.state as { isOver?: boolean } | null)?.isOver === true;
  if (isOurs) address = location.href;
};
look();

window.addEventListener("popstate", () => {
  const wasOurs = isOurs;
  look();
  // Only leaving our entry for the one before it counts. A link to another page is left alone.
  if (!wasOurs || isOurs || location.href !== address) return;
  const close = open.pop();
  if (close) close();
  else history.back();
});

export function useBackCloses(dialog: RefObject<HTMLDialogElement | null>) {
  useEffect(() => {
    const close = () => dialog.current?.close();
    open.push(close);
    if (!isOurs) {
      history.pushState({ isOver: true }, "");
      look();
    }
    return () => {
      const index = open.indexOf(close);
      if (index >= 0) open.splice(index, 1);
    };
  }, [dialog]);
}
