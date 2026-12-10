import type { IsentErrorName } from "../types/errors";

export interface IsentErrorInit {
  name: IsentErrorName;
  message: string;
  /** The HTTP status; null when no response arrived. */
  statusCode: number | null;
  requestId?: string | null;
  cause?: unknown;
}

/**
 * Every failure, from the API (`name` is the API's error name, e.g. `validation_error`) or from the client
 * (`network_error`, `timeout`, `aborted`, `unknown_error`). Branch on `name`, not on `message`.
 */
export class IsentError extends Error {
  override readonly name: IsentErrorName;
  readonly statusCode: number | null;
  /** The platform request id from the response headers, when there is one. */
  readonly requestId: string | null;

  constructor(init: IsentErrorInit) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = init.name;
    this.statusCode = init.statusCode;
    this.requestId = init.requestId ?? null;
  }

  toJSON(): { name: IsentErrorName; statusCode: number | null; message: string; requestId: string | null } {
    return { name: this.name, statusCode: this.statusCode, message: this.message, requestId: this.requestId };
  }
}
