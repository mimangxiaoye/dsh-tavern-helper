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
        #twintail-floating-fab {
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3) !important;
        }
        `
        : '';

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

    function detectDshModelFromDom() {
      try {
        const buttons = Array.from(document.querySelectorAll('button'));
        for (const btn of buttons) {
          const txt = (btn.textContent || '').trim();
          if (/gemini|claude|gpt|deepseek|argon|hydrogen|o1|o3|qwen|llama/i.test(txt) && txt.length < 64) {
            return txt.split(/\s+/)[0];
          }
        }
      } catch {
        // ignore
      }
      return 'gemini-4-hydrogen';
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

      const currentModel = detectDshModelFromDom();
      const chatCompletionSettings = window.__dshChatCompletionSettings__ || (window.__dshChatCompletionSettings__ = {
        chat_completion_source: 'custom',
        custom_api_format: 'openai',
        custom_model: currentModel,
        openai_model: currentModel,
        google_model: currentModel,
        claude_model: currentModel,
        model: currentModel,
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

    // Feed real DSH Host request into Twintail Plugin's runHistory ONLY when changed (avoids UI lag)
    function syncDshRequestIntoTwintail(reqEntry) {
      try {
        const sig = `${reqEntry.status}:${reqEntry.chars}:${reqEntry.outputTokens}:${Boolean(reqEntry.toolUsed)}`;
        if (syncedTwintailSnapshot.get(reqEntry.id) === sig) return;
        syncedTwintailSnapshot.set(reqEntry.id, sig);

        const tw = window.__twintailPlugin__;
        if (!tw || !tw._internals || typeof tw._internals.getRuntimeState !== 'function') return;
        const runtime = tw._internals.getRuntimeState();
        if (!runtime || !Array.isArray(runtime.runHistory)) return;

        const messages =
          Array.isArray(reqEntry.sampleMessages) && reqEntry.sampleMessages.length > 0
            ? reqEntry.sampleMessages
            : [{ role: 'user', content: `[DSH #${reqEntry.id}]` }];

        const fakePayload = JSON.stringify({
          chat_completion_source: 'custom',
          type: 'normal',
          model: reqEntry.model || 'gemini-4-hydrogen',
          stream: true,
          messages,
        });

        let summary = {};
        try {
          if (typeof tw.prepareRequest === 'function') {
            const prep = tw.prepareRequest(fakePayload, '/api/backends/chat-completions/generate', {});
            if (prep && prep.summary) {
              summary = prep.summary;
            }
          }
        } catch {
          // ignore prepareRequest fallback
        }

        const runId = Number(reqEntry.startedAt || Date.now());
        const isDone = reqEntry.status === 'done';
        const isErr = reqEntry.status === 'error';
        const estOutTokens = reqEntry.outputTokens || Math.max(1, Math.round((reqEntry.chars || 0) / 2.2));
        const estInTokens = reqEntry.inputTokens || summary.finalInputTokens || summary.rawInputTokens || 0;
        const tokPerSec = reqEntry.durationMs > 0 ? Number(((estOutTokens * 1000) / reqEntry.durationMs).toFixed(1)) : 0;

        const snap = {
          ...summary,
          id: runId,
          time: reqEntry.startedAt || Date.now(),
          phase: isDone ? 'done' : isErr ? 'error' : 'streaming',
          requestTier: 'story',
          tierReason: 'DSH Host 真实请求监控',
          toolName: reqEntry.toolUsed ? 'twintail_delivery' : summary.toolName || '',
          syntheticHit: Boolean(reqEntry.toolUsed),
          toolForceApplied: Boolean(twSettings?.toolForceCall),
          toolUsed: Boolean(reqEntry.toolUsed),
          toolCalled: Boolean(reqEntry.toolUsed),
          toolTransportUsed: Boolean(reqEntry.toolUsed),
          model: reqEntry.model || summary.model || 'gemini-4-hydrogen',
          channel: `${reqEntry.provider || 'dsh'}:${reqEntry.model || 'unknown'}`,
          rawInputTokens: estInTokens,
          finalInputTokens: estInTokens,
          estimatedOutputTokens: estOutTokens,
          outputTokensPerSec: tokPerSec,
          recoveredChars: reqEntry.chars || 0,
          endedCleanly: isDone ? true : isErr ? false : null,
          streamed: true,
          headerMs: reqEntry.firstByteMs || 120,
          firstByteMs: reqEntry.firstByteMs || 120,
          firstContentMs: reqEntry.firstByteMs || 150,
          upstreamBytes: (reqEntry.chars || 0) * 3,
          upstreamRecords: Math.max(1, Math.ceil((reqEntry.chars || 0) / 20)),
          upstreamHeartbeats: 0,
          localHeartbeats: 0,
          lastByteMs: reqEntry.durationMs || 0,
          maxByteGapMs: 0,
          maxContentGapMs: 0,
          duration: reqEntry.durationMs || 0,
          finishReasons: [reqEntry.finishReason || 'stop'],
          presetCarrierDetected: false,
          warning: reqEntry.error || '',
        };

        // 清理旧版本遗留的 10000+ 模拟记录（如 #10016）
        runtime.runHistory = runtime.runHistory.filter(
          (r) => r && !(r.id >= 10000 && r.id < 100000)
        );
        const pos = runtime.runHistory.findIndex((r) => r && r.id === runId);
        if (pos >= 0) {
          runtime.runHistory[pos] = snap;
        } else {
          runtime.runHistory.unshift(snap);
          if (runtime.runHistory.length > 30) runtime.runHistory.length = 30;
        }
        runtime.lastStoryRun = snap;
        runtime.lastRun = snap;
        try {
          localStorage.setItem('twintail-plugin:run-history:v1', JSON.stringify(runtime.runHistory));
        } catch {
          // ignore
        }
      } catch {
        // ignore
      }
    }

    function startBackgroundHostSync() {
      if (window.__dshTavernHostSyncTimer__) return;
      let lastSeenMap = new Map();
      let reportedError = false;

      const poll = async () => {
        const cfg = loadConfig();
        if (!cfg.enabled) return;
        try {
          const twSettings = window.__twintailPlugin__?.getSettings?.() || {};
          const rawFetch = window.__dshOriginalNativeFetch__ || window.fetch;
          const qEnabled = cfg.enabled ? '1' : '0';
          const qPlugin = twSettings.pluginEnabled === false ? '0' : '1';
          const qToolTransport = twSettings.toolTransport === false ? '0' : '1';
          const qToolForceCall = twSettings.toolForceCall === false ? '0' : '1';

          const res = await rawFetch(
            `/api/tavern-helper/status?enabled=${qEnabled}&pluginEnabled=${qPlugin}&toolTransport=${qToolTransport}&toolForceCall=${qToolForceCall}`,
            {
              credentials: 'include',
            }
          );
          if (!res.ok) {
            if (!reportedError) {
              reportedError = true;
              pushGlobalLog('warn', `[Host同步异常] HTTP ${res.status} ${res.statusText}`);
            }
            return;
          }
          reportedError = false;
          const data = await res.json();

          const detectedModel = data?.selection?.model || detectDshModelFromDom();
          if (detectedModel && window.SillyTavern) {
            const ctxObj = window.SillyTavern.getContext();
            if (ctxObj?.chatCompletionSettings) {
              ctxObj.chatCompletionSettings.model = detectedModel;
              ctxObj.chatCompletionSettings.custom_model = detectedModel;
              ctxObj.chatCompletionSettings.openai_model = detectedModel;
              ctxObj.chatCompletionSettings.google_model = detectedModel;
              ctxObj.chatCompletionSettings.claude_model = detectedModel;
            }
          }

          if (Array.isArray(data?.requests)) {
            const ordered = data.requests.slice().reverse();
            for (const r of ordered) {
              const prevStatus = lastSeenMap.get(r.id);
              syncDshRequestIntoTwintail(r);
              if (prevStatus !== r.status) {
                lastSeenMap.set(r.id, r.status);
                const detail =
                  r.status === 'done'
                    ? ` · ${r.chars}字 · In:${r.inputTokens || 0}/Out:${r.outputTokens || 0} tok · ${r.durationMs}ms`
                    : '';
                const tag = r.bridgeActive ? ' [双马尾已介入]' : '';
                const rules = Array.isArray(r.appliedRules) && r.appliedRules.length > 0 ? ` [${r.appliedRules.join('+')}]` : '';
                pushGlobalLog('info', `[DSH请求 #${r.id}]${tag}${rules} ${r.provider}/${r.model} (${r.status}${detail})`);
                if (window.TavernHelper?.eventEmit) {
                  window.TavernHelper.eventEmit('dsh:llm-request', r);
                }
              }
            }
          }
        } catch (err) {
          if (!reportedError) {
            reportedError = true;
            pushGlobalLog('warn', `[Host同步异常] ${err && err.message ? err.message : String(err)}`);
          }
        }
      };

      pushGlobalLog('info', '[Host同步] 后台实时请求桥接已启动');
      poll();
      window.__dshTavernHostSyncTimer__ = setInterval(poll, 2000);
    }

    function autoBootEnabledScripts() {
      if (window.__dshTavernAutoBooted__) return;
      window.__dshTavernAutoBooted__ = true;
      ensureGlobalShims();
      const cfg = loadConfig();
      injectTwintailEnhancementStyle(cfg.perfBoost);
      startBackgroundHostSync();

      if (!cfg.enabled) return;
      const scripts = loadScripts();
      for (const script of scripts) {
        if (script && script.enabled) {
          executeScriptEntry(script, true);
        }
      }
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
                setConfig((prev) => ({ ...prev, enabled: true }));
              }
              executeScriptEntry(entry, true);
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
        executeScriptEntry(entry, true);
      }

      function handleToggleScript(id) {
        const target = scripts.find((s) => s.id === id);
        if (!target) return;
        const nextEnabled = !target.enabled;
        const updated = { ...target, enabled: nextEnabled, updatedAt: new Date().toISOString() };
        setScripts((prev) => prev.map((s) => (s.id === id ? updated : s)));
        if (nextEnabled) {
          if (!config.enabled) {
            setConfig((prev) => ({ ...prev, enabled: true }));
          }
          executeScriptEntry(updated, true);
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
                  pushGlobalLog(next ? 'info' : 'warn', next ? '已开启酒馆助手脚本运行' : '已关闭酒馆助手脚本运行');
                  if (next) {
                    scripts.forEach((s) => {
                      if (s.enabled) executeScriptEntry(s, true);
                    });
                  }
                },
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
