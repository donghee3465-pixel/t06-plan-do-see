import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const routeFiles = {'/':'index.html','/app.mjs':'app.mjs','/view-data.mjs':'view-data.mjs','/style.css':'style.css'};
const assets = Object.fromEntries(Object.entries(routeFiles).map(([path,file]) => {
  const extension = file.split('.').pop();
  const mime = {html:'text/html',mjs:'text/javascript',css:'text/css'}[extension];
  return [path,{body:read('./public/'+file),mime:mime+'; charset=utf-8'}];
}));
// Each seed insert is independent and the complete set is applied in one D1 batch.
const seed = read('./seed.sql').trim().split(/;\r?\n/).map(sql => sql.replace(/;$/,'')).filter(Boolean);
const wrapper = `
const assets = ${JSON.stringify(assets)};
const seed = ${JSON.stringify(seed)};
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (seed.length && path.startsWith('/api/')) {
      try {
        const initial = await env.DB.prepare("SELECT id FROM plans LIMIT 1").first();
        if (!initial) await env.DB.batch(seed.map(sql => env.DB.prepare(sql)));
      } catch {
        return Response.json({error:'서버 저장소를 초기화할 수 없습니다.'},{status:503,headers:{'Cache-Control':'no-store'}});
      }
    }
    return app.fetch(request, {DB: env.DB, ASSETS: {fetch: () => {
      const asset = assets[path === '/index.html' ? '/' : path];
      return asset ? new Response(request.method === 'HEAD' ? null : asset.body,
        {headers:{'Content-Type':asset.mime}}) : new Response('Not found',{status:404});
    }}});
  }
};
`;
const assembled = read('./worker.mjs').replace('export default {','const app = {')+wrapper;
for (const name of ['dist/server','dist/.openai','drizzle/meta']) mkdirSync(new URL('./'+name,import.meta.url),{recursive:true});
writeFileSync(new URL('./dist/server/index.js',import.meta.url),assembled);
writeFileSync(new URL('./dist/.openai/hosting.json',import.meta.url),read('./.openai/hosting.json'));

