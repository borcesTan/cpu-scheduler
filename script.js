'use strict';

/* =====================================================================
   CPU SCHEDULING SIMULATOR  -  script.js
   ---------------------------------------------------------------------
   PART 1  Scheduling engine         (pure logic, never touches the page)
   PART 2  Validation and CSV tools  (pure logic, never touches the page)
   PART 3  User interface            (rendering and events)

   The Gantt chart, the step-by-step explanations and every metric are
   all generated from the ONE result object returned by
   Scheduler.simulate(), so they can never disagree with each other.

   Model: one CPU core, no I/O blocking, zero context-switch overhead,
   whole-number time units, timeline starts at t = 0.
   ===================================================================== */

/* =====================================================================
   PART 1 - SCHEDULING ENGINE
   ===================================================================== */
const Scheduler = (() => {
  const ALGORITHMS = {
    FCFS: { label: 'FCFS', name: 'First-Come, First-Served (non-preemptive)', preemptive: false },
    SJF: { label: 'SJF', name: 'Shortest Job First (non-preemptive)', preemptive: false },
    RR: { label: 'Round Robin', name: 'Round Robin (preemptive)', preemptive: true },
  };

  // Comparators. "order" is the position in the original input list.
  const byArrival = (a, b) => a.arrival - b.arrival || a.order - b.order;
  const byShortest = (a, b) => a.burst - b.burst || a.arrival - b.arrival || a.order - b.order;

  const plural = (n, word) => `${n} ${n === 1 ? word : word === 'process' ? 'processes' : `${word}s`}`;
  const idList = (list) => list.map((p) => (typeof p === 'string' ? p : p.id)).join(', ');

  /**
   * Run a full simulation.
   * @param {{id:string, arrival:number, burst:number}[]} input  processes in original input order
   * @param {'FCFS'|'SJF'|'RR'} algorithm
   * @param {number} quantum  time quantum (only used by RR)
   * @returns {{algorithm, quantum, processes, steps, metrics}}
   */
  function simulate(input, algorithm, quantum) {
    if (!ALGORITHMS[algorithm]) throw new Error(`Unknown algorithm: ${algorithm}`);
    if (!Array.isArray(input) || input.length === 0) {
      throw new Error('Add at least one process before simulating.');
    }
    if (algorithm === 'RR' && !(Number.isInteger(quantum) && quantum > 0)) {
      throw new Error('The time quantum must be a positive whole number.');
    }

    const procs = input.map((p, i) => ({
      id: String(p.id),
      arrival: p.arrival,
      burst: p.burst,
      order: i,
    }));
    const n = procs.length;
    const remaining = {};
    const completion = {};
    procs.forEach((p) => {
      remaining[p.id] = p.burst;
    });

    const steps = [];
    let t = 0;
    let finished = 0;

    // State of every process at one moment (used by the "process states" panel).
    const snapshot = (time, runningId) => {
      const rem = {};
      const states = {};
      procs.forEach((p) => {
        rem[p.id] = remaining[p.id];
        if (completion[p.id] !== undefined) states[p.id] = 'done';
        else if (p.id === runningId) states[p.id] = 'running';
        else if (p.arrival <= time) states[p.id] = 'ready';
        else states[p.id] = 'new';
      });
      return { time, remaining: rem, states };
    };

    // The CPU has nothing to run: record an idle interval.
    const addIdle = (from, to) => {
      const arriving = procs
        .filter((p) => completion[p.id] === undefined && p.arrival === to)
        .sort(byArrival);
      steps.push({
        type: 'idle',
        start: from,
        end: to,
        pid: null,
        queue: [],
        outcome: null,
        remainingBefore: null,
        remainingAfter: null,
        title: `CPU idle from t=${from} to t=${to}`,
        lines: [
          from === 0
            ? 'No process has arrived at t=0, so the CPU has nothing to run.'
            : 'Every process that has arrived is finished and the next one has not arrived yet, so the CPU has nothing to run.',
          `The CPU stays idle until ${idList(arriving)} ${arriving.length === 1 ? 'arrives' : 'arrive'} at t=${to}.`,
        ],
        snapshot: snapshot(from, null),
      });
    };

    /* ---------- FCFS and SJF (non-preemptive) ---------- */
    const runNonPreemptive = () => {
      const compare = algorithm === 'FCFS' ? byArrival : byShortest;
      while (finished < n) {
        const unfinished = procs.filter((p) => completion[p.id] === undefined);
        const ready = unfinished.filter((p) => p.arrival <= t).sort(compare);

        if (ready.length === 0) {
          const next = Math.min(...unfinished.map((p) => p.arrival));
          addIdle(t, next);
          t = next;
          continue;
        }

        const p = ready[0];
        const start = t;
        const end = t + p.burst;
        const snap = snapshot(start, p.id);
        const lines = [];

        if (ready.length === 1) {
          lines.push(`${p.id} is the only ready process, so ${algorithm} selects it.`);
        } else if (algorithm === 'FCFS') {
          lines.push(`Ready at t=${start}: ${ready.map((r) => `${r.id} (arrived at ${r.arrival})`).join(', ')}.`);
          lines.push(
            `FCFS selects ${p.id} because it has the earliest arrival time (${p.arrival}).` +
              (ready[1].arrival === p.arrival
                ? ' Several processes arrived together, so the original input order breaks the tie.'
                : ''),
          );
        } else {
          lines.push(`Ready at t=${start}: ${ready.map((r) => `${r.id} (burst ${r.burst})`).join(', ')}.`);
          lines.push(
            `SJF selects ${p.id} because it has the shortest CPU burst (${p.burst}).` +
              (ready[1].burst === p.burst
                ? ' Equal bursts are resolved by earlier arrival, then by input order.'
                : ''),
          );
        }

        lines.push(`${p.id} runs without interruption for its whole burst: t=${start} to t=${end} (${plural(p.burst, 'unit')}).`);

        const arriving = unfinished
          .filter((q) => q.arrival > start && q.arrival < end)
          .sort(byArrival);
        if (arriving.length) {
          lines.push(
            `Meanwhile ${arriving.map((q) => `${q.id} (t=${q.arrival})`).join(', ')} ${arriving.length === 1 ? 'arrives' : 'arrive'} and must wait, because this algorithm never preempts.`,
          );
        }
        lines.push(`${p.id} completes at t=${end}.`);

        steps.push({
          type: 'run',
          start,
          end,
          pid: p.id,
          queue: ready.slice(1).map((r) => r.id),
          outcome: 'completed',
          remainingBefore: p.burst,
          remainingAfter: 0,
          title: `${p.id} runs from t=${start} to t=${end}`,
          lines,
          snapshot: snap,
        });

        remaining[p.id] = 0;
        completion[p.id] = end;
        finished += 1;
        t = end;
      }
    };

    /* ---------- Round Robin (preemptive) ---------- */
    const runRoundRobin = () => {
      const sorted = procs.slice().sort(byArrival);
      const queue = [];
      let next = 0;

      // Move every process that has arrived by `time` into the ready queue.
      const admit = (time) => {
        const added = [];
        while (next < n && sorted[next].arrival <= time) {
          queue.push(sorted[next]);
          added.push(sorted[next]);
          next += 1;
        }
        return added;
      };

      while (finished < n) {
        admit(t);

        if (queue.length === 0) {
          if (next >= n) throw new Error('Internal error: no process left to schedule.');
          const target = sorted[next].arrival;
          addIdle(t, target);
          t = target;
          continue;
        }

        const p = queue.shift();
        const waiting = queue.map((q) => q.id);
        const before = remaining[p.id];
        const slice = Math.min(quantum, before);
        const after = before - slice;
        const start = t;
        const end = t + slice;
        const snap = snapshot(start, p.id);

        t = end;
        remaining[p.id] = after;
        // Arrivals up to and including time `end` join the queue BEFORE the preempted process.
        const newcomers = admit(t);

        const lines = [];
        lines.push(
          waiting.length
            ? `Ready queue at t=${start} (front first): ${[p.id, ...waiting].join(', ')}. ${p.id} is at the front, so it gets the CPU.`
            : `${p.id} is the only process in the ready queue, so it gets the CPU.`,
        );
        lines.push(`Time slice = min(quantum ${quantum}, remaining ${before}) = ${slice}: t=${start} to t=${end}.`);

        let outcome;
        if (after === 0) {
          outcome = 'completed';
          completion[p.id] = end;
          finished += 1;
          lines.push(
            slice < quantum
              ? `${p.id} finishes at t=${end}. It needed only ${slice} of its ${quantum} quantum units, so the CPU is released early.`
              : `${p.id} finishes at t=${end}, exactly when its quantum ends, and terminates.`,
          );
          if (newcomers.length) lines.push(`${idList(newcomers)} arrived during this slice and joined the ready queue.`);
        } else if (queue.length === 0) {
          outcome = 'continues';
          lines.push(
            `The quantum expired with ${plural(after, 'unit')} left, but no other process is waiting, so ${p.id} simply receives another quantum (no context switch).`,
          );
          queue.push(p);
        } else {
          outcome = 'preempted';
          lines.push(`The quantum expired with ${plural(after, 'unit')} left, so ${p.id} is preempted.`);
          if (newcomers.length) {
            lines.push(`${idList(newcomers)} arrived by t=${end} and ${newcomers.length === 1 ? 'is' : 'are'} enqueued before ${p.id} returns to the queue.`);
          }
          queue.push(p);
          lines.push(`${p.id} goes to the back of the queue. Ready queue now: ${idList(queue)}.`);
        }

        steps.push({
          type: 'run',
          start,
          end,
          pid: p.id,
          queue: waiting,
          outcome,
          remainingBefore: before,
          remainingAfter: after,
          title: `${p.id} runs from t=${start} to t=${end}`,
          lines,
          snapshot: snap,
        });
      }
    };

    if (algorithm === 'RR') runRoundRobin();
    else runNonPreemptive();

    const metrics = computeMetrics(procs, steps);

    steps.push({
      type: 'finish',
      start: metrics.totalTime,
      end: metrics.totalTime,
      pid: null,
      queue: [],
      outcome: null,
      remainingBefore: null,
      remainingAfter: null,
      title: `All processes completed at t=${metrics.totalTime}`,
      lines: [
        `All ${plural(n, 'process')} terminated. Total elapsed time = ${metrics.totalTime} (busy ${metrics.busyTime}, idle ${metrics.idleTime}).`,
        `CPU utilization = ${metrics.busyTime} / ${metrics.totalTime} x 100 = ${metrics.utilization.toFixed(2)}%. See the results table for per-process metrics.`,
      ],
      snapshot: snapshot(metrics.totalTime, null),
    });
    steps.forEach((s, i) => {
      s.index = i;
    });

    return {
      algorithm,
      quantum: algorithm === 'RR' ? quantum : null,
      processes: procs,
      steps,
      metrics,
    };
  }

  /** Derive every metric from the list of executed intervals (steps). */
  function computeMetrics(procs, steps) {
    const info = {};
    procs.forEach((p) => {
      info[p.id] = {
        id: p.id,
        arrival: p.arrival,
        burst: p.burst,
        firstStart: null,
        completion: null,
        firstStepIndex: null,
        doneStepIndex: null,
      };
    });

    let busy = 0;
    let total = 0;
    let switches = 0;
    let previous = null;
    steps.forEach((s, i) => {
      if (s.type === 'finish') return;
      total = Math.max(total, s.end);
      if (s.type === 'run') {
        const m = info[s.pid];
        if (m.firstStart === null) {
          m.firstStart = s.start;
          m.firstStepIndex = i;
        }
        if (s.outcome === 'completed') {
          m.completion = s.end;
          m.doneStepIndex = i;
        }
        busy += s.end - s.start;
        if (previous && previous.pid !== s.pid && previous.end === s.start) switches += 1;
        previous = s;
      } else {
        previous = null;
      }
    });

    const rows = procs.map((p) => {
      const m = info[p.id];
      m.tat = m.completion - m.arrival; // Turnaround = CT - AT
      m.wt = m.tat - m.burst; //            Waiting    = TAT - BT
      m.rt = m.firstStart - m.arrival; //   Response   = first CPU start - AT
      return m;
    });
    const avg = (key) => rows.reduce((sum, r) => sum + r[key], 0) / rows.length;

    return {
      rows,
      avgTat: avg('tat'),
      avgWt: avg('wt'),
      avgRt: avg('rt'),
      totalTime: total,
      busyTime: busy,
      idleTime: total - busy,
      utilization: (busy / total) * 100,
      throughput: rows.length / total,
      contextSwitches: switches,
    };
  }

  /**
   * Independent integrity check on a finished simulation.
   * Confirms the rules listed in the project brief.
   */
  function verify(input, result) {
    const problems = [];
    const byId = {};
    input.forEach((p) => {
      byId[p.id] = p;
    });
    const segments = result.steps.filter((s) => s.type === 'run' || s.type === 'idle');
    const executed = {};
    const sliceCount = {};
    const finishedAt = {};
    let clock = 0;

    segments.forEach((s) => {
      if (s.start !== clock) problems.push(`Timeline gap or overlap at t=${s.start} (expected t=${clock}).`);
      if (!(s.end > s.start)) problems.push(`Empty interval starting at t=${s.start}.`);
      clock = s.end;
      if (s.type !== 'run') return;
      const p = byId[s.pid];
      if (!p) {
        problems.push(`Unknown process ${s.pid} in the timeline.`);
        return;
      }
      if (s.start < p.arrival) problems.push(`${s.pid} ran at t=${s.start}, before it arrived (t=${p.arrival}).`);
      executed[s.pid] = (executed[s.pid] || 0) + (s.end - s.start);
      sliceCount[s.pid] = (sliceCount[s.pid] || 0) + 1;
      if (executed[s.pid] > p.burst) problems.push(`${s.pid} ran longer than its burst time.`);
      if (executed[s.pid] === p.burst) finishedAt[s.pid] = s.end;
      if (result.algorithm === 'RR' && s.end - s.start > result.quantum) {
        problems.push(`${s.pid} ran for more than one quantum at t=${s.start}.`);
      }
    });

    input.forEach((p) => {
      if (executed[p.id] !== p.burst) problems.push(`${p.id} executed ${executed[p.id] || 0} of ${p.burst} units.`);
      if (result.algorithm !== 'RR' && sliceCount[p.id] !== 1) problems.push(`${p.id} was split into several slices in a non-preemptive algorithm.`);
    });

    segments
      .filter((s) => s.type === 'idle')
      .forEach((s) => {
        input.forEach((p) => {
          if (p.arrival <= s.start && finishedAt[p.id] > s.start) {
            problems.push(`The CPU was idle at t=${s.start} while ${p.id} was ready.`);
          }
        });
      });

    const m = result.metrics;
    m.rows.forEach((r) => {
      if (r.completion !== finishedAt[r.id]) problems.push(`${r.id}: completion time does not match the timeline.`);
      if (r.tat !== r.completion - r.arrival) problems.push(`${r.id}: turnaround time is wrong.`);
      if (r.wt !== r.tat - r.burst || r.wt < 0) problems.push(`${r.id}: waiting time is wrong.`);
      if (r.rt < 0 || r.rt > r.wt) problems.push(`${r.id}: response time is wrong.`);
    });
    if (m.busyTime + m.idleTime !== m.totalTime) problems.push('Busy time plus idle time does not equal elapsed time.');

    return { ok: problems.length === 0, problems };
  }

  return { ALGORITHMS, simulate, verify };
})();

