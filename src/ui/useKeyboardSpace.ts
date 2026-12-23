import { useEffect, useState } from "react";

/**
 * iOS draws the keyboard over the page without telling the layout. This keeps
 * --keyboard set to the covered height, and says whether the keyboard is open.
 */
export function useKeyboardSpace(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const update = () => {
      const covered = view.scale === 1 ? Math.max(0, window.innerHeight - view.height - view.offsetTop) : 0;
      document.documentElement.style.setProperty("--keyboard", `${Math.round(covered)}px`);
      setOpen(covered > 120);
    };
    update();
    view.addEventListener("resize", update);
    view.addEventListener("scroll", update);
    return () => {
      view.removeEventListener("resize", update);
      view.removeEventListener("scroll", update);
    };
  }, []);
  return open;
}
