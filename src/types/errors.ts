/**
 * Every `name` the API can answer with in an error body `{ statusCode, name, message }`
 * (the `ApiError` enum in the OpenAPI document).
 */
export type ApiErrorName =
  | "validation_error"
  | "missing_api_key"
  | "invalid_api_key"
  | "restricted_api_key"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "rate_limit_exceeded"
  | "daily_quota_exceeded"
  | "monthly_quota_exceeded"
  | "plan_limit_reached"
  | "sending_restricted"
  | "daily_limit_reached"
  | "email_not_verified"
  | "sending_paused"
  | "invalid_from_address"
  | "invalid_attachment"
  | "invalid_scheduled_at"
  | "invalid_idempotency_key"
  | "invalid_idempotent_request"
  | "concurrent_idempotent_requests"
  | "invalid_signature"
  | "not_implemented"
  | "internal_server_error";

/**
 * Names the SDK uses for failures that never got an API answer:
 * - `network_error`: the request could not be sent or the connection dropped;
 * - `timeout`: no complete answer within `timeout`;
 * - `aborted`: your `signal` aborted the request;
 * - `unknown_error`: the API answered with an error that is not the usual JSON body.
 */
export type ClientErrorName = "network_error" | "timeout" | "aborted" | "unknown_error";

export type IsentErrorName = ApiErrorName | ClientErrorName;

/** The JSON body of every API error. */
export interface WireApiError {
  statusCode: number;
  name: ApiErrorName;
  message: string;
}
