import { CORS_HEADERS } from './workbookCore.ts';
import { WorkbookRoom, type WorkerEnv } from './workbookRoom.ts';

export { WorkbookRoom };

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      const id = env.WORKBOOK_ROOM.idFromName('default');
      const stub = env.WORKBOOK_ROOM.get(id);
      return stub.fetch(request);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('yield-sheet-online cloud API is running. Visit /api/health', {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        ...CORS_HEADERS,
      },
    });
  },
};
