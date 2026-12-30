const express = require('express');
const request = require('supertest');
const {createCommunityRouter}=require('../router');
const {createSafetyService}=require('../safety-service');
const {createIdentityService,validateIdentityEnvironment}=require('../identity-service');
const {createScreening}=require('../screening');
const {CommunityError}=require('../database');
const {runOnce}=require('../worker');
const ID='10000000-0000-4000-8000-000000000001';
const KEY='20000000-0000-4000-8000-000000000001';
const secret='s'.repeat(40);
function setup(){const db=jest.fn().mockResolvedValue([]),identity=jest.fn().mockImplementation(async path=>path==='/resolve'?{proof:'internal-only'}:[]),safety=jest.fn().mockResolvedValue({received:true});const app=express();app.use(express.json(),createCommunityRouter({db,identity,safety}));return{app,db,identity,safety};}
const reads=['/username/status','/posts/mine','/moderator/tags','/me','/tags','/posts',`/posts/${ID}`,`/posts/${ID}/comments`,'/care/threads',`/care/threads/${ID}/messages`,'/professional/cases','/professional/queue',`/professional/cases/${ID}/revisions`,'/professional/alerts','/professional/reveals'];
const writes=[['/posts',{title:'Synthetic',body:'Synthetic text',tags:[]}],['/posts/edit',{id:ID,title:'Edited',body:'Text',tags:[]}],['/comments',{postId:ID,body:'Reply'}],['/comments/edit',{id:ID,body:'Edit'}],['/reports',{id:ID,targetType:'post',category:'worried'}],['/help',{id:ID,targetType:'post'}],['/care/respond',{id:ID,kind:'okay'}],['/care/messages',{id:ID,body:'Private text'}],['/professional/claim',{id:ID}],['/posts/remove',{id:ID}],['/comments/remove',{id:ID}],['/devices',{token:'synthetic-device'}],['/devices/remove',{token:'synthetic-device'}]];
describe('community transport boundaries',()=>{
 test.each(reads)('%s requires authentication',async path=>{const {app,db}=setup();expect((await request(app).get(path)).status).toBe(401);expect(db).not.toHaveBeenCalled();});
 test.each(reads)('%s forwards only an internally resolved proof',async path=>{const {app,identity}=setup();const r=await request(app).get(path).set('Authorization','Bearer synthetic');expect(r.status).toBe(200);expect(identity).toHaveBeenCalledWith('/resolve',{token:'synthetic'});expect(JSON.stringify(r.body)).not.toContain('internal-only');});
 test.each(writes)('%s authenticates writes and rejects injected internal fields',async(path,body)=>{const {app}=setup();expect((await request(app).post(path).send(body)).status).toBe(401);expect((await request(app).post(path).set('Authorization','Bearer synthetic').send({...body,requestKey:KEY,author_id:ID})).status).toBe(400);});
 test.each(writes)('%s accepts the documented shape',async(path,body)=>{const {app}=setup();expect((await request(app).post(path).set('Authorization','Bearer synthetic').send({...body,requestKey:KEY})).status).toBe(200);});
 test('screening fields from clients are rejected',async()=>{const {app,safety}=setup();const r=await request(app).post('/posts').set('Authorization','Bearer synthetic').send({requestKey:KEY,title:'Title',body:'Body',tags:[],tier:'normal'});expect(r.status).toBe(400);expect(safety).not.toHaveBeenCalled();});
 test('internal failures never echo submitted identity or database statements',async()=>{const {app,db}=setup();db.mockRejectedValue(new Error('SELECT auth_user_id secret_name private_phone'));const r=await request(app).get('/me').set('Authorization','Bearer synthetic');expect(r.status).toBe(503);expect(JSON.stringify(r.body)).not.toMatch(/SELECT|private_phone|auth_user_id|secret_name/);});
 test('professional decisions remain on runtime, never worker write paths',async()=>{const {app,db,safety}=setup();safety.mockResolvedValue({text:'Cleaned reason'});const r=await request(app).post('/professional/assess_case').set('Authorization','Bearer synthetic').send({requestKey:KEY,id:ID,reason:'Reason',eligible:true});expect(r.status).toBe(200);expect(db).toHaveBeenCalledWith('community_private.professional_action',['internal-only','assess_case',expect.objectContaining({reason:'Cleaned reason'})]);});
 test('enrolment does not return proof',async()=>{const {app}=setup();const r=await request(app).post('/enrol').set('Authorization','Bearer synthetic').send({noticeVersion:'v1'});expect(r.body).toEqual({enrolled:true});});
});

