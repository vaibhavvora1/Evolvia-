const WEB3FORMS_ENDPOINT = 'https://api.web3forms.com/submit';
const TURNSTILE_VERIFY_ENDPOINT = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const MAX_REQUEST_BYTES = 16 * 1024;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const FORM_SCHEMAS = {
  contact: {
    action: 'contact',
    fields: {
      Name: { required: true, maxLength: 120 },
      Email: { required: true, maxLength: 254, email: true },
      Company: { required: false, maxLength: 200 },
      'Project Scope': { required: true, maxLength: 120 },
      Message: { required: true, minLength: 10, maxLength: 5000 },
    },
  },
  job_application: {
    action: 'job_application',
    fields: {
      'Position Applied': { required: true, maxLength: 120 },
      'Candidate Name': { required: true, maxLength: 120 },
      'Email Address': { required: true, maxLength: 254, email: true },
      'Phone Number': { required: true, maxLength: 32 },
      'Total Experience': { required: true, maxLength: 80 },
      'Highest Qualification': { required: true, maxLength: 120 },
      'Current CTC': { required: true, maxLength: 80 },
      'Expected CTC': { required: true, maxLength: 80 },
      'Resume Link': { required: true, maxLength: 2048, resumeUrl: true },
      'Resume File Name': { required: true, maxLength: 255 },
      'About Candidate': { required: true, maxLength: 500 },
      'Consent Stored': { required: true, maxLength: 16, consent: true },
    },
  },
};

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function errorResponse(status, code, message, extraHeaders) {
  return jsonResponse({ success: false, code, message }, status, extraHeaders);
}

function isLocalHost(hostname) {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

function hasAllowedOrigin(request, requestUrl) {
  const origin = request.headers.get('Origin');
  if (!origin) return true;

  try {
    const originUrl = new URL(origin);
    if (originUrl.origin === requestUrl.origin) return true;
    return isLocalHost(originUrl.hostname) && isLocalHost(requestUrl.hostname);
  } catch {
    return false;
  }
}

function validateSubmission(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { error: 'The submission payload is invalid.' };
  }

  const schema = FORM_SCHEMAS[payload.form_type];
  if (!schema) return { error: 'This form type is not supported.' };
  if (payload.botcheck) return { error: 'The submission was rejected.' };

  const token = payload['cf-turnstile-response'];
  if (typeof token !== 'string' || !token.trim()) {
    return { error: 'Complete the security check before submitting.', code: 'captcha_missing' };
  }
  if (token.length > 2048) return { error: 'The security token is invalid.', code: 'captcha_invalid' };

  const subject = readText(payload.subject, 'subject', 200, true);
  const fromName = readText(payload.from_name, 'sender name', 120, true);
  const replyToResult = readText(payload.replyto, 'reply email', 254, true);
  if (subject.error || fromName.error || replyToResult.error) {
    return { error: subject.error || fromName.error || replyToResult.error };
  }
  const replyTo = replyToResult.value;
  if (!EMAIL_PATTERN.test(replyTo)) return { error: 'Enter a valid email address.' };

  const fields = {};
  for (const [fieldName, rules] of Object.entries(schema.fields)) {
    const result = readText(payload[fieldName], fieldName, rules.maxLength, rules.required);
    if (result.error) return { error: result.error };
    if (result.value === undefined) continue;
    if (rules.minLength && result.value.length < rules.minLength) {
      return { error: `${fieldName} is too short.` };
    }

    if (rules.email && !EMAIL_PATTERN.test(result.value)) {
      return { error: `Enter a valid ${fieldName.toLowerCase()}.` };
    }
    if (rules.consent && result.value !== 'Agreed') {
      return { error: 'Consent is required before submitting an application.' };
    }
    if (rules.resumeUrl && !isCloudinaryResumeUrl(result.value)) {
      return { error: 'The resume upload link is invalid.' };
    }
    fields[fieldName] = result.value;
  }

  if (payload.form_type === 'contact' && fields.Email.toLowerCase() !== replyTo.toLowerCase()) {
    return { error: 'The reply email must match the contact email.' };
  }
  if (payload.form_type === 'job_application') {
    if (fields['Email Address'].toLowerCase() !== replyTo.toLowerCase()) {
      return { error: 'The reply email must match the application email.' };
    }
    const cleanPhone = fields['Phone Number'].replace(/\s+/g, '');
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      return { error: 'Enter a valid 10-digit Indian mobile number.' };
    }
    if (!/^\d+(?:\.\d+)?\s*LPA$/i.test(fields['Expected CTC'])) {
      return { error: 'Enter a valid expected CTC amount.' };
    }
    if (!/^(?:\d+(?:\.\d+)?\s*LPA|0\s*LPA\s*\(Fresher\))$/i.test(fields['Current CTC'])) {
      return { error: 'Enter a valid current CTC amount.' };
    }
  }

  return {
    value: {
      formType: payload.form_type,
      action: schema.action,
      token: token.trim(),
      providerPayload: {
        subject: subject.value,
        from_name: fromName.value,
        replyto: replyTo,
        ...fields,
        botcheck: '',
      },
    },
  };
}

