/** Host half of @local/tavern-helper: bridges DSH agent/pre-step & llm/stream with Tavern Helper settings. */
export function apply(ctx) {
  const recentRequests = [];
  let seq = 0;
  let hostState = {
    enabled: false,
    settings: {},
  };

  ctx.on('webserver/authorize', (request) => {
    if (request && typeof request.path === 'string' && request.path.startsWith('/api/tavern-helper/')) {
      return { decision: 'allow' };
    }
  });

  ctx.on('agent/pre-step', async function (payload, next) {
    const decision = await next();
    if (!hostState.enabled || !hostState.settings?.pluginEnabled) {
      return decision;
    }
    return decision;
  });

  ctx.on('llm/stream', function (options, next) {
    const id = ++seq;
    const startedAt = Date.now();
    const model = options?.model || 'unknown';
    const provider = options?.provider || 'unknown';

    const entry = {
      id,
      model,
      provider,
      status: 'running',
      startedAt,
      durationMs: 0,
      chars: 0,
      bridgeActive: Boolean(hostState.enabled && hostState.settings?.pluginEnabled),
      error: null,
    };
    recentRequests.unshift(entry);
    if (recentRequests.length > 30) recentRequests.length = 30;

    const stream = next();
    return (async function* () {
      try {
        for await (const chunk of stream) {
          if (chunk && chunk.type === 'text-delta' && typeof chunk.text === 'string') {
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

  ctx.inject(['webServer'], (subCtx) => {
    subCtx.webServer.register({
      path: '/api/tavern-helper/status',
      handler() {
        let selection = null;
        try {
          selection = subCtx.agentDefaultModel?.currentSelection?.() || null;
        } catch {
          selection = null;
        }
        return Response.json({
          ok: true,
          selection,
          bridgeActive: Boolean(hostState.enabled && hostState.settings?.pluginEnabled),
          requests: recentRequests,
        });
      },
    });

    subCtx.webServer.register({
      path: '/api/tavern-helper/settings',
      async handler(request) {
        if (request.method !== 'POST') {
          return Response.json({ ok: true, hostState });
        }
        try {
          const body = await request.json();
          hostState = {
            enabled: Boolean(body?.enabled),
            settings: body?.settings && typeof body.settings === 'object' ? body.settings : {},
          };
          return Response.json({ ok: true, bridgeActive: Boolean(hostState.enabled && hostState.settings?.pluginEnabled) });
        } catch (err) {
          return Response.json({ ok: false, error: String(err) }, { status: 400 });
        }
      },
    });
  });
}
