// Gate launches only; known atlas places, materials and hero positions are unaffected.
export function gate(settings,games){const selected=games.filter(g=>settings.required_games.includes(g.game_id)),done=selected.filter(g=>g.outcome==='success'||settings.count_failure&&g.outcome==='failure').length,total=selected.length,ready=settings.mode==='none'||settings.mode==='manual'&&settings.manual_ready||settings.mode==='all'&&total>0&&done===total||settings.mode==='threshold'&&done>=settings.threshold;return {ready,done,total};}
export async function assertCampaignLaunch(db,userId,gameId){
 if(!await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='campaigns'").first())return;
 const rows=(await db.prepare("SELECT c.*,w.owner_id FROM campaigns c JOIN worlds w ON w.id=c.world_id WHERE json_extract(c.settings,'$.final_game')=?").bind(gameId).all()).results;
 let relevant=false;
 for(const c of rows){const s=JSON.parse(c.settings);if(!s.block_launch||s.final_game!==gameId||c.owner_id===userId){if(c.owner_id===userId)relevant=true;continue;}const member=await db.prepare('SELECT 1 AS ok FROM campaign_members WHERE campaign_id=? AND user_id=?').bind(c.id,userId).first();if(!member)continue;relevant=true;const games=(await db.prepare('SELECT game_id,outcome FROM campaign_games WHERE campaign_id=?').bind(c.id).all()).results;if(!gate(s,games).ready)throw Object.assign(Error(s.explanation||'Ведучий ще не відкрив фінальну справу.'),{status:423});}
 if(rows.some(c=>JSON.parse(c.settings).block_launch)&&!relevant)throw Object.assign(Error('Фінальна пригода доступна учасникам відповідної кампанії.'),{status:403});
}
