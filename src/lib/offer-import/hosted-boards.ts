import phenomDomains from '@/assets/employers/phenom.json';

// Phenom serves tenants on their own domains. A user-supplied careers URL
// must never turn an arbitrary site into a target for a POST request.
const domains = new Set<string>(phenomDomains);
export const isPhenomHost = (host: string) => domains.has(host);
export const hiBobTenant = (host: string) => host.match(/^([a-z0-9][a-z0-9-]{0,62})\.careers\.hibob\.com$/)?.[1];
