export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(
    message: string,
    options: {
      statusCode?: number;
      code?: string;
      details?: unknown;
      cause?: unknown;
    } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = "AppError";
    this.statusCode = options.statusCode ?? 500;
    this.code = options.code ?? "internal_error";
    this.details = options.details;
  }
}

export class NotImplementedError extends AppError {
  constructor(feature: string) {
    super(`${feature} is scaffolded but not wired to live Decentro calls yet.`, {
      statusCode: 501,
      code: "not_implemented",
    });
    this.name = "NotImplementedError";
  }
}
