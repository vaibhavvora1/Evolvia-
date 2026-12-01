import { useCallback } from 'react';

const FORM_SUBMIT_FAILED = 'We could not send your submission. Please try again or email us directly.';

export default function useFormSubmit() {
  return useCallback(async ({
    formType,
    captchaToken,
    subject,
    fromName,
    replyTo,
    fields,
    botcheck = false,
  }) => {
    if (!captchaToken) {
      throw new Error('Complete the security check before submitting.');
    }

    let response;
    try {
      response = await fetch('/api/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          ...fields,
          form_type: formType,
          'cf-turnstile-response': captchaToken,
          subject,
          from_name: fromName,
          replyto: replyTo,
          botcheck: botcheck ? '1' : '',
        }),
      });
    } catch {
      throw new Error(FORM_SUBMIT_FAILED);
    }

    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error(FORM_SUBMIT_FAILED);
    }

    if (!response.ok || !result?.success) {
      throw new Error(result?.message || FORM_SUBMIT_FAILED);
    }

    return true;
  }, []);
}
