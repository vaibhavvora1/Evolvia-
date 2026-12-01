let turnstileScriptPromise;

export function loadTurnstile() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Turnstile is only available in a browser.'));
  }

  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise((resolve, reject) => {
    let script = document.querySelector('script[data-evolvia-turnstile]');
    const createdHere = !script;

    if (!script) {
      script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.dataset.evolviaTurnstile = 'true';
    }

    const timeout = window.setTimeout(() => {
      reject(new Error('Turnstile did not load in time.'));
    }, 12000);

    const cleanup = () => window.clearTimeout(timeout);
    script.addEventListener(
      'load',
      () => {
        cleanup();
        if (window.turnstile) resolve(window.turnstile);
        else reject(new Error('Turnstile could not be initialized.'));
      },
      { once: true }
    );
    script.addEventListener(
      'error',
      () => {
        cleanup();
        reject(new Error('Turnstile could not be loaded.'));
      },
      { once: true }
    );

    if (createdHere) document.head.appendChild(script);
  }).catch((error) => {
    document.querySelector('script[data-evolvia-turnstile]')?.remove();
    turnstileScriptPromise = null;
    throw error;
  });

  return turnstileScriptPromise;
}
