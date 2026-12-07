// Deploy with verified JWTs enabled. All database reads use the caller's session, never a service-role key.
import {createClient} from 'npm:@supabase/supabase-js@2';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,'Content-Type':'application/json'}});
const str=(value:unknown,max=200)=>typeof value==='string'?value.trim().slice(0,max):'';
const redact=(value:string)=>value.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g,'[email]').replace(/\b(?:\+?63|0)\d{9,11}\b/g,'[phone]');
const responseSchema={type:'OBJECT',properties:{summary:{type:'STRING'},observations:{type:'ARRAY',items:{type:'STRING'}},recommendations:{type:'ARRAY',items:{type:'STRING'}}},required:['summary','observations','recommendations']};
const draftSchema={type:'OBJECT',properties:{title:{type:'STRING'},eventCode:{type:'STRING'},venue:{type:'STRING'},description:{type:'STRING'},start:{type:'STRING'},end:{type:'STRING'},lateAfterMinutes:{type:'INTEGER'},department:{type:'STRING'},course:{type:'STRING'},year:{type:'INTEGER'},section:{type:'STRING'},required:{type:'BOOLEAN'},checkpointMode:{type:'STRING',enum:['single','in_out','multi']},warnings:{type:'ARRAY',items:{type:'STRING'}}},required:['title','eventCode','venue','description','start','end','lateAfterMinutes','department','course','year','section','required','checkpointMode','warnings']};
const finiteDate=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(v);
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS')return new Response(null,{headers:cors});
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 const authorization=req.headers.get('Authorization');
 if(!authorization)return json({error:'Sign in to use Presense AI.'},401);
 const apiKey=Deno.env.get('GEMINI_API_KEY'),model=Deno.env.get('GEMINI_MODEL');
 if(!apiKey||!model)return json({error:'AI has not been configured. Attendance is still available.'},503);
 const client=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:authorization}},auth:{persistSession:false}});
 try{
  const {data:{user},error:authError}=await client.auth.getUser();
  if(authError||!user)return json({error:'Session expired.'},401);
  const {data:profile}=await client.from('profiles').select('role,verification_status').eq('id',user.id).single();
  if(!profile||profile.verification_status!=='verified')return json({error:'Account verification is required.'},403);
  const body=await req.json(),operation=str(body.operation,30);
  const staff=profile.role==='admin'||profile.role==='teacher';
  const staffModes=['draft','analysis','integrity','question','correction'];
  if(!(staff?staffModes.includes(operation):['recap','recommendations'].includes(operation)))return json({error:'This AI feature is not available for your role.'},403);
  const {data:allowed,error:limitError}=await client.rpc('presense_ai_allow',{p_operation:operation});
  if(limitError||!allowed)return json({error:'AI request limit reached or account no longer verified. Try again later.'},429);
  const input=redact(str(body.prompt,1500));
  let evidence:unknown=null;
  if(operation==='draft'){
   if(!input)return json({error:'Describe an event first.'},400);
   evidence={organizerInstructions:input,now:new Date().toISOString(),timezone:'Asia/Manila'};
  }else if(operation==='recap'||operation==='recommendations'){
   const [attendance,events]=await Promise.all([
    client.from('attendance').select('status,completed_at,events(title)').eq('student_id',user.id).limit(100),
    client.from('events').select('title,start_time,venue,checkpoint_mode,is_required').eq('status','open').gte('start_time',new Date().toISOString()).order('start_time').limit(12),
   ]);
   if(attendance.error||events.error)return json({error:'Could not load participation data.'},503);
   evidence={participation:attendance.data,currentUpcomingEvents:events.data};
  }else if(operation==='correction'){
   if(!input)return json({error:'Enter a de-identified correction explanation.'},400);
   evidence={explanation:input};
  }else{
   let query=client.from('events').select('id,title').order('start_time',{ascending:false}).limit(25);
   if(profile.role==='teacher')query=query.eq('created_by',user.id);
   const eventId=str(body.eventId,40);
   if(eventId)query=query.eq('id',eventId);
   const {data:events,error}=await query;
   if(error||!events?.length)return json({error:'No authorized event data available.'},404);
   const results=await Promise.all(events.map(e=>client.rpc('presense_event_metrics',{p_event:e.id})));
   if(results.some(x=>x.error))return json({error:'Could not calculate authorized attendance data.'},503);
   evidence={events:results.map(x=>x.data),question:input||null,notice:'Expected counts come from current active roster, and may not reconstruct former roster populations. Rejected attempts do not prove fraud.'};
  }
  const isDraft=operation==='draft';
  const instruction=isDraft?
    'Extract a proposed campus event. Return dates with explicit timezone offsets (Asia/Manila). Do not invent unknown venue, date or audience: use empty strings or zero for unspecified fields and list missing fields in warnings. Event code may be a suggested uppercase slug. Never publish. Default checkpoint mode single; set in_out or multi only when requested.':
    'You are a Presense attendance assistant. Interpret ONLY the supplied evidence, never invent numbers, never label a student dishonest, distinguish a flag from proof, do not expose personal identifiers. For questions not answerable by evidence, say so. Keep each observation/recommendation concise; answer in the user’s language if clear. Suggestions do not modify attendance.';
  const url='https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model.replace(/^models\//,''))+':generateContent';
  const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':apiKey},body:JSON.stringify({systemInstruction:{parts:[{text:instruction}]},contents:[{parts:[{text:JSON.stringify({operation,evidence})}]}],generationConfig:{temperature:0.2,responseMimeType:'application/json',responseSchema:isDraft?draftSchema:responseSchema,maxOutputTokens:2048}}),signal:AbortSignal.timeout(25000)});
  if(!response.ok)return json({error:'AI temporarily unavailable. Please try again; QR attendance is unaffected.'},503);
  const raw=await response.json();
  const output=JSON.parse(raw.candidates?.[0]?.content?.parts?.filter((p:{text?:string;thought?:boolean})=>!p.thought).map((p:{text?:string})=>p.text??'').join('')??'');
  if(isDraft){
   const draft={title:str(output.title,120),eventCode:str(output.eventCode,60),venue:str(output.venue,200),description:str(output.description,1000),start:finiteDate(output.start)?output.start:'',end:finiteDate(output.end)?output.end:'',lateAfterMinutes:Number.isInteger(output.lateAfterMinutes)&&output.lateAfterMinutes>=0&&output.lateAfterMinutes<=240?output.lateAfterMinutes:15,department:str(output.department,80),course:str(output.course,80),year:Number.isInteger(output.year)&&output.year>=1&&output.year<=10?output.year:0,section:str(output.section,80),required:output.required===true,checkpointMode:['single','in_out','multi'].includes(output.checkpointMode)?output.checkpointMode:'single',warnings:Array.isArray(output.warnings)?output.warnings.slice(0,8).map((x:unknown)=>str(x,240)):[]};
   if(!draft.title)return json({error:'AI could not produce a valid draft. Add more details.'},422);
   return json({draft});
  }
  if(typeof output.summary!=='string'||!Array.isArray(output.observations)||!Array.isArray(output.recommendations))return json({error:'AI returned an invalid response.'},502);
  return json({summary:str(output.summary,2000),observations:output.observations.slice(0,8).map((x:unknown)=>str(x,500)),recommendations:output.recommendations.slice(0,8).map((x:unknown)=>str(x,500)),...(staff&&operation!=='correction'?{metrics:(evidence as {events:unknown}).events}:{}),generatedAt:new Date().toISOString()});
 }catch{return json({error:'AI could not finish the request. Please try again.'},503);}
});
