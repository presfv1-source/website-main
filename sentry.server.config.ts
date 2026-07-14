import * as Sentry from "@sentry/nextjs";

Sentry.init({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.NODE_ENV,
  tracesSampleRate: 0.1,
  beforeSend(event) {
    if (event.request?.headers) {
      const h = event.request.headers as Record<string, string>;
      delete h.authorization;
      delete h.Authorization;
      delete h.cookie;
      delete h.Cookie;
      delete h["x-twilio-signature"];
      delete h["X-Twilio-Signature"];
    }
    return event;
  },
});
