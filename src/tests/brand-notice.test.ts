import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import Handlebars from 'handlebars';
import { describe, expect, it } from 'vitest';

/**
 * The author notice is a fixed statement, not a translatable or configurable
 * string. It is hard-coded in the sources on purpose: later edits, rebrands,
 * locale work or upstream merges must not change or drop it. Change this
 * constant only when the author changes the notice itself.
 */
const AUTHOR_NOTICE =
  'H-PDF là sản phẩm của tác giả Phạm Văn Long, nghiêm cấm mọi hành vi thương mại.';

const read = (file: string) =>
  readFileSync(path.resolve(process.cwd(), file), 'utf8');
const flatten = (text: string) => text.replace(/\s+/g, ' ').trim();

// Handlebars partials are resolved by file name, exactly as vite-plugin-handlebars
// does at build time. Registering them lets the tests render the real partial
// graph instead of grepping source text.
const partialDir = path.resolve(process.cwd(), 'src', 'partials');
for (const file of readdirSync(partialDir)) {
  if (!file.endsWith('.html')) continue;
  const name = file.replace(/\.html$/, '');
  Handlebars.registerPartial(
    name,
    readFileSync(path.join(partialDir, file), 'utf8')
  );
}

const DESKTOP_CONTEXT = {
  desktop: true,
  simpleMode: true,
  baseUrl: '/',
  brandName: 'H-PDF',
  brandLogo: 'images/h-pdf-logo.svg',
  footerText: '',
  appVersion: '1.0.0',
};

describe('author notice', () => {
  it('is shown in the rendered desktop footer of tool pages', () => {
    const template = Handlebars.compile(
      read(path.join('src', 'partials', 'footer.html'))
    );
    const html = template(DESKTOP_CONTEXT);

    expect(flatten(html)).toContain(AUTHOR_NOTICE);
    expect(html).toContain('data-no-translate');
  });

  it('is shown on the desktop home page', () => {
    const template = Handlebars.compile(read('simple-index.html'));
    const html = template(DESKTOP_CONTEXT);

    expect(flatten(html)).toContain(AUTHOR_NOTICE);
  });

  it('is the footer text of the desktop build', () => {
    const build = flatten(read(path.join('scripts', 'build-desktop.mjs')));

    expect(build).toContain(AUTHOR_NOTICE);
    // The notice must be set after `...process.env` so a build-time
    // VITE_FOOTER_TEXT cannot override the fixed author notice. Match the
    // assignment itself, not a comment that merely mentions the name.
    const envSpreadIndex = build.indexOf('...process.env');
    const footerTextIndex = build.indexOf('VITE_FOOTER_TEXT:');
    expect(envSpreadIndex).toBeGreaterThanOrEqual(0);
    expect(footerTextIndex).toBeGreaterThan(envSpreadIndex);
    expect(build.indexOf('VITE_FOOTER_TEXT:', footerTextIndex + 1)).toBe(-1);
  });
});
