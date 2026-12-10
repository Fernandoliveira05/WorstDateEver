// Dev/QA only: `?xremu=1` installs the Meta Immersive Web Emulation Runtime
// (IWER) with a Quest 3 profile before A-Frame reads navigator.xr, so the
// immersive flow (gate → film → phone menu → wake-up) can be driven headlessly.
// The device is exposed as `window.__xrDevice` (head, controllers, hands).
// Imported first by main.js; without the parameter it does nothing and IWER
// stays out of the main bundle (dynamic import).

const params = new URLSearchParams(globalThis.location?.search ?? '');
if (params.has('xremu')) {
  try {
    const { XRDevice, metaQuest3 } = await import('iwer');
    const device = new XRDevice(metaQuest3, { stereoEnabled: params.get('xremu') !== 'mono' });
    device.installRuntime({ forceInstall: true });
    if (params.get('xrinput') === 'hand') device.primaryInputMode = 'hand';
    globalThis.__xrDevice = device;
    console.info('[xremu] IWER Quest 3 runtime installed');
  } catch (error) {
    console.error('[xremu] IWER unavailable', error);
  }
}
