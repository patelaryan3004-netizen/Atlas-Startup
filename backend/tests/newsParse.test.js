import { describe, it, expect } from 'vitest';
import { parseFeed, parseDate } from '../src/news/parse.js';
import { plainText, excerptOf, decodeEntities } from '../src/news/text.js';
import { canonicalUrl } from '../src/news/urls.js';

describe('feed parsing', () => {
  it('reads RSS: title, link, guid, publication time, categories and summary, as plain text', () => {
    const xml = `<rss><channel><item><title>Fish &amp; Chips raises $5m</title><link>https://a.example/x/</link><guid isPermaLink="false">abc</guid>
      <pubDate>Wed, 09 Dec 2026 23:31:33 +0000</pubDate><category><![CDATA[Funding]]></category><description><![CDATA[<p>Hello <b>world</b></p><script>alert(1)</script>]]></description></item></channel></rss>`;
    const { format, items } = parseFeed(xml);
    expect(format).toBe('rss');
    expect(items[0]).toMatchObject({ title: 'Fish & Chips raises $5m', link: 'https://a.example/x/', guid: 'abc', published: '2026-12-09T23:31:33.000Z', categories: ['Funding'], description: 'Hello world' });
  });

  it('reads Atom: the alternate link, published vs updated kept apart', () => {
    const xml = `<feed><entry><id>urn:1</id><title>Story</title><link rel="self" href="https://a.example/self"/><link rel="alternate" href="https://a.example/s"/>
      <published>2026-12-10T03:29:00Z</published><updated>2026-12-10T05:00:00Z</updated><summary>Visit the link to read more.</summary></entry></feed>`;
    const { format, items } = parseFeed(xml);
    expect(format).toBe('atom');
    expect(items[0]).toMatchObject({ link: 'https://a.example/s', published: '2026-12-10T03:29:00.000Z', modified: '2026-12-10T05:00:00.000Z' });
  });

  it('refuses text that is not a feed, and gives no date for a missing or invalid one', () => {
    expect(() => parseFeed('<html><body>nope</body></html>')).toThrow(/not an RSS or Atom feed/);
    expect(parseDate('not a date')).toBeNull();
    expect(parseDate('')).toBeNull();
    expect(parseDate(undefined)).toBeNull();
    const { items } = parseFeed('<rss><channel><item><title>No date</title><link>https://a.example/n</link></item></channel></rss>');
    expect(items[0].published).toBeNull();
  });
});

describe('text from outside is only ever text', () => {
  it('strips markup, scripts, control characters and decodes entities', () => {
    expect(plainText('<p>One&nbsp;<a href="javascript:x">two</a></p><style>b{}</style><script>evil()</script>\u0007 three &lt;b&gt;')).toBe('One two three <b>');
    expect(decodeEntities('&#8217; &#x2019; &unknown;')).toBe('’ ’ &unknown;');
  });
  it('cuts an excerpt at a word', () => {
    const e = excerptOf('word '.repeat(100), 40);
    expect(e.length).toBeLessThanOrEqual(41);
    expect(e.endsWith('…')).toBe(true);
    expect(excerptOf('short')).toBe('short');
  });
});

describe('the address a story has', () => {
  it('drops tracking and fragments, keeps the publisher host for the link, and ignores www and a trailing slash for identity', () => {
    const a = canonicalUrl('http://WWW.Example.com/a/b/?utm_source=x&b=2&a=1#top');
    const b = canonicalUrl('https://example.com/a/b?a=1&b=2&fbclid=zzz');
    expect(a.url).toBe('https://www.example.com/a/b/?a=1&b=2');
    expect(a.key).toBe(b.key);
  });
  it('turns a relative link into one against the feed, and refuses links that are not web pages', () => {
    expect(canonicalUrl('/p/1', 'https://a.example/feed/').url).toBe('https://a.example/p/1');
    for (const bad of ['javascript:alert(1)', 'data:text/html,hi', 'ftp://a.example/x', 'https://u:p@a.example/x', 'not a url', '', null, 'https://localhost/x']) expect(canonicalUrl(bad), String(bad)).toBeNull();
  });
});
