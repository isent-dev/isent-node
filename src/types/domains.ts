import type { Camelize } from "./common";

export type DomainStatus = "not_started" | "pending" | "verified" | "temporary_failure" | "failed";

export interface WireDnsRecord {
  record: "ownership" | "dkim" | "spf" | "dmarc" | "receiving" | "tracking";
  type: "TXT" | "MX" | "CNAME";
  name: string;
  value: string;
  priority: number | null;
  /** "Auto" unless the record needs a specific TTL. */
  ttl: string;
  status: DomainStatus;
  required: boolean;
}

export interface WireDomain {
  object: "domain";
  id: string;
  name: string;
  status: DomainStatus;
  region: string;
  sending: boolean;
  receiving: boolean;
  /** The DNS host, detected from the nameservers. */
  dns_provider: string | null;
  open_tracking: boolean;
  click_tracking: boolean;
  tls: "opportunistic" | "enforced";
  tracking_subdomain: string | null;
  /** The MAIL FROM domain, e.g. send.mail.acme.com. */
  return_path: string;
  ip_pool: "shared" | "dedicated";
  dedicated_ip_id: string | null;
  created_at: string;
  last_checked_at: string | null;
  verified_at: string | null;
  /** The DNS records to publish. Left out of lists. */
  records?: WireDnsRecord[];
}

export interface WireCreateDomainBody {
  name: string;
  region?: string;
  return_path?: string;
  open_tracking?: boolean;
  click_tracking?: boolean;
  tls?: "opportunistic" | "enforced";
  tracking_subdomain?: string;
  receiving?: boolean;
}

export interface WireUpdateDomainBody {
  open_tracking?: boolean;
  click_tracking?: boolean;
  tls?: "opportunistic" | "enforced";
  tracking_subdomain?: string | null;
  sending?: boolean;
  receiving?: boolean;
  ip_pool?: "shared" | "dedicated";
  dedicated_ip_id?: string | null;
}

export interface DnsRecord extends Camelize<WireDnsRecord> {}
export interface Domain extends Camelize<WireDomain> {}

export interface CreateDomainParams {
  /** e.g. mail.acme.com */
  name: string;
  /** A sending region such as us-east-1. Defaults to the API's first region. */
  region?: string;
  /** MAIL FROM subdomain, default "send". */
  returnPath?: string;
  openTracking?: boolean;
  clickTracking?: boolean;
  tls?: "opportunistic" | "enforced";
  /** Subdomain for branded open and click tracking links, e.g. "links". */
  trackingSubdomain?: string;
  receiving?: boolean;
}

export interface UpdateDomainParams {
  openTracking?: boolean;
  clickTracking?: boolean;
  tls?: "opportunistic" | "enforced";
  /** Subdomain for branded open and click tracking links, e.g. "links"; null removes it. */
  trackingSubdomain?: string | null;
  sending?: boolean;
  receiving?: boolean;
  /** Send from the shared pool or your dedicated IP in the domain's region. */
  ipPool?: "shared" | "dedicated";
  dedicatedIpId?: string | null;
}