describe('community round-trip reduction (#6)',()=>{
 function setupRoundTrips({tagsCacheTtlMs,resolveImpl}={}){
  const db=jest.fn().mockImplementation(async(name,args=[])=>{await new Promise(r=>setTimeout(r,20));return name==='community_private.read_api'&&args[1]==='tags'?[{id:ID,name:'Synthetic',slug:'synthetic'}]:[];});
  const identity=jest.fn().mockImplementation(async(path,body)=>{await new Promise(r=>setTimeout(r,20));if(path==='/resolve')return resolveImpl?resolveImpl(body):{proof:`proof-for-${body.token}`};return[];});
  const safety=jest.fn().mockResolvedValue({text:'Cleaned tag'});
  const app=express();app.use(express.json(),createCommunityRouter({db,identity,safety,...(tagsCacheTtlMs===undefined?{}:{tagsCacheTtlMs})}));
  const resolves=()=>identity.mock.calls.filter(([path])=>path==='/resolve').length;
  const tagReads=()=>db.mock.calls.filter(([name,args])=>name==='community_private.read_api'&&args[1]==='tags').length;
  return{app,db,identity,safety,resolves,tagReads};
 }
 test('concurrent identical requests share one resolve and one tags read',async()=>{
  const {app,resolves,tagReads}=setupRoundTrips();
  const rs=await Promise.all([1,2,3].map(()=>request(app).get('/tags').set('Authorization','Bearer synthetic')));
  expect(rs.map(r=>r.status)).toEqual([200,200,200]);
  expect(rs[0].body).toEqual([{id:ID,name:'Synthetic',slug:'synthetic'}]);
  expect(JSON.stringify(rs[0].body)).not.toContain('proof-for');
  expect(resolves()).toBe(1); expect(tagReads()).toBe(1);
 });
 test('sequential tags hits keep a fresh resolve but skip the tags read',async()=>{
  const {app,resolves,tagReads}=setupRoundTrips();
  expect((await request(app).get('/tags').set('Authorization','Bearer synthetic')).status).toBe(200);
  expect((await request(app).get('/tags').set('Authorization','Bearer synthetic')).status).toBe(200);
  expect(resolves()).toBe(2); expect(tagReads()).toBe(1);
 });
 test('cached tags expire after the configured TTL',async()=>{
  const {app,tagReads}=setupRoundTrips({tagsCacheTtlMs:500});
  await request(app).get('/tags').set('Authorization','Bearer synthetic');
  await request(app).get('/tags').set('Authorization','Bearer synthetic');
  expect(tagReads()).toBe(1);
  await new Promise(r=>setTimeout(r,600));
  await request(app).get('/tags').set('Authorization','Bearer synthetic');
  expect(tagReads()).toBe(2);
 });
 test('saving a moderator tag invalidates the cached tags',async()=>{
  const {app,tagReads}=setupRoundTrips();
  await request(app).get('/tags').set('Authorization','Bearer synthetic');
  expect(tagReads()).toBe(1);
  const r=await request(app).post('/moderator/tags').set('Authorization','Bearer synthetic').send({slug:'synthetic',name:'Synthetic tag',active:true});
  expect(r.status).toBe(200);
  await request(app).get('/tags').set('Authorization','Bearer synthetic');
  expect(tagReads()).toBe(2);
 });
 test('concurrent requests with different tokens are never coalesced',async()=>{
  const {app,db,resolves}=setupRoundTrips();
  const [a,b]=await Promise.all([
   request(app).get('/me').set('Authorization','Bearer token-a'),
   request(app).get('/me').set('Authorization','Bearer token-b'),
  ]);
  expect([a.status,b.status]).toEqual([200,200]); expect(resolves()).toBe(2);
  const proofs=db.mock.calls.filter(([name])=>name==='community_private.read_api').map(([,args])=>args[0]).sort();
  expect(proofs).toEqual(['proof-for-token-a','proof-for-token-b']);
 });
 test('a failed resolve is shared by the burst and retried by the next request',async()=>{
  let attempts=0;
  const {app,resolves}=setupRoundTrips({resolveImpl:()=>{attempts+=1;if(attempts===1)throw new Error('synthetic resolve failure');return{proof:'proof-for-synthetic'};}});
  const rs=await Promise.all([1,2].map(()=>request(app).get('/me').set('Authorization','Bearer synthetic')));
  expect(rs.map(r=>r.status)).toEqual([503,503]); expect(resolves()).toBe(1);
  expect((await request(app).get('/me').set('Authorization','Bearer synthetic')).status).toBe(200);
  expect(resolves()).toBe(2);
 });
});