/* =====================================================================
   PART 2 - VALIDATION AND CSV TOOLS
   ===================================================================== */
const Validation = (() => {
  const LIMITS = { maxProcesses: 30, maxArrival: 1000, maxBurst: 500, maxQuantum: 1000, maxIdLength: 12 };

  function parseWhole(raw, label, min, max) {
    const s = String(raw === undefined || raw === null ? '' : raw).trim();
    if (s === '') return { error: `${label} is required.` };
    if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return { error: `${label} must be a number.` };
    const v = Number(s);
    if (!Number.isInteger(v)) return { error: `${label} must be a whole number.` };
    if (v < min) {
      return { error: min === 0 ? `${label} cannot be negative.` : `${label} must be greater than 0.` };
    }
    if (v > max) return { error: `${label} must be at most ${max}.` };
    return { value: v === 0 ? 0 : v };
  }

  /** existingIds = IDs already in use (the comparison ignores upper/lower case). */
  function validateProcess(idRaw, arrivalRaw, burstRaw, existingIds) {
    const errors = [];
    const id = String(idRaw === undefined || idRaw === null ? '' : idRaw).trim();
    if (id === '') errors.push('Process ID is required.');
    else if (id.length > LIMITS.maxIdLength) errors.push(`Process ID must be at most ${LIMITS.maxIdLength} characters.`);
    else if (!/^[A-Za-z0-9_.-]+$/.test(id)) errors.push('Process ID may only contain letters, digits, "_", "-" and ".".');
    else if (existingIds.some((e) => String(e).toLowerCase() === id.toLowerCase())) {
      errors.push(`Process ID "${id}" is already used. IDs must be unique.`);
    }
    const arrival = parseWhole(arrivalRaw, 'Arrival time', 0, LIMITS.maxArrival);
    const burst = parseWhole(burstRaw, 'CPU burst time', 1, LIMITS.maxBurst);
    if (arrival.error) errors.push(arrival.error);
    if (burst.error) errors.push(burst.error);
    return { errors, value: errors.length ? null : { id, arrival: arrival.value, burst: burst.value } };
  }

  function validateQuantum(raw) {
    return parseWhole(raw, 'Time quantum', 1, LIMITS.maxQuantum);
  }

  return { LIMITS, validateProcess, validateQuantum };
})();

