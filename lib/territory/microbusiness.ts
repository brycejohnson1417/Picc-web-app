type LicensedStore = { licenseNumber?: string | null };

export function microbusinessPinBadge(store: LicensedStore): 'M' | null {
  return store.licenseNumber?.trim().toUpperCase().startsWith('OCM-MICR-') ? 'M' : null;
}

export function filterTerritoryMicrobusinesses<T extends LicensedStore>(stores: T[], showMicrobusinesses = false): T[] {
  return showMicrobusinesses ? stores : stores.filter((store) => !microbusinessPinBadge(store));
}
