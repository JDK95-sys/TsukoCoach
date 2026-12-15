import type { Context } from '@netlify/functions';

// The bundled iOS app runs on its own origin, capacitor://localhost. The site's sign-in
// cookie never reaches the API from there, so the app sends the same Netlify Identity
// access token as a bearer header, and only that origin is given CORS access.
const APP_ORIGIN = 'capacitor://localhost';

const bearer = (request: Request) =>
  /^Bearer ([^\s,]+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
const fromApp = (request: Request) => request.headers.get('origin') === APP_ORIGIN;
/** A bearer request from the app, which no browser sends on its own, so it can't be forged cross-site. */
export const appBearer = (request: Request) => fromApp(request) && Boolean(bearer(request));

/** Where to read the sign-in token: the app's bearer header, otherwise the site's own cookie. */
export function credentials(
  request: Request,
  context: Pick<Context, 'cookies'>,
): Pick<Context, 'cookies'> {
  const token = fromApp(request) ? bearer(request) : undefined;
  if (!token) return context;
  return {
    cookies: { get: (name: string) => (name === 'nf_jwt' ? token : undefined) },
  } as unknown as Pick<Context, 'cookies'>;
}

type Handler = (request: Request, context: Context) => Promise<Response> | Response;
/** Answers the app's CORS preflight and marks responses to the app as readable by it. Other origins are untouched. */
export function withAppCors(handler: Handler): Handler {
  return async (request, context) => {
    if (request.method === 'OPTIONS' && fromApp(request)) {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': APP_ORIGIN,
          'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type',
          'Access-Control-Max-Age': '600',
          Vary: 'Origin',
        },
      });
    }
    const response = await handler(request, context);
    if (fromApp(request)) {
      response.headers.set('Access-Control-Allow-Origin', APP_ORIGIN);
      response.headers.append('Vary', 'Origin');
    }
    return response;
  };
}
