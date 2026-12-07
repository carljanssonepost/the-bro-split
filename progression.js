// Pure proposal engine. Neither history nor templates are mutated.
const copy=x=>JSON.parse(JSON.stringify(x));
const num=x=>/^\d+$/.test(String(x).trim())?Number(x):null;
const sequence=x=>/^\d+(\+\d+){3}$/.test(String(x).trim())?String(x).split('+').map(Number):null;
const bounded=(x,min,max)=>Math.max(min,Math.min(max,x));
const compounds=['bench','incline','incline2','shoulder','pulldown','row'];
export function policyFor(e){
 let min=8,max=12;
 if(['curl','hammer','pushdown','fly'].includes(e.id)){min=10;max=15;}
 if(e.id==='lateral'){min=12;max=20;}
 if(e.id==='facepull'){min=15;max=25;}
 if(e.id==='crunch'){min=12;max=20;}
 if(e.id==='legraise'||e.kg===0){min=10;max=20;}
 if(e.kind==='legs'){min=10;max=12;}
 if(e.kind==='myo'){min=12;max=20;}
 if(e.unit==='sek'){min=60;max=120;}
 return {min,max,stableTop:compounds.includes(e.id),...e.progression};
}
export function validPolicy(p){return !p||Number.isInteger(p.min)&&Number.isInteger(p.max)&&p.min>0&&p.max>=p.min&&p.max<=600&&typeof p.stableTop==='boolean';}
function occurrences(history,day,id){return history.filter(h=>h.day===day&&h.exercises.some(e=>e.id===id)).map(h=>h.exercises.find(e=>e.id===id));}
function good(e){return !!e?.quality&&!e.pain;}
function sameLoad(a,b){return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<.00001;}
function downstreamOK(e,prev){return e.sets.slice(1).every((s,i)=>{const p=prev?.sets[i+1];return s.done&&num(s.reps)!==null&&(!p?.done||!sameLoad(s.kg,p.kg)||num(p.reps)===null||num(s.reps)>=num(p.reps)-1);});}
const result=(s,target,reason,kind='hold',kg=s.kg)=>({kg,target,reason,kind});
export function proposeExercise(template,history,day){
 const next=copy(template),policy=policyFor(template),past=occurrences(history,day,template.id),last=past.at(-1),prev=past.at(-2);
 const allLegsReady=template.kind==='legs'&&template.sets.length>=2&&last?.sets.length===template.sets.length&&good(last)&&last.sets.every((s,i)=>s.done&&sameLoad(s.kg,template.sets[i].kg)&&num(s.reps)>=Math.max(policy.max,num(template.sets[i].target)??0)&&num(s.reps)!==null);
 const proposals=template.sets.map((s,i)=>{
  const myo=template.kind==='myo',isTop=i===0&&policy.stableTop,lo=isTop&&template.id==='bench'?Math.min(policy.min,6):policy.min,hi=isTop&&template.id==='bench'?9:policy.max;
  const oldTarget=myo?(sequence(s.target)||[16,4,4,4]).join('+'):bounded(num(s.target)??lo,lo,hi);
  const hold=reason=>result(s,s.target,reason); // Preserve current plan when evidence is missing.
  const r=last?.sets[i];
  if(!r?.done)return hold('Inget genomfört resultat för detta set i senaste tillfället. Behåll nuvarande mål.');
  if(!sameLoad(s.kg,r.kg))return hold('Vikten är manuellt ändrad sedan senaste resultatet. Granska målet själv.');
  if(last.pain)return hold('Smärta eller teknikproblem markerat. Granska övningen före progression.');
  if(!last.quality)return hold('Bekräftelse på god teknik och avsedd RIR saknas. Ingen automatisk höjning.');
  if(!(template.step>0)&&s.kg>0)return hold('Ange ett giltigt viktsteg.');
  if(myo){
   const reps=sequence(r.reps);if(!reps)return hold('Myo-resultatet behöver en hel sekvens, t.ex. 16+4+4+4.');
   if(reps.slice(1).some(n=>n<4))return result(s,oldTarget,'Alla tre miniset ska nå minst 4 reps. Behåll sekvensmålet.');
   if(reps[0]<policy.max){const goal=sequence(oldTarget)[0];return result(s,`${Math.min(policy.max,Math.max(goal,reps[0]+1))}+4+4+4`,'Behåll vikten och bygg aktiveringssetets reps.','reps');}
   const previous=sequence(prev?.sets[i]?.reps);
   if(!good(prev)||!prev?.sets[i]?.done||!sameLoad(prev.sets[i].kg,r.kg)||!previous||previous[0]<policy.max||previous.slice(1).some(n=>n<4))return result(s,`${policy.max}+4+4+4`,'Upprepa hela sekvensen. Två godkända tillfällen i rad på samma vikt krävs.');
   return result(s,`${policy.min}+4+4+4`,'Hela sekvensen klar två gånger i rad. Höj ett viktsteg och börja lägre.','weight',s.kg+template.step);
  }
  const actual=num(r.reps);if(actual===null||actual<=0)return hold('Faktiskt resultat saknas eller är otydligt.');
  const misses=past.slice(-3).filter(e=>e.sets[i]?.done&&sameLoad(e.sets[i].kg,r.kg)&&num(e.sets[i].reps)!==null&&num(e.sets[i].target)!==null&&num(e.sets[i].reps)<num(e.sets[i].target)).length;
  if(misses>=2)return result(s,oldTarget,'Målet missat minst två av de tre senaste tillfällena. Behåll vikten och granska återhämtning/mål.','review');
  if(actual<Math.max(Number(oldTarget),num(s.target)??0))return result(s,oldTarget,'Repsmålet missades. Behåll vikten och granska målet om du har ändrat intervallet.');
  if(actual<hi){const increment=template.unit==='sek'?5:1;return result(s,Math.min(hi,actual+increment),'Behåll vikten och öka målet med '+increment+(template.unit==='sek'?' sekunder.':' repetition.'),'reps');}
  if(template.kind==='legs'&&!allLegsReady)return result(s,policy.max,'Behåll vikten tills alla benset når övre gränsen med god teknik och utan markerad smärta.');
  if(isTop){const p=prev?.sets[i];if(!good(prev)||!p?.done||!sameLoad(p.kg,r.kg)||num(p.reps)===null||num(p.reps)<hi||!downstreamOK(last,prev))return result(s,hi,'Toppsetet ska nå taket två gånger på samma vikt. Efterföljande set ska vara klara och inte tappa mer än 1 rep på samma vikt.');}
  if(s.kg===0||template.unit==='sek')return result(s,hi,'Övre gränsen nådd. Behåll målet och anpassa belastning eller svårighetsgrad manuellt.','review');
  return result(s,lo,template.kind==='legs'?'Alla benset klarar övre gränsen. Höj vikten och börja vid intervallets nedre gräns.':'Övre repsgränsen nådd. Höj ett viktsteg och börja vid nedre gränsen.','weight',s.kg+template.step);
 });
 next.sets=next.sets.map((s,i)=>({...s,kg:proposals[i].kg,target:proposals[i].target,reps:'',done:false}));
 next.quality=false;next.pain=false;next.note='';
 return {exercise:next,proposals,policy};
}
export function planPass(template,history,day){return template.exercises.map(e=>proposeExercise(e,history,day));}
export function proposalText(p,unit){return `${String(p.kg).replace('.',',')} kg × ${p.target}${unit==='sek'?' sek':''}`;}
