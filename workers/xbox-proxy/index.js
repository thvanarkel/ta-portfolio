// Returns the most recently played Xbox game.
//
// Every successful lookup is saved in KV (binding XBOX_CACHE). When xbl.io
// fails (e.g. its Microsoft sign-in has expired and it answers 401), the last
// saved game is served instead, so the site never shows an error.
//
// A daily cron trigger checks xbl.io and, if it fails, POSTs a short message
// to ALERT_URL (e.g. an ntfy.sh topic URL) as a reminder to log in at xbl.io.

const CACHE_KEY = 'last-game';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

async function fetchLastGame(env) {
  const response = await fetch('https://xbl.io/api/v2/player/titleHistory', {
    headers: { 'X-Authorization': env.XBOX_API_KEY },
  });

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(`xbl.io returned HTTP ${response.status} with a non-JSON body`);
  }

  const titles = data && data.content && data.content.titles;
  if (!titles) {
    const code = (data && data.code) || response.status;
    throw new Error(`xbl.io returned an unexpected response (code ${code})`);
  }

  const game = titles
    .filter(t => t.type === 'Game' && t.titleHistory?.lastTimePlayed)
    .sort((a, b) => new Date(b.titleHistory.lastTimePlayed) - new Date(a.titleHistory.lastTimePlayed))[0];

  if (!game) throw new Error('xbl.io returned no played games');

  return {
    name: game.name,
    titleId: game.titleId,
    displayImage: (game.displayImage || '').replace('http://', 'https://'),
    lastTimePlayed: game.titleHistory.lastTimePlayed,
  };
}

// Fetches from xbl.io and saves the result; returns { game, error }.
async function refresh(env) {
  try {
    const game = await fetchLastGame(env);
    await env.XBOX_CACHE.put(CACHE_KEY, JSON.stringify(game));
    return { game, error: null };
  } catch (error) {
    return { game: null, error };
  }
}

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, ...extraHeaders },
  });
}

async function sendAlert(env, message) {
  if (!env.ALERT_URL) {
    console.warn(`No ALERT_URL set; alert not sent: ${message}`);
    return;
  }
  await fetch(env.ALERT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain', Title: 'Xbox indicator needs attention' },
    body: message,
  });
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: CORS_HEADERS });
    }

    const { game, error } = await refresh(env);
    if (game) {
      return json(game, 200, { 'Cache-Control': 'public, max-age=300' });
    }

    console.warn(`Serving cached game: ${error.message}`);
    const cached = await env.XBOX_CACHE.get(CACHE_KEY, 'json');
    if (cached) {
      return json({ ...cached, stale: true }, 200, { 'Cache-Control': 'public, max-age=300' });
    }

    return json({ error: error.message }, 502);
  },

  async scheduled(event, env, ctx) {
    const { error } = await refresh(env);
    if (error) {
      ctx.waitUntil(sendAlert(
        env,
        `The Xbox proxy can't reach xbl.io (${error.message}). ` +
        'The site is showing the last cached game. Log in at https://xbl.io to fix it.'
      ));
    }
  },
};
