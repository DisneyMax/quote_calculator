const weekdays = [1, 2, 3, 4, 5];

// Date-only arithmetic uses UTC midnight to avoid daylight-saving shifts.
export function shiftDay(day, count) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

export function weekday(day) {
  return new Date(day + "T00:00:00Z").getUTCDay();
}

function previousDay(day, allowed) {
  if (!allowed.length) throw new Error("Select at least one shop day and one pickup day.");
  do { day = shiftDay(day, -1); } while (!allowed.includes(weekday(day)));
  return day;
}

export function shipBy(delivery, transit, buffer, pickup) {
  if (!delivery) return "";
  let day = delivery;
  for (let count = transit + buffer; count > 0; count--) day = previousDay(day, weekdays);
  return pickup.includes(weekday(day)) ? day : previousDay(day, pickup);
}

export function validateSchedule(s) {
  for (const days of [s.shop, s.pickup]) {
    if (!Array.isArray(days) || !days.length || !days.every(day => Number.isInteger(day) && day >= 0 && day <= 6)) {
      throw new Error("Select at least one shop day and one pickup day.");
    }
  }
  for (const key of ["transit", "buffer", "dry"]) {
    if (!Number.isInteger(s[key]) || s[key] < 0 || s[key] > 365) throw new Error("Use 0–365 whole days.");
  }
  if (!Number.isFinite(s.session) || s.session < 0.01 || s.session > 24) throw new Error("Enter the hours available per shop session.");
  for (const key of ["labor", "machine", "prep", "finish", "pack"]) {
    if (s[key] !== null && (!Number.isFinite(s[key]) || s[key] < 0 || s[key] > 10000)) throw new Error("Check the production hours.");
  }
  if (!Array.isArray(s.shipments) || !s.shipments.length) throw new Error("Add a shipment.");
  for (const row of s.shipments) {
    if (!["pending","packed","shipped","delivered"].includes(row.status ?? "pending")) throw Error("Invalid shipment status.");
    for (const key of ["carrier","tracking"]) {
      if (row[key]!=null && (typeof row[key]!=="string" || row[key].length>160)) throw Error("Check shipment details.");
    }
    if (row.shippedDate && !["shipped","delivered"].includes(row.status)) throw Error("A shipped date requires a shipped or delivered status.");
  }
  for (const day of [s.start, s.artDate, s.materialDate, s.depositDate, ...s.shipments.flatMap(row => [row.delivery, row.ship, row.shippedDate])]) {
    if (day && (!/^\d{4}-\d{2}-\d{2}$/.test(day) || shiftDay(day, 0) !== day)) throw new Error("Invalid schedule date.");
  }
}

export function planSchedule(s, blockers = []) {
  validateSchedule(s);
  const warnings = [];
  const shipments = s.shipments.map(row => {
    const estimate = shipBy(row.delivery, s.transit, s.buffer, s.pickup);
    const due = row.ship || estimate;
    if (row.ship && estimate && row.ship > estimate) warnings.push(row.label + " ships after the estimated deadline.");
    if (due && !s.pickup.includes(weekday(due))) warnings.push(row.label + " falls outside pickup days.");
    return { ...row, due, estimate };
  });
  const deadline = shipments.map(row => row.due).filter(Boolean).sort()[0];
  const missing = ["labor", "machine", "prep", "finish", "pack"].filter(key => s[key] == null);
  if (missing.length) warnings.push("Missing hours: " + missing.join(", ") + ".");
  const labor = s.labor + s.prep + s.finish + s.pack;
  const sessions = missing.length ? null : Math.max(1, Math.ceil((labor + s.machine) / s.session));
  if (sessions > 730) throw new Error("This estimate exceeds 730 shop sessions. Check hours and session length.");
  const days = [];
  let day = deadline;
  if (day && sessions) {
    for (let i = 0; i < sessions; i++) {
      day = previousDay(day, s.shop);
      days.unshift(day);
    }
    if (s.dry) {
      day = shiftDay(days[0], -s.dry);
      if (!s.shop.includes(weekday(day))) day = previousDay(day, s.shop);
      days[0] = day;
    }
  }
  const estimatedStart = days[0] || "";
  const start = s.start || estimatedStart;
  if (s.start && estimatedStart && s.start > estimatedStart) warnings.push("Start override leaves less time than estimated.");
  if (s.start && !s.shop.includes(weekday(s.start))) warnings.push("Start override falls outside shop days.");
  if (s.start && sessions) {
    days.length = 0;
    day = s.start;
    for (let i = 0; i < sessions; i++) {
      days.push(day);
      if (!i) day = shiftDay(day, s.dry);
      do { day = shiftDay(day, 1); } while (!s.shop.includes(weekday(day)));
    }
  }
  for (const [name, clearance] of blockers) {
    if (start && clearance && clearance > start) warnings.push(name + " expected after start by " + start + " (arrival " + clearance + ")" + ".");
    else warnings.push(name + (clearance ? " expected " + clearance : " unconfirmed") + ".");
  }
  return { start, estimatedStart, shipments, warnings, days, labor: missing.length ? null : labor, machine: s.machine };
}

