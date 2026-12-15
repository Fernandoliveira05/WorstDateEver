/**
 * The Quest browser cannot show a permission prompt inside an immersive VR
 * session, so the date's "Falar" button never got microphone access when it
 * was first pressed in the headset. Ask on the 2D page instead, before VR;
 * the browser remembers the grant for this site.
 */
export function wireMicPermission(button, status, browser = window, opening) {
  const controls = [{ button, status }, opening].filter(control => control?.button);
  const media = browser.navigator.mediaDevices;
  if (!controls.length || !browser.isSecureContext || !media?.getUserMedia) {
    for (const control of controls) control.button.hidden = true;
    return { granted: () => false };
  }
  let granted = false;
  let requesting = false;

  function update(state) {
    granted = state === 'granted';
    for (const { button, status } of controls) {
      button.hidden = granted;
      button.disabled = requesting;
      button.textContent = state === 'denied' ? 'Microfone bloqueado' : 'Permitir microfone';
      if (state === 'denied') {
        status.textContent = 'O microfone está bloqueado para este site. Libere nas permissões do navegador para conversar no encontro.';
        status.hidden = false;
      }
    }
  }

  void browser.navigator.permissions?.query({ name: 'microphone' })
    .then(result => {
      if (!requesting) update(result.state);
      result.onchange = () => update(result.state);
    })
    .catch(() => {});

  for (const { button, status } of controls) {
    button.addEventListener('click', async () => {
      if (requesting) return;
      requesting = true;
      for (const control of controls) control.button.disabled = true;
      try {
        const stream = await media.getUserMedia({ audio: true });
        stream.getTracks().forEach(track => track.stop());
        requesting = false;
        update('granted');
        status.textContent = 'Microfone liberado. Agora entre em VR.';
        status.hidden = false;
      } catch (error) {
        requesting = false;
        update(error.name === 'NotFoundError' || error.name === 'NotReadableError' ? 'prompt' : 'denied');
        if (error.name === 'NotFoundError' || error.name === 'NotReadableError') {
          status.textContent = 'Não foi possível abrir o microfone. Confira a entrada de áudio e tente novamente.';
          status.hidden = false;
        }
      }
    });
  }

  return { granted: () => granted };
}
