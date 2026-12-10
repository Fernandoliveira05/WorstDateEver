import { sampleViewerPose } from './xr-input.js';

const mode = 'immersive-vr';
// The emulated headset (?xremu, headless QA) renders far slower than a Quest.
const startupTimeoutMs = typeof location !== 'undefined' && new URLSearchParams(location.search).has('xremu') ? 240000 : 25000;
const framebufferScale = 1;

export function wireVrEntry(scene, controls, browser = window) {
  const { button, status, createLoadingScreen, trace } = controls;
  const xr = browser.navigator.xr;
  let requesting = false;
  let startup;
  let onFrame;

  function report(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  function clearStartup() {
    startup?.dispose();
    startup = null;
  }

  // Without WebXR the game stays in the browser; the opening's COMEÇAR still
  // works and simply skips the immersive request.
  const unavailable = { loading: false, tock() {}, request: async () => false, supported: async () => false };
  if (!browser.isSecureContext) {
    report('Abra a versão HTTPS para usar VR.');
    return unavailable;
  }
  if (!xr?.requestSession) {
    report('WebXR indisponível. Abra este link diretamente no Meta Quest Browser.');
    return unavailable;
  }
  scene.addEventListener('bedroom-ready', () => { button.disabled = false; }, { once: true });

  button.addEventListener('click', () => { void request(); });

  // Resolves true once the immersive session is presenting, false when it was
  // refused or failed. Call it inside a user gesture (button click, COMEÇAR).
  async function request() {
    if (requesting || scene.xrSession) return Boolean(scene.xrSession);
    requesting = true;
    button.disabled = true;
    report('Abrindo VR…');
    const manager = scene.renderer.xr;
    let session;
    let entered = false;
    let ended = false;
    let failure = '';
    let rendered = false;
    let timer;
    let visibleSince;
    let remaining = startupTimeoutMs;
    let stopTrace;
    let traceTimeout;

    function pauseTimeout() {
      if (timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      remaining = Math.max(0, remaining - (browser.performance.now() - visibleSince));
    }

    function finishVisibleFrame() {
      if (failure || session.visibilityState !== 'visible' || scene.xrSession !== session || !scene.frame) return;
      const reference = manager.getReferenceSpace();
      if (!sampleViewerPose(scene.frame, reference, scene.time)) return;
      if (startup && !startup.tock(browser.performance.now())) return;
      if (!rendered && stopTrace) {
        trace.mark('ready');
        traceTimeout = setTimeout(() => {
          stopTrace?.('trace-complete');
          stopTrace = null;
        }, 90000);
      }
      rendered = true;
      onFrame = null;
      pauseTimeout();
      clearStartup();
      report('');
    }

    function onVisibilityChange() {
      if (trace?.active) trace.mark('visibility', Number(session.visibilityState === 'visible'));
      if (session.visibilityState !== 'visible') {
        pauseTimeout();
        if (rendered && !onFrame) {
          remaining = startupTimeoutMs;
          onFrame = finishVisibleFrame;
        }
        return;
      }
      if (!onFrame || timer !== undefined || ended || failure) return;
      visibleSince = browser.performance.now();
      timer = setTimeout(() => {
        pauseTimeout();
        if (session.visibilityState === 'visible') {
          fail(rendered ? 'A imagem em VR não voltou. Selecione Entrar em VR para retomar.' :
            'A imagem em VR demorou demais para aparecer. Tente entrar novamente.');
        }
      }, remaining);
    }

    function fail(message) {
      if (ended || failure) return;
      pauseTimeout();
      failure = message;
      if (trace?.active) trace.mark('failed');
      report(failure);
      session?.end().catch(error => console.warn('WebXR session could not end', error));
    }
    const onContextLost = () => {
      trace?.mark('context-lost');
      fail('A renderização foi interrompida. Recarregue a página e tente novamente.');
    };
    try {
      // Keep the request in this click so the browser can use its user activation.
      controls.unlockAudio?.();
      const { optionalFeatures = [] } = scene.systems.webxr.sessionConfiguration;
      const params = new URLSearchParams(browser.location.search);
      const requested = [...new Set(optionalFeatures.filter(feature => feature !== 'hand-tracking'))];
      if (!params.has('nohands')) requested.push('hand-tracking');
      trace?.mark('request');
      session = await xr.requestSession(mode, { optionalFeatures: requested });
      trace?.mark('session', Number(session.enabledFeatures?.includes('hand-tracking')));
      session.addEventListener('end', () => {
        ended = true;
        // Let Three restore the desktop framebuffer before resizing the scene.
        queueMicrotask(() => {
          pauseTimeout();
          clearTimeout(traceTimeout);
          if (stopTrace) stopTrace('end');
          else trace?.mark('end');
          clearStartup();
          onFrame = null;
          session.removeEventListener('visibilitychange', onVisibilityChange);
          scene.canvas.removeEventListener('webglcontextlost', onContextLost);
          scene.xrSession = undefined;
          manager.enabled = false;
          if (entered) {
            scene.removeState('vr-mode');
            scene.resize();
            scene.emit('exit-vr', { target: scene });
          }
          requesting = false;
          button.disabled = false;
          report(failure || 'A sessão de VR terminou. Selecione Entrar em VR para voltar.');
        });
      }, { once: true });
      scene.canvas.addEventListener('webglcontextlost', onContextLost);
      onFrame = finishVisibleFrame;
      session.addEventListener('visibilitychange', onVisibilityChange);
      onVisibilityChange();
      let floor;
      try { floor = await session.requestReferenceSpace('local-floor'); }
      catch { /* A standing-height offset is used with local tracking below. */ }
      if (ended || failure) return false;

      manager.enabled = true;
      // The loading panel is rendered in the scene without extra compositor layers.
      manager.layersEnabled = false;
      manager.setFramebufferScaleFactor(params.get('vr') === 'compat' ? .65 : framebufferScale);
      manager.setReferenceSpaceType(floor ? 'local-floor' : 'local');
      await manager.setSession(session);
      if (ended || failure) return false;
      if (!floor) {
        const local = manager.getReferenceSpace();
        manager.setReferenceSpace(local.getOffsetReferenceSpace(new browser.XRRigidTransform({ y: -1.65 })));
      }
      // Foveation is nearly free at the periphery and is the cheapest way to
      // recover fill rate on Quest. Compat pushes it one step further.
      const requestedFoveation = params.get('vr') === 'compat'
        ? 3 : Number(scene.getAttribute('renderer').foveationLevel) || 0;
      manager.setFoveation(Math.max(0, Math.min(3, requestedFoveation)));
      scene.systems.renderer.setWebXRFrameRate(session);
      startup = createLoadingScreen(scene);
      stopTrace = trace?.start(scene.renderer);
      scene.xrSession = session;
      entered = true;
      scene.addState('vr-mode');
      scene.emit('enter-vr', { target: scene });
      scene.resize();
      return true;
    } catch (error) {
      trace?.mark('error');
      fail('Falha ao entrar em VR (' + (error.name || 'Erro') + '). ' +
        (error.message || 'Tente abrir o link em uma nova aba no Quest Browser.'));
      console.warn('WebXR entry failed', error);
      return false;
    } finally {
      if (!ended) {
        requesting = false;
        if (!session) button.disabled = false;
      }
    }
  }
  let support;
  return {
    get loading() { return Boolean(startup); },
    tock() { onFrame?.(); },
    request,
    supported() {
      support ??= Promise.resolve(xr.isSessionSupported?.(mode)).then(Boolean).catch(() => false);
      return support;
    }
  };
}
