import { Hono } from "hono";

const app = new Hono<{ Bindings: Env }>().basePath("/api");

app.notFound((c) => c.json({ error: "There is nothing at this address." }, 404));

export default app;
