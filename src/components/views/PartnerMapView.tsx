import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { MapPin, Search } from 'lucide-react';
import { BrandFilter, ContactRecord, LeadRecord, PartnerRecord } from '../../types/crm';

interface PartnerMapViewProps {
  brandFilter: BrandFilter;
  partners: PartnerRecord[];
  leads: LeadRecord[];
  contacts: ContactRecord[];
}

interface TerritoryPin {
  id: string;
  kind: 'PARTNER' | 'LEAD' | 'CONTACT';
  workspaceId: 'UPSKILLS' | 'NEXTGEN';
  title: string;
  subtitle: string;
  city?: string;
  lat: number;
  lng: number;
}

const DEFAULT_CENTER = { lat: 20.5937, lng: 78.9629 };
const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';

interface PlaceLike {
  location?: { lat: () => number; lng: () => number } | null;
  displayName?: string | null;
  formattedAddress?: string | null;
  fetchFields: (opts: { fields: string[] }) => Promise<unknown>;
}

interface PlacePrediction {
  placeId: string;
  text: string;
  toPlace: () => PlaceLike;
}

interface PlacesLibraryShape {
  AutocompleteSessionToken: new () => object;
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions: (request: {
      input: string;
      sessionToken?: object;
    }) => Promise<{
      suggestions: {
        placePrediction?: {
          placeId: string;
          text: { toString: () => string };
          toPlace: () => PlaceLike;
        };
      }[];
    }>;
  };
}