export function weeklyLoad(plans) {
  const weeks = new Map();
  for (const plan of plans) {
    for (const day of plan.days) {
      const monday = shiftDay(day, -((weekday(day) + 6) % 7));
      const load = weeks.get(monday) ?? { labor: 0, machine: 0 };
      load.labor += plan.labor / plan.days.length;
      load.machine += plan.machine / plan.days.length;
      weeks.set(monday, load);
    }
  }
  return [...weeks].sort(([a], [b]) => a.localeCompare(b));
}

export function triage(today,stage,schedule,plan,blockers=[]) {
  const monday=shiftDay(today,-((weekday(today)+6)%7));
  const next=shiftDay(monday,7);
  const thisWeek=day=>day>=monday && day<next;
  const active=stage==="accepted";
  const pending=plan.shipments.filter(s=>s.due && !["shipped","delivered"].includes(s.status));
  return {
    inQueue:active || pending.length>0 || plan.shipments.some(s=>s.status==="packed"),
    start:active && !schedule.started && thisWeek(plan.start) ? plan.start : "",
    shipments:pending.filter(s=>thisWeek(s.due)),
    blocked:active ? blockers.filter(([,date])=>!date || !plan.start || date>plan.start || date<=today)
      .map(([name,date])=>!date?name+" unconfirmed":plan.start && date>plan.start?
        name+" expected "+date+" after start "+plan.start:name+" expected "+date+" · verify readiness") : []
  };
}

export function dueWork(stage,schedule,plan,today){
  const start=stage==="accepted"&&!schedule.started&&plan.start&&plan.start<=today?plan.start:"";
  const shipments=plan.shipments.filter(s=>s.due && s.due<=today && !["delivered","shipped"].includes(s.status));
  return {start,shipments};
}

// Seven local calendar dates including today, plus unresolved earlier deadlines.
export function dailyQueue(today, jobs, reviews) {
  const through = shiftDay(today, 6);
  const tasks = [];
  for (const {item, stage, payment} of jobs) {
    if(payment.unsent)tasks.push({item,kind:"unsent",amount:payment.balance});
    if(payment.deadline&&(payment.requested||payment.overdue&&payment.deadline<today)){
      tasks.push({item,kind:"payment",date:payment.deadline,amount:payment.requested||payment.overdue,
        deposit:payment.deposit,late:!!payment.overdue,followup:payment.followup});
    }
    if (!["accepted", "completed"].includes(stage)) continue;
    if(stage==="accepted" && item.production?.startedAt!=null) tasks.push({item,kind:"production"});
    if (!item.schedule) continue;
    const work = dueWork(stage, item.schedule, planSchedule(item.schedule), through);
    if (work.start) tasks.push({item, kind:"start", date:work.start});
    for (const shipment of work.shipments) {
      tasks.push({item, kind:"ship", date:shipment.due, shipment});
    }
  }
  tasks.sort((a,b)=>(a.date??"").localeCompare(b.date??""));
  const byId = new Map(jobs.map(({item})=>[item.id,item]));
  return tasks.concat(reviews.map(row=>({kind:"review", row, item:byId.get(row.job)})));
}
