export const relayPattern = /^https:\/\/[a-z0-9]{20}\.supabase\.co\/functions\/v1\/trip-photo-requests$/;

export function invitation(info) {
  if (typeof info.tripTitle !== 'string' || !info.tripTitle.trim()) throw new Error('Missing trip title');
  const owner = info.ownerName && info.ownerName !== 'The organizer' ? info.ownerName : 'the organizer';
  const named = owner !== 'the organizer';
  const start = new Date(info.startDate + 'T00:00:00Z');
  const end = new Date(info.endDate + 'T00:00:00Z');
  const format = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  return {
    owner,
    title: info.tripTitle,
    dates: start <= end ? format.formatRange(start, end) : null,
    intro: named ? `${owner} would love your photos for this trip book.` : 'You’ve been invited to share photos for this trip book.',
    consent: `${named ? owner : 'The organizer'} will receive a copy of each photo to keep and use in their trip book. Uncollected uploads expire after 72 hours.`,
  };
}
