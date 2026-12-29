interface CapacitorLike {
  isNativePlatform?: () => boolean;
}

export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as { Capacitor?: CapacitorLike }).Capacitor;
  return cap?.isNativePlatform?.() === true;
}
