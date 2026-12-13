/**
 * Launch-cohort media is intentionally local: the UI must never depend on a
 * third-party image host to render an investor listing. These records are
 * display metadata only; they cannot authorize a listing or an ASA.
 */
export const LAUNCH_ASSET_MEDIA = Object.freeze({
  DNV1008: { imageUrl: '/assets/danville/danville-1.webp', source: 'Google Maps satellite preview' },
  DNV109: { imageUrl: '/assets/danville/danville-2.webp', source: 'Google Maps satellite preview' },
  DNV1104: { imageUrl: '/assets/danville/danville-3.webp', source: 'Google Maps satellite preview' },
  DNV20TN: { imageUrl: '/assets/danville/danville-4.webp', source: 'Google Maps satellite preview' },
  DNV27BD: { imageUrl: '/assets/danville/danville-5.webp', source: 'Google Maps satellite preview' },
  DNV39VA: { imageUrl: '/assets/danville/danville-6.webp', source: 'Google Maps satellite preview' },
  ECSOLAR: { imageUrl: '/assets/ecsolar/ecsolar-array.webp', source: 'ECO Systems LLC Solar media archive' },
  LUNADOME: { imageUrl: '/assets/lunadome/dome-day-drone.webp', source: 'lunadome.com' },
});

export const getLaunchAssetMedia = (property = {}) => {
  const record = LAUNCH_ASSET_MEDIA[String(property.assetUnit || '').trim().toUpperCase()];
  return record || null;
};

export const withLaunchAssetMedia = (property = {}) => {
  const media = getLaunchAssetMedia(property);
  if (!media) return property;
  return {
    ...property,
    thumbnail: property.thumbnail || media.imageUrl,
    listingImageSource: media.source,
  };
};
