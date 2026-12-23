import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("The page is missing its #root element.");

createRoot(root).render(
  <StrictMode>
    <main className="grid min-h-dvh place-content-center gap-2 p-6 text-center">
      <h1 className="text-3xl font-bold">NoBroke</h1>
      <p className="text-soft">One wallet for rupees and dirhams. The app screens come next.</p>
    </main>
  </StrictMode>,
);