describe('isolated services',()=>{
 test('identity startup rejects an API-only environment without echoing configured values',()=>{
  const env={COMMUNITY_DATABASE_URL:'synthetic-runtime-secret',COMMUNITY_IDENTITY_SERVICE_KEY:secret,SUPABASE_URL:'https://synthetic.invalid',SUPABASE_ANON_KEY:'synthetic-anon-secret'};
  let error; try {validateIdentityEnvironment(env);} catch(e){error=e;}
  expect(error.message).toContain('COMMUNITY_IDENTITY_DATABASE_URL');
  expect(error.message).toContain('identity.env');
  expect(error.message).not.toMatch(/synthetic-runtime-secret|synthetic-anon-secret|https:/);
 });
 test('dedicated identity environment passes startup validation',()=>{
  expect(()=>validateIdentityEnvironment({COMMUNITY_IDENTITY_DATABASE_URL:'postgresql://synthetic.invalid/test',COMMUNITY_IDENTITY_SERVICE_KEY:secret,SUPABASE_URL:'https://synthetic.invalid',SUPABASE_ANON_KEY:'synthetic-key'})).not.toThrow();
 });
 test('identity startup rejects missing values and short service keys',()=>{
  expect(()=>validateIdentityEnvironment({})).toThrow(/configuration missing/);
  expect(()=>validateIdentityEnvironment({COMMUNITY_IDENTITY_DATABASE_URL:'postgresql://synthetic.invalid/test',COMMUNITY_IDENTITY_SERVICE_KEY:'short',SUPABASE_URL:'https://synthetic.invalid',SUPABASE_ANON_KEY:'synthetic-key'})).toThrow(/at least 32/);
 });
 test('identity service validates the session instead of trusting account IDs',async()=>{const db=jest.fn().mockResolvedValue('proof'),verifySession=jest.fn().mockResolvedValue(ID);const app=createIdentityService({db,verifySession,secret});expect((await request(app).post('/resolve').send({token:'x',account:ID})).status).toBe(403);const r=await request(app).post('/resolve').set('X-Community-Service-Key',secret).send({token:'session',account:'forged'});expect(r.status).toBe(200);expect(db).toHaveBeenCalledWith('identity_private.issue_capability',[ID,null]);});
 test('invalid session cannot mint capabilities',async()=>{const db=jest.fn();const app=createIdentityService({db,verifySession:async()=>null,secret});expect((await request(app).post('/resolve').set('X-Community-Service-Key',secret).send({token:'invalid'})).status).toBe(401);expect(db).not.toHaveBeenCalled();});
 test('safety service refuses caller-supplied tiers and professional operations',async()=>{const db=jest.fn(),screen=jest.fn();const app=createSafetyService({db,screen,secret});for(const operation of ['assess_case','close_case']){expect((await request(app).post('/process').set('X-Community-Service-Key',secret).send({operation,proof:'p',args:{}})).status).toBe(400);}expect(db).not.toHaveBeenCalled();});
 test('safety service screens both title and body and keeps highest tier',async()=>{const db=jest.fn().mockResolvedValue({id:ID}),screen=jest.fn().mockImplementation(async body=>({body,tier:body==='Urgent title'?'urgent':'normal',state:body==='Urgent title'?'held':'normal',screening:{}}));const app=createSafetyService({db,screen,secret});const r=await request(app).post('/process').set('X-Community-Service-Key',secret).send({operation:'create_post',proof:'internal',args:{requestKey:KEY,title:'Urgent title',body:'Body',tags:[]}});expect(r.status).toBe(200);expect(screen).toHaveBeenCalledTimes(2);expect(db.mock.calls[0][1][2]).toMatchObject({tier:'urgent',state:'held'});});
});

