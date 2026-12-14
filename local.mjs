import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import worker from './worker.mjs';

export function openDatabase(path, seed = '') {
  const sqlite = new DatabaseSync(path);
  sqlite.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');
  sqlite.exec(readFileSync(new URL('./migrations/0001_schema.sql', import.meta.url), 'utf8'));
  if (seed && !sqlite.prepare('SELECT 1 FROM plans LIMIT 1').get()) {
    sqlite.exec('BEGIN');
    try {
      sqlite.exec(seed);
      sqlite.exec('COMMIT');
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  }
  const db = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      const bind = (...args) => ({
        all: () => ({results: statement.all(...args)}),
        run: () => ({meta: statement.run(...args)})
      });
      return {...bind(), bind};
    },
    batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const result = statements.map(statement => statement.all());
        sqlite.exec('COMMIT');
        return result;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    }
  };
  return {db, close: () => sqlite.close()};
}

const assets = new Map([
  ['/', ['index.html','text/html']],
  ['/index.html', ['index.html','text/html']],
  ['/app.mjs', ['app.mjs','text/javascript']],
  ['/view-data.mjs', ['view-data.mjs','text/javascript']],
  ['/style.css', ['style.css','text/css']]
]);

export function startServer(db, port = 0) {
  const server = createServer(async (incoming, outgoing) => {
    try {
      const url = new URL(incoming.url, 'http://' + incoming.headers.host);
      const buffers = [];
      let bytes = 0;
      for await (const chunk of incoming) {
        bytes += chunk.length;
        if (bytes > 64000) { outgoing.writeHead(413).end(); return; }
        buffers.push(chunk);
      }
      const body = buffers.length ? Buffer.concat(buffers) : undefined;
      const request = new Request(url, {method: incoming.method,headers: incoming.headers,body});
      const response = await worker.fetch(request, {
        DB: db, ASSETS: {fetch: () => {
          const asset = assets.get(url.pathname);
          if (!asset) return new Response('Not Found', {status:404});
          const [file, type] = asset;
          return new Response(readFileSync(new URL('./public/' + file, import.meta.url)),
            {headers:{'Content-Type': type + '; charset=utf-8'}});
        }}
      });
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(incoming.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
    } catch {
      outgoing.writeHead(400).end();
    }
  });
  return new Promise(resolve => server.listen(port, process.env.BIND_HOST || '127.0.0.1', () => resolve(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const {db} = openDatabase(process.env.DB_PATH || 'diary.sqlite');
  const server = await startServer(db, Number(process.env.PORT || 8787));
  console.log('Plan-Do-See: http://127.0.0.1:' + server.address().port);
}

