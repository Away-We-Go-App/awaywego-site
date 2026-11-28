// The invitation fragment never chooses a host. Only configured public Away We Go projects receive guest photos.
export function GET() {
  const projects = {
    staging: process.env.AWG_PHOTO_PROJECT_STAGING,
    production: process.env.AWG_PHOTO_PROJECT_PRODUCTION,
  };
  const endpoints: Record<string, string> = {};
  for (const [environment, project] of Object.entries(projects)) {
    if (project && /^[a-z0-9]{20}$/.test(project)) {
      endpoints[environment] = `https://${project}.supabase.co/functions/v1/trip-photo-requests`;
    }
  }
  return Response.json(endpoints, { headers: { "Cache-Control": "no-store" } });
}