describe('synthetic screening safety cases',()=>{
 const rules=[{phrase:'hurt myself',tier:'urgent',code:'synthetic_en'},{phrase:'खुद को नुकसान',tier:'urgent',code:'synthetic_hi'},{phrase:'khud ko nuksan',tier:'urgent',code:'synthetic_mix'}];
 test.each(['I might hurt myself','मैं खुद को नुकसान पहुँचा सकती हूँ','Main khud ko nuksan kar sakti hoon'])('rules keep urgent flag when classifier says normal: %s',async text=>{const modelCall=jest.fn(async task=>task==='redact'?{identifiers:[]}:{tier:'normal'});const screen=createScreening({modelCall,rules,version:'synthetic'});expect(await screen(text)).toMatchObject({tier:'urgent',state:'held'});expect(modelCall).toHaveBeenCalledTimes(2);});
 test('model may raise a flag with no keyword match',async()=>{const screen=createScreening({rules,version:'synthetic',modelCall:async task=>task==='redact'?{identifiers:[]}:{tier:'urgent'}});expect(await screen('An indirect synthetic concern')).toMatchObject({tier:'urgent',state:'held'});});
 test('classifier failure holds content and retains urgent rule result',async()=>{const screen=createScreening({rules,version:'synthetic',modelCall:async task=>{if(task==='redact')return{identifiers:[]};throw new Error();}});expect(await screen('hurt myself')).toMatchObject({tier:'urgent',state:'error'});});
 test('redaction failure prevents persistence',async()=>{const screen=createScreening({rules,version:'synthetic',modelCall:async()=>{throw new Error();}});await expect(screen('Synthetic name')).rejects.toBeInstanceOf(CommunityError);});
 test('identifiers and phone/email removed before classification',async()=>{const modelCall=jest.fn(async task=>task==='redact'?{identifiers:['Synthetic Hospital']}:{tier:'normal'});const screen=createScreening({rules,version:'synthetic',modelCall});const result=await screen('Synthetic Hospital 9999999999 test@example.invalid');expect(result.body).not.toMatch(/Synthetic Hospital|9999999999|test@/);expect(modelCall.mock.calls[1][1]).toBe(result.body);});
});

test('failed notifications are explicitly marked failed',async()=>{const db=jest.fn().mockResolvedValueOnce([{jobId:ID,tokens:['synthetic']}]).mockResolvedValue(null);await runOnce(db,async()=>{throw new Error();});expect(db).toHaveBeenLastCalledWith('community_private.finish_push',[ID,false]);});
test('no registered device is not counted as successful delivery',async()=>{const db=jest.fn().mockResolvedValueOnce([{jobId:ID,tokens:[]}]).mockResolvedValue(null);await runOnce(db,jest.fn());expect(db).toHaveBeenLastCalledWith('community_private.finish_push',[ID,false]);});


