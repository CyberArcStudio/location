import { createHash } from 'node:crypto';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const revision = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16);
export async function* filesIn(directory, prefix = '') {
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a,b)=>a.name.localeCompare(b.name))) {
    const name = prefix + entry.name;
    if (entry.isDirectory()) yield* filesIn(join(directory, entry.name), name + '/');
    else yield name;
  }
}

// Run after deployment key injection, so key rotations also invalidate app.js.
// Filenames stay stable for Pages packaging; URLs identify the actual bytes.
export async function stampRelease(directory) {
  const version = async name => revision(await readFile(join(directory, name)));
  const engine = await version('assets/cesium/index.js');
  const replaceURL = (text, path, hash) => text.replace(
    new RegExp(path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:\\?v=[^\\s"\'`<>]+)?', 'g'),
    path + '?v=' + hash
  );
  let app = await readFile(join(directory, 'app.js'), 'utf8');
  app = replaceURL(app, './assets/cesium/index.js', engine);
  await writeFile(join(directory, 'app.js'), app);
  const appVersion = revision(app);
  let bootstrap = await readFile(join(directory, 'bootstrap.js'), 'utf8');
  bootstrap = replaceURL(bootstrap, './assets/cesium/index.js', engine);
  bootstrap = replaceURL(bootstrap, './app.js', appVersion);
  await writeFile(join(directory, 'bootstrap.js'), bootstrap);
  const versions = {
    'bootstrap.js': revision(bootstrap),
    'ui-language.js': await version('ui-language.js'),
    'style.css': await version('style.css'),
    'mark.svg': await version('mark.svg'),
  };
  for await (const name of filesIn(directory)) {
    if (!name.endsWith('.html')) continue;
    const path = join(directory, name);
    const html = await readFile(path, 'utf8');
    const stamped = html.replace(/((?:\.\.\/|\.\/)*)(bootstrap\.js|ui-language\.js|style\.css|mark\.svg)(?:\?v=[^\s"'<>]+)?/g,
      (_, prefix, asset) => prefix + asset + '?v=' + versions[asset]);
    await writeFile(path, stamped);
  }
  return { app: appVersion, ...versions };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await stampRelease(resolve(process.argv[2] || 'dist'));
  console.log('Updated content-based resource versions.');
}
