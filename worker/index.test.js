import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import worker from './index.js';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function contactSubmission(overrides = {}) {
  return {
    form_type: 'contact',
    'cf-turnstile-response': 'valid-turnstile-token',
    subject: 'New Project Inquiry: Engineering — Alex Morgan',
    from_name: 'Alex Morgan',
    replyto: 'alex@example.com',
    Name: 'Alex Morgan',
    Email: 'alex@example.com',
    Company: 'Acme Inc.',
    'Project Scope': 'Custom Software & Architecture',
    Message: 'We need help with a new software platform.',
    ...overrides,
  };
}

function applicationSubmission(overrides = {}) {
  return {
    form_type: 'job_application',
    'cf-turnstile-response': 'valid-turnstile-token',
    subject: 'Evolvia Tech | New Job Application: Engineer',
    from_name: 'Evolvia Tech',
    replyto: 'candidate@example.com',
    'Position Applied': 'Engineer',
    'Candidate Name': 'Alex Morgan',
    'Email Address': 'candidate@example.com',
    'Phone Number': '9876543210',
    'Total Experience': '3-5 years',
    'Highest Qualification': 'B.E/B.Tech',
    'Current CTC': '8 LPA',
    'Expected CTC': '12 LPA',
    'Resume Link': 'https://res.cloudinary.com/evolvia/resume.pdf',
    'Resume File Name': 'alex-morgan.pdf (200 KB)',
    'About Candidate': 'Frontend engineer with React experience.',
    'Consent Stored': 'Agreed',
    ...overrides,
  };
}

function requestFor(payload, options = {}) {
  return new Request('https://evolvia.example/api/submit', {
    method: options.method || 'POST',
    headers: {
      Origin: 'https://evolvia.example',
      'Content-Type': options.contentType || 'application/json',
      ...(options.headers || {}),
    },
    body: options.rawBody ?? JSON.stringify(payload),
  });
}

const env = {
  TURNSTILE_SECRET: 'test-turnstile-secret',
  WEB3FORMS_ACCESS_KEY: 'test-web3forms-key',
  ASSETS: { fetch: async () => new Response('asset') },
};

function mockSuccessfulProviders() {
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes('/siteverify')) {
      return Response.json({ success: true, hostname: 'evolvia.example', action: 'contact' });
    }
    return Response.json({ success: true, message: 'Email sent successfully.' });
  };
  return calls;
}

test('forwards a valid contact form after verifying Turnstile', async () => {
  const calls = mockSuccessfulProviders();
  const request = requestFor(contactSubmission(), {
    headers: { 'CF-Connecting-IP': '203.0.113.5' },
  });

  const response = await worker.fetch(request, env);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(calls.length, 2);
  const verificationBody = new URLSearchParams(calls[0].init.body);
  assert.equal(verificationBody.get('secret'), env.TURNSTILE_SECRET);
  assert.equal(verificationBody.get('remoteip'), '203.0.113.5');
  const forwardedBody = JSON.parse(calls[1].init.body);
  assert.equal(forwardedBody.access_key, env.WEB3FORMS_ACCESS_KEY);
  assert.equal(forwardedBody.Message, 'We need help with a new software platform.');
  assert.equal(forwardedBody['cf-turnstile-response'], undefined);
  assert.equal(forwardedBody.form_type, undefined);
});

test('rejects unsupported API methods and routes', async () => {
  const getRequest = new Request('https://evolvia.example/api/submit', {
    headers: { Origin: 'https://evolvia.example' },
  });
  const methodResponse = await worker.fetch(getRequest, env);
  assert.equal(methodResponse.status, 405);
  assert.equal(methodResponse.headers.get('Allow'), 'POST');

  const missingRoute = new Request('https://evolvia.example/api/missing');
  const routeResponse = await worker.fetch(missingRoute, env);
  assert.equal(routeResponse.status, 404);

  const spaRoute = new Request('https://evolvia.example/careers/some-role');
  const assetResponse = await worker.fetch(spaRoute, env);
  assert.equal(assetResponse.status, 200);
  assert.equal(await assetResponse.text(), 'asset');
});

