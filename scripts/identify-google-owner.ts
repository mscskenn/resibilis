import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { OAuth2Client } from 'google-auth-library';

const [clientId, ownerEmail, extra] = process.argv.slice(2);
if (!clientId || !/^[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(clientId) || !ownerEmail || extra) {
  console.error('Run npm run identify:owner -- <Google Web Client ID> <owner Google email>.');
  process.exit(1);
}

const port = 4174;
const origin = `http://localhost:${port}`;
const nonce = randomBytes(32).toString('base64url');
const google = new OAuth2Client(clientId);
const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Identify the ResiBilis owner</title><body><main><h1>Identify the ResiBilis owner</h1>
<p>Use the Google account that will own the preview.</p><div id="signin"></div><p id="status" role="status"></p></main>
<script src="https://accounts.google.com/gsi/client"></script>
<script>
  const status = document.getElementById('status');
  google.accounts.id.initialize({client_id: ${JSON.stringify(clientId)}, nonce: ${JSON.stringify(nonce)}, callback: async ({credential}) => {
    status.textContent = 'Verifying your Google account…';
    try {
      const response = await fetch('/owner', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({credential})});
      const result = await response.json();
      status.textContent = result.message;
    } catch { status.textContent = 'Could not finish. Try again.'; }
  }});
  google.accounts.id.renderButton(document.getElementById('signin'), {theme:'outline', size:'large', text:'signin_with'});
</script></body></html>`;

const server = createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (request.method === 'GET' && request.url === '/') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page);
    return;
  }
  if (request.method !== 'POST' || request.url !== '/owner' || request.headers.origin !== origin) {
    response.writeHead(404).end();
    return;
  }

  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > 16_384) throw new Error('Invalid credential size.');
      chunks.push(chunk);
    }
    const { credential } = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { credential?: unknown };
    if (typeof credential !== 'string') throw new Error('Missing credential.');
    const identity = (await google.verifyIdToken({ idToken: credential, audience: clientId })).getPayload();
    if (!identity || !('nonce' in identity) || identity.nonce !== nonce || !identity.email_verified
      || identity.email?.toLowerCase() !== ownerEmail.toLowerCase()) throw new Error('Account did not match.');

    console.log(`Verified RESIBILIS_GOOGLE_SUBJECT=${identity.sub}`);
    response.end(JSON.stringify({ message: 'Owner verified. Return to the setup terminal.' }), () => {
      server.close();
      server.closeIdleConnections();
    });
  } catch {
    response.writeHead(403).end(JSON.stringify({ message: 'Could not verify that account. Choose the owner account and try again.' }));
  }
});

server.listen(port, 'localhost', () => console.log(`Open ${origin} and sign in as the preview owner.`));
server.setTimeout(15_000);
setTimeout(() => server.close(), 10 * 60 * 1000).unref();
