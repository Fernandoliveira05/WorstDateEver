let latest;
let lastSent;
let lastUpdate = 0;
let stalled = false;
let ready = false;
let handCount = 0;
let reportedRejection = false;

function send(event) {
  fetch('/__wde_xr_trace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(event),
    keepalive: true
  }).catch(() => {});
}

self.onmessage = ({ data }) => {
  if (data.stage === 'js-error') {
    send(data);
    return;
  }
  latest = data;
  lastUpdate = performance.now();
  stalled = false;
  if (data.stage === 'enter') {
    ready = false;
    handCount = 0;
    reportedRejection = false;
  }
  if (data.stage === 'ready') ready = true;
  if (data.stage === 'hand-sampled' && data.detail !== handCount) {
    handCount = data.detail;
    send(data);
  }
  if (data.stage === 'hand-rejected' && !reportedRejection) {
    reportedRejection = true;
    send(data);
  }
  if (['page', 'enter', 'ready', 'end', 'error', 'render-error', 'context-lost', 'trace-complete', 'hand-motion'].includes(data.stage)) {
    lastSent = data;
    send(data);
  }
};

setInterval(() => {
  if (!latest) return;
  if (!ready && lastSent !== latest) {
    lastSent = latest;
    send(latest);
  }
  if (!stalled && latest.frame > 0 && !['ready', 'end', 'error', 'trace-complete'].includes(latest.stage) &&
      performance.now() - lastUpdate >= 3000) {
    stalled = true;
    send({ ...latest, stalled: true });
  }
}, 350);