function PlacesSearchBar({
  onSelectPlace,
}: {
  onSelectPlace: (loc: { lat: number; lng: number; label: string }) => void;
}) {
  const placesLib = useMapsLibrary('places') as unknown as PlacesLibraryShape | null;
  const map = useMap();
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlacePrediction[]>([]);
  const tokenRef = useRef<object | null>(null);

  useEffect(() => {
    if (!placesLib) return;
    if (!tokenRef.current) {
      tokenRef.current = new placesLib.AutocompleteSessionToken();
    }
  }, [placesLib]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!placesLib || trimmed.length < 3) {
      setSuggestions([]);
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        const request = {
          input: trimmed,
          sessionToken: tokenRef.current ?? undefined,
        };
        const { suggestions: raw } =
          await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions(request);
        const mapped: PlacePrediction[] = [];
        for (const s of raw) {
          if (s.placePrediction) {
            const pred = s.placePrediction;
            mapped.push({
              placeId: pred.placeId,
              text: pred.text.toString(),
              toPlace: () => pred.toPlace(),
            });
          }
        }
        setSuggestions(mapped.slice(0, 6));
      } catch {
        setSuggestions([]);
      }
    }, 320);

    return () => window.clearTimeout(timer);
  }, [placesLib, query]);

  async function handleChoose(pred: PlacePrediction) {
    setSuggestions([]);
    setQuery(pred.text);
    try {
      const place = pred.toPlace();
      await place.fetchFields({ fields: ['location', 'displayName', 'formattedAddress'] });
      const loc = place.location;
      if (loc) {
        const coords = { lat: loc.lat(), lng: loc.lng() };
        map?.panTo(coords);
        map?.setZoom(13);
        onSelectPlace({
          ...coords,
          label: place.displayName || place.formattedAddress || pred.text,
        });
      }
      if (placesLib) {
        tokenRef.current = new placesLib.AutocompleteSessionToken();
      }
    } catch {
      // ignore failed lookup gracefully
    }
  }

  return (
    <div className="relative w-full max-w-md">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search city or institute location..."
          className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-blue-600 focus:outline-none"
        />
      </div>
      {suggestions.length > 0 && (
        <ul className="absolute z-20 mt-1 w-full rounded-md border border-slate-200 bg-white py-1 shadow-lg">
          {suggestions.map((s) => (
            <li key={s.placeId}>
              <button
                type="button"
                onClick={() => handleChoose(s)}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
              >
                <MapPin className="h-3.5 w-3.5 shrink-0 text-blue-700" />
                <span className="truncate">{s.text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function MapViewportController({ target }: { target: { lat: number; lng: number } | null }) {
  const map = useMap();
  const targetLat = target?.lat;
  const targetLng = target?.lng;

  useEffect(() => {
    if (!map || typeof targetLat !== 'number' || typeof targetLng !== 'number') return;
    map.panTo({ lat: targetLat, lng: targetLng });
    map.setZoom(12);
  }, [map, targetLat, targetLng]);

  return null;
}

export function PartnerMapView({
  brandFilter,
  partners,
  leads,
  contacts,
}: PartnerMapViewProps) {
  const [kindFilter, setKindFilter] = useState<'ALL' | 'PARTNER' | 'LEAD' | 'CONTACT'>('ALL');
  const [selectedPin, setSelectedPin] = useState<TerritoryPin | null>(null);
  const [searchPin, setSearchPin] = useState<{ lat: number; lng: number; label: string } | null>(
    null,
  );
  const [focusTarget, setFocusTarget] = useState<{ lat: number; lng: number } | null>(null);

  const pins = useMemo<TerritoryPin[]>(() => {
    const items: TerritoryPin[] = [];
    if (brandFilter !== 'NEXTGEN') {
      for (const p of partners) {
        if (typeof p.lat === 'number' && typeof p.lng === 'number') {
          items.push({
            id: `partner_${p.id}`,
            kind: 'PARTNER',
            workspaceId: 'UPSKILLS',
            title: p.name,
            subtitle: `Partner · Ref ${p.referralCode} (${p.commissionPercent}%)`,
            city: p.city,
            lat: p.lat,
            lng: p.lng,
          });
        }
      }
    }
    for (const l of leads) {
      if (l.archived) continue;
      if (brandFilter !== 'ALL' && l.workspaceId !== brandFilter) continue;
      if (typeof l.lat === 'number' && typeof l.lng === 'number') {
        items.push({
          id: `lead_${l.id}`,
          kind: 'LEAD',
          workspaceId: l.workspaceId,
          title: l.fullName,
          subtitle: `Lead · ${l.status}`,
          city: l.city,
          lat: l.lat,
          lng: l.lng,
        });
      }
    }
    for (const c of contacts) {
      if (c.archived) continue;
      if (brandFilter !== 'ALL' && c.workspaceId !== brandFilter) continue;
      if (typeof c.lat === 'number' && typeof c.lng === 'number') {
        items.push({
          id: `contact_${c.id}`,
          kind: 'CONTACT',
          workspaceId: c.workspaceId,
          title: c.fullName,
          subtitle: `${c.type}${c.organization ? ` · ${c.organization}` : ''}`,
          city: c.city,
          lat: c.lat,
          lng: c.lng,
        });
      }
    }
    return items.filter((item) => kindFilter === 'ALL' || item.kind === kindFilter);
  }, [brandFilter, partners, leads, contacts, kindFilter]);

  const initialCenter = pins[0] ? { lat: pins[0].lat, lng: pins[0].lng } : DEFAULT_CENTER;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Partner & Client Territory Map</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Interactive geographic view of institutional partners, leads, and client locations with live Places lookup.
          </p>
        </div>
        <div className="flex flex-wrap gap-1 rounded-md border border-slate-200 bg-white p-1">
          {(['ALL', 'PARTNER', 'LEAD', 'CONTACT'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKindFilter(k)}
              className={`rounded px-2.5 py-1.5 text-xs font-medium ${
                kindFilter === k
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {k === 'ALL' ? 'All Pins' : k.charAt(0) + k.slice(1).toLowerCase() + 's'}
            </button>
          ))}
        </div>
      </div>

      {!MAPS_API_KEY ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          Google Maps API key (`VITE_GOOGLE_MAPS_API_KEY`) is not configured in this environment.
        </div>
      ) : (
        <APIProvider apiKey={MAPS_API_KEY}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <PlacesSearchBar
              onSelectPlace={(loc) => {
                setSearchPin(loc);
                setFocusTarget({ lat: loc.lat, lng: loc.lng });
              }}
            />
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-blue-700" />
                Partners
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-600" />
                Contacts
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-600" />
                Leads
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="h-[520px] overflow-hidden rounded-lg border border-slate-200 bg-slate-100 lg:col-span-9">
              <GoogleMap
                defaultCenter={initialCenter}
                defaultZoom={pins.length > 0 ? 6 : 5}
                mapId="DEMO_MAP_ID"
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                gestureHandling="greedy"
                className="h-full w-full"
              >
                <MapViewportController target={focusTarget} />

                {pins.map((pin) => {
                  const bg =
                    pin.kind === 'PARTNER'
                      ? '#1D4ED8'
                      : pin.kind === 'CONTACT'
                        ? '#059669'
                        : '#D97706';
                  return (
                    <AdvancedMarker
                      key={pin.id}
                      position={{ lat: pin.lat, lng: pin.lng }}
                      title={pin.title}
                      onClick={() => setSelectedPin(pin)}
                    >
                      <Pin background={bg} borderColor="#FFFFFF" glyphColor="#FFFFFF" />
                    </AdvancedMarker>
                  );
                })}

                {searchPin && (
                  <AdvancedMarker
                    position={{ lat: searchPin.lat, lng: searchPin.lng }}
                    title={searchPin.label}
                  >
                    <Pin background="#0F172A" borderColor="#FFFFFF" glyphColor="#FFFFFF" />
                  </AdvancedMarker>
                )}

                {selectedPin && (
                  <InfoWindow
                    position={{ lat: selectedPin.lat, lng: selectedPin.lng }}
                    onCloseClick={() => setSelectedPin(null)}
                  >
                    <div className="min-w-[180px] p-1 text-slate-900">
                      <div className="text-xs font-semibold">{selectedPin.title}</div>
                      <div className="mt-0.5 text-[11px] text-slate-600">
                        {selectedPin.subtitle}
                      </div>
                      {selectedPin.city && (
                        <div className="mt-0.5 text-[11px] text-slate-500">{selectedPin.city}</div>
                      )}
                      <div className="mt-1 font-mono text-[10px] text-slate-400">
                        {selectedPin.workspaceId}
                      </div>
                    </div>
                  </InfoWindow>
                )}
              </GoogleMap>
            </div>

            <div className="max-h-[520px] overflow-y-auto rounded-lg border border-slate-200 bg-white p-3 lg:col-span-3">
              <div className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Mapped Locations ({pins.length})
              </div>
              {pins.length === 0 ? (
                <p className="px-1 py-6 text-xs text-slate-500">
                  Add latitude &amp; longitude coordinates to partners, leads, or contacts to plot them on the territory map.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {pins.map((pin) => (
                    <button
                      key={pin.id}
                      type="button"
                      onClick={() => {
                        setSelectedPin(pin);
                        setFocusTarget({ lat: pin.lat, lng: pin.lng });
                      }}
                      className={`w-full rounded-md border px-3 py-2 text-left transition-colors ${
                        selectedPin?.id === pin.id
                          ? 'border-blue-600 bg-blue-50'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="truncate text-xs font-semibold text-slate-900">{pin.title}</div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">
                        {pin.subtitle}
                      </div>
                      {pin.city && (
                        <div className="mt-0.5 text-[10px] text-slate-400">{pin.city}</div>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </APIProvider>
      )}
    </div>
  );
}