function readText(value, label, maxLength, required) {
  if (value === undefined || value === null) {
    return required ? { error: `${label} is required.` } : { value: undefined };
  }
  if (typeof value !== 'string') return { error: `${label} must be text.` };

  const normalized = value.trim();
  if (required && !normalized) return { error: `${label} is required.` };
  if (normalized.length > maxLength) return { error: `${label} is too long.` };
  return { value: normalized };
}

function isCloudinaryResumeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'res.cloudinary.com';
  } catch {
    return false;
  }
}

async function parseBoundedJson(request) {
  const contentLength = request.headers.get('Content-Length');
  if (contentLength !== null) {
    const declaredLength = Number(contentLength);
    if (!Number.isFinite(declaredLength) || declaredLength < 0) {
      return { error: 'The request size is invalid.', status: 400 };
    }
    if (declaredLength > MAX_REQUEST_BYTES) {
      return { error: 'The submission is too large.', status: 413 };
    }
  }

  let reader;
  try {
    reader = request.body?.getReader();
  } catch {
    return { error: 'The request body could not be read.', status: 400 };
  }

  const chunks = [];
  let byteLength = 0;
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        byteLength += value.byteLength;
        if (byteLength > MAX_REQUEST_BYTES) {
          await reader.cancel();
          return { error: 'The submission is too large.', status: 413 };
        }
        chunks.push(value);
      }
    } catch {
      return { error: 'The request body could not be read.', status: 400 };
    }
  }

  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let rawBody;
  try {
    rawBody = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return { error: 'The request body must contain valid UTF-8.', status: 400 };
  }

  try {
    return { value: JSON.parse(rawBody) };
  } catch {
    return { error: 'The request body must contain valid JSON.', status: 400 };
  }
}

async function verifyTurnstile(request, requestUrl, token, action, secret) {
  const verifyBody = new URLSearchParams({ secret, response: token });
  const visitorIp = request.headers.get('CF-Connecting-IP');
  if (visitorIp) verifyBody.set('remoteip', visitorIp);

  let response;
  let result;
  try {
    response = await fetch(TURNSTILE_VERIFY_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: verifyBody.toString(),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return { unavailable: true };
    result = await response.json();
  } catch {
    return { unavailable: true };
  }

  if (!result?.success) {
    const codes = Array.isArray(result?.['error-codes']) ? result['error-codes'] : [];
    return { duplicate: codes.includes('timeout-or-duplicate') };
  }

  if (result.hostname !== requestUrl.hostname || result.action !== action) {
    return { invalid: true };
  }

  return { valid: true };
}

async function sendToWeb3Forms(payload, accessKey) {
  let response;
  let result;
  try {
    response = await fetch(WEB3FORMS_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ access_key: accessKey, ...payload }),
      signal: AbortSignal.timeout(10000),
    });
    result = await response.json();
  } catch {
    return false;
  }

  return response.ok && result?.success === true;
}

async function handleSubmit(request, env) {
  if (request.method !== 'POST') {
    return errorResponse(405, 'method_not_allowed', 'Use POST to submit this form.', {
      Allow: 'POST',
    });
  }

  const requestUrl = new URL(request.url);
  if (!hasAllowedOrigin(request, requestUrl)) {
    return errorResponse(403, 'origin_not_allowed', 'This form request is not allowed.');
  }

  const contentType = request.headers.get('Content-Type') || '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    return errorResponse(415, 'unsupported_media_type', 'Submit the form as JSON.');
  }

  const parsed = await parseBoundedJson(request);
  if (parsed.error) return errorResponse(parsed.status, 'invalid_request', parsed.error);

  const validated = validateSubmission(parsed.value);
  if (validated.error) {
    return errorResponse(400, validated.code || 'invalid_submission', validated.error);
  }

  if (!env.TURNSTILE_SECRET || !env.WEB3FORMS_ACCESS_KEY) {
    return errorResponse(
      503,
      'service_not_configured',
      'Form submissions are temporarily unavailable. Please email us directly.'
    );
  }

  const verification = await verifyTurnstile(
    request,
    requestUrl,
    validated.value.token,
    validated.value.action,
    env.TURNSTILE_SECRET
  );

  if (verification.unavailable) {
    return errorResponse(
      502,
      'verification_unavailable',
      'Security verification is temporarily unavailable. Please retry.'
    );
  }
  if (!verification.valid) {
    if (verification.duplicate) {
      return errorResponse(
        409,
        'captcha_expired_or_used',
        'Verification expired or was already used. Please verify again.'
      );
    }
    return errorResponse(403, 'captcha_invalid', 'Verification failed. Please try again.');
  }

  const sent = await sendToWeb3Forms(validated.value.providerPayload, env.WEB3FORMS_ACCESS_KEY);
  if (!sent) {
    return errorResponse(
      502,
      'email_provider_failed',
      'We could not send your submission. Please retry or email us directly.'
    );
  }

  return jsonResponse({ success: true, message: 'Your submission was sent successfully.' });
}

export { handleSubmit };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/submit') return handleSubmit(request, env);
    if (url.pathname.startsWith('/api/')) {
      return errorResponse(404, 'not_found', 'This API route was not found.');
    }
    return env.ASSETS.fetch(request);
  },
};
