import {siteRelease} from './site-release.mjs';
import {databaseErrorCode,databaseRecovery,safeDatabaseDetail} from './database-errors.mjs';
import { handleGoogleAuth } from './google-auth.mjs';
import { handleRooms } from './rooms.mjs';
import { handleMigration } from './migration-store.mjs';

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if(url.pathname==='/api/site-health'&&['GET','HEAD'].includes(request.method))return (async()=>{
      const headers={'Cache-Control':'no-store'};
      if(!env.DB||typeof env.DB.prepare!=='function')return Response.json({ok:false,component:'database',code:'DATABASE_BINDING_MISSING'},{status:503,headers});
      try{await env.DB.prepare('SELECT 1 AS ok FROM site_users LIMIT 1').first();return Response.json({ok:true,component:'database'},{headers});}
      catch(error){const code=databaseErrorCode(error)||'DATABASE_ERROR';return Response.json({ok:false,component:'database',code,...databaseRecovery(code),...(code==='DATABASE_ERROR'?{detail:safeDatabaseDetail(error)}:{})},{status:503,headers});}
    })();
    if (url.pathname === '/api/site-version') return Response.json({version:env.CF_VERSION_METADATA?.id||'release-'+siteRelease.release,...siteRelease},{headers:{'Cache-Control':'no-store'}});
    if (url.pathname.startsWith('/api/migration/auth/')) return handleGoogleAuth(request, env);
    if (url.pathname === '/api/migration/rooms' || url.pathname.startsWith('/api/migration/rooms/')) {
      return handleRooms(request, env.DB, url, env);
    }
    if (url.pathname.startsWith('/api/migration/') || url.pathname.startsWith('/api/portal-rules') || url.pathname.startsWith('/api/direct-messages/')) return handleMigration(request, env);
    if (url.pathname === '/') return Response.redirect(new URL('/migration/', url), 302);
    return env.ASSETS.fetch(request);
  },
};
