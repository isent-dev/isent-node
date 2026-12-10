import type { Camelize } from "./common";

export type ApiKeyPermission = "full_access" | "sending_access";

export interface WireApiKey {
  object: "api_key";
  id: string;
  name: string;
  /** The start of the token, to recognise the key. */
  token_prefix: string;
  permission: ApiKeyPermission;
  /** The one domain a sending_access key may send from; null for all. */
  domain_id: string | null;
  last_used_at: string | null;
  created_at: string;
  /**
   * When the key stops working; null when it never does. Keys from `isent login --web` expire, and a key created with
   * an expiring key expires with it.
   */
  expires_at: string | null;
  /**
   * The API key this key was created with; null when a person created it (in the dashboard or with
   * `isent login --web`). Revoking that key revokes this one too.
   */
  parent_key_id: string | null;
}

export interface WireApiKeyCreated extends WireApiKey {
  /** The API key. Returned only here: store it now. */
  token: string;
}

export interface WireCreateApiKeyBody {
  name: string;
  permission?: ApiKeyPermission;
  domain_id?: string;
  mode?: "live" | "test";
}

export interface ApiKey extends Camelize<WireApiKey> {}
/** A new API key, with its token (returned only once). */
export interface ApiKeyCreated extends Camelize<WireApiKeyCreated> {}

export interface CreateApiKeyParams {
  /** 1 to 100 characters. */
  name: string;
  /** Default full_access. */
  permission?: ApiKeyPermission;
  /** Limit a sending_access key to one domain. */
  domainId?: string;
  /** is_live_ (default) or is_test_ key. */
  mode?: "live" | "test";
}
