// Cloudflare entry point. Static pages come from web/dist; every /api request goes to one Durable Object,
// which runs the same Express app as server/index.js next to its own database.
import { DurableObject } from 'cloudflare:workers';
import { handleAsNodeRequest } from 'cloudflare:node';

const PORT = 3000;
let server; // the app is loaded once per process, even if the object is recreated

export class Talenmark extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    globalThis.__talenmarkStorage = ctx.storage;
    ctx.blockConcurrencyWhile(async () => {
      server ||= (async () => {
        const { app } = await import('../server/app.js'); app.listen(PORT);
        const jobs = await import('../server/jobs.js'); return jobs;
      })();
      this.jobs = await server;
      if (env.DEMO_DATA === '1' && env.DEMO_PASSWORD) await this.jobs.demo(); else this.jobs.firstAdmin();
      if (!(await ctx.storage.getAlarm())) await ctx.storage.setAlarm(Date.now() + 1000);
    });
  }

  async fetch(request) {
    const res = await handleAsNodeRequest(PORT, request);
    if (request.method !== 'GET') this.ctx.waitUntil(this.jobs.outbox()); // send messages and ERPNext changes promptly
    return res;
  }

  async alarm() {
    await this.ctx.storage.setAlarm(Date.now() + 60_000);
    await this.jobs.minute();
  }
}

export default {
  fetch(request, env) {
    const url = new URL(request.url); const headers = new Headers(request.headers);
    // Set by us, never trusted from the visitor.
    headers.set('X-Forwarded-For', request.headers.get('CF-Connecting-IP') || '0.0.0.0'); headers.set('X-Forwarded-Proto', url.protocol.slice(0, -1));
    return env.TALENMARK.get(env.TALENMARK.idFromName('main'), { locationHint: 'apac' }).fetch(new Request(request, { headers }));
  },
};