test('forwards the Cloudinary resume link in a valid application', async () => {
  const calls = mockSuccessfulProviders();
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes('/siteverify')) {
      return Response.json({
        success: true,
        hostname: 'evolvia.example',
        action: 'job_application',
      });
    }
    return Response.json({ success: true });
  };

  const response = await worker.fetch(requestFor(applicationSubmission()), env);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(JSON.parse(calls[1].init.body)['Resume Link'], 'https://res.cloudinary.com/evolvia/resume.pdf');
});

test('rejects a missing CAPTCHA token without contacting providers', async () => {
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return Response.json({ success: true });
  };

  const response = await worker.fetch(
    requestFor(contactSubmission({ 'cf-turnstile-response': '' })),
    env
  );
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.code, 'captcha_missing');
  assert.equal(fetchCount, 0);
});

test('rejects invalid tokens and does not forward the form', async () => {
  let web3formsCalled = false;
  globalThis.fetch = async (input) => {
    if (String(input).includes('/siteverify')) {
      return Response.json({ success: false, 'error-codes': ['invalid-input-response'] });
    }
    web3formsCalled = true;
    return Response.json({ success: true });
  };

  const response = await worker.fetch(requestFor(contactSubmission()), env);
  const body = await response.json();

  assert.equal(response.status, 403);
  assert.equal(body.code, 'captcha_invalid');
  assert.equal(web3formsCalled, false);
});

test('rejects expired or already-used Turnstile tokens', async () => {
  globalThis.fetch = async () =>
    Response.json({ success: false, 'error-codes': ['timeout-or-duplicate'] });

  const response = await worker.fetch(requestFor(contactSubmission()), env);
  const body = await response.json();

  assert.equal(response.status, 409);
  assert.equal(body.code, 'captcha_expired_or_used');
});

test('rejects invalid fields before CAPTCHA verification', async () => {
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return Response.json({ success: true });
  };

  const response = await worker.fetch(
    requestFor(contactSubmission({ Email: 'invalid-email' })),
    env
  );
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.code, 'invalid_submission');
  assert.equal(fetchCount, 0);
});

test('rejects oversized and non-JSON requests', async () => {
  const oversized = requestFor(contactSubmission(), {
    headers: { 'Content-Length': '17000' },
  });
  const oversizedResponse = await worker.fetch(oversized, env);
  assert.equal(oversizedResponse.status, 413);

  const mediaTypeResponse = await worker.fetch(
    requestFor(contactSubmission(), { contentType: 'text/plain' }),
    env
  );
  assert.equal(mediaTypeResponse.status, 415);
});

test('returns an error when Web3Forms does not confirm submission', async () => {
  let call = 0;
  globalThis.fetch = async () => {
    call += 1;
    if (call === 1) {
      return Response.json({ success: true, hostname: 'evolvia.example', action: 'contact' });
    }
    return Response.json({ success: false, message: 'Provider rejection.' }, { status: 400 });
  };

  const response = await worker.fetch(requestFor(contactSubmission()), env);
  const body = await response.json();

  assert.equal(response.status, 502);
  assert.equal(body.code, 'email_provider_failed');
});

test('rejects duplicate requests when Siteverify marks the token as used', async () => {
  let verificationCount = 0;
  let emailCount = 0;
  globalThis.fetch = async (input) => {
    if (String(input).includes('/siteverify')) {
      verificationCount += 1;
      return verificationCount === 1
        ? Response.json({ success: true, hostname: 'evolvia.example', action: 'contact' })
        : Response.json({ success: false, 'error-codes': ['timeout-or-duplicate'] });
    }
    emailCount += 1;
    return Response.json({ success: true });
  };

  const first = await worker.fetch(requestFor(contactSubmission()), env);
  const second = await worker.fetch(requestFor(contactSubmission()), env);

  assert.equal(first.status, 200);
  assert.equal(second.status, 409);
  assert.equal(emailCount, 1);
});
