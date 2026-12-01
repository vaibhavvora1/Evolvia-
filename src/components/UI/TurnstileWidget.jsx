import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { TURNSTILE_SITE_KEY } from '../../config/turnstile';
import { loadTurnstile } from '../../utils/loadTurnstile';
import './TurnstileWidget.css';

const TurnstileWidget = forwardRef(function TurnstileWidget(
  { action, onTokenChange },
  ref
) {
  const containerRef = useRef(null);
  const widgetIdRef = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState(TURNSTILE_SITE_KEY ? 'loading' : 'error');
  const [message, setMessage] = useState(
    TURNSTILE_SITE_KEY
      ? 'Loading secure verification…'
      : 'Security verification is not configured. Please contact us directly.'
  );

  useImperativeHandle(
    ref,
    () => ({
      reset() {
        onTokenChange('');
        if (window.turnstile && widgetIdRef.current !== null) {
          window.turnstile.reset(widgetIdRef.current);
          setStatus('pending');
          setMessage('Complete the security check to continue.');
        }
      },
    }),
    [onTokenChange]
  );

  useEffect(() => {
    let disposed = false;
    let widgetId = null;

    if (!TURNSTILE_SITE_KEY) {
      return undefined;
    }

    loadTurnstile()
      .then((turnstile) => {
        if (disposed || !containerRef.current) return;

        widgetId = turnstile.render(containerRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          action,
          theme: 'light',
          size: window.matchMedia('(max-width: 360px)').matches ? 'compact' : 'normal',
          callback: (token) => {
            if (disposed) return;
            onTokenChange(token);
            setStatus('verified');
            setMessage('Verification complete.');
          },
          'expired-callback': () => {
            if (disposed) return;
            onTokenChange('');
            setStatus('expired');
            setMessage('Verification expired. Please complete the check again.');
          },
          'error-callback': () => {
            if (disposed) return;
            onTokenChange('');
            setStatus('error');
            setMessage('Verification could not be completed. Please retry.');
          },
          'timeout-callback': () => {
            if (disposed) return;
            onTokenChange('');
            setStatus('expired');
            setMessage('Verification timed out. Please complete the check again.');
          },
        });

        widgetIdRef.current = widgetId;
        setStatus('pending');
        setMessage('Complete the security check to continue.');
      })
      .catch(() => {
        if (disposed) return;
        setStatus('error');
        setMessage('Secure verification could not be loaded. Please retry.');
      });

    return () => {
      disposed = true;
      if (widgetId !== null && window.turnstile) {
        window.turnstile.remove(widgetId);
      }
      if (widgetIdRef.current === widgetId) widgetIdRef.current = null;
    };
  }, [action, attempt, onTokenChange]);

  const retry = () => {
    onTokenChange('');
    if (window.turnstile && widgetIdRef.current !== null) {
      window.turnstile.reset(widgetIdRef.current);
      setStatus('pending');
      setMessage('Complete the security check to continue.');
      return;
    }
    setStatus('loading');
    setMessage('Loading secure verification…');
    setAttempt((current) => current + 1);
  };

  return (
    <div className="turnstile-widget" role="group" aria-label="Security verification">
      <div className="turnstile-widget-frame" ref={containerRef} />
      <p
        className="turnstile-widget-message"
        data-state={status}
        role={status === 'error' || status === 'expired' ? 'alert' : 'status'}
        aria-live="polite"
      >
        {message}
      </p>
      {(status === 'error' || status === 'expired') && TURNSTILE_SITE_KEY && (
        <button type="button" className="turnstile-widget-retry" onClick={retry}>
          Retry verification
        </button>
      )}
    </div>
  );
});

export default TurnstileWidget;
