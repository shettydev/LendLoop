import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { env, httpAction, type ActionCtx } from "./_generated/server";
import { verify } from "./signing";

const http = httpRouter();

// Every endpoint n8n calls goes through here, so none can skip the signature check.
// The mutations validate the body's fields.
function n8nRoute(path: string, handler: (ctx: ActionCtx, body: never) => Promise<unknown>) {
  http.route({
    path,
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const body = await verify(env.N8N_CALLBACK_SECRET, request);
      if (!body) return Response.json({ error: "Invalid signature" }, { status: 401 });
      return Response.json({ result: await handler(ctx, body as never) });
    }),
  });
}

n8nRoute("/n8n/claim", (ctx, { id, runId }) => ctx.runMutation(internal.notifications.claim, { id, runId }));

n8nRoute("/n8n/claim-overdue", (ctx, { runId }) =>
  ctx.runMutation(internal.notifications.claimOverdue, { runId }),
);

n8nRoute("/n8n/report", (ctx, { id, status, error }) =>
  ctx.runMutation(internal.notifications.report, { id, status, error }),
);

export default http;
