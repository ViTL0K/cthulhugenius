import {handleGeography} from './geography.mjs';
import {handleStructure} from './world-structure.mjs';
import {handleBackup} from './world-backup.mjs';
import {handleHistory} from './world-history.mjs';
import {ensureAtlas} from './atlas-schema.mjs';
import {fail,json,id,keys,body,owner} from './atlas-core.mjs';
import {handleAssets} from './atlas-assets.mjs';
import {handleMaps} from './atlas-maps.mjs';
import {handleRoutes} from './atlas-routes.mjs';
import {handleAccess,handleNotes,handleExploration,publicSearch,publicExport} from './atlas-access.mjs';
import {handleMaterialUses} from './world-library.mjs';
export async function handleAtlas(request,ctx,access,parts,url){
 await ensureAtlas(ctx.db);
 switch(parts[0]){
  case'examples':owner(access);if(parts[1]!=='scientific-bureau')fail('Приклад не знайдено.',404);return (await import('./scientific-bureau.mjs')).handleBureau(request,ctx,access);
  case'geography':return handleGeography(request,ctx,access,parts.slice(1),url);
  case'structure':return handleStructure(request,ctx,access,parts.slice(1),url);
  case'backup':return handleBackup(request,ctx,access,parts.slice(1));
  case'history':return handleHistory(request,ctx,access,parts.slice(1),url);
  case'assets':return handleAssets(request,ctx,access,parts.slice(1),url);
  case'maps':return handleMaps(request,ctx,access,parts.slice(1),url);
  case'routes':return handleRoutes(request,ctx,access,parts.slice(1),url);
  case'access':return handleAccess(request,ctx,access,parts.slice(1),url);
  case'notes':return handleNotes(request,ctx,access,parts.slice(1),url);
  case'exploration':return handleExploration(request,ctx,access,url);
  case'search':if(request.method==='GET')return json({results:await publicSearch(ctx,access,url)});break;
  case'export':if(request.method==='GET')return json(await publicExport(ctx,access,url));break;
  case'material-uses':return handleMaterialUses(request,ctx,access,parts[1]);
  case'participants':{
   if(!access.owner||request.method!=='GET')fail('Учасники недоступні.',403);const game=url.searchParams.get('game_id');if(game)id(game);
   return json({participants:(await ctx.db.prepare('SELECT DISTINCT m.user_id,m.display_name,m.game_id FROM game_members m JOIN game_worlds g ON g.game_id=m.game_id WHERE g.world_id=?'+(game?' AND m.game_id=?':'')).bind(access.world.id,...(game?[game]:[])).all()).results});
  }
 }
 fail('Розділ атласу не знайдено.',404);
}