describe('community management and reveal transport',()=>{
 test('username lock status returns only the current member status',async()=>{
  const {app,db}=setup();db.mockResolvedValue({canChooseUsername:false});
  const r=await request(app).get('/username/status').set('Authorization','Bearer synthetic');
  expect(r.status).toBe(200);expect(r.body).toEqual({canChooseUsername:false});
  expect(db).toHaveBeenCalledWith('community_private.username_status',['internal-only']);
 });
 test('a locked username returns forbidden through the API',async()=>{
  const {app,db}=setup();db.mockRejectedValue(new CommunityError(403,'community_access_denied'));
  const r=await request(app).post('/username').set('Authorization','Bearer synthetic').send({requestKey:KEY,username:'another_garden'});
  expect(r.status).toBe(403);expect(r.body).toEqual({error:'community_unavailable_or_access_denied'});
 });
 test('username changes require authentication and use only the current actor proof',async()=>{
  const {app,db}=setup();const body={requestKey:KEY,username:'Calm_Garden'};
  expect((await request(app).post('/username').send(body)).status).toBe(401);
  db.mockImplementation(async name=>name==='community_private.username_status'?{canChooseUsername:true}:{username:'calm_garden'});
  const r=await request(app).post('/username').set('Authorization','Bearer synthetic').send(body);
  expect(r.status).toBe(200);expect(r.body).toEqual({username:'calm_garden'});
  expect(db).toHaveBeenCalledWith('community_private.choose_username',['internal-only',{requestKey:KEY,username:'calm_garden'}]);
 });
 test('missing lock migration prevents calling an old unrestricted chooser',async()=>{
  const {app,db}=setup();db.mockRejectedValue(new CommunityError(503,'community_request_failed'));
  const r=await request(app).post('/username').set('Authorization','Bearer synthetic').send({requestKey:KEY,username:'calm_garden'});
  expect(r.status).toBe(503);expect(db).toHaveBeenCalledTimes(1);
  expect(db).toHaveBeenCalledWith('community_private.username_status',['internal-only']);
 });
 test('invalid lock status fails closed before choosing a name',async()=>{
  const {app,db}=setup();db.mockResolvedValue({});
  const r=await request(app).post('/username').set('Authorization','Bearer synthetic').send({requestKey:KEY,username:'calm_garden'});
  expect(r.status).toBe(503);expect(db).toHaveBeenCalledTimes(1);
 });
 test.each(['ab','bad name','doctor_fake','admin_person','garden1234567'])('invalid public username is rejected: %s',async username=>{
  const {app,db}=setup();expect((await request(app).post('/username').set('Authorization','Bearer synthetic').send({requestKey:KEY,username})).status).toBe(400);expect(db).not.toHaveBeenCalled();
 });
 test('username cannot choose another account and conflicts disclose no identity',async()=>{
  const {app,db}=setup();
  expect((await request(app).post('/username').set('Authorization','Bearer synthetic').send({requestKey:KEY,username:'calm_garden',communityId:ID})).status).toBe(400);
  db.mockRejectedValue(new CommunityError(409,'community_request_failed'));
  const r=await request(app).post('/username').set('Authorization','Bearer synthetic').send({requestKey:KEY,username:'calm_garden'});
  expect(r.status).toBe(409);expect(JSON.stringify(r.body)).not.toContain(ID);
 });
 test('notice requires a session and returns only the notice',async()=>{const {app,identity}=setup();expect((await request(app).get('/notice')).status).toBe(401);identity.mockResolvedValue({enabled:false});expect((await request(app).get('/notice').set('Authorization','Bearer synthetic')).body).toEqual({enabled:false});});
 test('moderator tag names are cleaned before database submission',async()=>{const {app,db,safety}=setup();safety.mockResolvedValue({text:'Cleaned tag'});const body={slug:'support',name:'Synthetic tag',active:true};expect((await request(app).post('/moderator/tags').send(body)).status).toBe(401);expect((await request(app).post('/moderator/tags').set('Authorization','Bearer synthetic').send(body)).status).toBe(200);expect(db).toHaveBeenCalledWith('community_private.manage_tags',['internal-only',{...body,name:'Cleaned tag'}]);});
 test.each(['context','contact','decide'])('reveal %s requires authentication and stays in the isolated service',async operation=>{const {app,db,identity,safety}=setup();safety.mockResolvedValue({text:'Cleaned reason'});const body=operation==='decide'?{id:ID,decision:'deny',reason:'Synthetic reason',reassessed:false}:{id:ID};const path='/professional/reveals/'+operation;expect((await request(app).post(path).send(body)).status).toBe(401);expect((await request(app).post(path).set('Authorization','Bearer synthetic').send(body)).status).toBe(200);expect(identity).toHaveBeenCalledWith('/reveal',expect.objectContaining({operation,token:'synthetic'}));expect(db).not.toHaveBeenCalled();});
 test.each(['outreach','close_case','review_revision'])('professional %s authenticates and cleans its reason',async operation=>{const {app,db,safety}=setup();safety.mockResolvedValue({text:'Cleaned reason'});const body={requestKey:KEY,id:ID,reason:'Synthetic reason'};const path='/professional/'+operation;expect((await request(app).post(path).send(body)).status).toBe(401);expect((await request(app).post(path).set('Authorization','Bearer synthetic').send(body)).status).toBe(200);expect(db).toHaveBeenCalledWith('community_private.professional_action',['internal-only',operation,expect.objectContaining({reason:'Cleaned reason'})]);});
 test('accidental private identifiers are blocked recursively',async()=>{const {app,db}=setup();db.mockResolvedValue({items:[{community_id:ID}]});const response=await request(app).get('/posts').set('Authorization','Bearer synthetic');expect(response.status).toBe(503);expect(JSON.stringify(response.body)).not.toContain(ID);});
});
