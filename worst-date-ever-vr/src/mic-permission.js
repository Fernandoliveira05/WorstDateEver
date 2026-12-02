/**
 * The Quest browser cannot show a permission prompt inside an immersive VR
 * session, so the date's "Falar" button never got microphone access when it
 * was first pressed in the headset. Ask on the 2D page instead, before VR;
 * the browser remembers the grant for this site.
 */
export function wireMicPermission(button, status, browser = window) {
  const media = browser.navigator.mediaDevices;
  if (!button || !browser.isSecureContext || !media?.getUserMedia) {
    if (button) button.hidden = true;
    return { granted: () => false };
  }
  let granted = false;

  function update(state) {
    granted = state === 'granted';
    button.hidden = granted;
    button.disabled = false;
    if (state === 'denied') {
      button.textContent = 'Microfone bloqueado';
      status.textContent = 'O microfone está bloqueado para este site. Libere nas permissões do navegador para conversar no encontro.';
      status.hidden = false;
    }
  }

  void browser.navigator.permissions?.query({ name: 'microphone' })
    .then(result => {
      update(result.state);
      result.onchange = () => update(result.state);
    })
    .catch(() => {});

  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const stream = await media.getUserMedia({ audio: true });
      stream.getTracks().forEach(track => track.stop());
      update('granted');
      status.textContent = 'Microfone liberado. Agora entre em VR.';
      status.hidden = false;
    } catch {
      update('denied');
    }
  });

  return { granted: () => granted };
}
