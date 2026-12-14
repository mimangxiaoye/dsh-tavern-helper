/** Host half of @local/tavern-helper: bridges DSH llm/stream & model selection to the Client UI. */
export const inject = {
  required: ['webServer'],
  optional: ['agentDefaultModel'],
};

export function apply(ctx) {
  const recentRequests = [];
  let seq = 0;

  ctx.on('llm/stream', function (options, next) {
    const id = ++seq;
    const startedAt = Date.now();
    const model = options?.model || options?.modelSelection?.model || 'unknown';
    const provider = options?.provider || options?.modelSelection?.provider || 'unknown';

    const entry = {
      id,
      model,
      provider,
      status: 'running',
      startedAt,
      durationMs: 0,
      chars: 0,
      error: null,
    };
    recentRequests.unshift(entry);
    if (recentRequests.length > 30) recentRequests.length = 30;

    const stream = next();
    return (async function* () {
      try {
        for await (const chunk of stream) {
          if (chunk && typeof chunk.text === 'string') {
            entry.chars += chunk.text.length;
          }
          yield chunk;
        }
        entry.status = 'done';
        entry.durationMs = Date.now() - startedAt;
      } catch (err) {
        entry.status = 'error';
        entry.durationMs = Date.now() - startedAt;
        entry.error = err && err.message ? err.message : String(err);
        throw err;
      }
    })();
  });

  ctx.webServer.register({
    path: '/api/tavern-helper/status',
    handler() {
      let selection = null;
      try {
        selection = ctx.agentDefaultModel?.currentSelection?.() || null;
      } catch {
        selection = null;
      }
      return Response.json({
        ok: true,
        selection,
        requests: recentRequests,
      });
    },
  });
}
