import {icon} from './icons.js';
import {clamp, moveDoors} from './plan.js';
import {runSearch, snapshotFrame} from './search.js';
import {compact, optimizerName} from './tuning.js';

const $ = id => document.getElementById(id);

// Playback and optimization use separate clocks. A fast search is still visible,
// and a slow one never forces the playhead beyond the last received trial.
export class Playhead {
  constructor(total) {
    this.total = total;
    this.interval = clamp(3500 / total, 75, 500);
    this.position = 0;
    this.paused = false;
    this.hold = 0;
  }
  get index() { return Math.floor(this.position); }
  get restored() { return this.index === this.total+1; }
  seek(index, available) {
    this.position = clamp(index,0,available);
    this.paused = true;
    this.hold = 0;
  }
  advance(elapsed,speed,available) {
    if (this.paused) return false;
    if (this.restored) {
      this.hold += elapsed;
      return this.hold >= (speed==='live' ? 300 : 1200);
    }
    // Live follows the newest complete trial. All trials stay in the replay.
    this.position = speed==='live' ? available : Math.min(available, this.position + elapsed*speed/this.interval);
    return false;
  }
}

function plot(frames, step, total) {
  const trials = frames.slice(0,step+1);
  const low = trials.at(-1).score;
  const high = Math.max(...trials.map(f => f.trial ?? f.score));
  const x = i => 300*i/total;
  const y = n => high === low ? 63 : 8 + 110*(high-n)/(high-low);
  for (const [id,key] of [['trial-line','trial'],['best-line','score']]) {
    const points = trials.map((f,i) => f[key] == null ? '' : `${x(i)},${y(f[key])}`);
    $(id).setAttribute('points',points.join(' '));
  }
  $('best-dot').setAttribute('cx',x(step));
  $('best-dot').setAttribute('cy',y(low));
}

export class Playback {
  constructor(view, settings, replay, maps, onExit) {
    this.maps = maps;
    this.view = view;
    this.settings = settings;
    this.result = replay;
    this.replay = !!replay;
    this.frames = replay?.frames ?? [snapshotFrame(view)];
    this.clock = new Playhead(settings.iterations);
    this.controller = new AbortController();
    this.onExit = onExit;
  }

  async start() {
    const {signal} = this.controller;
    const listen = (id,type,fn) => $(id).addEventListener(type,fn,{signal});
    listen('play-pause','click',() => this.toggle());
    listen('prev-step','click',() => this.seek(this.clock.index-1));
    listen('next-step','click',() => this.seek(this.clock.index+1));
    listen('timeline','input',e => this.seek(e.target.valueAsNumber));
    listen('show-best','click',() => this.close(true));
    listen('stop-run','click',() => this.close(false));
    const speed = $('speed');
    if (this.replay && speed.value==='live') speed.value = '1';
    speed.querySelector('[value="live"]').disabled = this.replay;
    $('timeline').max = this.clock.total+1;
    $('chart-end').textContent = `Step ${this.clock.total}`;
    $('live-method').textContent = optimizerName(this.settings.method);
    this.controls();
    this.paint();
    this.wake();
    if (this.replay) return;
    try {
      const result = await runSearch(this.view.plan,this.settings,signal,frame => {
        this.frames[frame.step] = frame;
        if (this.clock.index < frame.step) $('next-step').disabled = false;
        this.wake();
      });
      if (signal.aborted) return;
      this.result = result;
      this.frames = result.frames;
      this.controls();
      this.wake();
    } catch (error) {
      if (!signal.aborted) this.close(false,error);
    }
  }

  wake() {
    if (this.request != null || this.clock.paused || this.controller.signal.aborted) return;
    this.request = requestAnimationFrame(now => this.tick(now));
  }

  tick(now) {
    this.request = null;
    if (this.clock.paused) return;
    // Don't race through the animation after a background tab becomes visible.
    const elapsed = Math.min(100,now-(this.last ?? now));
    this.last = now;
    const previous = this.clock.position;
    if (this.clock.advance(elapsed,$('speed').value,this.frames.length-1)) {
      this.close(true);
      return;
    }
    if (this.clock.position !== previous) this.paint();
    if (this.clock.position < this.frames.length-1 || this.clock.restored) this.wake();
  }

  seek(index) {
    this.clock.seek(index,this.frames.length-1);
    $('timeline').value = this.clock.index;
    this.controls();
    this.paint();
  }

  toggle() {
    if (!this.clock.paused) return this.seek(this.clock.index);
    if (this.clock.restored) this.clock.position = 0;
    this.clock.paused = false;
    this.last = null;
    this.wake();
    this.controls();
    this.paint();
  }

  controls() {
    const {paused,index} = this.clock;
    $('play-pause').innerHTML = icon(paused ? 'play' : 'pause');
    $('play-pause').setAttribute('aria-label',paused ? 'Play' : 'Pause');
    $('play-status').textContent = paused ? 'Paused' : this.replay ? 'Replay' : 'Playing';
    $('prev-step').disabled = !index;
    $('next-step').disabled = index === this.frames.length-1;
    $('show-best').disabled = $('compare').disabled = !this.result;
    $('stop-run').textContent = this.result ? 'Back to editor' : 'Cancel run';
  }

  paint(redraw=false) {
    const {index,position,total} = this.clock;
    const frame = this.frames[index];
    // Analysis colors and paths describe exact trials, never interpolated doors.
    const mapped = this.maps.active(this.view), routes = $('routes').checked;
    if (!redraw && this.displayed === frame && (mapped || routes)) return;
    if (redraw || (mapped && this.displayed !== frame)) this.maps.render([this.view],frame);
    const fraction = mapped ? 0 : Math.max(0, (position-index-.25)/.75);
    moveDoors($('drawing'),this.view,frame,this.frames[index+1],fraction,routes);
    if (this.displayed === frame) return;
    this.displayed = frame;
    const improved = index > 0 && frame.score < this.frames[index-1].score;
    const label = frame.restored ? 'Best placement' : !index ? 'Original plan' : improved ? 'New best' : frame.accepted ? 'Accepted' : 'Rejected';
    $('decision').textContent = label;
    $('decision').dataset.best = improved || frame.restored;
    $('step').textContent = `Iteration ${frame.step} of ${total}`;
    $('trial-score').textContent = frame.trial == null ? 'No route' : frame.trial.toFixed(4);
    $('best-score').textContent = frame.score.toFixed(4);
    const trial = frame.restored ? this.frames[index-1] : frame;
    const mcmc = (this.settings.method ?? 'mcmc') === 'mcmc';
    $('live-temp').parentElement.hidden = !mcmc;
    if (mcmc) $('live-temp').textContent = compact(trial.temperature ?? this.settings.temperature);
    const key = mcmc ? 'sigma' : 'learning_rate';
    $('live-size-label').textContent = mcmc ? 'Step size' : 'Learning rate';
    $('live-size').textContent = compact(trial[key] ?? this.settings[key]);
    $('timestamp').textContent = frame.restored ? 'Best' : `${index} / ${total}`;
    $('timeline').value = index;
    $('timeline').setAttribute('aria-valuetext',`${label}, iteration ${frame.step} of ${total}`);
    $('timeline').style.setProperty('--percent',`${100*index/(total+1)}%`);
    $('prev-step').disabled = !index;
    $('next-step').disabled = index === this.frames.length-1;
    plot(this.frames,frame.step,total);
  }

  close(compare,error) {
    if (this.controller.signal.aborted || (compare && !this.result)) return;
    cancelAnimationFrame(this.request);
    this.controller.abort();
    this.onExit(this.result,compare,error);
  }
}
