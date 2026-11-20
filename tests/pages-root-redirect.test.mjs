import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const rootHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const script = rootHtml.match(/<script>\s*([\s\S]*?)\s*<\/script>/i)?.[1];

test('Pages root redirects into the preview under the current repository path', () => {
  assert.ok(script, 'root entry must include its small inline redirect');

  for (const pathname of ['/Business-and-Finance-Club', '/Business-and-Finance-Club/', '/']) {
    let redirectedTo = '';
    const window = {
      location: {
        origin: 'https://pages.example',
        pathname,
        replace(url) { redirectedTo = url; }
      }
    };

    runInNewContext(script, { window, URL });

    const basePath = pathname.endsWith('/') ? pathname : `${pathname}/`;
    const expected = new URL('business-finance-public/', `https://pages.example${basePath}`).href;
    assert.equal(redirectedTo, expected, `unexpected preview destination for ${pathname}`);
  }
});

test('root has a base-path no-script link and does not load auth or backend resources', () => {
  const fallbackHref = rootHtml.match(/<a\s+href=["']([^"']+)["']/i)?.[1];
  assert.equal(fallbackHref, '/Business-and-Finance-Club/business-finance-public/');
  for (const pathname of ['/Business-and-Finance-Club', '/Business-and-Finance-Club/']) {
    assert.equal(
      new URL(fallbackHref, `https://pages.example${pathname}`).href,
      'https://pages.example/Business-and-Finance-Club/business-finance-public/',
      `fallback escaped the project path for ${pathname}`
    );
  }
  assert.doesNotMatch(rootHtml, /<script\b[^>]*\bsrc\s*=/i, 'root must not load an app bundle');
  assert.doesNotMatch(rootHtml, /<link\b[^>]*rel=["']stylesheet/i, 'root must not load app stylesheets');
  assert.doesNotMatch(rootHtml, /src\/main\.js|supabase|login-form|signup-form/i);
});
