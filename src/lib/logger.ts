import { sendInternalAlert } from "@/lib/email";

type LogLevel = "debug" | "info" | "warn" | "error" | "fatal";

interface LogContext {
  [key: string]: unknown;
}

interface LogPayload {
  level: LogLevel;
  message: string;
  context?: LogContext;
  error?: unknown;
  timestamp: string;
}

const isProd = process.env.NODE_ENV === "production";

function serializeError(err: unknown): Record<string, unknown> {
  if (err instanceof Error) {
    return {
      name: err.name,
      message: err.message,
      stack: err.stack,
      ...(err as unknown as Record<string, unknown>),
    };
  }
  if (typeof err === "object" && err !== null) {
    return err as Record<string, unknown>;
  }
  return { value: String(err) };
}

function emit(payload: LogPayload): void {
  const line = {
    ...payload,
    ...(payload.error ? { error: serializeError(payload.error) } : {}),
  };

  const json = JSON.stringify(line);

  if (payload.level === "error" || payload.level === "fatal") {
    console.error(json);
  } else if (payload.level === "warn") {
    console.warn(json);
  } else if (payload.level === "info") {
    console.info(json);
  } else {
    if (!isProd) console.debug(json);
  }
}

export const logger = {
  debug(message: string, context?: LogContext): void {
    emit({ level: "debug", message, context, timestamp: new Date().toISOString() });
  },
  info(message: string, context?: LogContext): void {
    emit({ level: "info", message, context, timestamp: new Date().toISOString() });
  },
  warn(message: string, context?: LogContext): void {
    emit({ level: "warn", message, context, timestamp: new Date().toISOString() });
  },
  error(message: string, error?: unknown, context?: LogContext): void {
    emit({ level: "error", message, error, context, timestamp: new Date().toISOString() });
  },
  fatal(message: string, error?: unknown, context?: LogContext): void {
    emit({ level: "fatal", message, error, context, timestamp: new Date().toISOString() });
    if (isProd) {
      const body = [
        `FATAL: ${message}`,
        context ? `Context: ${JSON.stringify(context, null, 2)}` : "",
        error ? `Error: ${JSON.stringify(serializeError(error), null, 2)}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      void sendInternalAlert(`[FATAL] ${message}`, body, { immediate: true });
    }
  },
};

export type Logger = typeof logger;
