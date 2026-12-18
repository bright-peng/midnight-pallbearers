import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';

const page = new URL('../fallbearers_the_abyss.html', import.meta.url);
const html = readFileSync(page, 'utf8');
const scripts = Array.from(html.matchAll(/<script\s+src="(\.\/assets\/[^"]+)"><\/script>/g), ([, src]) => new URL(src, page));
const cssPath = html.match(/<link\s+rel="stylesheet"\s+href="(\.\/assets\/[^"]+)"/)?.[1];

assert.deepEqual(scripts.map(url => url.pathname.split('/').pop()), ['audio.js', 'levels.js', 'game.js']);
assert.ok(cssPath, '缺少游戏样式链接');
for (const url of [...scripts, new URL(cssPath, page)]) {
  const body = readFileSync(url);
  const version = createHash('sha256').update(body).digest('hex').slice(0, 10);
  assert.equal(url.searchParams.get('v'), version, `缓存版本未更新: ${url.pathname}`);
}

export function runGameScripts(sandbox, beforeLoad = '') {
  const context = vm.createContext(sandbox);
  const marker = '  window.onload = function () {';
  scripts.forEach((url, i) => {
    let source = readFileSync(url, 'utf8');
    if (i === scripts.length - 1 && beforeLoad) {
      assert.ok(source.includes(marker), '找不到游戏初始化代码');
      source = source.replace(marker, beforeLoad + marker);
    }
    vm.runInContext(source, context, { filename: url.pathname });
  });
}