const CsvTools = (() => {
  const SAMPLE_CSV = 'Process ID,Arrival Time,CPU Burst Time\nP1,0,5\nP2,1,3\nP3,2,8\nP4,3,2\nP5,20,4\n';
  const SAMPLE_PROCESSES = [
    { id: 'P1', arrival: 0, burst: 5 },
    { id: 'P2', arrival: 1, burst: 3 },
    { id: 'P3', arrival: 2, burst: 8 },
    { id: 'P4', arrival: 3, burst: 2 },
    { id: 'P5', arrival: 20, burst: 4 },
  ];

  function splitLine(line) {
    const out = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"') {
          if (line[i + 1] === '"') {
            cur += '"';
            i += 1;
          } else quoted = false;
        } else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') {
        out.push(cur.trim());
        cur = '';
      } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }

  /** Returns { rows, errors }. If errors is not empty nothing should be imported. */
  function parse(text) {
    const rows = [];
    const errors = [];
    const ids = [];
    const lines = String(text).replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
    let firstRow = true;

    lines.forEach((raw, index) => {
      if (raw.trim() === '') return;
      const lineNo = index + 1;
      const cells = splitLine(raw);

      if (firstRow) {
        firstRow = false;
        const looksLikeHeader = cells.length >= 3 && /[a-z]/i.test(cells[1]) && /[a-z]/i.test(cells[2]);
        if (looksLikeHeader) return;
      }
      if (cells.length !== 3) {
        errors.push(`Line ${lineNo}: expected 3 columns (Process ID, Arrival Time, CPU Burst Time) but found ${cells.length}.`);
        return;
      }
      const result = Validation.validateProcess(cells[0], cells[1], cells[2], ids);
      if (result.errors.length) {
        result.errors.forEach((e) => errors.push(`Line ${lineNo}: ${e}`));
      } else {
        rows.push(result.value);
        ids.push(result.value.id);
      }
    });

    if (rows.length === 0 && errors.length === 0) errors.push('The file contains no process rows.');
    if (rows.length > Validation.LIMITS.maxProcesses) {
      errors.push(`The file has ${rows.length} processes; the maximum is ${Validation.LIMITS.maxProcesses}.`);
    }
    return { rows, errors };
  }

  return { SAMPLE_CSV, SAMPLE_PROCESSES, parse };
})();

/* Allow the pure parts to be tested with Node (the browser ignores this). */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { Scheduler, Validation, CsvTools };
}

/* =====================================================================
   PART 3 - USER INTERFACE
   ===================================================================== */
