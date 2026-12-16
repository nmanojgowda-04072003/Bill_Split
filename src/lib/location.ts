export type Place = { latitude: number; longitude: number; accuracy_m: number };

// Calling this is what makes the browser ask for location permission, so only call it from a user action.
// Resolves to null when the person says no or the device can't find itself; adding a bill never depends on it.
export function getPlace(): Promise<Place | null> {
  return new Promise(resolve => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      p => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy_m: Math.round(p.coords.accuracy) }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  });
}
export const mapsUrl = (p: { latitude: number; longitude: number }) => `https://www.google.com/maps?q=${p.latitude},${p.longitude}`;
