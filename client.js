window.__ModuleLoader__.load({
  id: '@local/tavern-helper',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef } = React;

    const STORAGE_KEY_SCRIPTS = 'dsh-tavern-helper:scripts:v1';
    const STORAGE_KEY_CONFIG = 'dsh-tavern-helper:config:v1';
    const DEFAULT_REPO_URL = 'https://github.com/N0VI028/JS-Slash-Runner.git';

    const globalLogBuffer = window.__dshTavernLogs__ || (window.__dshTavernLogs__ = []);
    const logSubscribers = new Set();
    const syncedTwintailSnapshot = window.__dshTwintailSyncedSnap__ || (window.__dshTwintailSyncedSnap__ = new Map());
    let lastReportedModelKey = null;

    function injectTwintailEnhancementStyle(perfBoostEnabled = true) {
      const styleId = 'dsh-twintail-perf-copy-style';
      let el = document.getElementById(styleId);
      if (!el) {
        el = document.createElement('style');
        el.id = styleId;
        document.head.appendChild(el);
      }
      const perfCss = perfBoostEnabled
        ? `
        #twintail-console-panel,
        #twintail-console-panel *,
        #twintail-floating-fab,
        #twintail-floating-fab-menu {
          backdrop-filter: none !important;
          -webkit-backdrop-filter: none !important;
          transition: none !important;
          animation: none !important;
        }
        #twintail-console-panel {
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35) !important;
          will-change: auto !important;
        }
        `
        : '';

      // Keep the launcher visually transparent (no rectangular white halo behind
      // the transparent avatar) and let the generation ring spin even in perf mode.
      const fabCss = `
        #twintail-floating-fab {
          background: transparent !important;
          background-color: transparent !important;
          box-shadow: none !important;
          border: 0 !important;
          border-radius: 0 !important;
        }
        #twintail-floating-fab[data-gen="running"] .ufi-fab-ring {
          opacity: 1 !important;
          animation: ufiFabSpin 1.1s linear infinite !important;
          will-change: transform !important;
        }
      `;

      el.textContent = `
        /* 允许直接选中并复制双马尾日志内容 */
        #twintail-console-panel,
        #twintail-console-panel * {
          user-select: text !important;
          -webkit-user-select: text !important;
        }
        #twintail-console-panel button,
        #twintail-console-panel input,
        #twintail-console-panel select {
          user-select: none !important;
          -webkit-user-select: none !important;
        }
        ${perfCss}
        ${fabCss}
      `;
    }

    function pushGlobalLog(level, ...args) {
      const text = args
        .map((item) => {
          if (typeof item === 'string') return item;
          try {
            return JSON.stringify(item, null, 2);
          } catch {
            return String(item);
          }
        })
        .join(' ');
      const time = new Date().toLocaleTimeString();
      const entry = { id: `${Date.now()}-${Math.random()}`, time, level, text };
      globalLogBuffer.push(entry);
      if (globalLogBuffer.length > 200) {
        globalLogBuffer.splice(0, globalLogBuffer.length - 200);
      }
      logSubscribers.forEach((fn) => {
        try {
          fn(globalLogBuffer.slice());
        } catch {
          // ignore
        }
      });
    }

    function clearGlobalLogs() {
      globalLogBuffer.length = 0;
      logSubscribers.forEach((fn) => {
        try {
          fn([]);
        } catch {
          // ignore
        }
      });
    }

    function loadScripts() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY_SCRIPTS);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }

    function saveScripts(scripts) {
      try {
        localStorage.setItem(STORAGE_KEY_SCRIPTS, JSON.stringify(scripts));
      } catch {
        // ignore quota errors
      }
    }

    function loadConfig() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY_CONFIG);
        if (!raw) return { repoUrl: DEFAULT_REPO_URL, enabled: true, perfBoost: true };
        const parsed = JSON.parse(raw);
        return {
          repoUrl: parsed.repoUrl || DEFAULT_REPO_URL,
          enabled: parsed.enabled !== undefined ? Boolean(parsed.enabled) : true,
          perfBoost: parsed.perfBoost !== undefined ? Boolean(parsed.perfBoost) : true,
        };
      } catch {
        return { repoUrl: DEFAULT_REPO_URL, enabled: true, perfBoost: true };
      }
    }

    function saveConfig(cfg) {
      try {
        localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(cfg));
      } catch {
        // ignore
      }
    }

    function extractExecutableCodes(rawCode, fileName) {
      const trimmed = (rawCode || '').trim();
      if (fileName.endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed);
          const list = Array.isArray(parsed)
            ? parsed
            : Array.isArray(parsed.scripts)
              ? parsed.scripts
              : [parsed];
          const codes = [];
          for (const item of list) {
            if (!item || typeof item !== 'object') continue;
            if (item.enabled === false) continue;
            const body = item.content ?? item.script ?? item.code ?? item.js;
            if (typeof body === 'string' && body.trim()) {
              codes.push({ name: item.name || fileName, code: body });
            }
          }
          if (codes.length > 0) return codes;
        } catch {
          // fallback to raw JS
        }
      }
      return [{ name: fileName, code: rawCode }];
    }

    // Read-only emergency fallback for an older Host that does not yet expose
    // `data.model`. DSH's model button may start with unrelated badge text
    // (for example "1214"), so never take its first whitespace token. Prefer
    // the structured aria-label/title and only accept a recognised model name.
    function parseDshModelLabel(raw) {
      const label = String(raw || '').replace(/\s+/g, ' ').trim();
      if (!label) return '';
      const labelled = label.match(/(?:选择模型|当前模型)[，,：:\s]+(?:当前\s*)?([^，,·|]+?)(?:[，,]\s*(?:推理等级|思考|Effort)|$)/i);
      if (labelled && labelled[1] && !/^\d+$/.test(labelled[1].trim())) return labelled[1].trim();
      const known = label.match(/(?:DeepSeek|Gemini|Claude|GPT|Qwen|GLM|Kimi|Doubao|Llama|Mistral|Grok)[A-Za-z0-9_.\-]*(?:\s+[A-Za-z0-9_.\-]+)*/i);
      if (!known) return '';
      return known[0]
        .replace(/\s+(?:High|Medium|Low|Minimal|Auto|XHigh)$/i, '')
        .replace(/(Flash|Pro|Lite|Mini|Max|Chat|Reasoner)(High|Medium|Low|Minimal|Auto|XHigh)$/i, '$1')
        .trim()
        .slice(0, 64);
    }

    function detectDshModelFromDom() {
      try {
        const buttons = Array.from(document.querySelectorAll('button'));
        for (const btn of buttons) {
          const attrText = [
            typeof btn.getAttribute === 'function' ? btn.getAttribute('aria-label') : '',
            typeof btn.getAttribute === 'function' ? btn.getAttribute('title') : '',
            btn.title || '',
          ];
          for (const raw of attrText) {
            const parsed = parseDshModelLabel(raw);
            if (parsed) return parsed;
          }
          const txt = String(btn.innerText || btn.textContent || '').trim();
          if (txt.length <= 96) {
            const parsed = parseDshModelLabel(txt);
            if (parsed) return parsed;
          }
        }
      } catch {
        // ignore
      }
      return '';
    }

    function ensureGlobalShims() {
      if (!window.__dshOriginalNativeFetch__) {
        window.__dshOriginalNativeFetch__ = window.fetch;
      }
      const eventListeners = window.__dshTavernEventListeners__ || (window.__dshTavernEventListeners__ = {});
      const variables = window.__dshTavernVariables__ || (window.__dshTavernVariables__ = {});
      const cfg = loadConfig();

      const tavernHelperShim = {
        getVersion: () => 'dsh-shim-1.2.0',
        getRepoUrl: () => cfg.repoUrl,
        getVariables: () => ({ ...variables }),
        setVariables: (patch) => {
          Object.assign(variables, patch || {});
          pushGlobalLog('info', '[TavernHelper.setVariables]', patch);
        },
        triggerSlash: async (cmd) => {
          pushGlobalLog('info', '[triggerSlash]', cmd);
          return { ok: true, command: cmd };
        },
        eventOn: (evt, fn) => {
          if (!eventListeners[evt]) eventListeners[evt] = [];
          if (!eventListeners[evt].includes(fn)) {
            eventListeners[evt].push(fn);
          }
        },
        eventEmit: (evt, ...args) => {
          (eventListeners[evt] || []).forEach((fn) => {
            try {
              fn(...args);
            } catch (e) {
              pushGlobalLog('error', e);
            }
          });
        },
        getChatMessages: () => [],
        substitudeMacros: (s) => s,
      };

      const currentModel = detectDshModelFromDom() || 'unknown';
      const chatCompletionSettings = window.__dshChatCompletionSettings__ || (window.__dshChatCompletionSettings__ = {
        chat_completion_source: 'custom',
        custom_api_format: 'openai',
        custom_model: currentModel,
        openai_model: currentModel,
        google_model: currentModel,
        claude_model: currentModel,
        deepseek_model: currentModel,
        model: currentModel,
        model_id: '',
      });

      const sillyTavernShim = {
        getContext: () => ({
          chat: [],
          characters: [],
          name1: 'User',
          name2: 'Assistant',
          mainApi: 'openai',
          oai_settings: chatCompletionSettings,
          chatCompletionSettings,
          eventSource: {
            on: tavernHelperShim.eventOn,
            emit: tavernHelperShim.eventEmit,
          },
        }),
      };

      const toastrShim = {
        info: (msg) => pushGlobalLog('info', `[toastr.info] ${msg}`),
        success: (msg) => pushGlobalLog('info', `[toastr.success] ${msg}`),
        warning: (msg) => pushGlobalLog('warn', `[toastr.warning] ${msg}`),
        error: (msg) => pushGlobalLog('error', `[toastr.error] ${msg}`),
      };

      window.TavernHelper = tavernHelperShim;
      window.SillyTavern = sillyTavernShim;
      window.toastr = toastrShim;

      return { tavernHelperShim, sillyTavernShim, toastrShim, eventListeners };
    }

    // Align Twintail's SillyTavern-compatible context with the model DSH is
    // really using. Host provides the authoritative selection and its live
    // catalog display name; the DOM reader above is only an old-Host fallback.
    function syncTwintailModel(data) {
      const info = data?.model && typeof data.model === 'object' ? data.model : null;
      const selection = data?.selection && typeof data.selection === 'object' ? data.selection : null;
      const provider = info?.provider || selection?.provider || '';
      const apiModel = info?.model || info?.id || selection?.model || '';
      const displayName =
        info?.displayName ||
        info?.name ||
        selection?.displayName ||
        selection?.name ||
        apiModel ||
        detectDshModelFromDom();
      if (!displayName) return '';
      const reasoningEffort = info?.reasoningEffort || selection?.reasoningEffort || '';
      const reasoningName = info?.reasoningName || selection?.reasoningName || reasoningEffort || '';
      const source = info?.source || selection?.source || 'dom';
      const label = info?.label || (reasoningName ? `${displayName} · ${reasoningName}` : displayName);
      const key = `${provider}|${apiModel}|${displayName}|${reasoningEffort}|${source}`;

      try {
        const ctxObj = window.SillyTavern?.getContext?.();
        const settings = ctxObj?.chatCompletionSettings || window.__dshChatCompletionSettings__;
        if (settings) {
          settings.chat_completion_source = settings.chat_completion_source || 'custom';
          settings.custom_api_format = settings.custom_api_format || 'openai';
          settings.model = displayName;
          settings.model_id = apiModel;
          settings.custom_model = displayName;
          settings.openai_model = displayName;
          settings.google_model = displayName;
          settings.vertexai_model = displayName;
          settings.openrouter_model = displayName;
          settings.claude_model = displayName;
          settings.deepseek_model = displayName;
          settings.moonshot_model = displayName;
          settings.reasoning_effort = reasoningEffort;
          settings.reasoningEffort = reasoningEffort;
          settings.reasoning_effort_name = reasoningName;
        }
      } catch {
        // ignore shim update failures
      }
      window.__dshDetectedModelInfo__ = {
        provider,
        apiModel,
        name: info?.name || selection?.name || displayName,
        displayName,
        reasoningEffort,
        reasoningName,
        label,
        source,
        catalog: Array.isArray(data?.models) ? data.models : [],
      };
      if (key !== lastReportedModelKey) {
        lastReportedModelKey = key;
        const sourceLabel =
          source === 'agent'
            ? '当前会话'
            : source === 'default'
              ? 'DSH 默认选择'
              : source === 'request'
                ? '最近真实请求'
                : '界面兜底';
        pushGlobalLog(
          'info',
          `[模型识别] ${label}（${provider || 'dsh'}/${apiModel || displayName}${reasoningName ? ` · 推理 ${reasoningName}` : ''} · 来源：${sourceLabel}）`
        );
        // Twintail renders its "当前模型识别" card from this shim when its
        // panel syncs. Refresh an already-open panel through the same public
        // entry the log bridge uses, so a model switch updates immediately.
        try {
          const tw = window.__twintailPlugin__;
          if (tw && typeof tw.getPanel === 'function' && tw.getPanel() && typeof tw.setPerfMode === 'function') {
            tw.setPerfMode(Boolean(tw.getSettings?.().perfMode), { notify: false });
          }
        } catch {
          // ignore UI refresh failures
        }
      }
      return displayName;
    }

    function executeScriptEntry(script, forceEnable = false) {
      if (!script) return;
      const cfg = loadConfig();
      if (!forceEnable && !cfg.enabled) {
        pushGlobalLog('warn', '酒馆助手总开关已关闭，请先点击右上角“总开关”开启后再运行脚本。');
        return;
      }
      pushGlobalLog('info', `▶ 开始运行: ${script.name}`);

      const sandboxConsole = {
        log: (...args) => pushGlobalLog('log', ...args),
        info: (...args) => pushGlobalLog('info', ...args),
        warn: (...args) => pushGlobalLog('warn', ...args),
        error: (...args) => pushGlobalLog('error', ...args),
      };

      const { tavernHelperShim, sillyTavernShim, toastrShim, eventListeners } = ensureGlobalShims();
      const targets = extractExecutableCodes(script.code, script.name);

      for (const target of targets) {
        try {
          const fn = new Function(
            'console',
            'TavernHelper',
            'SillyTavern',
            'triggerSlash',
            'getVariables',
            'setVariables',
            'toastr',
            `"use strict";\n${target.code}`
          );
          const result = fn(
            sandboxConsole,
            tavernHelperShim,
            sillyTavernShim,
            tavernHelperShim.triggerSlash,
            tavernHelperShim.getVariables,
            tavernHelperShim.setVariables,
            toastrShim
          );
          const reportDiagnostics = () => {
            const cfgNow = loadConfig();
            injectTwintailEnhancementStyle(cfgNow.perfBoost);
            if (cfgNow.perfBoost && window.__twintailPlugin__?.setPerfMode) {
              try {
                if (!window.__twintailPlugin__.getSettings?.()?.perfMode) {
                  window.__twintailPlugin__.setPerfMode(true, { notify: false });
                }
              } catch {
                // ignore
              }
            }
            const fetchHooked = Boolean(
              window.fetch?.__twintailFetchWrapper__ ||
                (window.__dshOriginalNativeFetch__ && window.fetch !== window.__dshOriginalNativeFetch__)
            );
            const eventCount = Object.values(eventListeners).reduce((acc, arr) => acc + arr.length, 0);
            const hasTwintail = Boolean(window.__twintailPlugin__ || document.getElementById('twintail-floating-fab'));
            pushGlobalLog(
              'info',
              `[运行诊断] fetch接管=${fetchHooked ? '是' : '否'} | 事件监听=${eventCount} | 双马尾实例=${hasTwintail ? '已挂载' : '未检测到'} | 流畅优化=${cfgNow.perfBoost ? '开启' : '关闭'}`
            );
          };
          if (result && typeof result.then === 'function') {
            result
              .then((val) => {
                if (val !== undefined) pushGlobalLog('info', '异步返回值:', val);
                pushGlobalLog('info', `✔ 运行完成: ${target.name}`);
                reportDiagnostics();
              })
              .catch((err) => {
                pushGlobalLog('error', `✖ 异步执行异常 (${target.name}): ${err && err.message ? err.message : String(err)}`);
              });
          } else {
            if (result !== undefined) pushGlobalLog('info', '返回值:', result);
            pushGlobalLog('info', `✔ 运行完成: ${target.name}`);
            reportDiagnostics();
          }
        } catch (err) {
          pushGlobalLog('error', `✖ 执行异常 (${target.name}): ${err && err.message ? err.message : String(err)}`);
        }
      }
    }

    const TWINTAIL_HISTORY_KEY = 'twintail-plugin:run-history:v1';
    const TWINTAIL_HISTORY_MAX = 30;
    const TERMINAL_PHASES = new Set(['completed', 'error', 'cancelled', 'headers-only']);

    function getTwintailRuntime() {
      try {
        const tw = window.__twintailPlugin__;
        if (!tw || !tw._internals || typeof tw._internals.getRuntimeState !== 'function') return null;
        const runtime = tw._internals.getRuntimeState();
        if (!runtime || !Array.isArray(runtime.runHistory)) return null;
        return runtime;
      } catch {
        return null;
      }
    }

    function persistTwintailHistory(runtime) {
      try {
        localStorage.setItem(
          TWINTAIL_HISTORY_KEY,
          JSON.stringify({
            v: 1,
            savedAt: Date.now(),
            items: runtime.runHistory.slice(0, TWINTAIL_HISTORY_MAX),
          })
        );
      } catch {
        // ignore storage quota errors
      }
    }

    // Remove only entries injected by older versions of this bridge, which had
    // non-terminal phase names and therefore showed up as fake "异常 (中断)".
    function purgeLegacyDshHistory(runtime) {
      const before = runtime.runHistory.length;
      runtime.runHistory = runtime.runHistory.filter((r) => {
        if (!r || typeof r !== 'object') return false;
        if (r.dshManaged === true) {
          return TERMINAL_PHASES.has(r.phase);
        }
        // Legacy fake runIds (#10016 etc.)
        if (typeof r.id === 'number' && r.id >= 10000 && r.id < 100000) return false;
        // Legacy DSH snapshots (pre-fix) used this marker and wrong phase names.
        if (r.tierReason === 'DSH Host 真实请求监控') return false;
        return true;
      });
      return before - runtime.runHistory.length;
    }

    function cleanupTwintailHistoryOnBoot() {      const runtime = getTwintailRuntime();
      if (!runtime) return;
      const removed = purgeLegacyDshHistory(runtime);
      if (removed > 0) {
        persistTwintailHistory(runtime);
        try {
          const tw = window.__twintailPlugin__;
          if (typeof tw.setPerfMode === 'function' && typeof tw.getSettings === 'function') {
            tw.setPerfMode(Boolean(tw.getSettings().perfMode), { notify: false });
          }
        } catch {
          // ignore UI refresh failures
        }
        pushGlobalLog('info', `[双马尾日志] 已清理 ${removed} 条旧版误标记录`);
      }
    }

    // Feed real DSH Host terminal results into Twintail's runHistory.
    // No fabricated prepareRequest summary and no forced "hit" flags: every
    // field below comes from what the Host actually observed.
    function syncDshRequestIntoTwintail(reqEntry) {
      try {
        if (!reqEntry || reqEntry.status === 'running') return false;
        const snapshotKey = `${reqEntry.hostBootId || 'boot'}:${reqEntry.id}`;
        const sig = `${reqEntry.status}:${reqEntry.finishKind || ''}:${reqEntry.chars || 0}:${reqEntry.deliveredChars || 0}:${reqEntry.outputTokens || 0}:${Boolean(reqEntry.twintailDeliveryUsed)}:${Boolean(reqEntry.deliveryConverted)}:${Boolean(reqEntry.hostCaptured)}:${reqEntry.deliveryMode || ''}`;
        if (syncedTwintailSnapshot.get(snapshotKey) === sig) return false;

        const runtime = getTwintailRuntime();
        if (!runtime) return false;
        syncedTwintailSnapshot.set(snapshotKey, sig);

        purgeLegacyDshHistory(runtime);

        const runId = Number(reqEntry.startedAt || Date.now());
        const completed = reqEntry.status === 'done';
        const cancelled = reqEntry.status === 'cancelled';
        const isErr = reqEntry.status === 'error';
        const applied = Array.isArray(reqEntry.appliedRules) ? reqEntry.appliedRules : [];
        const deliveryUsed = Boolean(reqEntry.twintailDeliveryUsed);
        const deliveryConverted = Boolean(reqEntry.deliveryConverted);
        const hostCaptured = Boolean(reqEntry.hostCaptured);
        const bodyDelivered = deliveryConverted || hostCaptured;
        const chars = Number(bodyDelivered ? reqEntry.deliveredChars : reqEntry.chars) || 0;
        const actualOut = typeof reqEntry.outputTokens === 'number' && reqEntry.outputTokens > 0 ? reqEntry.outputTokens : null;
        const actualIn = typeof reqEntry.inputTokens === 'number' && reqEntry.inputTokens > 0 ? reqEntry.inputTokens : null;
        const firstMs = typeof reqEntry.firstByteMs === 'number' ? reqEntry.firstByteMs : null;
        const phase = completed ? 'completed' : cancelled ? 'cancelled' : 'error';

        const snap = {
          id: runId,
          time: reqEntry.startedAt || Date.now(),
          dshManaged: true,
          dshHostBootId: reqEntry.hostBootId || null,
          phase,
          cancelled: cancelled || undefined,
          requestTier: 'story',
          tierReason: 'DSH Host llm/stream 实时捕获',
          model: reqEntry.model || 'unknown',
          detectedModel: reqEntry.model || 'unknown',
          channel: `${reqEntry.provider || 'dsh'}:${reqEntry.model || 'unknown'}`,
          // Output/tool flags mirror what was actually present in this request.
          // Ordinary replies are captured by the DSH Host from the real text
          // stream; they are NOT reported as an upstream carrier-tool hit.
          outputMode: deliveryUsed ? 'tool' : 'plain',
          syntheticHit: deliveryUsed,
          toolForceApplied: false,
          toolName: deliveryUsed ? 'twintail_delivery' : '',
          toolTransportUsed: deliveryUsed,
          deliveryConverted,
          hostCaptured,
          deliveryMode:
            reqEntry.deliveryMode ||
            (hostCaptured ? 'host-text' : deliveryConverted ? 'tool-to-text' : deliveryUsed ? 'tool' : 'plain'),
          toolInputTransport: false,
          toolWorldTransport: false,
          routingLevelApplied: 'off',
          jailbreakApplied: applied.includes('系统提示注入'),
          extraInjectionApplied: false,
          encourageGuideApplied: false,
          sessionSaltApplied: applied.includes('SessionSalt'),
          sessionSaltMode: applied.includes('SessionSalt') ? 'fixed' : 'off',
          inputModeApplied: 'off',
          thinkingLevelApplied: 'auto',
          nativeThinkingModeApplied: 'preset',
          recoveredChars: cancelled ? 0 : chars,
          partialChars: cancelled && chars > 0 ? chars : undefined,
          actualInputTokens: actualIn === null ? undefined : actualIn,
          estimatedInputTokens: actualIn === null ? undefined : actualIn,
          actualOutputTokens: actualOut === null ? undefined : actualOut,
          estimatedOutputTokens: actualOut === null ? Math.max(0, Math.round(chars * 0.9)) : 0,
          duration: Number(reqEntry.durationMs) || 0,
          firstByteMs: firstMs === null ? undefined : firstMs,
          firstContentMs: firstMs === null ? undefined : firstMs,
          headerMs: firstMs === null ? undefined : firstMs,
          upstreamRecords: Number(reqEntry.frames) || 0,
          upstreamBytes: chars * 3,
          endedCleanly: completed,
          streamed: true,
          finishReasons: reqEntry.finishKind ? [reqEntry.finishKind] : undefined,
          prepNotes: hostCaptured ? ['DSH Host 直采正文（不依赖上游调用工具）'] : undefined,
          warning: '',
          error: isErr ? reqEntry.error || '请求失败' : undefined,
          errorMessage: cancelled
            ? reqEntry.cancelReason || '请求已取消'
            : isErr
              ? reqEntry.error || '请求失败'
              : undefined,
        };
        for (const k of Object.keys(snap)) {
          if (snap[k] === undefined) delete snap[k];
        }

        const pos = runtime.runHistory.findIndex((r) => r && r.id === runId);
        if (pos >= 0) runtime.runHistory[pos] = snap;
        else runtime.runHistory.unshift(snap);
        runtime.runHistory.sort((a, b) => Number(b.id) - Number(a.id));
        if (runtime.runHistory.length > TWINTAIL_HISTORY_MAX) runtime.runHistory.length = TWINTAIL_HISTORY_MAX;
        runtime.lastStoryRun = snap;
        runtime.lastRun = snap;
        persistTwintailHistory(runtime);

        // Refresh the built-in log tab only when it is currently open.
        try {
          const tw = window.__twintailPlugin__;
          const runtimePanel = tw && typeof tw.getPanel === 'function' ? tw.getPanel() : null;
          if (runtimePanel && typeof tw.setPerfMode === 'function') {
            tw.setPerfMode(Boolean(tw.getSettings?.().perfMode), { notify: false });
          }
        } catch {
          // ignore UI refresh failures
        }
        return true;
      } catch (err) {
        pushGlobalLog('warn', `[日志同步异常] ${err && err.message ? err.message : String(err)}`);
        return false;
      }
    }

    let twintailSpinDoneTimer = null;
    let twintailWasRunning = false;

    function setTwintailLauncherGen(gen) {
      const runtime = getTwintailRuntime();
      if (runtime) runtime.launcherGen = gen;
      const btn = runtime?.launcher || document.getElementById('twintail-floating-fab');
      if (btn && btn.dataset) {
        btn.dataset.gen = gen;
        if (gen === 'running') {
          btn.dataset.alert = '0';
          btn.title = '正在生成… · 双马尾插件';
        }
      }
    }

    function syncTwintailGenerating(isRunning) {
      const runtime = getTwintailRuntime();
      const btn = runtime?.launcher || document.getElementById('twintail-floating-fab');
      if (!runtime && !btn) return;
      if (isRunning) {
        if (twintailSpinDoneTimer) {
          clearTimeout(twintailSpinDoneTimer);
          twintailSpinDoneTimer = null;
        }
        twintailWasRunning = true;
        if ((runtime && runtime.launcherGen !== 'running') || (btn && btn.dataset && btn.dataset.gen !== 'running')) {
          setTwintailLauncherGen('running');
        }
        return;
      }
      // Stop the ring whenever ANY running signal is still present, including
      // Twintail's own runtime field or a DOM dataset left over by an older build.
      const stillRunning =
        twintailWasRunning ||
        runtime?.launcherGen === 'running' ||
        Boolean(btn && btn.dataset && btn.dataset.gen === 'running');
      if (!stillRunning) return;
      twintailWasRunning = false;
      setTwintailLauncherGen('done');
      if (twintailSpinDoneTimer) clearTimeout(twintailSpinDoneTimer);
      twintailSpinDoneTimer = setTimeout(() => {
        twintailSpinDoneTimer = null;
        if (twintailWasRunning) return;
        const rt = getTwintailRuntime();
        if (rt) rt.launcherGen = 'idle';
        const fab = rt?.launcher || document.getElementById('twintail-floating-fab');
        if (fab && fab.dataset) fab.dataset.gen = 'idle';
      }, 800);
    }

    function stopBackgroundHostSync() {
      if (window.__dshTavernHostSyncTimer__) {
        clearInterval(window.__dshTavernHostSyncTimer__);
        window.__dshTavernHostSyncTimer__ = null;
      }
    }

    // Fully unload the Twintail runtime that this page launched. Twintail's
    // native master switch is only a 0-cost passthrough mode (the floating
    // ball stays mounted); our "总开关" promises a real stop, so call its
    // public dispose() API and remove the available UI.
    function stopTwintailRuntime(reason = 'tavern-helper-disabled') {
      if (twintailSpinDoneTimer) {
        clearTimeout(twintailSpinDoneTimer);
        twintailSpinDoneTimer = null;
      }
      twintailWasRunning = false;
      if (window.__dshTavernDisposeRetryTimer__) {
        clearInterval(window.__dshTavernDisposeRetryTimer__);
        window.__dshTavernDisposeRetryTimer__ = null;
      }
      const tryDispose = () => {
        const tw = window.__twintailPlugin__;
        if (!tw || typeof tw.dispose !== 'function') return false;
        try {
          tw.dispose(reason);
        } catch (err) {
          pushGlobalLog('warn', `[双马尾卸载异常] ${err && err.message ? err.message : String(err)}`);
        }
        return true;
      };
      const removeLeftoverUi = () => {
        for (const id of ['twintail-floating-fab-menu', 'twintail-console-panel', 'twintail-floating-fab', 'twintail-console-style']) {
          const node = document.getElementById(id);
          if (node) node.remove();
        }
      };
      if (!tryDispose()) {
        // The script initializes in a setTimeout(0); wait briefly for its API
        // in case the master switch was clicked immediately after launch.
        let attempts = 0;
        const retry = setInterval(() => {
          attempts += 1;
          // Re-enabled before the pending init completed: keep the new runtime.
          if (loadConfig().enabled) {
            clearInterval(retry);
            if (window.__dshTavernDisposeRetryTimer__ === retry) window.__dshTavernDisposeRetryTimer__ = null;
            return;
          }
          if (tryDispose() || attempts >= 100) {
            clearInterval(retry);
            if (window.__dshTavernDisposeRetryTimer__ === retry) window.__dshTavernDisposeRetryTimer__ = null;
            if (!loadConfig().enabled) removeLeftoverUi();
          }
        }, 50);
        window.__dshTavernDisposeRetryTimer__ = retry;
      } else {
        removeLeftoverUi();
      }
      const styleEl = document.getElementById('dsh-twintail-perf-copy-style');
      if (styleEl) styleEl.remove();
      try {
        window.__twintailPlugin_loaded__ = false;
      } catch {
        // ignore read-only host globals
      }
    }

    function setHostBridgeEnabled(enabled) {
      try {
        const rawFetch = window.__dshOriginalNativeFetch__ || window.fetch;
        rawFetch(`/api/tavern-helper/status?enabled=${enabled ? '1' : '0'}`, { credentials: 'include' }).catch(() => {});
      } catch {
        // ignore transport failures; the next start sends enabled=1 again
      }
    }

    function startTavernRuntime(scriptsToRun) {
      ensureGlobalShims();
      injectTwintailEnhancementStyle(loadConfig().perfBoost);
      twintailWasRunning = false;
      if (window.__dshTavernDisposeRetryTimer__) {
        clearInterval(window.__dshTavernDisposeRetryTimer__);
        window.__dshTavernDisposeRetryTimer__ = null;
      }
      startBackgroundHostSync();
      if (Array.isArray(scriptsToRun)) {
        for (const script of scriptsToRun) {
          if (script && script.enabled) executeScriptEntry(script, true);
        }
      }
    }

    function stopTavernRuntime() {
      stopBackgroundHostSync();
      const runtime = getTwintailRuntime();
      if (runtime) runtime.launcherGen = 'idle';
      syncTwintailGenerating(false);
      twintailWasRunning = false;
      if (twintailSpinDoneTimer) {
        clearTimeout(twintailSpinDoneTimer);
        twintailSpinDoneTimer = null;
      }
      stopTwintailRuntime('tavern-helper-disabled');
      setHostBridgeEnabled(false);
    }

    function startBackgroundHostSync() {
      if (window.__dshTavernHostSyncTimer__) return;
      const lastSeenMap = new Map();
      let reportedError = false;
      let lastBootId = null;

      const poll = async () => {
        const cfg = loadConfig();
        if (!cfg.enabled) {
          syncTwintailGenerating(false);
          return;
        }
        try {
          const twSettings = window.__twintailPlugin__?.getSettings?.() || {};
          const rawFetch = window.__dshOriginalNativeFetch__ || window.fetch;
          const qs = new URLSearchParams({
            enabled: '1',
            pluginEnabled: twSettings.pluginEnabled === false ? '0' : '1',
            sessionSaltEnabled: twSettings.sessionSaltEnabled === false ? '0' : '1',
            jailbreakEnabled: twSettings.jailbreakEnabled === false ? '0' : '1',
            encourageGuideEnabled: twSettings.encourageGuideEnabled === false ? '0' : '1',
            toolTransport: twSettings.toolTransport === false ? '0' : '1',
            toolForceCall: twSettings.toolForceCall === true ? '1' : '0',
            inputEscapeEnabled: '0',
          });

          const res = await rawFetch(`/api/tavern-helper/status?${qs.toString()}`, {
            credentials: 'include',
          });
          if (!res.ok) {
            syncTwintailGenerating(false);
            if (!reportedError) {
              reportedError = true;
              pushGlobalLog('warn', `[Host同步异常] HTTP ${res.status} ${res.statusText}`);
            }
            return;
          }
          reportedError = false;
          const data = await res.json();

          // Drive Twintail's native generation spinner from DSH's real turn activity.
          const anyStreamRunning = Array.isArray(data?.requests) && data.requests.some((r) => r.status === 'running');
          syncTwintailGenerating(Boolean(data?.generating) || anyStreamRunning);

          if (data?.hostBootId && data.hostBootId !== lastBootId) {
            lastBootId = data.hostBootId;
            const delivery = data.toolDelivery || {};
            const deliveryLabel = delivery.hostTextCapture
              ? 'Host 直采正文（无需上游调用工具）'
              : `强制投递=${delivery.forced ? '开' : '关'}`;
            pushGlobalLog(
              'info',
              `[Host连接] 已连接 Host (${data.hostBootId})，载体工具=${delivery.registered ? '已注册' : '未注册'}，${deliveryLabel}`
            );
          }

          syncTwintailModel(data);

          if (Array.isArray(data?.requests)) {
            const ordered = data.requests.slice().reverse();
            for (const r of ordered) {
              // Twintail only receives terminal results; running requests stay
              // in our own console until Host reports their real final state.
              syncDshRequestIntoTwintail(r);
              const seenKey = `${data.hostBootId || ''}:${r.id}`;
              const prevSignature = lastSeenMap.get(seenKey);
              const signature = `${r.status}:${r.finishKind || ''}`;
              if (prevSignature !== signature) {
                lastSeenMap.set(seenKey, signature);
                const rules = Array.isArray(r.appliedRules) && r.appliedRules.length > 0 ? ` [${r.appliedRules.join('+')}]` : '';
                const tag = r.bridgeActive ? ' [双马尾已介入]' : '';
                const tok = `In:${r.inputTokens || 0}/Out:${r.outputTokens || 0} tok`;
                const bodyDelivered = r.deliveryConverted || r.hostCaptured;
                const shownChars = bodyDelivered ? r.deliveredChars || 0 : r.chars || 0;
                const deliveryTag = r.deliveryConverted ? '（载体工具已转正文）' : r.hostCaptured ? '（Host直采正文）' : '';
                const detail =
                  r.status === 'done'
                    ? ` · ${shownChars}字${deliveryTag} · ${tok} · ${r.durationMs || 0}ms`
                    : r.status === 'cancelled'
                      ? ` · ${r.durationMs || 0}ms · 已取消${r.partialChars ? `（部分输出 ${r.partialChars} 字）` : ''}${r.cancelReason ? ` · ${r.cancelReason}` : ''}`
                      : r.status === 'error'
                        ? ` · ${r.durationMs || 0}ms · 错误：${r.error || '未知错误'}`
                        : '';
                const level = r.status === 'error' ? 'error' : r.status === 'cancelled' ? 'warn' : 'info';
                pushGlobalLog(level, `[DSH请求 #${r.id}]${tag}${rules} ${r.provider}/${r.model} (${r.status}${detail})`);
                if (window.TavernHelper?.eventEmit) {
                  window.TavernHelper.eventEmit('dsh:llm-request', r);
                }
              }
            }
          }
        } catch (err) {
          syncTwintailGenerating(false);
          if (!reportedError) {
            reportedError = true;
            pushGlobalLog('warn', `[Host同步异常] ${err && err.message ? err.message : String(err)}`);
          }
        }
      };

      pushGlobalLog('info', '[Host同步] 后台实时请求监控已启动');
      poll();
      window.__dshTavernHostSyncTimer__ = setInterval(poll, 400);
    }

    function autoBootEnabledScripts() {
      if (window.__dshTavernAutoBooted__) return;
      window.__dshTavernAutoBooted__ = true;
      ensureGlobalShims();
      const cfg = loadConfig();
      if (!cfg.enabled) {
        setHostBridgeEnabled(false);
        return;
      }
      injectTwintailEnhancementStyle(cfg.perfBoost);
      startBackgroundHostSync();
      const scripts = loadScripts();
      for (const script of scripts) {
        if (script && script.enabled) executeScriptEntry(script, true);
      }
      // Twintail initializes its history when the script executes; clean old
      // mislabelled bridge records right after that.
      setTimeout(cleanupTwintailHistoryOnBoot, 200);
    }

    function TavernHelperIcon({ size = 18, active = false }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: active ? 2.1 : 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
          style: { display: 'block', flexShrink: 0 },
        },
        h('path', { d: 'M5 7h14' }),
        h('path', { d: 'M7 7v10a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V7' }),
        h('path', { d: 'M9.5 4h5v3h-5z' }),
        h('path', { d: 'M10 12l2 2-2 2' }),
        h('path', { d: 'M13.5 16H15' })
      );
    }

    function TavernHelperPanel() {
      const [scripts, setScripts] = useState(loadScripts);
      const [selectedId, setSelectedId] = useState(() => {
        const initial = loadScripts();
        return initial.length > 0 ? initial[0].id : null;
      });
      const [config, setConfig] = useState(loadConfig);
      const [logs, setLogs] = useState(() => globalLogBuffer.slice());
      const [showNewModal, setShowNewModal] = useState(false);
      const [newName, setNewName] = useState('');
      const [newCode, setNewCode] = useState('// 酒馆助手示例脚本\nconsole.log("Tavern Helper Ready!", TavernHelper.getVersion());\n');
      const fileInputRef = useRef(null);

      useEffect(() => {
        const onLogsChange = (nextLogs) => setLogs(nextLogs);
        logSubscribers.add(onLogsChange);
        setLogs(globalLogBuffer.slice());
        return () => logSubscribers.delete(onLogsChange);
      }, []);

      useEffect(() => {
        saveScripts(scripts);
      }, [scripts]);

      useEffect(() => {
        saveConfig(config);
      }, [config]);

      const selectedScript = scripts.find((s) => s.id === selectedId) || null;

      function handleImportFiles(event) {
        const files = Array.from(event.target.files || []);
        if (files.length === 0) return;

        files.forEach((file) => {
          const reader = new FileReader();
          reader.onload = () => {
            const content = String(reader.result || '');
            const id = `script-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            const entry = {
              id,
              name: file.name,
              enabled: true,
              code: content,
              updatedAt: new Date().toISOString(),
            };
            setScripts((prev) => [entry, ...prev]);
            setSelectedId(id);
            pushGlobalLog('info', `已导入脚本: ${file.name} (${content.length} 字符)`);
            if (entry.enabled) {
              if (!config.enabled) {
                const nextCfg = { ...config, enabled: true };
                setConfig(nextCfg);
                saveConfig(nextCfg);
                startTavernRuntime(scripts.filter((s) => s && s.enabled).concat(entry));
              } else {
                executeScriptEntry(entry, true);
              }
            }
          };
          reader.readAsText(file, 'utf-8');
        });
        event.target.value = '';
      }

      function handleCreateScript() {
        const trimmed = newName.trim() || `untitled-${scripts.length + 1}.js`;
        const id = `script-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const entry = {
          id,
          name: trimmed,
          enabled: true,
          code: newCode,
          updatedAt: new Date().toISOString(),
        };
        setScripts((prev) => [entry, ...prev]);
        setSelectedId(id);
        setShowNewModal(false);
        setNewName('');
        pushGlobalLog('info', `已新建脚本: ${trimmed}`);
        if (!config.enabled) {
          const nextCfg = { ...config, enabled: true };
          setConfig(nextCfg);
          saveConfig(nextCfg);
          startTavernRuntime(scripts.filter((s) => s && s.enabled).concat(entry));
        } else {
          executeScriptEntry(entry, true);
        }
      }

      function handleToggleScript(id) {
        const target = scripts.find((s) => s.id === id);
        if (!target) return;
        const nextEnabled = !target.enabled;
        const updated = { ...target, enabled: nextEnabled, updatedAt: new Date().toISOString() };
        setScripts((prev) => prev.map((s) => (s.id === id ? updated : s)));
        if (nextEnabled) {
          if (!config.enabled) {
            const nextCfg = { ...config, enabled: true };
            setConfig(nextCfg);
            saveConfig(nextCfg);
            startTavernRuntime(scripts.filter((s) => s && s.enabled && s.id !== id).concat(updated));
          } else {
            executeScriptEntry(updated, true);
          }
        } else {
          pushGlobalLog('warn', `⏹ 已禁用脚本: ${target.name}`);
        }
      }

      function handleDeleteScript(id) {
        setScripts((prev) => {
          const next = prev.filter((s) => s.id !== id);
          if (selectedId === id) {
            setSelectedId(next.length > 0 ? next[0].id : null);
          }
          return next;
        });
        pushGlobalLog('warn', '已删除脚本');
      }

      function handleUpdateCode(code) {
        if (!selectedScript) return;
        setScripts((prev) =>
          prev.map((s) => (s.id === selectedScript.id ? { ...s, code, updatedAt: new Date().toISOString() } : s))
        );
      }

      const cardStyle = {
        border: '1px solid var(--border-color, rgba(148, 163, 184, 0.25))',
        borderRadius: '10px',
        background: 'var(--bg-secondary, rgba(15, 23, 42, 0.04))',
      };

      const btnStyle = (primary = false) => ({
        padding: '6px 12px',
        borderRadius: '7px',
        border: primary ? 'none' : '1px solid var(--border-color, rgba(148, 163, 184, 0.35))',
        background: primary ? 'var(--accent-color, #2563eb)' : 'transparent',
        color: primary ? '#ffffff' : 'inherit',
        cursor: 'pointer',
        fontSize: '12px',
        fontWeight: 500,
      });

      return h(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            height: '100%',
            padding: '16px 20px',
            gap: '14px',
            boxSizing: 'border-box',
            overflow: 'hidden',
          },
        },
        // Header
        h(
          'div',
          {
            style: {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
            },
          },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
            h(TavernHelperIcon, { size: 22, active: true }),
            h(
              'div',
              null,
              h('div', { style: { fontSize: '16px', fontWeight: 600 } }, '酒馆助手 (JS-Slash-Runner)'),
              h(
                'div',
                { style: { fontSize: '12px', opacity: 0.7 } },
                '导入、管理并调试酒馆助手脚本（已桥接 DSH Host 实时请求与双马尾面板）'
              )
            )
          ),
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
            h(
              'button',
              {
                type: 'button',
                style: {
                  ...btnStyle(config.enabled),
                  background: config.enabled ? '#16a34a' : 'transparent',
                },
                onClick: () => {
                  const next = !config.enabled;
                  const nextCfg = { ...config, enabled: next };
                  setConfig(nextCfg);
                  saveConfig(nextCfg);
                  if (next) {
                    startTavernRuntime(scripts.filter((s) => s && s.enabled));
                    pushGlobalLog('info', '已开启酒馆助手：Host 桥接与双马尾插件已启动');
                  } else {
                    stopTavernRuntime();
                    pushGlobalLog('warn', '已关闭酒馆助手：双马尾插件已卸载，悬浮球与面板已移除');
                  }
                },
                title: config.enabled
                  ? '点击后真正停止并卸载双马尾插件，移除悬浮球和面板'
                  : '点击后重新启动 Host 桥接并加载已启用的脚本',
              },
              config.enabled ? '总开关：已开启' : '总开关：已关闭'
            ),
            h(
              'button',
              {
                type: 'button',
                style: {
                  ...btnStyle(config.perfBoost),
                  background: config.perfBoost ? '#0284c7' : 'transparent',
                },
                onClick: () => {
                  const next = !config.perfBoost;
                  const nextCfg = { ...config, perfBoost: next };
                  setConfig(nextCfg);
                  saveConfig(nextCfg);
                  injectTwintailEnhancementStyle(next);
                  try {
                    window.__twintailPlugin__?.setPerfMode?.(next, { notify: false });
                  } catch {
                    // ignore
                  }
                  pushGlobalLog('info', next ? '已开启悬浮窗流畅优化（禁用毛玻璃与动画）' : '已关闭悬浮窗流畅优化');
                },
                title: '关闭毛玻璃模糊与重动画，解决悬浮窗卡顿并允许复制双马尾日志',
              },
              config.perfBoost ? '流畅优化：开' : '流畅优化：关'
            ),
            h(
              'button',
              {
                type: 'button',
                style: btnStyle(false),
                onClick: () => window.location.reload(),
                title: '重新加载界面以应用最新插件代码，无需重启软件',
              },
              '热刷新'
            ),
            h('input', {
              ref: fileInputRef,
              type: 'file',
              accept: '.js,.ts,.mjs,.json',
              multiple: true,
              style: { display: 'none' },
              onChange: handleImportFiles,
            }),
            h(
              'button',
              {
                type: 'button',
                style: btnStyle(true),
                onClick: () => fileInputRef.current && fileInputRef.current.click(),
              },
              '导入脚本'
            ),
            h(
              'button',
              {
                type: 'button',
                style: btnStyle(false),
                onClick: () => setShowNewModal(true),
              },
              '新建脚本'
            )
          )
        ),

        // Repo bar
        h(
          'div',
          {
            style: {
              ...cardStyle,
              padding: '10px 12px',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              fontSize: '12px',
            },
          },
          h('span', { style: { opacity: 0.75, whiteSpace: 'nowrap' } }, '仓库地址:'),
          h('input', {
            type: 'text',
            value: config.repoUrl,
            onChange: (e) => setConfig({ ...config, repoUrl: e.target.value }),
            style: {
              flex: 1,
              minWidth: 0,
              padding: '5px 8px',
              borderRadius: '6px',
              border: '1px solid var(--border-color, rgba(148, 163, 184, 0.3))',
              background: 'transparent',
              color: 'inherit',
              fontSize: '12px',
            },
          }),
          h(
            'button',
            {
              type: 'button',
              style: btnStyle(false),
              onClick: () => setConfig({ ...config, repoUrl: DEFAULT_REPO_URL }),
            },
            '重置默认'
          )
        ),

        // Main split area
        h(
          'div',
          {
            style: {
              display: 'grid',
              gridTemplateColumns: '260px 1fr',
              gap: '14px',
              flex: 1,
              minHeight: 0,
            },
          },
          // Left: script list
          h(
            'div',
            {
              style: {
                ...cardStyle,
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              },
            },
            h(
              'div',
              {
                style: {
                  padding: '10px 12px',
                  borderBottom: '1px solid var(--border-color, rgba(148, 163, 184, 0.2))',
                  fontSize: '12px',
                  fontWeight: 600,
                },
              },
              `已导入脚本 (${scripts.length})`
            ),
            h(
              'div',
              { style: { flex: 1, overflowY: 'auto', padding: '8px', display: 'flex', flexDirection: 'column', gap: '6px' } },
              scripts.length === 0
                ? h(
                    'div',
                    { style: { padding: '20px 10px', textAlign: 'center', fontSize: '12px', opacity: 0.65 } },
                    '暂无脚本，点击右上角“导入脚本”或“新建脚本”。'
                  )
                : scripts.map((s) =>
                    h(
                      'div',
                      {
                        key: s.id,
                        onClick: () => setSelectedId(s.id),
                        style: {
                          padding: '8px 10px',
                          borderRadius: '7px',
                          cursor: 'pointer',
                          border:
                            s.id === selectedId
                              ? '1px solid var(--accent-color, #2563eb)'
                              : '1px solid transparent',
                          background:
                            s.id === selectedId ? 'rgba(37, 99, 235, 0.12)' : 'transparent',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '6px',
                        },
                      },
                      h(
                        'div',
                        { style: { minWidth: 0, flex: 1 } },
                        h(
                          'div',
                          {
                            style: {
                              fontSize: '12px',
                              fontWeight: 500,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              opacity: s.enabled ? 1 : 0.5,
                            },
                          },
                          s.name
                        )
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          onClick: (e) => {
                            e.stopPropagation();
                            handleToggleScript(s.id);
                          },
                          style: {
                            padding: '2px 8px',
                            borderRadius: '999px',
                            border: '1px solid var(--border-color, rgba(148, 163, 184, 0.35))',
                            background: s.enabled ? '#16a34a' : 'transparent',
                            color: s.enabled ? '#ffffff' : 'inherit',
                            fontSize: '11px',
                            cursor: 'pointer',
                            flexShrink: 0,
                          },
                          title: s.enabled ? '点击禁用此脚本' : '点击启用并运行此脚本',
                        },
                        s.enabled ? '已启用' : '已禁用'
                      )
                    )
                  )
            )
          ),

          // Right: editor + console
          h(
            'div',
            {
              style: {
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                minHeight: 0,
              },
            },
            h(
              'div',
              {
                style: {
                  ...cardStyle,
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden',
                  minHeight: 0,
                },
              },
              h(
                'div',
                {
                  style: {
                    padding: '8px 12px',
                    borderBottom: '1px solid var(--border-color, rgba(148, 163, 184, 0.2))',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                  },
                },
                h(
                  'span',
                  { style: { fontSize: '12px', fontWeight: 600 } },
                  selectedScript ? selectedScript.name : '未选择脚本'
                ),
                selectedScript &&
                  h(
                    'div',
                    { style: { display: 'flex', gap: '8px' } },
                    h(
                      'button',
                      {
                        type: 'button',
                        style: btnStyle(false),
                        onClick: () => handleDeleteScript(selectedScript.id),
                      },
                      '删除'
                    )
                  )
              ),
              selectedScript
                ? h(
                    'div',
                    {
                      style: {
                        flex: 1,
                        padding: '16px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                        fontSize: '12px',
                        overflowY: 'auto',
                      },
                    },
                    h('div', { style: { fontWeight: 600, fontSize: '13px' } }, `脚本详情：${selectedScript.name}`),
                    h(
                      'div',
                      { style: { opacity: 0.75, lineHeight: 1.7 } },
                      `• 状态：${selectedScript.enabled ? '已启用（打开 DSH 自动运行）' : '已禁用'}`,
                      h('br'),
                      `• 体积：${(selectedScript.code.length / 1024).toFixed(1)} KB (${selectedScript.code.length.toLocaleString()} 字符)`,
                      h('br'),
                      `• 更新时间：${selectedScript.updatedAt || '-'}`
                    ),
                    h(
                      'div',
                      {
                        style: {
                          padding: '10px 12px',
                          borderRadius: '8px',
                          background: 'rgba(148, 163, 184, 0.08)',
                          opacity: 0.85,
                          lineHeight: 1.6,
                        },
                      },
                      '已隐藏源码全文渲染（避免数百万字符导致界面卡顿）。脚本已在后台完整加载并运行。'
                    )
                  )
                : h(
                    'div',
                    {
                      style: {
                        flex: 1,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '12px',
                        opacity: 0.6,
                      },
                    },
                    '请从左侧选择一个脚本，或导入新脚本。'
                  )
            ),

            // Console output
            h(
              'div',
              {
                style: {
                  ...cardStyle,
                  height: '180px',
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden',
                },
              },
              h(
                'div',
                {
                  style: {
                    padding: '6px 12px',
                    borderBottom: '1px solid var(--border-color, rgba(148, 163, 184, 0.2))',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: '12px',
                    fontWeight: 600,
                  },
                },
                h('span', null, '运行日志 (实时同步 DSH 请求与双马尾状态)'),
                h(
                  'div',
                  { style: { display: 'flex', gap: '6px' } },
                  h(
                    'button',
                    {
                      type: 'button',
                      style: { ...btnStyle(false), padding: '2px 8px' },
                      onClick: () => {
                        const text = logs.map((l) => `[${l.time}] ${l.text}`).join('\n');
                        navigator.clipboard?.writeText(text).then(
                          () => pushGlobalLog('info', '已复制全部运行日志到剪贴板'),
                          () => {}
                        );
                      },
                    },
                    '复制日志'
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      style: { ...btnStyle(false), padding: '2px 8px' },
                      onClick: () => {
                        const hist = window.__twintailPlugin__?.getRunHistory?.() || [];
                        const text = JSON.stringify(hist, null, 2);
                        navigator.clipboard?.writeText(text).then(
                          () => pushGlobalLog('info', `已复制双马尾请求日志 (${hist.length} 条) 到剪贴板`),
                          () => {}
                        );
                      },
                    },
                    '复制双马尾日志'
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      style: { ...btnStyle(false), padding: '2px 8px' },
                      onClick: clearGlobalLogs,
                    },
                    '清空'
                  )
                )
              ),
              h(
                'div',
                {
                  style: {
                    flex: 1,
                    overflowY: 'auto',
                    padding: '8px 12px',
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                    fontSize: '11px',
                    lineHeight: 1.5,
                  },
                },
                logs.length === 0
                  ? h('div', { style: { opacity: 0.5 } }, '暂无输出')
                  : logs.slice(-10).map((item) =>
                      h(
                        'div',
                        {
                          key: item.id,
                          style: {
                            color:
                              item.level === 'error'
                                ? '#ef4444'
                                : item.level === 'warn'
                                  ? '#f59e0b'
                                  : 'inherit',
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-word',
                          },
                        },
                        `[${item.time}] ${item.text}`
                      )
                    )
              )
            )
          )
        ),

        // New script modal
        showNewModal &&
          h(
            'div',
            {
              style: {
                position: 'fixed',
                inset: 0,
                background: 'rgba(0,0,0,0.5)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 9999,
              },
            },
            h(
              'div',
              {
                style: {
                  width: '480px',
                  maxWidth: '90vw',
                  padding: '16px',
                  borderRadius: '12px',
                  background: 'var(--bg-primary, #1e293b)',
                  border: '1px solid var(--border-color, rgba(148, 163, 184, 0.3))',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                },
              },
              h('div', { style: { fontSize: '14px', fontWeight: 600 } }, '新建酒馆助手脚本'),
              h('input', {
                type: 'text',
                placeholder: '脚本名称，例如 my-script.js',
                value: newName,
                onChange: (e) => setNewName(e.target.value),
                style: {
                  padding: '7px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-color, rgba(148, 163, 184, 0.3))',
                  background: 'transparent',
                  color: 'inherit',
                  fontSize: '12px',
                },
              }),
              h('textarea', {
                value: newCode,
                onChange: (e) => setNewCode(e.target.value),
                rows: 8,
                style: {
                  padding: '8px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-color, rgba(148, 163, 184, 0.3))',
                  background: 'transparent',
                  color: 'inherit',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                  fontSize: '12px',
                },
              }),
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'flex-end', gap: '8px' } },
                h(
                  'button',
                  { type: 'button', style: btnStyle(false), onClick: () => setShowNewModal(false) },
                  '取消'
                ),
                h(
                  'button',
                  { type: 'button', style: btnStyle(true), onClick: handleCreateScript },
                  '创建'
                )
              )
            )
          )
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        setTimeout(autoBootEnabledScripts, 500);

        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: 'tavern-helper',
              order: 25,
              label: () => '酒馆助手',
            },
            TavernHelperIcon
          )
        );

        ctx.slots.inject('main', () =>
          ctx.slots.register(
            {
              name: 'main',
              key: 'tavern-helper',
            },
            TavernHelperPanel
          )
        );
      },
    };
  },
});
