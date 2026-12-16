import {calculateQuote,quoteWorkflowStage} from "./quote.mjs";

export function checkSteps(labels){
  if(!Array.isArray(labels) || labels.length>100 ||
    labels.some(s=>typeof s!=="string" || !s.trim() || s.length>160))
    throw Error("Use up to 100 checklist steps, each 1–160 characters.");
  return labels;
}

export function productionSteps(job,extras=[]){
  if(job.production) return job.production.steps;
  const timed=calculateQuote(job.input).lines.filter(line=>["labor","ownerLabor","machine"].includes(line.category));
  const labels=checkSteps(extras);
  return [
    ...timed.map(line=>({label:line.label||"Production",lineId:line.id,kind:line.category,planned:line.minutes,entries:[]})),
    ...(labels.length || timed.length?labels:["Prepare materials","Make items","Final quality check"])
      .map(label=>({label,kind:"check",entries:[]}))
  ];
}

export function runningSteps(job){
  return job.production?.steps.filter(s=>s.started!=null)??[];
}

export function stepMillis(step,now=Date.now()){
  return step.entries.reduce((sum,e)=>sum+e.ms,0)+(step.started==null?0:Math.max(0,now-step.started));
}

export function trackedMinutes(job){
  const totals=new Map();
  for(const step of job.production?.steps??[]){
    if(step.lineId!=null && step.entries.length && step.started==null)
      totals.set(step.lineId,String(Number((stepMillis(step)/60000).toFixed(6))));
  }
  return totals;
}

export function productionProgress(job){
  const steps=job.production?.steps;
  return steps?.length?steps.filter(s=>s.done).length+" of "+steps.length+" steps done":"";
}

// Validate the whole workspace on save and restore, including concurrent edits from other tabs.
export function validateProduction(jobs){
  const clocks=new Set();
  for(const job of jobs){
    if(job.production==null) continue;
    const {steps,startedAt}=job.production;
    if(startedAt!=null && (!Number.isSafeInteger(startedAt)||startedAt<0)) throw Error("Invalid production start time.");
    if(!Array.isArray(steps)) throw Error("Invalid production checklist.");
    const expected=productionSteps({...job,production:null}).filter(s=>s.lineId!=null);
    checkSteps(steps.filter(s=>s.kind==="check").map(s=>s.label));
    const lines=new Map(expected.map(s=>[s.lineId,s]));
    for(const s of steps){
      const line=lines.get(s.lineId);
      if(s.kind!=="check"){
        if(!line || line.kind!==s.kind || line.planned!==s.planned || line.label!==s.label) throw Error("Production step does not match the issued recipe.");
        lines.delete(s.lineId);
      }else if(s.lineId!=null) throw Error("Custom tasks cannot change quoted time.");
      if(!Array.isArray(s.entries) || s.entries.some(e=>!Number.isSafeInteger(e.ms)||e.ms<=0||
        !Number.isSafeInteger(e.at)||e.at<0||!Number.isFinite(new Date(e.at).getTime())) ||
        (s.done!=null && typeof s.done!=="boolean")) throw Error("Invalid production time entry.");
      if(s.started==null) continue;
      if(!Number.isSafeInteger(s.started)||s.started<0||!Number.isFinite(new Date(s.started).getTime())||
        s.done || quoteWorkflowStage(job)!=="accepted") throw Error("Pause running timers before closing the job.");
      const clock=s.kind==="machine"?"machine":"labor";
      if(clocks.has(clock)) throw Error("Pause the running "+clock+" timer before starting another.");
      clocks.add(clock);
    }
    if(lines.size) throw Error("Missing timed production step.");
  }
}

export function recordProduction(job,index,change,now=Date.now()){
  if(quoteWorkflowStage(job)!=="accepted") throw Error("Only accepted jobs can be tracked.");
  const steps=structuredClone(productionSteps(job));
  const step=steps[index];
  const pause=()=>{
    if(step.started==null) throw Error("This timer is already paused.");
    if(now<step.started) throw Error("The timer start is in the future. Check your clock.");
    if(now>step.started) step.entries.push({at:step.started,ms:now-step.started});
    delete step.started;
  };
  switch(change.type){
    case "add":
      steps.push({kind:"check",label:change.label.trim(),entries:[]});
      break;
    case "remove":
      if(step.kind!=="check"||step.entries.length||step.started!=null||step.done) throw Error("Only unused custom steps can be removed.");
      steps.splice(index,1);
      break;
    case "start":
      if(step.done || step.started!=null) throw Error("This step cannot be started.");
      step.started=now;
      break;
    case "pause":
      pause();
      break;
    case "toggle":
      if(step.started!=null) pause();
      step.done=!step.done;
      break;
    case "log":{
      if(step.started!=null) throw Error("Pause the timer before editing time.");
      const ms=Math.round(change.minutes*60000);
      if(!Number.isSafeInteger(ms)||ms<=0) throw Error("Enter a positive number of minutes.");
      if(change.entry==null) step.entries.push({at:now,ms,manual:true});
      else step.entries[change.entry]={at:step.entries[change.entry].at,ms,manual:true};
      break;
    }
    case "delete":
      if(step.started!=null) throw Error("Pause the timer before editing time.");
      step.entries.splice(change.entry,1);
      break;
    default: throw Error("Unknown production action.");
  }
  const production={...job.production,steps};
  if(["toggle","log","start"].includes(change.type)) production.startedAt??=now;
  const updated={...job,production};
  if(production.startedAt!=null && job.schedule) updated.schedule={...job.schedule,started:true};
  validateProduction([updated]);
  return updated;
}