function initApp() {
  const $ = (id) => document.getElementById(id);

  const PALETTE = [
    '#1d4ed8', '#b91c1c', '#047857', '#b45309', '#6d28d9', '#be185d',
    '#0e7490', '#4d7c0f', '#c2410c', '#4338ca', '#0f766e', '#86198f',
  ];
  const colorFor = (index) => (index < PALETTE.length ? PALETTE[index] : `hsl(${(index * 47 + 20) % 360} 70% 32%)`);

  const STATE_LABEL = { pending: 'Not started', new: 'Not arrived', ready: 'Ready', running: 'Running', done: 'Terminated' };
  const STATE_ICON = { pending: '○', new: '○', ready: '◔', running: '▶', done: '✔' };
  const OUTCOME_TEXT = {
    completed: 'Completed: the process terminates',
    preempted: 'Preempted: quantum expired, goes to the back of the ready queue',
    continues: 'Quantum expired, but nobody is waiting, so it runs again',
  };

  const dom = {
    form: $('process-form'),
    pid: $('pid'),
    arrival: $('arrival'),
    burst: $('burst'),
    csvFile: $('csv-file'),
    csvDrop: $('csv-drop'),
    sampleCsvBtn: $('sample-csv-btn'),
    loadSampleBtn: $('load-sample-btn'),
    randomBtn: $('random-btn'),
    inputMsg: $('input-msg'),
    tbody: $('process-body'),
    count: $('process-count'),
    algorithm: $('algorithm'),
    quantumField: $('quantum-field'),
    quantum: $('quantum'),
    quantumMsg: $('quantum-msg'),
    runBtn: $('run-btn'),
    backBtn: $('back-btn'),
    stepBtn: $('step-btn'),
    playBtn: $('play-btn'),
    speed: $('speed'),
    speedLabel: $('speed-label'),
    resetBtn: $('reset-btn'),
    clearBtn: $('clear-btn'),
    status: $('sim-status'),
    stepCounter: $('step-counter'),
    clock: $('clock'),
    gantt: $('gantt'),
    ganttLegend: $('gantt-legend'),
    ganttText: $('gantt-text'),
    cpuBox: $('cpu-box'),
    queueBox: $('queue-box'),
    queueCaption: $('queue-caption'),
    stateGrid: $('state-grid'),
    explainTitle: $('explain-title'),
    explainBody: $('explain-body'),
    log: $('log-list'),
    cards: $('metric-cards'),
    resultsBody: $('results-body'),
    resultsFoot: $('results-foot'),
    verifyMsg: $('verify-msg'),
    tooltip: $('tooltip'),
  };

  const state = {
    processes: [], // { id, arrival, burst, colorIndex }  (array order = original input order)
    nextColor: 0,
    algorithm: 'FCFS',
    quantum: 2,
    sim: null, // result of Scheduler.simulate()
    cursor: 0, // how many steps of sim.steps are revealed
    playing: false,
    timer: null,
    editingIndex: -1,
  };

  /* ---------- small helpers ---------- */
  const el = (tag, props = {}, ...kids) => {
    const node = document.createElement(tag);
    Object.entries(props).forEach(([key, value]) => {
      if (value === undefined || value === null || value === false) return;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'style') node.style.cssText = value;
      else node.setAttribute(key, value === true ? '' : String(value));
    });
    kids.flat().forEach((kid) => {
      if (kid !== null && kid !== undefined) node.append(kid);
    });
    return node;
  };

  const colorMap = () => Object.fromEntries(state.processes.map((p) => [p.id, colorFor(p.colorIndex)]));
  const plural = (n, word) => `${n} ${n === 1 ? word : word === 'process' ? 'processes' : `${word}s`}`;

  function setMessage(node, kind, messages) {
    node.replaceChildren();
    const list = Array.isArray(messages) ? messages : messages ? [messages] : [];
    node.className = `message${kind ? ` ${kind}` : ''}`;
    if (list.length === 0) {
      node.hidden = true;
      return;
    }
    node.hidden = false;
    node.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    if (list.length === 1) {
      node.textContent = list[0];
      return;
    }
    const ul = el('ul');
    list.slice(0, 9).forEach((m) => ul.append(el('li', { text: m })));
    if (list.length > 9) ul.append(el('li', { text: `...and ${list.length - 9} more.` }));
    node.append(ul);
  }

  const setStatus = (text, kind) => setMessage(dom.status, kind || 'info', text);

  function suggestId() {
    const used = new Set(state.processes.map((p) => p.id.toLowerCase()));
    let i = 1;
    while (used.has(`p${i}`)) i += 1;
    return `P${i}`;
  }

  /* ---------- simulation lifecycle ---------- */
  function stopPlay() {
    clearTimeout(state.timer);
    state.timer = null;
    state.playing = false;
  }

  function invalidateSim(reason) {
    stopPlay();
    if (state.sim) {
      state.sim = null;
      state.cursor = 0;
      setStatus(reason || 'Inputs changed, so the previous simulation was cleared. Run it again to see updated results.', 'info');
    }
  }

  function ensureSim() {
    if (state.sim) return true;
    if (state.editingIndex !== -1) {
      state.editingIndex = -1;
      renderProcessTable();
    }
    if (state.processes.length === 0) {
      setStatus('Add at least one process before running a simulation.', 'error');
      return false;
    }
    if (state.algorithm === 'RR') {
      const q = Validation.validateQuantum(dom.quantum.value);
      if (q.error) {
        setMessage(dom.quantumMsg, 'error', q.error);
        setStatus(q.error, 'error');
        dom.quantum.focus();
        return false;
      }
      state.quantum = q.value;
    }
    try {
      state.sim = Scheduler.simulate(state.processes, state.algorithm, state.quantum);
      state.cursor = 0;
      return true;
    } catch (err) {
      setStatus(err.message, 'error');
      return false;
    }
  }

  function algorithmTitle() {
    const info = Scheduler.ALGORITHMS[state.algorithm];
    return state.algorithm === 'RR' ? `${info.name}, quantum = ${state.sim ? state.sim.quantum : state.quantum}` : info.name;
  }

  function runSimulation() {
    stopPlay();
    state.sim = null;
    if (!ensureSim()) {
      renderAll();
      return;
    }
    state.cursor = state.sim.steps.length;
    setStatus(`Simulation complete: ${algorithmTitle()}. Total elapsed time = ${state.sim.metrics.totalTime}.`, 'success');
    renderAll();
  }

  function stepForward() {
    stopPlay();
    if (!ensureSim()) {
      renderAll();
      return;
    }
    if (state.cursor < state.sim.steps.length) state.cursor += 1;
    setStatus(state.cursor >= state.sim.steps.length ? 'Simulation finished. Metrics are shown below.' : '', 'info');
    renderAll();
  }

  function stepBack() {
    stopPlay();
    if (state.sim && state.cursor > 0) state.cursor -= 1;
    setStatus('', 'info');
    renderAll();
  }

  function tick() {
    if (!state.playing || !state.sim) return;
    if (state.cursor < state.sim.steps.length) state.cursor += 1;
    if (state.cursor >= state.sim.steps.length) {
      state.playing = false;
      setStatus('Simulation finished. Metrics are shown below.', 'success');
      renderAll();
      return;
    }
    renderAll();
    state.timer = setTimeout(tick, 2000 / Number(dom.speed.value));
  }

  function togglePlay() {
    if (state.playing) {
      stopPlay();
      renderControls();
      return;
    }
    if (!ensureSim()) {
      renderAll();
      return;
    }
    if (state.cursor >= state.sim.steps.length) state.cursor = 0;
    state.playing = true;
    setStatus('', 'info');
    tick();
  }

  function resetSimulation() {
    stopPlay();
    state.sim = null;
    state.cursor = 0;
    setStatus('Simulation reset. Your processes and settings were kept.', 'info');
    renderAll();
  }

  function clearAll() {
    if (state.processes.length > 0 && !window.confirm('Remove all processes and clear the results?')) return;
    stopPlay();
    state.processes = [];
    state.nextColor = 0;
    state.editingIndex = -1;
    state.sim = null;
    state.cursor = 0;
    setMessage(dom.inputMsg, '', []);
    setStatus('Everything was cleared.', 'info');
    dom.pid.value = 'P1';
    dom.arrival.value = '';
    dom.burst.value = '';
    renderAll();
  }

  /* ---------- process list management ---------- */
  function setProcesses(list) {
    state.processes = list.map((p, i) => ({ id: p.id, arrival: p.arrival, burst: p.burst, colorIndex: i }));
    state.nextColor = list.length;
    state.editingIndex = -1;
    invalidateSim();
    dom.pid.value = suggestId();
    renderAll();
  }

  function addProcess(event) {
    event.preventDefault();
    if (state.processes.length >= Validation.LIMITS.maxProcesses) {
      setMessage(dom.inputMsg, 'error', `You can add at most ${Validation.LIMITS.maxProcesses} processes.`);
      return;
    }
    const result = Validation.validateProcess(dom.pid.value, dom.arrival.value, dom.burst.value, state.processes.map((p) => p.id));
    if (result.errors.length) {
      setMessage(dom.inputMsg, 'error', result.errors);
      return;
    }
    state.processes.push({ ...result.value, colorIndex: state.nextColor });
    state.nextColor += 1;
    invalidateSim();
    dom.arrival.value = '';
    dom.burst.value = '';
    dom.pid.value = suggestId();
    setMessage(dom.inputMsg, 'success', `Added ${result.value.id}.`);
    renderAll();
    dom.arrival.focus();
  }

  function saveEdit(index) {
    const others = state.processes.filter((_, i) => i !== index).map((p) => p.id);
    const result = Validation.validateProcess($('edit-id').value, $('edit-arrival').value, $('edit-burst').value, others);
    if (result.errors.length) {
      setMessage(dom.inputMsg, 'error', result.errors);
      return;
    }
    Object.assign(state.processes[index], result.value);
    state.editingIndex = -1;
    invalidateSim();
    setMessage(dom.inputMsg, 'success', `Updated ${result.value.id}.`);
    dom.pid.value = suggestId();
    renderAll();
  }

  function deleteProcess(index) {
    const [removed] = state.processes.splice(index, 1);
    state.editingIndex = -1;
    invalidateSim();
    dom.pid.value = suggestId();
    setMessage(dom.inputMsg, 'success', `Deleted ${removed.id}.`);
    renderAll();
  }

  dom.tbody.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const index = Number(button.dataset.index);
    const action = button.dataset.action;
    if (action === 'edit') {
      state.editingIndex = index;
      setMessage(dom.inputMsg, '', []);
      renderProcessTable();
      const field = $('edit-id');
      if (field) field.focus();
    } else if (action === 'cancel') {
      state.editingIndex = -1;
      setMessage(dom.inputMsg, '', []);
      renderProcessTable();
    } else if (action === 'save') saveEdit(index);
    else if (action === 'delete') deleteProcess(index);
  });

  dom.tbody.addEventListener('keydown', (event) => {
    if (state.editingIndex === -1 || !event.target.classList.contains('cell-input')) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      saveEdit(state.editingIndex);
    } else if (event.key === 'Escape') {
      state.editingIndex = -1;
      renderProcessTable();
    }
  });

  /* ---------- CSV, samples ---------- */
  function importCsvFile(file) {
    if (!file) return;
    if (file.size > 1000000) {
      setMessage(dom.inputMsg, 'error', 'That file is too large for a process list (limit 1 MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = CsvTools.parse(String(reader.result));
      if (result.errors.length) {
        setMessage(dom.inputMsg, 'error', [`Could not import "${file.name}". Nothing was changed:`, ...result.errors]);
        return;
      }
      setProcesses(result.rows);
      setMessage(dom.inputMsg, 'success', `Imported ${plural(result.rows.length, 'process')} from "${file.name}".`);
    };
    reader.onerror = () => setMessage(dom.inputMsg, 'error', 'The file could not be read.');
    reader.readAsText(file);
  }

  dom.csvFile.addEventListener('change', () => {
    importCsvFile(dom.csvFile.files && dom.csvFile.files[0]);
    dom.csvFile.value = '';
  });
  ['dragenter', 'dragover'].forEach((name) =>
    dom.csvDrop.addEventListener(name, (event) => {
      event.preventDefault();
      dom.csvDrop.classList.add('dragging');
    }),
  );
  ['dragleave', 'drop'].forEach((name) =>
    dom.csvDrop.addEventListener(name, () => dom.csvDrop.classList.remove('dragging')),
  );
  dom.csvDrop.addEventListener('drop', (event) => {
    event.preventDefault();
    importCsvFile(event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]);
  });

  dom.sampleCsvBtn.addEventListener('click', () => {
    const blob = new Blob([CsvTools.SAMPLE_CSV], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = el('a', { href: url, download: 'sample-processes.csv' });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  dom.loadSampleBtn.addEventListener('click', () => {
    setProcesses(CsvTools.SAMPLE_PROCESSES);
    setMessage(dom.inputMsg, 'success', 'Loaded the sample processes (note the CPU idle gap before P5).');
  });

  dom.randomBtn.addEventListener('click', () => {
    const count = 4 + Math.floor(Math.random() * 4);
    const startsLate = Math.random() < 0.3;
    const list = [];
    for (let i = 0; i < count; i += 1) {
      list.push({
        id: `P${i + 1}`,
        arrival: Math.floor(Math.random() * 10) + (startsLate ? 2 : 0),
        burst: 1 + Math.floor(Math.random() * 9),
      });
    }
    if (!startsLate) list[0].arrival = 0;
    setProcesses(list);
    setMessage(dom.inputMsg, 'success', `Generated ${count} random processes.`);
  });

  dom.form.addEventListener('submit', addProcess);

  /* ---------- configuration and controls ---------- */
  dom.algorithm.addEventListener('change', () => {
    state.algorithm = dom.algorithm.value;
    invalidateSim('Algorithm changed. Press "Run Simulation" or "Step" to see the new schedule.');
    renderAll();
  });

  dom.quantum.addEventListener('input', () => {
    const q = Validation.validateQuantum(dom.quantum.value);
    if (q.error) {
      setMessage(dom.quantumMsg, 'error', q.error);
      dom.quantum.setAttribute('aria-invalid', 'true');
      return;
    }
    setMessage(dom.quantumMsg, '', []);
    dom.quantum.removeAttribute('aria-invalid');
    if (q.value !== state.quantum) {
      state.quantum = q.value;
      invalidateSim('Time quantum changed. Press "Run Simulation" or "Step" to see the new schedule.');
      renderAll();
    }
  });

  dom.speed.addEventListener('input', () => {
    dom.speedLabel.textContent = `${dom.speed.value}x`;
  });

  dom.runBtn.addEventListener('click', runSimulation);
  dom.stepBtn.addEventListener('click', stepForward);
  dom.backBtn.addEventListener('click', stepBack);
  dom.playBtn.addEventListener('click', togglePlay);
  dom.resetBtn.addEventListener('click', resetSimulation);
  dom.clearBtn.addEventListener('click', clearAll);

  /* ---------- rendering: inputs ---------- */
  function renderProcessTable() {
    dom.tbody.replaceChildren();
    dom.count.textContent = plural(state.processes.length, 'process');
    if (state.processes.length === 0) {
      dom.tbody.append(
        el('tr', {}, el('td', { colspan: '5', class: 'empty', text: 'No processes yet. Add one above, upload a CSV file, or load the sample set.' })),
      );
      return;
    }

    state.processes.forEach((p, i) => {
      const tr = el('tr');
      if (state.editingIndex === i) {
        const field = (id, value, label) =>
          el('input', { class: 'cell-input', id, type: 'text', inputmode: id === 'edit-id' ? 'text' : 'numeric', value, 'aria-label': `${label} (row ${i + 1})`, maxlength: id === 'edit-id' ? 12 : null });
        tr.append(
          el('td', { text: String(i + 1) }),
          el('td', {}, field('edit-id', p.id, 'Process ID')),
          el('td', {}, field('edit-arrival', p.arrival, 'Arrival time')),
          el('td', {}, field('edit-burst', p.burst, 'CPU burst time')),
          el(
            'td',
            { class: 'actions' },
            el('button', { type: 'button', class: 'btn btn-sm btn-primary', 'data-action': 'save', 'data-index': i }, 'Save'),
            el('button', { type: 'button', class: 'btn btn-sm', 'data-action': 'cancel', 'data-index': i }, 'Cancel'),
          ),
        );
      } else {
        tr.append(
          el('td', { text: String(i + 1) }),
          el('td', {}, el('span', { class: 'swatch', style: `background:${colorFor(p.colorIndex)}`, 'aria-hidden': 'true' }), el('strong', { text: p.id })),
          el('td', { text: String(p.arrival) }),
          el('td', { text: String(p.burst) }),
          el(
            'td',
            { class: 'actions' },
            el('button', { type: 'button', class: 'btn btn-sm', 'data-action': 'edit', 'data-index': i, 'aria-label': `Edit ${p.id}` }, 'Edit'),
            el('button', { type: 'button', class: 'btn btn-sm btn-danger', 'data-action': 'delete', 'data-index': i, 'aria-label': `Delete ${p.id}` }, 'Delete'),
          ),
        );
      }
      dom.tbody.append(tr);
    });
  }

  function renderConfig() {
    dom.algorithm.value = state.algorithm;
    dom.quantumField.hidden = state.algorithm !== 'RR';
    document.querySelectorAll('[data-algo]').forEach((card) => {
      card.classList.toggle('active', card.dataset.algo === state.algorithm);
    });
  }

  function renderControls() {
    const sim = state.sim;
    const total = sim ? sim.steps.length : 0;
    dom.backBtn.disabled = !sim || state.cursor === 0;
    dom.stepBtn.disabled = !!sim && state.cursor >= total;
    dom.playBtn.textContent = state.playing ? '⏸ Pause' : '▶ Play';
    dom.playBtn.setAttribute('aria-label', state.playing ? 'Pause playback' : 'Play simulation automatically');
    dom.resetBtn.disabled = !sim;
    dom.clearBtn.disabled = state.processes.length === 0 && !sim;
    dom.stepCounter.textContent = sim ? `Step ${state.cursor} of ${total}` : 'Not started';
    if (!sim || state.cursor === 0) dom.clock.textContent = 't = 0';
    else {
      const s = sim.steps[state.cursor - 1];
      dom.clock.textContent = `t = ${s.start}`;
    }
  }

  /* ---------- rendering: tooltips ---------- */
  function tipFor(s) {
    const sim = state.sim;
    if (s.type === 'idle') {
      return `CPU idle: t=${s.start} to t=${s.end} (${plural(s.end - s.start, 'unit')})\nNo process was ready to run.`;
    }
    const row = sim.metrics.rows.find((r) => r.id === s.pid);
    const lines = [
      `${s.pid}: t=${s.start} to t=${s.end} (${plural(s.end - s.start, 'unit')})`,
      `Arrival ${row.arrival}, burst ${row.burst}`,
      `Remaining burst: ${s.remainingBefore} to ${s.remainingAfter}`,
      OUTCOME_TEXT[s.outcome],
    ];
    if (row.firstStepIndex === s.index) lines.push(`First time on the CPU (response time = ${row.rt})`);
    return lines.join('\n');
  }

  function placeTooltip(x, y) {
    const tip = dom.tooltip;
    const width = tip.offsetWidth;
    const height = tip.offsetHeight;
    let left = x + 14;
    let top = y + 18;
    if (left + width > window.innerWidth - 8) left = Math.max(8, x - width - 14);
    if (top + height > window.innerHeight - 8) top = Math.max(8, y - height - 14);
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }

  function showTooltip(target, x, y) {
    dom.tooltip.textContent = target.dataset.tip;
    dom.tooltip.hidden = false;
    placeTooltip(x, y);
  }
  const hideTooltip = () => {
    dom.tooltip.hidden = true;
  };

  dom.gantt.addEventListener('mouseover', (e) => {
    const target = e.target.closest('[data-tip]');
    if (target) showTooltip(target, e.clientX, e.clientY);
  });
  dom.gantt.addEventListener('mousemove', (e) => {
    if (!dom.tooltip.hidden) placeTooltip(e.clientX, e.clientY);
  });
  dom.gantt.addEventListener('mouseout', (e) => {
    if (e.target.closest('[data-tip]') && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('[data-tip]'))) hideTooltip();
  });
  dom.gantt.addEventListener('focusin', (e) => {
    const target = e.target.closest('[data-tip]');
    if (!target) return;
    const rect = target.getBoundingClientRect();
    showTooltip(target, rect.left + rect.width / 2, rect.bottom);
  });
  dom.gantt.addEventListener('focusout', hideTooltip);
  dom.gantt.addEventListener('scroll', hideTooltip);

  /* ---------- rendering: Gantt chart ---------- */
  function renderGantt() {
    const host = dom.gantt;
    host.replaceChildren();
    dom.ganttLegend.replaceChildren();
    dom.ganttText.textContent = '';
    const sim = state.sim;

    if (!sim) {
      host.append(
        el('p', {
          class: 'placeholder',
          text: state.processes.length
            ? 'Choose an algorithm, then press "Run Simulation" or "Step". The Gantt chart will be drawn here.'
            : 'Add some processes first, then run the simulation. The Gantt chart will be drawn here.',
        }),
      );
      return;
    }

    const colors = colorMap();
    const total = sim.metrics.totalTime;
    const unit = Math.max(24, Math.min(56, Math.floor(((host.clientWidth || 900) - 48) / total)));
    const chart = el('div', { class: 'gantt-chart', style: `width:${total * unit}px`, role: 'group', 'aria-label': 'Gantt chart' });
    const markers = el('div', { class: 'gantt-markers' });
    const track = el('div', { class: 'gantt-track' });
    const axis = el('div', { class: 'gantt-axis' });
    chart.append(markers, track, axis);

    const shown = sim.steps.slice(0, state.cursor).filter((s) => s.type !== 'finish');
    const current = state.cursor > 0 ? sim.steps[state.cursor - 1] : null;
    const times = new Set([0]);

    shown.forEach((s) => {
      const width = (s.end - s.start) * unit;
      const tip = tipFor(s);
      const block = el('div', {
        class: `gblock${s.type === 'idle' ? ' idle' : ''}${s === current ? ' current' : ''}`,
        style: `left:${s.start * unit}px;width:${width}px;${s.type === 'run' ? `background:${colors[s.pid]};` : ''}`,
        tabindex: '0',
        role: 'img',
        'aria-label': tip.replace(/\n/g, '. '),
        'data-tip': tip,
      });
      if (width >= 26) block.append(el('span', { text: s.type === 'run' ? s.pid : 'idle' }));
      track.append(block);
      times.add(s.end);

      if (s.outcome === 'completed' || s.outcome === 'preempted') {
        const done = s.outcome === 'completed';
        const text = done
          ? `Completion at t=${s.end}: ${s.pid} finished.`
          : `Preemption at t=${s.end}: ${s.pid}'s quantum expired with ${s.remainingAfter} unit(s) left; it moves to the back of the ready queue.`;
        markers.append(
          el('div', { class: `marker ${done ? 'done' : 'preempt'}`, style: `left:${s.end * unit}px`, tabindex: '0', role: 'img', 'aria-label': text, 'data-tip': text }, done ? '✓' : '▼'),
        );
      }
    });

    // Time axis: always draw ticks, skip labels that would overlap.
    const ordered = [...times].sort((a, b) => a - b);
    let lastX = -Infinity;
    let lastLabel = null;
    ordered.forEach((time, i) => {
      const x = time * unit;
      axis.append(el('div', { class: 'tick', style: `left:${x}px` }));
      const label = el('div', { class: 'tick-label', style: `left:${x}px`, text: String(time) });
      if (x - lastX >= 26) {
        axis.append(label);
        lastX = x;
        lastLabel = label;
      } else if (i === ordered.length - 1 && lastLabel && lastX > 0) {
        lastLabel.remove(); // make sure the final time is always readable
        axis.append(label);
      }
    });

    host.append(chart);
    dom.ganttText.textContent = `Gantt chart: ${shown.map((s) => `${s.type === 'run' ? s.pid : 'CPU idle'} from ${s.start} to ${s.end}`).join('; ') || 'nothing has run yet'}.`;

    state.processes.forEach((p) => {
      dom.ganttLegend.append(el('span', { class: 'legend-item' }, el('span', { class: 'swatch', style: `background:${colors[p.id]}`, 'aria-hidden': 'true' }), p.id));
    });
    dom.ganttLegend.append(
      el('span', { class: 'legend-item' }, el('span', { class: 'swatch idle', 'aria-hidden': 'true' }), 'CPU idle'),
      el('span', { class: 'legend-item' }, el('span', { class: 'legend-mark preempt', 'aria-hidden': 'true', text: '▼' }), 'Preemption'),
      el('span', { class: 'legend-item' }, el('span', { class: 'legend-mark done', 'aria-hidden': 'true', text: '✓' }), 'Completion'),
    );

    // Keep the newest block in view while stepping.
    if (current && current.type !== 'finish') {
      const right = current.end * unit;
      if (right > host.scrollLeft + host.clientWidth - 24) host.scrollLeft = Math.max(0, right - host.clientWidth + 72);
      if (current.start * unit < host.scrollLeft) host.scrollLeft = Math.max(0, current.start * unit - 24);
    }
  }

  /* ---------- rendering: CPU, queue, process states ---------- */
  function currentView() {
    const sim = state.sim;
    if (!sim || state.cursor === 0) {
      const states = {};
      const remaining = {};
      state.processes.forEach((p) => {
        states[p.id] = 'pending';
        remaining[p.id] = p.burst;
      });
      return { step: null, time: 0, queue: [], states, remaining };
    }
    const step = sim.steps[state.cursor - 1];
    return { step, time: step.start, queue: step.queue, states: step.snapshot.states, remaining: step.snapshot.remaining };
  }

  function chip(id, colors, extra) {
    return el('span', { class: 'pchip', style: `background:${colors[id]}` }, id, extra ? el('small', { text: extra }) : null);
  }

  function renderCpuAndQueue(view) {
    const colors = colorMap();
    const step = view.step;
    dom.cpuBox.replaceChildren();

    if (!step) {
      dom.cpuBox.append(el('p', { class: 'muted', text: state.sim ? 'The CPU is waiting. Press "Step" or "Play" to begin.' : 'No simulation is running yet.' }));
    } else if (step.type === 'run') {
      const done = step.snapshot.remaining[step.pid] - step.remainingAfter;
      dom.cpuBox.append(
        el('div', { class: 'cpu-running' }, chip(step.pid, colors), el('span', { class: 'cpu-time', text: `t = ${step.start} to ${step.end}` })),
        el('p', { class: 'muted small', text: `Remaining burst: ${step.remainingBefore} to ${step.remainingAfter} (runs ${plural(done, 'unit')} in this slice)` }),
      );
    } else if (step.type === 'idle') {
      dom.cpuBox.append(el('div', { class: 'cpu-idle', text: `CPU idle (t = ${step.start} to ${step.end})` }));
    } else {
      dom.cpuBox.append(el('div', { class: 'cpu-idle', text: 'All processes have terminated.' }));
    }

    dom.queueBox.replaceChildren();
    const algo = state.algorithm;
    dom.queueCaption.textContent =
      algo === 'FCFS'
        ? `Ready queue at t = ${view.time}, ordered by arrival time (front is served first).`
        : algo === 'SJF'
          ? `Ready queue at t = ${view.time}, ordered by shortest burst (front is served first).`
          : `Ready queue at t = ${view.time}: a FIFO queue, front first.`;
    if (view.queue.length === 0) {
      dom.queueBox.append(el('span', { class: 'muted', text: step ? 'Empty: no other process is waiting.' : 'Empty' }));
    } else {
      dom.queueBox.append(el('span', { class: 'queue-end', text: 'front' }));
      view.queue.forEach((id, i) => {
        if (i > 0) dom.queueBox.append(el('span', { class: 'queue-arrow', 'aria-hidden': 'true', text: '→' }));
        dom.queueBox.append(chip(id, colors, `${view.remaining[id]} left`));
      });
      dom.queueBox.append(el('span', { class: 'queue-end', text: 'back' }));
    }
  }

  function renderStates(view) {
    dom.stateGrid.replaceChildren();
    if (state.processes.length === 0) {
      dom.stateGrid.append(el('p', { class: 'muted', text: 'No processes.' }));
      return;
    }
    const colors = colorMap();
    state.processes.forEach((p) => {
      const st = view.states[p.id] || 'pending';
      const remaining = view.remaining[p.id];
      const pct = Math.round(((p.burst - remaining) / p.burst) * 100);
      dom.stateGrid.append(
        el(
          'div',
          { class: `pcard state-${st}` },
          el('div', { class: 'pcard-head' }, el('span', { class: 'swatch', style: `background:${colors[p.id]}`, 'aria-hidden': 'true' }), el('strong', { text: p.id }), el('span', { class: `badge ${st}`, text: `${STATE_ICON[st]} ${STATE_LABEL[st]}` })),
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('span', { style: `width:${pct}%;background:${colors[p.id]}` })),
          el('p', { class: 'muted small', text: `Remaining ${remaining} of ${p.burst}` }),
        ),
      );
    });
  }

  function renderExplain() {
    const sim = state.sim;
    dom.explainBody.replaceChildren();
    dom.log.replaceChildren();
    if (!sim) {
      dom.explainTitle.textContent = 'Scheduler explanation';
      dom.explainBody.append(el('p', { class: 'muted', text: 'Run or step through a simulation to see why the scheduler selects, preempts or completes each process.' }));
      return;
    }
    if (state.cursor === 0) {
      dom.explainTitle.textContent = 'Ready to start';
      dom.explainBody.append(el('p', { text: `${algorithmTitle()} is selected. Press "Step" to watch the first scheduling decision, or "Play" to animate the whole run.` }));
      return;
    }
    const s = sim.steps[state.cursor - 1];
    dom.explainTitle.textContent = `Step ${state.cursor}: ${s.title}`;
    s.lines.forEach((line) => dom.explainBody.append(el('p', { text: line })));

    sim.steps.slice(0, state.cursor).forEach((step, i) => {
      dom.log.append(el('li', { class: i === state.cursor - 1 ? 'current' : '', 'aria-current': i === state.cursor - 1 ? 'step' : null, text: step.title }));
    });
    dom.log.scrollTop = dom.log.scrollHeight;
  }

  /* ---------- rendering: results ---------- */
  const f2 = (x) => x.toFixed(2);

  function renderResults() {
    dom.resultsBody.replaceChildren();
    dom.resultsFoot.replaceChildren();
    dom.cards.replaceChildren();
    setMessage(dom.verifyMsg, '', []);
    const sim = state.sim;
    const colors = colorMap();

    const cardDefs = [
      ['Average turnaround', 'avgTat', f2, 'sum of TAT / n'],
      ['Average waiting', 'avgWt', f2, 'sum of WT / n'],
      ['Average response', 'avgRt', f2, 'sum of RT / n'],
      ['CPU utilization', 'utilization', (x) => `${f2(x)}%`, 'busy time / elapsed x 100'],
      ['Throughput', 'throughput', (x) => `${x.toFixed(4)} /unit`, 'completed / elapsed'],
      ['Total elapsed time', 'totalTime', String, 'time of the last completion'],
      ['Context switches', 'contextSwitches', String, 'process-to-process changes'],
    ];

    if (!sim) {
      cardDefs.forEach(([label, , , formula]) => {
        dom.cards.append(el('div', { class: 'metric' }, el('span', { class: 'metric-label', text: label }), el('strong', { class: 'metric-value', text: '-' }), el('small', { text: formula })));
      });
      dom.resultsBody.append(el('tr', {}, el('td', { colspan: '8', class: 'empty', text: 'Results appear here after you run the simulation.' })));
      return;
    }

    const m = sim.metrics;
    const complete = state.cursor >= sim.steps.length;

    cardDefs.forEach(([label, key, format, formula]) => {
      dom.cards.append(
        el('div', { class: 'metric' }, el('span', { class: 'metric-label', text: label }), el('strong', { class: 'metric-value', text: complete ? format(m[key]) : '-' }), el('small', { text: formula })),
      );
    });

    m.rows.forEach((r) => {
      const started = r.firstStepIndex < state.cursor;
      const finished = r.doneStepIndex < state.cursor;
      const cell = (ok, value) => el('td', { text: ok ? String(value) : '-' });
      dom.resultsBody.append(
        el(
          'tr',
          {},
          el('td', {}, el('span', { class: 'swatch', style: `background:${colors[r.id]}`, 'aria-hidden': 'true' }), el('strong', { text: r.id })),
          el('td', { text: String(r.arrival) }),
          el('td', { text: String(r.burst) }),
          cell(started, r.firstStart),
          cell(finished, r.completion),
          cell(finished, r.tat),
          cell(finished, r.wt),
          cell(started, r.rt),
        ),
      );
    });

    if (complete) {
      dom.resultsFoot.append(
        el('tr', {}, el('th', { scope: 'row', colspan: '5', text: 'Average' }), el('td', { text: f2(m.avgTat) }), el('td', { text: f2(m.avgWt) }), el('td', { text: f2(m.avgRt) })),
      );
      if (!sim.verification) sim.verification = Scheduler.verify(sim.processes, sim);
      if (sim.verification.ok) {
        setMessage(dom.verifyMsg, 'success', 'Integrity check passed: no process ran before it arrived, no burst time was exceeded, every process completed, and all metrics match the Gantt chart.');
      } else {
        setMessage(dom.verifyMsg, 'error', ['Integrity check failed:', ...sim.verification.problems]);
      }
    } else {
      dom.resultsFoot.append(el('tr', {}, el('td', { colspan: '8', class: 'muted', text: 'Averages, utilization and throughput appear when the simulation finishes.' })));
    }
  }

  function renderAll() {
    renderProcessTable();
    renderConfig();
    renderControls();
    const view = currentView();
    renderGantt();
    renderCpuAndQueue(view);
    renderStates(view);
    renderExplain();
    renderResults();
  }

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderGantt, 150);
  });

  /* ---------- start ---------- */
  dom.pid.value = 'P1';
  dom.speedLabel.textContent = `${dom.speed.value}x`;
  setMessage(dom.inputMsg, '', []);
  setMessage(dom.quantumMsg, '', []);
  setMessage(dom.status, '', []);
  renderAll();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initApp);
  else initApp();
}
