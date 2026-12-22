import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, Navigation, Search, Star, Users, ZoomIn } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import {
  filterEgyptGovernorates,
  normalizeArabicLocationText,
  normalizeEgyptGovernorate,
  tryMatchEgyptGovernorate,
} from '../lib/egyptGovernorates';
import {
  CITIES,
  distanceKm,
  GENERATED_ASSETS,
  getCityCoordinates,
  SPECIALTIES,
  t,
} from '../lib/i18n';
import { getCloudinaryImageUrl } from '../lib/cloudinaryUrl';
import { getNeonStyleVars, hasNeonEffect } from '../lib/permissions';
import {
  getAvatarImageStyle,
  getAvatarShapeClass,
  getCoverImageStyle,
  normalizeProfileMediaStyle,
} from '../lib/profileMedia';
import { BidiText } from './BidiText';
import { ImageLightboxModal } from './ImageLightboxModal';
import { PhotographerNameBadge } from './PhotographerNameBadge';

export const SearchView: React.FC = () => {
  const {
    lang,
    photographers,
    packages,
    platformSettings,
    navigateTo,
    searchInitialQuery,
    notifyToast,
  } = useApp();

  const searchConfig = platformSettings?.searchConfig;
  const hasUserInteracted = useRef(false);

  const [queryText, setQueryText] = useState(searchInitialQuery || '');
  const [city, setCity] = useState(searchConfig?.defaultCity || '');
  const [specialty, setSpecialty] = useState(searchConfig?.defaultSpecialty || '');
  const [minPrice, setMinPrice] = useState(searchConfig?.defaultMinPrice || '');
  const [maxPrice, setMaxPrice] = useState(searchConfig?.defaultMaxPrice || '');
  const [sortBy, setSortBy] = useState<'rating' | 'price_asc' | 'followers' | 'distance'>(
    searchConfig?.defaultSort || 'rating'
  );
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [previewAvatar, setPreviewAvatar] = useState<{
    src: string;
    title: string;
    subtitle?: string;
  } | null>(null);

  useEffect(() => {
    if (!searchConfig || hasUserInteracted.current) return;
    setCity(searchConfig.defaultCity || '');
    setSpecialty(searchConfig.defaultSpecialty || '');
    setMinPrice(searchConfig.defaultMinPrice || '');
    setMaxPrice(searchConfig.defaultMaxPrice || '');
    setSortBy(searchConfig.defaultSort || 'rating');
  }, [searchConfig]);

  const enableRatings = platformSettings?.enableRatings !== false;
  const showSearchInput = searchConfig?.showSearchInput !== false;
  const showSpecialtyFilter = searchConfig?.showSpecialtyFilter !== false;
  const showCityFilter = searchConfig?.showCityFilter !== false;
  const showPriceFilter = searchConfig?.showPriceFilter !== false;
  const showRatingSort = searchConfig?.showRatingSort !== false;
  const showFollowersSort = searchConfig?.showFollowersSort !== false;
  const showLocationSort = searchConfig?.showLocationSort !== false;

  const availableSpecialties = useMemo(() => {
    const allowed = searchConfig?.allowedSpecialties;
    if (Array.isArray(allowed) && allowed.length > 0) {
      return SPECIALTIES.filter((s) => allowed.includes(s.ar));
    }
    return SPECIALTIES;
  }, [searchConfig?.allowedSpecialties]);

  const availableCities = useMemo(() => {
    const allowed = filterEgyptGovernorates(searchConfig?.allowedCities);
    if (allowed.length > 0) {
      return CITIES.filter((c) => allowed.includes(c.ar));
    }
    return CITIES;
  }, [searchConfig?.allowedCities]);

  const requestLocation = () => {
    if (!navigator.geolocation) {
      notifyToast(
        lang === 'ar' ? 'المتصفح لا يدعم تحديد الموقع' : 'Geolocation is not supported',
        'error'
      );
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        hasUserInteracted.current = true;
        setUserCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setSortBy('distance');
        notifyToast(
          lang === 'ar' ? 'تم تحديد موقعك لترتيب النتائج' : 'Location enabled for distance sort',
          'success'
        );
      },
      () => {
        notifyToast(
          lang === 'ar' ? 'لم يتم منح صلاحية الموقع' : 'Location permission denied',
          'error'
        );
      }
    );
  };

  const results = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    const min = minPrice ? Number(minPrice) : 0;
    const max = maxPrice ? Number(maxPrice) : Infinity;
    const allowedPkgIds = Array.isArray(searchConfig?.allowedPackageIds)
      ? searchConfig.allowedPackageIds
      : [];
    const allowedSpecs = Array.isArray(searchConfig?.allowedSpecialties)
      ? searchConfig.allowedSpecialties
      : [];
    const allowedCts = filterEgyptGovernorates(searchConfig?.allowedCities);
    const normalizedFilterCity = city ? tryMatchEgyptGovernorate(city)?.ar || city : '';
    const queryMatchedGov = q ? tryMatchEgyptGovernorate(q) : null;

    const filtered = photographers
      .filter((p) => p.isActive && (!p.visibility || p.visibility === 'PUBLIC'))
      .filter((p) => {
        const photogCity = normalizeEgyptGovernorate(p.city, 'القاهرة');
        const photogAreas = filterEgyptGovernorates(p.workAreas, photogCity);
        if (allowedPkgIds.length > 0 && !allowedPkgIds.includes(p.currentPackageId)) {
          return false;
        }
        if (allowedSpecs.length > 0) {
          const matchesAllowedSpec = (p.specialties || []).some((s) =>
            allowedSpecs.includes(s)
          );
          if (!matchesAllowedSpec) return false;
        }
        if (
          allowedCts.length > 0 &&
          !allowedCts.includes(photogCity) &&
          !photogAreas.some((area) => allowedCts.includes(area))
        ) {
          return false;
        }
        if (q) {
          const hay = normalizeArabicLocationText(
            `${p.displayName} ${p.username || ''} ${p.publicId || ''} ${photogCity} ${photogAreas.join(' ')} ${(p.specialties || []).join(' ')} ${p.bio || ''}`
          );
          const qNorm = normalizeArabicLocationText(q);
          const textMatches = hay.includes(qNorm) || (p.publicId || '').toLowerCase().includes(q) || (p.username || '').toLowerCase().includes(q.replace(/^@+/, ''));
          const govMatches =
            queryMatchedGov !== null &&
            (photogCity === queryMatchedGov.ar || photogAreas.includes(queryMatchedGov.ar));
          if (!textMatches && !govMatches) return false;
        }
        if (
          normalizedFilterCity &&
          photogCity !== normalizedFilterCity &&
          !photogAreas.includes(normalizedFilterCity)
        ) {
          return false;
        }
        if (specialty && !(p.specialties || []).includes(specialty)) return false;
        const price = p.startingPrice || 0;
        if (price < min || price > max) return false;
        return true;
      });

    const sorted = filtered.sort((a, b) => {
      if (sortBy === 'price_asc') {
        return (a.startingPrice || 0) - (b.startingPrice || 0);
      }
      if (sortBy === 'followers') {
        const fDiff = (b.followersCount || 0) - (a.followersCount || 0);
        if (fDiff !== 0) return fDiff;
        return (b.rating || 0) - (a.rating || 0);
      }
      if (sortBy === 'distance' && userCoords) {
        const ca = getCityCoordinates(a.city);
        const cb = getCityCoordinates(b.city);
        const da = ca ? distanceKm(userCoords.lat, userCoords.lng, ca.lat, ca.lng) : 99999;
        const db = cb ? distanceKm(userCoords.lat, userCoords.lng, cb.lat, cb.lng) : 99999;
        return da - db;
      }
      return (b.rating || 0) - (a.rating || 0);
    });

    const cap =
      typeof searchConfig?.maxResults === 'number' && searchConfig.maxResults > 0
        ? searchConfig.maxResults
        : 60;

    return sorted.slice(0, cap);
  }, [
    photographers,
    queryText,
    city,
    specialty,
    minPrice,
    maxPrice,
    sortBy,
    userCoords,
    searchConfig,
  ]);

  const resetFilters = () => {
    hasUserInteracted.current = false;
    setQueryText('');
    setCity(searchConfig?.defaultCity || '');
    setSpecialty(searchConfig?.defaultSpecialty || '');
    setMinPrice(searchConfig?.defaultMinPrice || '');
    setMaxPrice(searchConfig?.defaultMaxPrice || '');
    setSortBy(searchConfig?.defaultSort || 'rating');
  };

  const hasAnyFilterToolbar =
    showSearchInput ||
    showSpecialtyFilter ||
    showCityFilter ||
    showPriceFilter ||
    showRatingSort ||
    showFollowersSort ||
    showLocationSort;

  const pageTitle =
    lang === 'ar'
      ? searchConfig?.titleAr || t(lang, 'searchTitle')
      : searchConfig?.titleEn || t(lang, 'searchTitle');

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 min-h-screen">
      <div className="mb-6">
        <h1 className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-zinc-50">
          {pageTitle}
        </h1>
      </div>

      {/* Filters Toolbar (Governed by Admin Settings) */}
      {hasAnyFilterToolbar && (
        <div className="border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 rounded-2xl p-4 sm:p-5 mb-8 space-y-4">
          {(showSearchInput || showSpecialtyFilter || showCityFilter || showPriceFilter) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              {showSearchInput && (
                <div className="lg:col-span-2 flex items-center gap-2 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950">
                  <Search className="w-4 h-4 text-zinc-400 shrink-0" />
                  <input
                    type="text"
                    value={queryText}
                    onChange={(e) => {
                      hasUserInteracted.current = true;
                      setQueryText(e.target.value);
                    }}
                    placeholder={t(lang, 'searchPlaceholder')}
                    className="w-full bg-transparent text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none"
                  />
                </div>
              )}

              {showSpecialtyFilter && (
                <select
                  value={specialty}
                  onChange={(e) => {
                    hasUserInteracted.current = true;
                    setSpecialty(e.target.value);
                  }}
                  className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100"
                >
                  <option value="">{t(lang, 'allSpecialties')}</option>
                  {availableSpecialties.map((s) => (
                    <option key={s.ar} value={s.ar}>
                      {lang === 'ar' ? s.ar : s.en}
                    </option>
                  ))}
                </select>
              )}

              {showCityFilter && (
                <select
                  value={city}
                  onChange={(e) => {
                    hasUserInteracted.current = true;
                    setCity(e.target.value);
                  }}
                  className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100"
                >
                  <option value="">{t(lang, 'allCities')}</option>
                  {availableCities.map((c) => (
                    <option key={c.ar} value={c.ar}>
                      {lang === 'ar' ? c.ar : c.en}
                    </option>
                  ))}
                </select>
              )}

              {showPriceFilter && (
                <>
                  <input
                    type="number"
                    min="0"
                    value={minPrice}
                    onChange={(e) => {
                      hasUserInteracted.current = true;
                      setMinPrice(e.target.value);
                    }}
                    placeholder={t(lang, 'minPrice')}
                    className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100 tabular-nums"
                  />

                  <input
                    type="number"
                    min="0"
                    value={maxPrice}
                    onChange={(e) => {
                      hasUserInteracted.current = true;
                      setMaxPrice(e.target.value);
                    }}
                    placeholder={t(lang, 'maxPrice')}
                    className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100 tabular-nums"
                  />
                </>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-100 dark:border-zinc-800">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-zinc-500">{t(lang, 'sortBy')}:</span>
              <div className="flex items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg">
                {showRatingSort && (
                  <button
                    onClick={() => {
                      hasUserInteracted.current = true;
                      setSortBy('rating');
                    }}
                    className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                      sortBy === 'rating'
                        ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-sm'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {t(lang, 'sortRating')}
                  </button>
                )}
                {showFollowersSort && (
                  <button
                    onClick={() => {
                      hasUserInteracted.current = true;
                      setSortBy('followers');
                    }}
                    className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                      sortBy === 'followers'
                        ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-sm'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {lang === 'ar' ? 'الأكثر متابعة' : 'Most Followed'}
                  </button>
                )}
                <button
                  onClick={() => {
                    hasUserInteracted.current = true;
                    setSortBy('price_asc');
                  }}
                  className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                    sortBy === 'price_asc'
                      ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-sm'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {t(lang, 'sortPriceLow')}
                </button>
              </div>

              {showLocationSort && (
                <button
                  onClick={requestLocation}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                    sortBy === 'distance' && userCoords
                      ? 'border-amber-600 text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30'
                      : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>{t(lang, 'enableLocation')}</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-3 text-xs text-zinc-500">
              <span className="tabular-nums">
                <BidiText>{results.length}</BidiText> {lang === 'ar' ? 'نتيجة' : 'results'}
              </span>
              <button
                onClick={resetFilters}
                className="text-zinc-700 dark:text-zinc-300 hover:underline cursor-pointer"
              >
                {t(lang, 'resetFilters')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Results Grid */}
      {results.length === 0 ? (
        <div className="border border-dashed border-zinc-200 dark:border-zinc-800 rounded-2xl py-16 text-center space-y-3">
          <p className="text-sm text-zinc-500 dark:text-zinc-400">{t(lang, 'noResults')}</p>
          <button
            onClick={resetFilters}
            className="px-4 py-2 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold cursor-pointer"
          >
            {t(lang, 'resetFilters')}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {results.map((photog) => {
            const pkg = packages.find((p) => p.id === photog.currentPackageId);
            const coords = userCoords ? getCityCoordinates(photog.city) : null;
            const km =
              userCoords && coords
                ? Math.round(distanceKm(userCoords.lat, userCoords.lng, coords.lat, coords.lng))
                : null;
            const neonCard = hasNeonEffect(photog, packages, platformSettings);
            const neonVars = getNeonStyleVars(photog, packages, platformSettings);
            return (
              <article
                key={photog.uid}
                style={neonVars as React.CSSProperties | undefined}
                className={`border bg-white dark:bg-zinc-900 rounded-2xl overflow-hidden flex flex-col justify-between ${
                  neonCard ? 'kadr-neon-card' : 'border-zinc-200 dark:border-zinc-800'
                }`}
              >
                <div>
                  <div className="relative group aspect-[4/3] bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => navigateTo('profile', { photographerId: photog.uid })}
                      className="block w-full h-full cursor-pointer"
                    >
                      <img
                        src={getCloudinaryImageUrl(photog.coverUrl || photog.avatarUrl || GENERATED_ASSETS.landscape, 'thumb')}
                        alt={photog.displayName}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        decoding="async"
                        style={getCoverImageStyle(photog.mediaStyle)}
                        className="w-full h-full object-cover"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewAvatar({
                          src: photog.coverUrl || photog.avatarUrl || GENERATED_ASSETS.landscape,
                          title: photog.displayName,
                          subtitle: photog.city,
                        })
                      }
                      aria-label={lang === 'ar' ? 'تكبير صورة الغلاف' : 'Enlarge cover photo'}
                      className="absolute top-2.5 end-2.5 w-8 h-8 rounded-full bg-black/55 hover:bg-black/80 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-zoom-in"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="p-5 space-y-2.5">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewAvatar({
                            src: photog.avatarUrl || GENERATED_ASSETS.avatarLead,
                            title: photog.displayName,
                            subtitle: photog.city,
                          })
                        }
                        aria-label={
                          lang === 'ar'
                            ? `تكبير صورة ${photog.displayName}`
                            : `Enlarge ${photog.displayName} photo`
                        }
                        className={`relative group/avatar w-10 h-10 overflow-hidden border border-zinc-200 dark:border-zinc-700 shrink-0 cursor-zoom-in hover:ring-2 hover:ring-amber-500 transition-all ${getAvatarShapeClass(
                          normalizeProfileMediaStyle(photog.mediaStyle, 'circle').avatarShape
                        )}`}
                      >
                        <img
                          src={getCloudinaryImageUrl(photog.avatarUrl || GENERATED_ASSETS.avatarLead, 'avatar')}
                          alt={photog.displayName}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          decoding="async"
                          style={getAvatarImageStyle(photog.mediaStyle)}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute inset-0 bg-black/0 group-hover/avatar:bg-black/30 transition-colors flex items-center justify-center">
                          <ZoomIn className="w-3.5 h-3.5 text-white opacity-0 group-hover/avatar:opacity-100 transition-opacity" />
                        </span>
                      </button>
                      <div className="min-w-0 flex-1">
                        <button
                          onClick={() => navigateTo('profile', { photographerId: photog.uid })}
                          className="text-base font-bold text-zinc-900 dark:text-zinc-50 block text-start hover:underline cursor-pointer max-w-full"
                        >
                          <PhotographerNameBadge
                            name={photog.displayName}
                            photographer={photog}
                            packages={packages}
                            platformSettings={platformSettings}
                            lang={lang}
                          />
                        </button>
                        {(photog.username || photog.publicId) && (
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-num text-zinc-500 dark:text-zinc-400">
                            {photog.username && <BidiText>@{photog.username}</BidiText>}
                            {photog.publicId && <BidiText>ID: {photog.publicId}</BidiText>}
                          </div>
                        )}
                        <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 truncate">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3" />
                            {photog.city}
                          </span>
                          {km !== null && (
                            <>
                              <span aria-hidden="true">·</span>
                              <BidiText className="font-mono-num">{km} km</BidiText>
                            </>
                          )}
                          {enableRatings && ((photog.reviewsCount || 0) + (photog.profileRatingsCount || 0)) > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 font-mono-num text-zinc-700 dark:text-zinc-300">
                                <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                                <BidiText>{(photog.rating || 0).toFixed(1)}</BidiText>
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-mono-num text-zinc-700 dark:text-zinc-300">
                            <Users className="w-3 h-3" />
                            <BidiText>{(photog.followersCount || 0).toLocaleString()}</BidiText>
                          </span>
                        </div>
                      </div>
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate">
                      {(photog.specialties || []).join(' · ')}
                    </p>
                  </div>
                </div>
                <div className="px-5 pb-5 pt-2 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
                  <div className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                    {photog.startingPrice ? (
                      <BidiText>
                        {photog.startingPrice} {photog.currency || 'EGP'}
                      </BidiText>
                    ) : pkg ? (
                      lang === 'ar' ? (
                        pkg.nameAr
                      ) : (
                        pkg.nameEn
                      )
                    ) : (
                      ''
                    )}
                  </div>
                  <button
                    onClick={() => navigateTo('profile', { photographerId: photog.uid })}
                    className="px-3.5 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold cursor-pointer"
                  >
                    {t(lang, 'viewProfile')}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
      <ImageLightboxModal
        open={Boolean(previewAvatar)}
        src={previewAvatar?.src || ''}
        title={previewAvatar?.title}
        subtitle={previewAvatar?.subtitle}
        onClose={() => setPreviewAvatar(null)}
      />
    </main>
  );
};
