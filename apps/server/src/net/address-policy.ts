import ipaddr from 'ipaddr.js';

/** Entscheidet, ob eine IP-Adresse als Ziel eines ausgehenden Abrufs erlaubt ist. */
export type AddressPolicy = (address: string) => boolean;

/**
 * Erlaubt nur öffentliche Unicast-Adressen. Verweigert u. a. private, lokale,
 * Link-Local-, CGNAT-, Multicast- und reservierte Bereiche sowie IPv6-Tunnel-
 * und Übersetzungsbereiche, in denen sich private IPv4-Adressen verstecken können.
 */
export const publicOnlyPolicy: AddressPolicy = (address) => {
  if (!ipaddr.isValid(address)) return false;
  let parsed = ipaddr.parse(address);
  if (parsed.kind() === 'ipv6' && (parsed as ipaddr.IPv6).isIPv4MappedAddress()) {
    parsed = (parsed as ipaddr.IPv6).toIPv4Address();
  }
  return parsed.range() === 'unicast';
};

export class BlockedAddressError extends Error {
  constructor(public readonly host: string) {
    super(`Adresse nicht erlaubt: ${host} zeigt auf ein privates oder lokales Netz`);
    this.name = 'BlockedAddressError';
  }
}
