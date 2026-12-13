import React, { useState } from 'react';
import { ExternalLink, Loader2, MapPin, Navigation, Search } from 'lucide-react';

interface Coordinates {
  latitude: number;
  longitude: number;
}

function googleMapsSearchUrl(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function locationErrorMessage(error: GeolocationPositionError): string {
  if (error.code === error.PERMISSION_DENIED) {
    return 'Location permission was denied. You can still search for a place by name.';
  }
  if (error.code === error.POSITION_UNAVAILABLE) {
    return 'Your current location is unavailable right now. Please try again.';
  }
  if (error.code === error.TIMEOUT) {
    return 'Finding your location timed out. Please try again.';
  }
  return 'Unable to find your current location.';
}

export function MapsView() {
  const [place, setPlace] = useState('');
  const [searchUrl, setSearchUrl] = useState<string | null>(null);
  const [coordinates, setCoordinates] = useState<Coordinates | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const query = place.trim();
    if (!query) {
      setErrorMessage('Enter a place name or address to search.');
      setSearchUrl(null);
      return;
    }

    setErrorMessage(null);
    setSearchUrl(googleMapsSearchUrl(query));
  };

  const handleFindLocation = () => {
    if (!navigator.geolocation) {
      setErrorMessage('This browser does not support location access.');
      return;
    }

    setErrorMessage(null);
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoordinates({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
        setIsLocating(false);
      },
      (error) => {
        setErrorMessage(locationErrorMessage(error));
        setIsLocating(false);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    );
  };

  const currentLocationUrl = coordinates
    ? googleMapsSearchUrl(`${coordinates.latitude},${coordinates.longitude}`)
    : null;

  return (
    <div className="flex-1 flex flex-col min-h-0 h-full overflow-y-auto px-6 sm:px-8 py-6 max-w-5xl w-full mx-auto space-y-6">
      <header className="border-b border-white/8 pb-4">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-white flex items-center gap-2.5">
          <MapPin className="w-6 h-6 text-sky-300" />
          <span>Maps</span>
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Search for places or look up your location. Open Google Maps only when you choose a link.
        </p>
      </header>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
        >
          {errorMessage}
        </div>
      )}

      <section className="rounded-2xl border border-white/10 bg-[#121526] p-5 sm:p-6">
        <div className="mb-4 flex items-center gap-2">
          <Search className="h-4 w-4 text-sky-300" />
          <h2 className="text-sm font-semibold text-white">Find a place</h2>
        </div>
        <form onSubmit={handleSearch} className="flex flex-col gap-3 sm:flex-row">
          <label htmlFor="maps-place-search" className="sr-only">
            Place name or address
          </label>
          <input
            id="maps-place-search"
            value={place}
            onChange={(event) => {
              setPlace(event.target.value);
              setSearchUrl(null);
            }}
            placeholder="Search a place or address..."
            maxLength={300}
            className="min-w-0 flex-1 rounded-xl border border-white/12 bg-[#0B0D18] px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-5 py-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-400"
          >
            <Search className="h-4 w-4" />
            Search
          </button>
        </form>
        {searchUrl && (
          <a
            href={searchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-flex items-center gap-2 rounded-xl border border-sky-300/25 bg-sky-300/10 px-4 py-2.5 text-sm font-medium text-sky-100 hover:bg-sky-300/15"
          >
            Open “{place.trim()}” in Google Maps
            <ExternalLink className="h-4 w-4" />
          </a>
        )}
      </section>

      <section className="rounded-2xl border border-white/10 bg-[#121526] p-5 sm:p-6">
        <div className="mb-3 flex items-center gap-2">
          <Navigation className="h-4 w-4 text-indigo-300" />
          <h2 className="text-sm font-semibold text-white">Current location</h2>
        </div>
        <p className="mb-4 text-xs leading-relaxed text-slate-400">
          Your location is requested only when you press the button and is not saved or tracked. Coordinates are sent to Google only if you open the Google Maps link.
        </p>
        <button
          type="button"
          onClick={handleFindLocation}
          disabled={isLocating}
          className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-slate-100 hover:bg-white/10 disabled:cursor-wait disabled:opacity-60"
        >
          {isLocating ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <MapPin className="h-4 w-4" />
          )}
          {isLocating ? 'Finding location...' : 'Find my location'}
        </button>
        {coordinates && currentLocationUrl && (
          <div className="mt-4 flex flex-col gap-3 rounded-xl border border-white/8 bg-[#0B0D18] p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-mono text-xs text-slate-300">
              {coordinates.latitude.toFixed(5)}, {coordinates.longitude.toFixed(5)}
            </p>
            <a
              href={currentLocationUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 text-sm font-medium text-sky-200 hover:text-sky-100"
            >
              Open in Google Maps
              <ExternalLink className="h-4 w-4" />
            </a>
          </div>
        )}
      </section>
    </div>
  );
}
