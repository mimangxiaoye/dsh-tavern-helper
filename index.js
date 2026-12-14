/** Host half of @local/tavern-helper: bridges DSH agent/pre-step & llm/stream with Tavern Helper & Twintail Plugin. */
export function apply(ctx) {
  const recentRequests = [];
  let seq = 0;
  let hostState = {
    enabled: true,
    settings: { pluginEnabled: true },
  };

  // Correct WebAdmission return type: { kind: 'allow' }
  ctx.on('webserver/authorize', (request) => {
    const pathname = request?.url?.pathname || request?.path || '';
    if (typeof pathname === 'string' && pathname.startsWith('/api/tavern-helper/')) {
      return { kind: 'allow' };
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
    const messageCount = Array.isArray(options?.messages) ? options.messages.length : 0;

    // Extract a compact summary of the latest user/system messages for Twintail prepareRequest & runHistory
    const sampleMessages = [];
    if (typeof options?.system === 'string' && options.system) {
      sampleMessages.push({ role: 'system', content: options.system.slice(0, 1200) });
    }
    if (Array.isArray(options?.messages)) {
      const tail = options.messages.slice(-4);
      for (const m of tail) {
        if (!m || typeof m !== 'object') continue;
        let text = '';
        if (typeof m.content === 'string') {
          text = m.content;
        } else if (Array.isArray(m.content)) {
          text = m.content
            .map((b) => (b && typeof b.text === 'string' ? b.text : ''))
            .filter(Boolean)
            .join('\n');
        }
        sampleMessages.push({ role: m.role || 'user', content: text.slice(0, 1200) });
      }
    }

    const entry = {
      id,
      model,
      provider,
      messageCount,
      sampleMessages,
      status: 'running',
      startedAt,
      firstByteMs: null,
      durationMs: 0,
      chars: 0,
      reasoningChars: 0,
      inputTokens: 0,
      outputTokens: 0,
      finishReason: 'stop',
      bridgeActive: Boolean(hostState.enabled && hostState.settings?.pluginEnabled !== false),
      error: null,
    };
    recentRequests.unshift(entry);
    if (recentRequests.length > 30) recentRequests.length = 30;

    const stream = next();
    return (async function* () {
      try {
        for await (const chunk of stream) {
          if (entry.firstByteMs === null) {
            entry.firstByteMs = Date.now() - startedAt;
          }
          if (chunk && chunk.type === 'text-delta' && typeof chunk.text === 'string') {
            entry.chars += chunk.text.length;
          } else if (chunk && chunk.type === 'reasoning-delta' && typeof chunk.text === 'string') {
            entry.reasoningChars += chunk.text.length;
          } else if (chunk && chunk.type === 'tool-call-delta' && typeof chunk.argumentsDelta === 'string') {
            entry.chars += chunk.argumentsDelta.length;
          } else if (chunk && chunk.type === 'usage' && chunk.usage) {
            entry.inputTokens = chunk.usage.inputTokens || entry.inputTokens;
            entry.outputTokens = chunk.usage.outputTokens || entry.outputTokens;
          } else if (chunk && chunk.type === 'finish' && chunk.reason) {
            entry.finishReason = chunk.reason.kind || 'stop';
          }
          yield chunk;
        }
        entry.status = 'done';
        entry.durationMs = Date.now() - startedAt;
      } catch (err) {
        entry.status = 'error';
        entry.durationMs = Date.now() - startedAt;
        entry.finishReason = 'error';
        entry.error = err && err.message ? err.message : String(err);
        throw err;
      }
    })();
  });

  ctx.inject(['webServer'], (subCtx) => {
    subCtx.webServer.register({
      kind: 'exact',
      path: '/api/tavern-helper/status',
      auth: 'anonymous',
      resource: async (request) => {
        try {
          const url = new URL(request.url, 'http://127.0.0.1');
          const en = url.searchParams.get('enabled');
          if (en !== null) {
            hostState.enabled = en === '1' || en === 'true';
          }
          const pe = url.searchParams.get('pluginEnabled');
          if (pe !== null) {
            hostState.settings = { ...hostState.settings, pluginEnabled: pe === '1' || pe === 'true' };
          }
        } catch {
          // ignore
        }
        let selection = null;
        try {
          selection = subCtx.agentDefaultModel?.currentSelection?.() || null;
        } catch {
          selection = null;
        }
        return Response.json({
          ok: true,
          selection,
          bridgeActive: Boolean(hostState.enabled && hostState.settings?.pluginEnabled !== false),
          requests: recentRequests,
        });
      },
    });

    subCtx.webServer.register({
      kind: 'exact',
      path: '/api/tavern-helper/settings',
      auth: 'anonymous',
      resource: async (request) => {
        if (request.method !== 'POST') {
          return Response.json({ ok: true, hostState });
        }
        try {
          const body = await request.json();
          hostState = {
            enabled: Boolean(body?.enabled),
            settings: body?.settings && typeof body.settings === 'object' ? body.settings : {},
          };
          return Response.json({
            ok: true,
            bridgeActive: Boolean(hostState.enabled && hostState.settings?.pluginEnabled !== false),
          });
        } catch (err) {
          return Response.json({ ok: false, error: String(err) }, { status: 400 });
        }
      },
    });
  });
}
